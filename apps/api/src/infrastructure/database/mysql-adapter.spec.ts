import { createMySqlAdapter } from './mysql-adapter';

describe('MySQL Prisma adapter configuration', () => {
  it('creates a MySQL driver adapter from a local URL without connecting', () => {
    const adapter = createMySqlAdapter(
      'mysql://trial_user:local_password@127.0.0.1:3306/trial_db',
    );

    expect(adapter.provider).toBe('mysql');
  });

  it('accepts localhost as the trial database host', () => {
    expect(
      createMySqlAdapter('mysql://trial_user:local_password@localhost/trial_db')
        .provider,
    ).toBe('mysql');
  });

  it.each([
    'postgresql://trial_user:local_password@127.0.0.1:5432/trial_db',
    'mysql://trial_user@127.0.0.1:3306/trial_db',
    'mysql://trial_user:local_password@127.0.0.1:3306/',
    'mysql://trial_user:local_password@127.0.0.1:3306/trial_db?unsupported=1',
  ])('rejects unsupported or incomplete database URLs', (url) => {
    expect(() => createMySqlAdapter(url)).toThrow(
      'DATABASE_URL must be a MySQL connection URL',
    );
  });
});
