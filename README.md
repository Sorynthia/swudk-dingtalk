# 钉钉扫码打卡

面向西南大学校园场景的钉钉扫码打卡工具。基于 Next.js App Router 实现前后端一体化，所有认证和打卡逻辑在服务端处理，浏览器只接收二维码、登录状态和脱敏后的学生信息。

> 本项目不是学校官方系统。打卡结果应以目标校园系统的实际记录为准。

## 核心功能

- 按需生成钉钉登录二维码并轮询授权状态
- 查询学号、住宿地址、打卡半径和当前打卡状态
- 反推签到坐标：从登记坐标（没有就用内置默认起点）开始调 verify，直到判定落在签到范围内
- 反推成功后才允许提交临时打卡；坐标缓存在浏览器 localStorage，换账号或换地址自动失效

## 打卡流程

1. 钉钉扫码登录，拿到校内 token
2. 取学号、住宿地址、签到半径（宿舍接口空 body 即可）
3. 点「反推签到坐标」，服务端反复调 verify 修正坐标，直到 `isArea` 为真
4. 反推到坐标后才解锁「执行临时签到」按钮；提交时用的是反推并通过验证的坐标
5. 反推结果按账号 + 地址缓存在 localStorage（6 小时），刷新页面不用重跑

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
│   └── api/               # 服务端 API Routes
│       ├── auth/          # 认证接口
│       ├── check-in/      # 打卡接口
│       └── profile/       # 用户信息接口
├── components/
│   └── ui/               # shadcn/ui 组件
├── lib/
│   ├── location.ts       # verify 接口封装与经纬度反推
│   ├── check-in-cache.ts # 反推坐标的 localStorage 缓存
│   └── swu.ts            # 校内接口封装
└── public/               # 静态资源
```

## 部署

Vercel 部署需要共享登录会话。在项目中配置 `UPSTASH_REDIS_REST_URL` 和 `UPSTASH_REDIS_REST_TOKEN`（读写 Token），保存后重新部署。

### 快速部署到 Vercel

**方法 1：通过 GitHub（推荐）**

1. Fork 本仓库
2. 在 [Vercel](https://vercel.com/new) 导入项目
3. 配置上述会话变量，点击 Deploy

**方法 2：通过 CLI**

```bash
pnpm add -g vercel
vercel --prod
```

### 详细部署文档

完整的部署指南（包括环境变量配置、健康检查和常见问题排查）请参考：

📖 **[DEPLOYMENT.md](./DEPLOYMENT.md)**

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
