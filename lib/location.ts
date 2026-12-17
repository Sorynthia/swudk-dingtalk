import "server-only";

import { fetchSwuResponse, SwuUnauthorizedError } from "@/lib/swu-http";

/**
 * 按 verify 接口返回的距离反推落在签到范围内的经纬度。
 *
 * verify 是黑盒：上报一组地图数据，返回 `isArea` 和提示文本，提示里带与签到点的距离
 * （米）。算法与后端服务保持一致：
 *
 * 1. 先验证起点坐标，在范围内就直接采用；
 * 2. 不在范围内时切到内置起点（签到中心不随人变，起点固定可复用）；
 * 3. 以锚点为原点，向正东、正北各测一次距离，凑够三点后做线性化多边定位；
 * 4. 解出的圆心不通过时，再沿两条对角线补测两点，用全部样本做最小二乘重解；
 * 5. 距离没有改善就提前停；
 * 6. tip 里解析不出距离时退化成八方向盲搜。
 *
 * 最终结论一律来自最后一次 verify 响应，调用方据此决定是否允许提交签到。
 */

export const VERIFY_URL = "https://of.swu.edu.cn/gateway/fighter-baida/api/cqlc/verify";
export const VERIFY_BUSINESS_KEY = "d7402bfaebf411f1b5760242ac130002";

const METERS_PER_DEGREE_LATITUDE = 111_320;
const MAX_SOLVE_RADIUS_METERS = 5_000;
const DEFAULT_MAX_ROUNDS = 2;
const DEFAULT_MARGIN_RATIO = 0.35;
const MIN_PROBE_STEP_METERS = 15;
const MAX_PROBE_STEP_METERS = 3_000;
const BLIND_PROBE_STEP_METERS = 60;
const COORDINATE_DECIMALS = 7;
export const MAX_VERIFY_PROBES = 24;

/** 程序内置的兜底坐标：找不到可用坐标时先落到这里，再由 verify 反推进签到范围。 */
export const DEFAULT_CHECKIN_LATITUDE = 29.816706;
export const DEFAULT_CHECKIN_LONGITUDE = 106.418752;

const MEASURE_PATTERN = /(\d+(?:\.\d+)?)\s*(公里|千米|km|KM|Km|米|m|M)?/;
const EXCESS_PATTERN = /(?:超出|超过)[^\d]{0,6}?(\d+(?:\.\d+)?)\s*(公里|千米|km|KM|Km|米|m|M)?/;
const DISTANCE_PATTERN = /(?:距离|相距|偏离)[^\d]{0,10}?(\d+(?:\.\d+)?)\s*(公里|千米|km|KM|Km|米|m|M)?/;
const KILOMETER_UNITS = new Set(["公里", "千米", "km", "KM", "Km"]);

export interface CheckInVerification {
  isArea: boolean;
  tip: string;
  /** 与签到点（或签到范围边界）的距离，单位米；接口未给出可解析距离时为 null。 */
  distanceMeters: number | null;
  /** "distance" 表示到签到点的直线距离，"excess" 表示超出签到范围的米数。 */
  distanceKind: "distance" | "excess" | null;
}

export interface SolveResult {
  latitude: number;
  longitude: number;
  isArea: boolean;
  tip: string;
  rounds: number;
  probes: number;
  adjusted: boolean;
}

export type VerifyCallback = (latitude: number, longitude: number) => Promise<CheckInVerification>;

interface LocationProfile {
  latitude?: unknown;
  longitude?: unknown;
  [key: string]: unknown;
}

function measureValue(match: RegExpMatchArray) {
  const value = Number(match[1]);
  return match[2] && KILOMETER_UNITS.has(match[2]) ? value * 1000 : value;
}

export function parseVerifyDistance(tip: unknown): {
  distanceKind: "distance" | "excess" | null;
  distanceMeters: number | null;
} {
  const text = String(tip ?? "").trim();
  if (!text) return { distanceKind: null, distanceMeters: null };

  const excess = EXCESS_PATTERN.exec(text);
  if (excess) return { distanceKind: "excess", distanceMeters: measureValue(excess) };

  const distance = DISTANCE_PATTERN.exec(text);
  if (distance) return { distanceKind: "distance", distanceMeters: measureValue(distance) };

  const measure = MEASURE_PATTERN.exec(text);
  if (measure) return { distanceKind: null, distanceMeters: measureValue(measure) };
  return { distanceKind: null, distanceMeters: null };
}

