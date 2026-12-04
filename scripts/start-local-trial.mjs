import { statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const webRoot = join(root, 'apps', 'web', 'dist');
const apiEntry = join(root, 'apps', 'api', 'dist', 'main.js');
const trialOrigin = 'http://127.0.0.1:5173';

function hasFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function hasLocalTrialDatabase(value) {
  try {
    const db = new URL(value);
    return (
      db.protocol === 'mysql:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(db.hostname) &&
      db.pathname === '/wztk_asms'
    );
  } catch {
    return false;
  }
}

try {
  const envPath = join(root, '.env');
  if (!hasFile(envPath)) {
    throw new Error('缺少 .env。请先按本地开发指南配置试用数据库和密钥。');
  }
  process.loadEnvFile(envPath);

  if (!hasLocalTrialDatabase(process.env.DATABASE_URL)) {
    throw new Error('试用启动器要求使用本机 MySQL 的 wztk_asms 数据库。');
  }
  if (
    process.env.NODE_ENV?.toLowerCase() === 'production' ||
    process.env.COOKIE_SECURE?.toLowerCase() === 'true'
  ) {
    throw new Error('本机 HTTP 试用启动器需要本地开发配置。');
  }
  if (!hasFile(apiEntry) || !hasFile(join(webRoot, 'index.html'))) {
    throw new Error('缺少构建产物。请先在项目目录执行 npm run build。');
  }

  process.chdir(join(root, 'apps', 'api'));
  process.env.PORT = new URL(trialOrigin).port;
  process.env.CORS_ORIGIN = trialOrigin;
  process.env.WZTK_LOCAL_TRIAL_WEB_ROOT = webRoot;
  console.log(`正在启动本机试用，API 启动完成后访问 ${trialOrigin}/`);
  await import(pathToFileURL(apiEntry).href);
} catch (error) {
  console.error(error instanceof Error ? error.message : '启动配置检查失败。');
  process.exitCode = 1;
}
