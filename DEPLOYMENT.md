# 单机部署

使用 Node.js 24 和 `package.json` 指定的 pnpm 版本，在项目根目录安装、构建并启动服务。

```sh
pnpm install --frozen-lockfile
pnpm build
npm start
```

## 端口和环境变量

将 `.env.example` 复制为 `.env`。已有文件时直接编辑。例如服务器的 3000 已被占用，可选择其他空闲端口。

```dotenv
PORT=3001
SERVICE_ENABLED=true
```

`npm start`、`pnpm start` 和 `pnpm dev` 都会在监听端口前读取 `.env`。系统或面板显式设置的环境变量优先。省略 `PORT` 时默认使用 3000。改完后重启进程，并同步调整代理目标端口。

设置 `SERVICE_ENABLED=false` 并重启可进入维护模式。首页会显示维护页，健康检查仍可用。

## 服务器面板

| 设置 | 值 |
| --- | --- |
| 工作目录 | 含 `package.json` 的目录 |
| 安装命令 | `pnpm install --frozen-lockfile`，构建时需要开发依赖 |
| 构建命令 | `pnpm build` |
| 启动命令 | `npm start` |
| 进程管理 | 单进程，开启故障重启 |
| 健康检查 | `GET /api/health` |

将 HTTPS 域名反向代理到监听端口，保留原始 Host 和请求协议。使用同机代理时，可用 `npm start -- --hostname 127.0.0.1` 仅监听回环地址。首页和 `/api/` 的响应包含用户会话信息，应关闭代理缓存。

## 验收与更新

1. 以 3001 为例，访问 `http://127.0.0.1:3001/api/health`，确认 HTTP 200 且 `status` 为 `ok`。
2. 用无痕窗口扫码并在手机确认，刷新后应仍显示同一用户。退出后刷新应返回登录页。
3. 服务端在进程内保存会话。二维码有效期 2 分钟，已登录会话最长 7 天。进程重启后需要重新扫码。
4. 更新时在新发布目录安装依赖并构建，成功后切换面板的工作目录并重启。保留上一版发布目录便于回滚。

遇到 `EADDRINUSE` 时，先确认面板是否已启动同一个服务。Linux 用 `ss -ltnp` 查看监听进程，Windows 用 `Get-NetTCPConnection -State Listen -LocalPort 3000`。如果其他服务需要该端口，修改本项目的 `PORT`。
