import { PrismaMariaDb } from '@prisma/adapter-mariadb';

export function createMySqlAdapter(connectionUrl: string): PrismaMariaDb {
  const url = new URL(connectionUrl);

  if (
    url.protocol !== 'mysql:' ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    !url.pathname ||
    url.pathname === '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('DATABASE_URL must be a MySQL connection URL');
  }

  const port = url.port ? Number(url.port) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL has an invalid port');
  }

  return new PrismaMariaDb({
    host: url.hostname === 'localhost' ? '127.0.0.1' : url.hostname,
    port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 5,
    acquireTimeout: 5000,
    connectTimeout: 5000,
  });
}
