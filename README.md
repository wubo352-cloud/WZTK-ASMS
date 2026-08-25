# WZTK-ASMS

WZTK After Service Management System（售后服务项目管理系统）的 Phase 0 工程骨架。

本仓库当前只提供可运行、可测试的响应式 Web、API 健康检查、共享契约、Prisma/MySQL 配置和 CI。它不包含登录、用户、项目、日报、问题、Dashboard、附件或其他业务功能。

## 技术基线

- Node.js 24 LTS（仓库限定 24.x）
- npm workspaces 和一个根目录 `package-lock.json`
- React 19 + TypeScript + Vite + React Router + Axios
- NestJS + TypeScript，API 前缀 `/api/v1`
- Prisma + MySQL 8.4（当前无业务模型、无 Migration）
- Jest/Supertest、Vitest/React Testing Library

V1 的“电脑端”指同一响应式应用通过电脑浏览器访问，也可在后续 HTTPS 部署后使用浏览器提供的 PWA 安装入口；不交付 Windows `.exe` 或独立桌面代码库。

## 快速开始

1. 安装 Node.js 24，并确认 `node --version` 为 `v24.x`。
2. 复制 `.env.example` 为 `.env`，仅填写本地开发值，不要提交 `.env`。
3. 安装依赖：

   ```bash
   npm ci
   ```

4. 分别启动 API 和 Web，或使用根目录并行命令：

   ```bash
   npm run dev
   ```

- Web：<http://localhost:5173>
- API 健康检查：<http://localhost:3000/api/v1/health>

详细环境说明见 [本地开发指南](docs/development/local-development.md)。

## 常用命令

```bash
npm run format:check
npm run lint
npm run type-check
npm test
npm run build
npm run prisma:validate
```

## 目录

```text
apps/api/             NestJS API
apps/web/             单一响应式 React Web
packages/contracts/   前后端共享的稳定契约
packages/config/      复用的 TypeScript 配置
prisma/               MySQL Prisma 配置
docs/                 架构、开发和交付证据
scripts/              后续可审计脚本目录
.github/workflows/    CI（无部署自动化）
```

## 本地 MySQL

`compose.yaml` 描述 MySQL 8.4 本地服务。Docker 不是本任务的安装项；若机器已有 Docker，可在配置 `.env` 后运行 `docker compose config` 和 `docker compose up -d mysql`。
