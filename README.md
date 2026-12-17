# 钉钉扫码打卡

面向西南大学校园场景的钉钉扫码打卡工具。基于 Next.js App Router 实现前后端一体化，所有认证和打卡逻辑在服务端处理，浏览器接收二维码、登录状态以及页面所需的学生和住宿信息。

> 本项目不是学校官方系统。打卡结果应以目标校园系统的实际记录为准。

## 核心功能

- 按需生成钉钉登录二维码并轮询授权状态
- 查询学号、住宿地址、打卡半径和当前打卡状态
- 反推签到坐标：从登记坐标（没有就用内置默认起点）开始调 verify，直到判定落在签到范围内
- 反推成功后才允许提交临时打卡；坐标保存在加密会话中，6 小时后失效

## 打卡流程

1. 钉钉扫码登录，拿到校内 token
2. 取学号、住宿地址、签到半径（宿舍接口空 body 即可）
3. 点「反推签到坐标」，服务端反复调 verify 修正坐标，直到 `isArea` 为真
4. 反推到坐标后才解锁「执行临时签到」按钮；提交时用的是反推并通过验证的坐标
5. 反推结果随加密会话保存 6 小时，刷新页面不用重跑；刷新住宿信息后若账号、地址或半径变化，旧坐标会清除

## 技术栈

- **框架**: Next.js 16 (App Router + API Routes)
- **UI**: shadcn/ui + Tailwind CSS
- **状态管理**: React Hooks
- **构建工具**: Turbopack
- **包管理**: pnpm

## 快速开始

### 1. 安装依赖

```bash
pnpm install
```

### 2. 启动开发服务器

```bash
pnpm dev
```

访问 http://localhost:3000

### 3. 生产构建

```bash
pnpm build
pnpm start
```

## 项目结构

```
.
├── app/
│   ├── layout.tsx         # 根布局
│   ├── page.tsx           # 前端页面
│   ├── icon.svg           # 站点图标
│   └── api/               # 服务端 API Routes
│       ├── auth/          # 认证接口
│       ├── check-in/      # 打卡接口
│       └── profile/       # 用户信息接口
├── components/
│   ├── ui/               # shadcn/ui 组件
│   ├── app-shell.tsx      # 客户端会话状态与页面切换
│   ├── dashboard.tsx      # 已登录工作台
│   ├── login-screen.tsx   # 登录界面
│   ├── maintenance-screen.tsx # 服务关闭界面
│   └── site-header.tsx    # 公共顶栏
├── lib/
│   ├── app-shell-utils.ts      # 前端数据校验与展示格式化
│   ├── authenticated-route.ts # 统一处理已登录 API
│   ├── session-store.ts       # 加密会话 Cookie
│   ├── dingtalk.ts            # 钉钉登录接口
│   ├── swu.ts                 # 校内业务接口
│   ├── swu-http.ts            # 校内 HTTP 请求封装
│   └── location.ts            # verify 接口与坐标反推
└── DEPLOYMENT.md              # Vercel 与自托管说明
```

项目不依赖数据库。会话以加密 Cookie 保存，登录 token 和钉钉登录 Cookie 通过 HttpOnly Cookie 传递，不会序列化到页面；二维码图片会单独返回给浏览器。进程内限流和并发合并只在当前实例有效，相关部署边界见[部署指南](./DEPLOYMENT.md)。

## 单机部署

在项目根目录使用 Node.js 24 和项目指定的 pnpm。将 `.env.example` 复制为 `.env`，生成至少 32 个字符的随机 `SESSION_SECRET`，再按需要设置 `PORT`。生产部署无需其他服务或数据库。安装依赖并构建后，运行 `npm start` 或 `pnpm start`。

每个站点使用一个常驻进程。重启后用户需重新扫码。Vercel 单项目部署、密钥设置和自托管说明见[部署指南](./DEPLOYMENT.md)。

## 注意事项

- ⚠️ 本项目仅用于技术研究和学习
- ⚠️ 请遵守学校相关规定，不要用于违规用途
- ⚠️ 打卡结果应以官方系统为准
- ⚠️ 生产环境需要配置 HTTPS 和安全策略

## 相关项目

- **[swu-checkin](https://github.com/Sorynthia/swu-checkin)** - 钉钉查寝自动打卡脚本
- **[swu-login](https://github.com/Sorynthia/swu-login)** - 西南大学统一身份认证独立登录模块

## 贡献指南

欢迎提交 Issue 和 Pull Request！请查看 [CONTRIBUTING.md](CONTRIBUTING.md) 了解详细信息。

## 引用与归属

如果你在项目中使用或参考了本代码，建议按以下方式标注：

```
基于 Sorynthia/swudk-dingtalk 开发
GitHub: https://github.com/Sorynthia/swudk-dingtalk
```

本项目采用 MIT 许可证，欢迎使用和修改，但请保留原作者信息。

## 许可证

MIT License
