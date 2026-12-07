import { getConnectionString, parseConnectionString } from './getConnectionString';

const base = { server: 'db.example.com', port: '1234', user: 'u', password: 'p', defaultDatabase: 'app' };

describe('getConnectionString SSL', () => {
  test('omits SSL when not enabled', () => {
    expect(getConnectionString({ ...base, engine: 'postgres@dbgate-plugin-postgres' })).toBe(
      'postgresql://u:p@db.example.com:1234/app'
    );
  });

  test.each([
    ['postgres@dbgate-plugin-postgres', 'postgresql://u:p@db.example.com:1234/app?sslmode=require'],
    ['mysql@dbgate-plugin-mysql', 'mysql://u:p@db.example.com:1234/app?ssl-mode=REQUIRED'],
    ['mongo@dbgate-plugin-mongo', 'mongodb://u:p@db.example.com:1234/app?tls=true&tlsInsecure=true'],
    ['redis@dbgate-plugin-redis', 'rediss://u:p@db.example.com:1234/app'],
    ['clickhouse@dbgate-plugin-clickhouse', 'clickhouse://u:p@db.example.com:1234/app?ssl=true'],
  ])('includes SSL for %s', (engine, expected) => {
    expect(getConnectionString({ ...base, engine, useSsl: true })).toBe(expected);
  });

  test('combines SSL with other options', () => {
    expect(
      getConnectionString({ ...base, engine: 'mongo@dbgate-plugin-mongo', retryWrites: false, useSsl: true })
    ).toBe('mongodb://u:p@db.example.com:1234/app?retryWrites=false&tls=true&tlsInsecure=true');
  });

  test.each([
    ['mongodb://h1,h2', 'mongodb://h1,h2/?tls=true&tlsInsecure=true'],
    ['mongodb+srv://u:p@h/app', 'mongodb+srv://u:p@h/app?tls=true&tlsInsecure=true'],
    ['mongodb://h/app?retryWrites=false', 'mongodb://h/app?retryWrites=false&tls=true&tlsInsecure=true'],
    ['mongodb://h/app?tls=false', 'mongodb://h/app?tls=false'],
    ['postgresql://h/app?sslmode=verify-full', 'postgresql://h/app?sslmode=verify-full'],
    ['redis://h:6379/0', 'rediss://h:6379/0'],
  ])('adds SSL to database URL %s', (databaseUrl, expected) => {
    expect(getConnectionString({ useDatabaseUrl: true, databaseUrl, useSsl: true })).toBe(expected);
  });

  test('omits tlsInsecure when MongoDB certificates are verified', () => {
    expect(
      getConnectionString({
        ...base,
        engine: 'mongo@dbgate-plugin-mongo',
        useSsl: true,
        sslCaFile: '/ca.pem',
        sslRejectUnauthorized: true,
      })
    ).toBe('mongodb://u:p@db.example.com:1234/app?tls=true');
  });

  test('keeps tlsInsecure when files are given but verification is off', () => {
    expect(
      getConnectionString({ ...base, engine: 'mongo@dbgate-plugin-mongo', useSsl: true, sslCaFile: '/ca.pem' })
    ).toBe('mongodb://u:p@db.example.com:1234/app?tls=true&tlsInsecure=true');
  });

  test('leaves database URL untouched without SSL', () => {
    expect(getConnectionString({ useDatabaseUrl: true, databaseUrl: 'mongodb://h1,h2' })).toBe('mongodb://h1,h2');
  });
});

describe('parseConnectionString SSL', () => {
  test.each([
    ['mongodb://h/app?tls=true', true],
    ['mongodb://h/app?ssl=false', false],
    ['postgresql://h/app?sslmode=require', true],
    ['postgresql://h/app?sslmode=disable', false],
    ['postgresql://h/app?sslmode=prefer', undefined],
    ['mysql://h/app?ssl-mode=VERIFY_IDENTITY', true],
    ['postgresql://h/app', undefined],
  ])('%s', (connectionString, expected) => {
    expect(parseConnectionString(connectionString).connection.useSsl).toBe(expected);
  });

  test('reads tlsInsecure', () => {
    expect(parseConnectionString('mongodb://h/app?retryWrites=false&tls=true&tlsInsecure=true').connection).toEqual({
      server: 'h',
      defaultDatabase: 'app',
      retryWrites: false,
      useSsl: true,
      sslRejectUnauthorized: false,
    });
    expect(parseConnectionString('mongodb://h/app?tls=true&tlsInsecure=false').connection.sslRejectUnauthorized).toBe(
      true
    );
    expect(parseConnectionString('mongodb://h/app?tls=true').connection.sslRejectUnauthorized).toBeUndefined();
  });

  test('rediss maps to redis with SSL', () => {
    const parsed = parseConnectionString('rediss://h:6380');
    expect(parsed.scheme).toBe('redis');
    expect(parsed.connection.useSsl).toBe(true);
  });

  test('round-trips a copied string', () => {
    const copied = getConnectionString({ ...base, engine: 'postgres@dbgate-plugin-postgres', useSsl: true });
    expect(parseConnectionString(copied).connection).toEqual({ ...base, useSsl: true });
  });
});
