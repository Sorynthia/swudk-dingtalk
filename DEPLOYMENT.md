# 部署指南

本文档提供本地开发和 Vercel 生产环境部署方案。

## 目录

- [本地开发](#本地开发)
- [环境变量配置](#环境变量配置)
- [Vercel 部署](#vercel-部署)
- [健康检查](#健康检查)
- [常见问题](#常见问题)

---

## 本地开发

### 前置要求

- Node.js 20.x 或更高版本
- pnpm 8.x 或更高版本

### 安装依赖

```bash
pnpm install
```

### 启动开发服务器

```bash
pnpm dev
```

访问 http://localhost:3000

### 生产构建测试

在本地测试生产构建：

```bash
# 构建
pnpm build

# 启动生产服务器
pnpm start
```

---

## 环境变量配置

### 开发环境

在项目根目录创建 `.env.local` 文件：

```bash
# 应用配置
NODE_ENV=development
PORT=3000

# 钉钉配置（如需要）
# DINGTALK_APP_KEY=your_app_key
# DINGTALK_APP_SECRET=your_app_secret

# 开发调试
# DEBUG=true
```

### 生产环境（Vercel）

生产环境的环境变量在 Vercel Dashboard 中配置，不要提交到代码仓库。

**常用环境变量**：

| 变量名 | 说明 | 必需 | 示例值 |
|--------|------|------|--------|
| `NODE_ENV` | 运行环境 | 是 | `production` |
| `DINGTALK_APP_KEY` | 钉钉应用 Key | 视业务需求 | - |
| `DINGTALK_APP_SECRET` | 钉钉应用 Secret | 视业务需求 | - |
| `SESSION_SECRET` | 会话加密密钥 | 推荐 | 随机字符串 |

### 生成安全密钥

```bash
# 使用 Node.js 生成随机密钥
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# 或使用 OpenSSL
openssl rand -base64 32
```

---

## Vercel 部署

Vercel 是推荐的部署平台，提供自动 HTTPS、CDN 加速和零配置部署。

### 方法 1：通过 GitHub 一键部署（推荐）

1. **Fork 本仓库**到你的 GitHub 账号

2. **访问 Vercel Dashboard**
   - 登录 [vercel.com](https://vercel.com)
   - 点击 "Add New" → "Project"

3. **导入 Git 仓库**
   - 选择你 Fork 的 `swudk-dingtalk` 仓库
   - 框架会自动识别为 **Next.js**

4. **配置环境变量**（可选）
   - 在 "Environment Variables" 部分添加生产环境变量
   - 例如 `NODE_ENV` = `production`

5. **点击 Deploy**
   - 等待 2-3 分钟完成构建和部署
   - 部署成功后会得到一个 `.vercel.app` 域名

6. **配置自定义域名**（可选）
   - 在 Project Settings → Domains 添加你的域名
   - 按照提示配置 DNS 记录

### 方法 2：通过 Vercel CLI 部署

```bash
# 1. 安装 Vercel CLI
pnpm add -g vercel

# 2. 登录 Vercel
vercel login

# 3. 首次部署（交互式配置）
vercel

# 4. 生产环境部署
vercel --prod
```

#### CLI 部署常用命令

```bash
# 查看部署列表
vercel ls

# 查看部署详情
vercel inspect [deployment-url]

# 删除部署
vercel rm [deployment-name]

# 查看环境变量
vercel env ls

# 添加环境变量
vercel env add
```

### Vercel 配置文件（可选）

如果需要自定义构建配置，可以创建 `vercel.json`：

```json
{
  "buildCommand": "pnpm build",
  "devCommand": "pnpm dev",
  "installCommand": "pnpm install",
  "framework": "nextjs",
  "regions": ["hkg1"]
}
```

**配置说明**：
- `regions`: 设置为 `["hkg1"]` 可选择香港节点（中国大陆访问更快）
- 默认情况下不需要此文件，Vercel 会自动识别 Next.js 项目

### 配置 Vercel 环境变量

#### 通过 Dashboard 配置

1. 进入项目的 **Settings** → **Environment Variables**
2. 点击 **Add** 添加变量
3. 选择环境类型：
   - **Production**: 生产环境（`vercel --prod`）
   - **Preview**: 预览环境（Git 分支部署）
   - **Development**: 本地开发（`vercel dev`）
4. 保存后重新部署生效

#### 通过 CLI 配置

```bash
# 添加生产环境变量
vercel env add SESSION_SECRET production

# 添加所有环境的变量
vercel env add DINGTALK_APP_KEY
```

### Vercel 自动部署

启用 Git 集成后，Vercel 会自动：
- **主分支推送** → 自动部署到生产环境
- **其他分支推送** → 自动创建预览部署
- **Pull Request** → 在 PR 中显示预览链接

### Vercel 部署优势

✅ **零配置** - 自动识别 Next.js 并优化构建  
✅ **自动 HTTPS** - 免费 SSL 证书，自动续期  
✅ **全球 CDN** - 静态资源自动分发到边缘节点  
✅ **即时回滚** - 一键回滚到任何历史版本  
✅ **预览部署** - 每个 PR 自动生成独立预览环境  
✅ **实时日志** - Dashboard 中查看运行时日志  

---

## 健康检查

项目已内置健康检查端点，用于监控服务状态。

### API 端点

**路径**: `/api/health`

**响应示例**:
```json
{
  "status": "ok",
  "timestamp": "2025-01-20T10:30:00.000Z",
  "uptime": 3600.5,
  "environment": "production",
  "version": "1.0.0"
}
```

### 测试健康检查

#### 本地测试
```bash
curl http://localhost:3000/api/health
```

#### Vercel 生产环境测试
```bash
curl https://your-app.vercel.app/api/health
```

### 使用健康检查

可以配合监控服务使用：

- **UptimeRobot**: 免费监控服务，每 5 分钟检查一次
- **Pingdom**: 提供更详细的性能监控
- **Vercel Analytics**: 内置的性能和使用情况分析

---

## 常见问题

### 1. 构建失败：内存不足

**问题**: `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory`

**原因**: Next.js 构建需要较大内存，尤其是大型项目

**解决方案**:

```bash
# 方法 1: 增加 Node.js 内存限制
NODE_OPTIONS="--max-old-space-size=4096" pnpm build

# 方法 2: 在 package.json 中配置
{
  "scripts": {
    "build": "NODE_OPTIONS='--max-old-space-size=4096' next build"
  }
}
```

Vercel 上默认内存足够，一般不会遇到此问题。

---

### 2. 环境变量不生效

**问题**: 设置了环境变量但应用中读取为 `undefined`

**原因**: Next.js 环境变量有使用限制

**解决方案**:

#### 客户端使用（浏览器中访问）
必须使用 `NEXT_PUBLIC_` 前缀：

```bash
# .env.local
NEXT_PUBLIC_API_URL=https://api.example.com
```

```typescript
// 客户端组件或页面
const apiUrl = process.env.NEXT_PUBLIC_API_URL;
```

#### 服务端使用（API Routes、Server Components）
不需要前缀：

```bash
# .env.local
DATABASE_URL=postgresql://...
SESSION_SECRET=abc123
```

```typescript
// app/api/*/route.ts
const dbUrl = process.env.DATABASE_URL;
```

**Vercel 环境变量注意**:
- 修改环境变量后需要 **重新部署** 才能生效
- 预览部署和生产部署可以使用不同的环境变量

---

### 3. Vercel 部署成功但页面显示 404

**问题**: 部署成功，但访问页面显示 404 Not Found

**可能原因**:
1. 路由配置错误
2. 文件名大小写问题（Windows 开发，Linux 部署）
3. `app` 目录结构不正确

**排查步骤**:

```bash
# 1. 检查文件结构
app/
├── page.tsx          # 必需：根路由
├── layout.tsx        # 必需：根布局
└── api/
    └── health/
        └── route.ts

# 2. 确认文件名正确
# ✅ 正确: page.tsx, layout.tsx, route.ts
# ❌ 错误: Page.tsx, index.tsx, api.ts

# 3. 查看 Vercel 构建日志
# 在 Vercel Dashboard → Deployments → 点击部署 → 查看 Build Logs
```

---

### 4. 静态资源 404 或样式丢失

**问题**: 部署后页面显示，但样式丢失或图片加载失败

**原因**: `_next/static` 资源路径问题

**解决方案**:

1. **检查 `next.config.js` 配置**:
```javascript
/** @type {import('next').NextConfig} */
const nextConfig = {
  // 确保没有错误的 basePath 或 assetPrefix 配置
};

module.exports = nextConfig;
```

2. **检查静态资源路径**:
```typescript
// ✅ 正确：使用相对路径
<Image src="/logo.png" alt="Logo" />

// ❌ 错误：使用绝对路径
<Image src="C:/project/public/logo.png" alt="Logo" />
```

3. **清除 Vercel 缓存重新部署**:
```bash
vercel --prod --force
```

---

### 5. Vercel 函数超时

**问题**: API 请求返回 `504 Gateway Timeout`

**原因**: Vercel Serverless Functions 有执行时间限制
- 免费版：10 秒
- Pro 版：60 秒

**解决方案**:

1. **优化慢查询**:
   - 添加数据库索引
   - 减少外部 API 调用
   - 使用缓存策略

2. **对于长时间任务，使用后台任务**:
   - Vercel Cron Jobs
   - 外部队列服务（如 Inngest、Trigger.dev）

3. **配置超时时间（Pro 版）**:

在 `vercel.json` 中：
```json
{
  "functions": {
    "app/api/**/*.ts": {
      "maxDuration": 30
    }
  }
}
```

---

### 6. 钉钉登录二维码无法生成

**问题**: 前端无法获取钉钉二维码

**排查步骤**:

1. **检查环境变量**:
```bash
# 在 Vercel Dashboard 确认已配置
DINGTALK_APP_KEY=your_key
DINGTALK_APP_SECRET=your_secret
```

2. **查看 Vercel 函数日志**:
   - Dashboard → Deployments → Functions
   - 找到对应的 API Route 查看错误信息

3. **测试 API 端点**:
```bash
# 测试认证接口
curl https://your-app.vercel.app/api/auth/qrcode

# 查看响应
```

4. **确认钉钉应用配置**:
   - 回调地址是否正确
   - 应用是否已上线
   - IP 白名单是否包含 Vercel 的 IP

---

### 7. 本地正常，Vercel 部署后报错

**问题**: 本地开发一切正常，部署到 Vercel 后出现错误

**常见原因**:

1. **环境差异**:
   - 本地是 Windows，Vercel 是 Linux（大小写敏感）
   - 本地 Node.js 版本与 Vercel 不一致

2. **环境变量未配置**:
   - 忘记在 Vercel 添加必需的环境变量

3. **依赖问题**:
   - `package.json` 中缺少必要的依赖
   - 使用了仅限开发环境的包

**解决方案**:

```bash
# 1. 本地测试生产构建
pnpm build
pnpm start

# 2. 检查 package.json
# 确保所有运行时依赖在 dependencies 而非 devDependencies

# 3. 在 Vercel 设置 Node.js 版本
# vercel.json
{
  "buildCommand": "pnpm build",
  "installCommand": "pnpm install --frozen-lockfile"
}

# 或在 package.json
{
  "engines": {
    "node": ">=20.0.0"
  }
}

# 4. 查看详细构建日志
# Vercel Dashboard → Deployments → 点击部署 → Build Logs
```

---

## 生产环境检查清单

部署前确认以下事项：

- [ ] 代码已推送到 Git 仓库
- [ ] 已在 Vercel 配置必需的环境变量
- [ ] 本地生产构建测试通过（`pnpm build && pnpm start`）
- [ ] 健康检查端点正常响应（`/api/health`）
- [ ] 所有 API 端点测试通过
- [ ] 钉钉登录流程完整测试
- [ ] 已配置自定义域名（如需要）
- [ ] 已测试不同浏览器和设备的兼容性
- [ ] 已准备回滚方案（Vercel 支持一键回滚）

---

## 参考资源

- [Next.js 部署文档](https://nextjs.org/docs/deployment)
- [Vercel 官方文档](https://vercel.com/docs)
- [Vercel 环境变量指南](https://vercel.com/docs/concepts/projects/environment-variables)
- [Next.js 环境变量说明](https://nextjs.org/docs/app/building-your-application/configuring/environment-variables)

---

## 获取帮助

如遇到部署问题，欢迎：

- 查看 [GitHub Issues](https://github.com/Sorynthia/swudk-dingtalk/issues)
- 提交新 Issue 并附上：
  - 详细的错误日志
  - Vercel 构建日志截图
  - 复现步骤
- 参考上述常见问题章节

---

**最后更新**: 2025-01-20
