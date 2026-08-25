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
- `DATABASE_URL`：MySQL 连接 URL；Phase 0 不连接业务模型，但 Prisma 配置需要该值。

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

Web 开发服务器会将 `/api` 代理到 API。健康检查位于 `GET /api/v1/health`。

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

## 可选 MySQL 8.4

如果本机已有 Docker，请先在 `.env` 中设置本地密码，再运行：

```bash
docker compose config
docker compose up -d mysql
```

如果 `docker` 命令不可用，跳过 Compose 验证并在交付记录中标为 `NOT RUN`。不要为此任务安装 Docker、MySQL 或其他系统软件。
