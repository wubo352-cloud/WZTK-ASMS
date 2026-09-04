import 'dotenv/config';

import { defineConfig } from 'prisma/config';

const prismaCliDatabaseUrl =
  process.env.DATABASE_URL ??
  'mysql://wztk_user:change_me@localhost:3306/wztk_asms';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: prismaCliDatabaseUrl,
  },
});
