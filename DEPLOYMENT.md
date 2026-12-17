# Vercel 与自托管部署

## Vercel 单项目部署

前端页面和所有 API Routes 都由本项目的 Next.js 应用提供。在 Vercel 导入此仓库时，将 Root Directory 保持为项目根目录 `.`，框架选择 Next.js。仓库内的 `vercel.json` 已固定 Node.js 24、pnpm 11.18.0、冻结锁文件安装和生产构建命令。

在 Vercel 项目设置中配置环境变量：

| 变量 | 必需 | 说明 |
| --- | --- | --- |
| `SESSION_SECRET` | 是 | 至少 32 个字符的随机密钥，用于加密 Cookie 中的登录会话。请为每个环境单独生成，不要提交到 Git。 |
| `SERVICE_ENABLED` | 否 | 设为 `false` 可关闭业务功能，默认开启。 |

生成密钥的命令：

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

设置密钥后重新部署。部署完成后访问 `/api/health`，应得到 HTTP 200 和 `sessionConfigured: true`。环境变量缺失、过短或解密失败时会安全地显示未登录。修改密钥会让已有会话失效，需要重新扫码。

前端、API 和页面由一个 Next.js 项目提供，无需另行设置跨源 URL。HTTPS 下会话 Cookie 自动设置 Secure、HttpOnly、SameSite=Lax，并且 API 响应会关闭缓存。学生 token 和钉钉登录 Cookie 只存放在带服务端加密认证的会话中。

二维码、会话与已反推坐标以 Cookie 携带，因此无需数据库、文件系统或常驻 Node 进程。二维码短码保存在 Cookie 中，图片在需要时重建。已登录会话最长 7 天，反推坐标有效 6 小时。实例切换不会丢失会话。

`/api/health` 检查应用的会话配置，不会调用钉钉或学校接口。

## 架构与运行边界

- `app/page.tsx` 服务端读取加密 Cookie，并由同一 Next.js 应用渲染页面。
- `app/api` 负责登录、轮询、资料、坐标验证和签到。上游请求都在 Node.js 服务端执行。
- `lib/session-store.ts` 使用 AES-256-GCM 加密和压缩会话，限制 Cookie 分片和数据大小。
- `lib/authenticated-route.ts` 统一处理 API 来源校验、身份验证、认证失效和错误响应。
- `lib/swu.ts` 与 `lib/dingtalk.ts` 封装校园及钉钉接口。位置反推最多 24 次，每次上游请求超时为 10 秒。
- 同一函数实例中的短时重复轮询、反推或签到请求会合并，减少重复上游请求。

无服务器实例不共享进程内存。限流桶和并发请求合并无法提供跨实例的全局限流或事务锁。若运行规模需要强一致限流或单次执行，需要引入共享存储，并提供原子更新和过期清理。

## 自托管

使用 Node.js 24 和仓库指定的 pnpm：

```sh
pnpm install --frozen-lockfile
pnpm build
npm start
```

复制 `.env.example` 为 `.env`，生成并配置 `SESSION_SECRET`。默认端口为 3000，也可设置 `PORT`。生产环境使用 HTTPS 反向代理，并把 `/api/health` 设为健康检查地址。进程重启后可恢复加密会话，密钥更换会让现有会话失效。