/** 把签到半径解析成米，支持 "500米"、"0.5公里"、500。 */
export function parseRadiusMeters(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  let meters: number;
  if (typeof value === "number") {
    meters = value;
  } else {
    const match = MEASURE_PATTERN.exec(String(value).trim());
    if (!match) return null;
    meters = measureValue(match);
  }
  return Number.isFinite(meters) && meters > 0 ? meters : null;
}

export function buildLocationMapData(location: string, profile: LocationProfile) {
  const latitude = Number(profile.latitude);
  const longitude = Number(profile.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("签到地址缺少有效经纬度，无法验证");
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error("签到地址经纬度超出有效范围，无法验证");
  }

  return {
    errorCode: 0,
    errorMessage: "",
    locationType: (profile.locationType as number | undefined) ?? 5,
    accuracy: (profile.accuracy as number | undefined) ?? 30,
    latitude,
    longitude,
    province: String(profile.province ?? ""),
    city: String(profile.city ?? ""),
    district: String(profile.district ?? ""),
    road: String(profile.road ?? ""),
    address: location,
    netType: String(profile.netType ?? "wifi"),
    operatorType: String(profile.operatorType ?? "unknown"),
    imei: String(profile.imei ?? "imei"),
    time: Date.now(),
    provider: String(profile.provider ?? "lbs"),
    isFromMock: Boolean(profile.isFromMock ?? false),
    isGpsEnabled: Boolean(profile.isGpsEnabled ?? true),
    isWifiEnabled: Boolean(profile.isWifiEnabled ?? true),
    isMobileEnabled: Boolean(profile.isMobileEnabled ?? true),
    isOffset: Boolean(profile.isOffset ?? true),
    cityAdCode: String(profile.cityAdCode ?? "023"),
    districtAdCode: String(profile.districtAdCode ?? "500109"),
  };
}

/** 调 verify 接口验证一组坐标是否落在签到范围内。 */
export async function verifyCheckInLocation(
  token: string,
  location: string,
  profile: LocationProfile,
): Promise<CheckInVerification> {
  const address = String(location ?? "").trim();
  if (!token) throw new Error("认证 token 为空");
  if (!address) throw new Error("签到地址为空，无法验证");

  const mapData = buildLocationMapData(address, profile);
  const url = new URL(VERIFY_URL);
  url.searchParams.set("businessKey", VERIFY_BUSINESS_KEY);

  const response = await fetchSwuResponse(url.toString(), token, {
    method: "POST",
    headers: { "Content-Type": "application/json;charset=UTF-8" },
    body: JSON.stringify({ mapData }),
  });

  let payload: Record<string, unknown>;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new Error("签到地址验证接口返回了无法解析的数据");
  }

  const data = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
    ? payload.data as Record<string, unknown>
    : undefined;
  const code = payload.code ?? payload.status ?? data?.code ?? data?.status;
  const normalizedCode = code === undefined || code === null
    ? undefined
    : String(code).trim().toLowerCase();
  if (normalizedCode && !["0", "200", "success", "ok", "true"].includes(normalizedCode)) {
    const message = String(payload.msg ?? payload.message ?? "未知错误");
    if (normalizedCode === "401" || normalizedCode === "403" || /登录|认证|token/i.test(message)) {
      throw new SwuUnauthorizedError(message);
    }
    throw new Error(`签到地址验证失败：${message}`);
  }

  const isArea = data?.isArea;
  if (typeof isArea !== "boolean") throw new Error("签到地址验证接口响应缺少 data.isArea");

  const tip = String(data?.tip ?? "签到地址验证完成").trim();
  const { distanceKind, distanceMeters } = parseVerifyDistance(tip);
  return { isArea, tip, distanceMeters, distanceKind };
}

function normalizeCoordinates(latitude: unknown, longitude: unknown): [number, number] {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error("签到地址缺少有效经纬度，无法验证");
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error("签到地址经纬度超出有效范围，无法验证");
  }
  return [lat, lon];
}

export function offsetCoordinates(
  latitude: number,
  longitude: number,
  eastMeters = 0,
  northMeters = 0,
): [number, number] {
  const lat = latitude + northMeters / METERS_PER_DEGREE_LATITUDE;
  const longitudeScale =
    METERS_PER_DEGREE_LATITUDE * Math.max(Math.cos((latitude * Math.PI) / 180), 1e-6);
  const lon = longitude + eastMeters / longitudeScale;
  return [
    Number(lat.toFixed(COORDINATE_DECIMALS)),
    Number(lon.toFixed(COORDINATE_DECIMALS)),
  ];
}

