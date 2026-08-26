# 本地开发指南

## 前置条件

- Node.js `24.x`（仓库 `.nvmrc` 和 `engines` 已固定主版本）
- npm `11` 或更高版本
- Git
- 可选：Docker Compose（本任务不安装 Docker）

## 环境变量

将根目录 `.env.example` 复制为 `.env`，仅使用本地开发值。以下配置由 API 启动时校验：

- `PORT`：API 端口，示例为 `3000`；
- `CORS_ORIGIN`：允许的 Web 来源，示例为 `http://localhost:5173`；
- `DATABASE_URL`：MySQL 连接 URL；Prisma 7.10.0 的根 `prisma.config.ts` 读取该值。Phase 0 不建立数据库连接，也没有 generator、业务模型或 Migration。

`.env`、密钥、上传目录、依赖、构建产物和覆盖率输出均被 Git 忽略。

## 安装与启动

从根目录执行：

```bash
npm ci
npm run dev
```

也可以分开启动：

```bash
npm run dev:api
npm run dev:web
```

默认端口：

- Web：`5173`
- API：`3000`
- MySQL：`3306`

正常启动时，Web 开发服务器仅绑定 `127.0.0.1:5173`，并将 `/api` 代理到 API。健康检查位于 `GET /api/v1/health`。

## 可选实体手机 LAN 测试

只有需要实体手机访问开发页面时，才在两个终端中显式运行：

```bash
npm run dev:api
npm run dev:web:lan
```

警告：`dev:web:lan` 绑定 `0.0.0.0`，会把 Vite 开发服务器和 `/api` 代理暴露给本地网络。仅在可信局域网中短时使用，并在测试后立即停止。此命令不提供 HTTPS、安全边界或生产部署能力。

## 质量命令

```bash
npm run format:check
npm run lint
npm run type-check
npm test
npm run build
npm run prisma:validate
git diff --check
```

Prisma 7 使用根 `prisma.config.ts` 指向 `prisma/schema.prisma`，并将未来 Migration 路径固定为 `prisma/migrations`。Phase 0 不应创建该目录、Migration、generator、client 或数据库连接。

## 可选 MySQL 8.4

如果本机已有 Docker，请先在 `.env` 中设置本地密码，再运行：

```bash
docker compose config
docker compose up -d mysql
```

如果 `docker` 命令不可用，跳过 Compose 验证并在交付记录中标为 `NOT RUN`。不要为此任务安装 Docker、MySQL 或其他系统软件。
