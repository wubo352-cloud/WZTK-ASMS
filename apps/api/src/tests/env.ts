process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL =
  'mysql://test_user:test_password@localhost:3306/wztk_asms_test';
process.env.JWT_ACCESS_SECRET =
  'test_access_secret_at_least_32_characters_long';
process.env.REFRESH_TOKEN_SECRET =
  'test_refresh_secret_at_least_32_characters_long';
process.env.ACCESS_TOKEN_TTL_SECONDS = '900';
process.env.REFRESH_TOKEN_TTL_SECONDS = '604800';
process.env.COOKIE_SECURE = 'false';