function bearingOffsets(meters: number, bearingDegrees: number): [number, number] {
  const radians = (bearingDegrees * Math.PI) / 180;
  return [meters * Math.sin(radians), meters * Math.cos(radians)];
}

function effectiveDistance(
  verification: CheckInVerification,
  radius: number | null,
): number | null {
  const meters = verification.distanceMeters;
  if (meters === null) return null;
  if (verification.distanceKind === "excess") {
    return radius && radius > 1 ? meters + radius : meters;
  }
  return meters;
}

function unreachableCenter(verification: CheckInVerification, radius: number | null) {
  if (verification.isArea) return false;
  const distance = effectiveDistance(verification, radius);
  return distance !== null && distance <= 1;
}

function probeDirections(measurements: Array<[number, number, number]>, step: number) {
  if (measurements.length >= 2) {
    const [east, north] = measurements[1];
    const length = Math.hypot(east, north);
    if (length >= Math.max(step * 0.1, 10)) {
      return [[(-north / length) * step, (east / length) * step]] as Array<[number, number]>;
    }
  }
  return [[step, 0], [0, step]] as Array<[number, number]>;
}

function targetDistance(radius: number | null, distance: number) {
  if (radius && radius > 1) return Math.max(radius * DEFAULT_MARGIN_RATIO, 1);
  return Math.max(Math.min(distance * 0.3, 20), 1);
}

function probeStep(distance: number, radius: number | null, target: number) {
  const needed = Math.abs(distance - target);
  const reference = radius && radius > 1 ? radius : Math.max(distance, 30);
  return Math.min(
    Math.max(needed, reference * 0.4, MIN_PROBE_STEP_METERS),
    MAX_PROBE_STEP_METERS,
  );
}

function leastSquaresCenter(
  distanceOrigin: number,
  samples: Array<[number, number, number]>,
): [number, number] | null {
  if (samples.length === 0 || !Number.isFinite(distanceOrigin)) return null;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxb = 0;
  let syb = 0;
  for (const [east, north, distance] of samples) {
    if (!Number.isFinite(east) || !Number.isFinite(north) || !Number.isFinite(distance)) {
      return null;
    }
    const weighted = east * east + north * north + distanceOrigin * distanceOrigin - distance * distance;
    sxx += 4 * east * east;
    sxy += 4 * east * north;
    syy += 4 * north * north;
    sxb += 2 * east * weighted;
    syb += 2 * north * weighted;
  }

  const determinant = sxx * syy - sxy * sxy;
  const scale = Math.max(Math.abs(sxx), Math.abs(syy), 1);
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-12 * scale * scale) return null;

  const east = (syy * sxb - sxy * syb) / determinant;
  const north = (sxx * syb - sxy * sxb) / determinant;
  if (!Number.isFinite(east) || !Number.isFinite(north)) return null;
  if (Math.hypot(east, north) > MAX_SOLVE_RADIUS_METERS) return null;
  return [east, north];
}

function relativeOffsets(
  anchorLatitude: number,
  anchorLongitude: number,
  latitude: number,
  longitude: number,
): [number, number] {
  const north = (latitude - anchorLatitude) * METERS_PER_DEGREE_LATITUDE;
  const eastScale =
    METERS_PER_DEGREE_LATITUDE * Math.max(Math.cos((anchorLatitude * Math.PI) / 180), 1e-6);
  const east = (longitude - anchorLongitude) * eastScale;
  return [east, north];
}

function solveFromMeasurements(measurements: Array<[number, number, number]>) {
  if (measurements.length < 3) return null;
  const [east, north] = measurements[0];
  if (east !== 0 || north !== 0) return null;
  return leastSquaresCenter(measurements[0][2], measurements.slice(1));
}

function gradientStep(
  latitude: number,
  longitude: number,
  distanceOrigin: number,
  distanceEast: number | null,
  distanceNorth: number | null,
  step: number,
  target: number,
): [number, number] | null {
  const slopeEast = distanceEast === null ? 0 : (distanceEast - distanceOrigin) / step;
  const slopeNorth = distanceNorth === null ? 0 : (distanceNorth - distanceOrigin) / step;
  const norm = Math.hypot(slopeEast, slopeNorth);
  if (norm < 1e-9) return null;
  const travel = Math.min(Math.max(distanceOrigin - target, 1), 500);
  return offsetCoordinates(
    latitude,
    longitude,
    (-slopeEast / norm) * travel,
    (-slopeNorth / norm) * travel,
  );
}

