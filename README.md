# WZTK-ASMS

WZTK After Service Management System（售后服务项目管理系统）的首个本地浏览器试用切片。

当前试用范围为：登录、项目列表/详情、日报创建/列表、问题创建/列表/受控流转和 Dashboard。所有种子数据均为虚构的本地试用数据，不得用于生产环境。

## 技术基线

- Node.js 24 LTS（仓库限定 24.x）
- npm workspaces 和一个根目录 `package-lock.json`
- React 19 + TypeScript + Vite + React Router + Axios
- NestJS + TypeScript，API 前缀 `/api/v1`
- Prisma 7.10.0 + MySQL 8.4；根 `prisma.config.ts` 读取 `DATABASE_URL`（当前无 generator、业务模型或 Migration）
- Jest/Supertest、Vitest/React Testing Library

V1 的“电脑端”指同一响应式应用通过电脑浏览器访问，也可在后续 HTTPS 部署后使用浏览器提供的 PWA 安装入口；不交付 Windows `.exe` 或独立桌面代码库。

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

6. 启动 API 和 Web：

   ```bash
   npm run dev
   ```

- Web：<http://127.0.0.1:5173>（默认仅限本机访问）
- API 健康检查：<http://localhost:3000/api/v1/health>

本地试用账号包括 `admin.local`、`supervisor.local`、`manager.local`、`engineer.local`、`executive.local`；统一初始密码为 `ChangeMeLocalOnly!2026`。这些凭据只供本地虚构数据试用，绝不能用于生产环境。完成试用后，在运行终端按 `Ctrl+C` 停止 API/Web；Docker MySQL 可用 `docker compose down` 停止（默认保留数据卷）。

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
prisma.config.ts      Prisma 7 根配置与未来 Migration 路径
  prisma/               MySQL schema、Migration 与本地试用种子
docs/                 架构、开发和交付证据
scripts/              后续可审计脚本目录
.github/workflows/    CI（无部署自动化）
```

## 本地 MySQL

`compose.yaml` 描述 MySQL 8.4 本地服务。Docker 不是本任务的安装项；若机器已有 Docker，可在配置 `.env` 后运行 `docker compose config` 和 `docker compose up -d mysql`。

## 可选局域网测试

正常的 `npm run dev` 和 `npm run dev:web` 只将 Web 绑定到 `127.0.0.1`。只有在需要使用实体手机测试时，才在确认当前局域网可信后显式运行：

```bash
npm run dev:api
npm run dev:web:lan
```

`dev:web:lan` 会将 Vite 开发服务器及其 `/api` 代理暴露给本地网络。该命令仅用于短时测试，使用完毕应立即停止；它不是生产部署方式。
