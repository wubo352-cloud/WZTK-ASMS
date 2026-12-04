# WZTK-ASMS

WZTK After Service Management System（售后服务项目管理系统）的首个本地浏览器试用切片。

当前试用覆盖登录、客户与项目开通、项目阶段和成员维护、日报提交、问题关闭和 Dashboard。种子账号和数据用于本机虚构场景。

## 技术基线

- Node.js 24 LTS（仓库限定 24.x）
- npm workspaces 和一个根目录 `package-lock.json`
- React 19 + TypeScript + Vite + React Router + Axios
- NestJS + TypeScript，API 前缀 `/api/v1`
- Prisma 7 + MySQL 8.4，使用已提交的业务模型和迁移
- Jest/Supertest、Vitest/React Testing Library

手机和电脑通过浏览器访问同一套响应式应用。

## 本地试用快速开始

1. 安装 Node.js 24，并确认 `node --version` 为 `v24.x`。
2. 复制 `.env.example` 为 `.env`，替换本地数据库密码和两个至少 32 字符的随机 JWT 密钥；不要提交 `.env`。
3. 安装依赖：

   ```bash
   npm ci
   ```

4. 启动 MySQL。Docker 已安装时：

   ```bash
   docker compose up -d mysql
   ```

   若没有 Docker，可使用已安装的 MySQL 8 服务，并让 `.env` 中的 `DATABASE_URL` 指向该本地数据库。项目不会自动安装系统软件。

5. 初始化数据库并写入可重复执行的虚构试用数据：

   ```bash
   npm run local:prepare
   ```

6. 构建并启动本机试用：

   ```powershell
   npm run build
   node scripts/start-local-trial.mjs
   ```

- Web：<http://127.0.0.1:5173/>
- API 健康检查：<http://127.0.0.1:5173/api/v1/health>

本机试用的网页与 API 使用同一地址，并由一个进程提供。已经初始化数据库和完成构建时，可直接执行第 6 步的 `node` 命令。应用更新后重新构建即可。完成试用后，在终端按 `Ctrl+C` 停止应用。MySQL 可以继续运行。

本地试用账号包括 `admin.local`、`supervisor.local`、`manager.local`、`engineer.local`、`executive.local`，统一初始密码为 `ChangeMeLocalOnly!2026`。这些凭据仅用于本机虚构数据试用。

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
prisma.config.ts      Prisma 7 根配置与 Migration 路径
prisma/               MySQL schema、Migration 与本地试用种子
docs/                 架构、开发和交付证据
scripts/              本机试用启动、响应式证据采集
.github/workflows/    CI（无部署自动化）
```

## 本地 MySQL

`compose.yaml` 描述 MySQL 8.4 本地服务。Docker 不是本任务的安装项；若机器已有 Docker，可在配置 `.env` 后运行 `docker compose config` 和 `docker compose up -d mysql`。

## 可选局域网测试

开发热更新使用 `npm run dev`，Web 和 API 默认仅监听 `127.0.0.1`。需要使用实体手机短时测试时，可在可信局域网用两个终端运行以下命令。

```bash
npm run dev:api
npm run dev:web:lan
```

`dev:web:lan` 会在局域网开放 Vite 开发服务器及其 `/api` 代理。局域网演示使用虚构数据，完成后关闭两个终端中的开发进程。手机上的完整提交流程需 HTTPS 安全上下文。多人试用环境的准备见 [本地开发指南](docs/development/local-development.md#多人内部试用环境准备)。