export interface SolveOptions {
  fallbackOrigin?: [number, number] | null;
  maxRounds?: number;
  maxProbes?: number;
}

/** 返回一组通过 verify 的坐标；始终无法通过时返回距离最近的尝试与最后一次验证结果。 */
export async function solveCheckInCoordinates(
  verify: VerifyCallback,
  latitude: number,
  longitude: number,
  radius: number | null,
  options: SolveOptions = {},
): Promise<SolveResult> {
  const { fallbackOrigin = null, maxRounds = DEFAULT_MAX_ROUNDS, maxProbes = MAX_VERIFY_PROBES } = options;
  const [originLatitude, originLongitude] = normalizeCoordinates(latitude, longitude);
  let rounds = 0;
  let probes = 0;

  const firstVerification = await verify(originLatitude, originLongitude);
  probes += 1;
  if (firstVerification.isArea) {
    return {
      latitude: originLatitude,
      longitude: originLongitude,
      isArea: true,
      tip: firstVerification.tip,
      rounds,
      probes,
      adjusted: false,
    };
  }
  if (unreachableCenter(firstVerification, radius)) {
    return {
      latitude: originLatitude,
      longitude: originLongitude,
      isArea: false,
      tip: firstVerification.tip,
      rounds,
      probes,
      adjusted: false,
    };
  }

  let anchorLatitude = originLatitude;
  let anchorLongitude = originLongitude;
  let verification = firstVerification;
  const originVerification = firstVerification;

  if (fallbackOrigin) {
    const [fallbackLatitude, fallbackLongitude] = normalizeCoordinates(...fallbackOrigin);
    if (fallbackLatitude !== originLatitude || fallbackLongitude !== originLongitude) {
      const fallbackVerification = await verify(fallbackLatitude, fallbackLongitude);
      probes += 1;
      if (fallbackVerification.isArea) {
        return {
          latitude: fallbackLatitude,
          longitude: fallbackLongitude,
          isArea: true,
          tip: fallbackVerification.tip,
          rounds,
          probes,
          adjusted: true,
        };
      }
      anchorLatitude = fallbackLatitude;
      anchorLongitude = fallbackLongitude;
      verification = fallbackVerification;
    }
  }

  let baseLatitude = anchorLatitude;
  let baseLongitude = anchorLongitude;
  let bestLatitude = anchorLatitude;
  let bestLongitude = anchorLongitude;
  let bestVerification = verification;
  let bestDistance = effectiveDistance(verification, radius);

  const measurements: Array<[number, number, number]> = [];
  if (bestDistance !== null) {
    measurements.push([0, 0, bestDistance]);
    const originDistance = effectiveDistance(originVerification, radius);
    if (
      originDistance !== null &&
      (anchorLatitude !== originLatitude || anchorLongitude !== originLongitude)
    ) {
      const [east, north] = relativeOffsets(
        anchorLatitude,
        anchorLongitude,
        originLatitude,
        originLongitude,
      );
      measurements.push([east, north, originDistance]);
    }
  }

  const measure = async (candidateLatitude: number, candidateLongitude: number) => {
    if (probes >= maxProbes) {
      throw new Error(`反推签到坐标次数超过上限（${maxProbes} 次）`);
    }
    const result = await verify(candidateLatitude, candidateLongitude);
    probes += 1;
    const distance = effectiveDistance(result, radius);
    if (distance !== null) {
      const [east, north] = relativeOffsets(
        anchorLatitude,
        anchorLongitude,
        candidateLatitude,
        candidateLongitude,
      );
      measurements.push([east, north, distance]);
    }
    return result;
  };

  for (let round = 0; round < Math.max(1, maxRounds); round += 1) {
    rounds += 1;
    const distance = effectiveDistance(verification, radius);
    const target = distance === null ? null : targetDistance(radius, distance);
    let candidate: [number, number] | null = null;
    let step = 0;

    if (distance !== null && target !== null) {
      step = probeStep(distance, radius, target);
      let distanceEast: number | null = null;
      let distanceNorth: number | null = null;
      for (const [eastOffset, northOffset] of probeDirections(measurements, step)) {
        const [probeLatitude, probeLongitude] = offsetCoordinates(
          baseLatitude,
          baseLongitude,
          eastOffset,
          northOffset,
        );
        const probeVerification = await measure(probeLatitude, probeLongitude);
        if (probeVerification.isArea) {
          return {
            latitude: probeLatitude,
            longitude: probeLongitude,
            isArea: true,
            tip: probeVerification.tip,
            rounds,
            probes,
            adjusted: true,
          };
        }
        const probeDistance = effectiveDistance(probeVerification, radius);
        if (northOffset === 0) distanceEast = probeDistance;
        else if (eastOffset === 0) distanceNorth = probeDistance;
      }

      const center = solveFromMeasurements(measurements);
      candidate =
        center === null
          ? gradientStep(
              baseLatitude,
              baseLongitude,
              distance,
              distanceEast,
              distanceNorth,
              step,
              target,
            )
          : offsetCoordinates(anchorLatitude, anchorLongitude, center[0], center[1]);
    }

    if (candidate === null) {
      // 拿不到距离：八方向盲搜。
      const blindStep = radius && radius > 1 ? radius * 0.6 : BLIND_PROBE_STEP_METERS;
      for (let bearing = 0; bearing < 360; bearing += 45) {
        const [east, north] = bearingOffsets(blindStep, bearing);
        const [probeLatitude, probeLongitude] = offsetCoordinates(
          baseLatitude,
          baseLongitude,
          east,
          north,
        );
        const probeVerification = await measure(probeLatitude, probeLongitude);
        if (probeVerification.isArea) {
          return {
            latitude: probeLatitude,
            longitude: probeLongitude,
            isArea: true,
            tip: probeVerification.tip,
            rounds,
            probes,
            adjusted: true,
          };
        }
      }
      break;
    }

    let [candidateLatitude, candidateLongitude] = normalizeCoordinates(...candidate);
    verification = await measure(candidateLatitude, candidateLongitude);
    if (verification.isArea) {
      return {
        latitude: candidateLatitude,
        longitude: candidateLongitude,
        isArea: true,
        tip: verification.tip,
        rounds,
        probes,
        adjusted: true,
      };
    }

    // 三点解偏出范围：沿两条对角线再补测两点，用全部样本重解。
    if (rounds === 1 && step > 0) {
      const diagonal = step / Math.SQRT2;
      for (const [eastOffset, northOffset] of [
        [diagonal, -diagonal],
        [-diagonal, diagonal],
      ] as Array<[number, number]>) {
        const [probeLatitude, probeLongitude] = offsetCoordinates(
          baseLatitude,
          baseLongitude,
          eastOffset,
          northOffset,
        );
        const probeVerification = await measure(probeLatitude, probeLongitude);
        if (probeVerification.isArea) {
          return {
            latitude: probeLatitude,
            longitude: probeLongitude,
            isArea: true,
            tip: probeVerification.tip,
            rounds,
            probes,
            adjusted: true,
          };
        }
      }

      const refinedCenter = solveFromMeasurements(measurements);
      if (refinedCenter) {
        const [refinedLatitude, refinedLongitude] = offsetCoordinates(
          anchorLatitude,
          anchorLongitude,
          refinedCenter[0],
          refinedCenter[1],
        );
        if (refinedLatitude !== candidateLatitude || refinedLongitude !== candidateLongitude) {
          const refined = await measure(refinedLatitude, refinedLongitude);
          if (refined.isArea) {
            return {
              latitude: refinedLatitude,
              longitude: refinedLongitude,
              isArea: true,
              tip: refined.tip,
              rounds,
              probes,
              adjusted: true,
            };
          }
          candidateLatitude = refinedLatitude;
          candidateLongitude = refinedLongitude;
          verification = refined;
        }
      }
    }

    baseLatitude = candidateLatitude;
    baseLongitude = candidateLongitude;
    if (unreachableCenter(verification, radius)) break;
    const candidateDistance = effectiveDistance(verification, radius);
    if (candidateDistance === null) {
      bestLatitude = baseLatitude;
      bestLongitude = baseLongitude;
      bestVerification = verification;
      bestDistance = null;
      continue;
    }
    if (bestDistance === null || candidateDistance < bestDistance) {
      bestLatitude = baseLatitude;
      bestLongitude = baseLongitude;
      bestVerification = verification;
      bestDistance = candidateDistance;
      continue;
    }
    break;
  }

  return {
    latitude: bestLatitude,
    longitude: bestLongitude,
    isArea: bestVerification.isArea,
    tip: bestVerification.tip,
    rounds,
    probes,
    adjusted: bestLatitude !== originLatitude || bestLongitude !== originLongitude,
  };
}
