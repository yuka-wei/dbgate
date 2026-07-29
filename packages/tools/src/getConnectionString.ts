// Maps DbGate engine base names (the part before `@dbgate-plugin-*`) to the
// URL scheme used in a connection string. Engines not listed fall back to the
// engine base name itself.
const ENGINE_CONNECTION_PROTOCOLS = {
  postgres: 'postgresql',
  cockroach: 'postgresql',
  redshift: 'postgresql',
  mysql: 'mysql',
  mariadb: 'mysql',
  mssql: 'sqlserver',
  oracle: 'oracle',
  mongo: 'mongodb',
  'mongo-legacy': 'mongodb',
  redis: 'redis',
  sqlite: 'sqlite',
  duckdb: 'duckdb',
  clickhouse: 'clickhouse',
  cassandra: 'cassandra',
  firebird: 'firebird',
};

// Connection fields that are rendered as query-string options in the connection string.
const CONNECTION_STRING_OPTION_FIELDS = ['retryWrites'];

export function getConnectionProtocol(engine) {
  const base = (engine || '').split('@')[0];
  return ENGINE_CONNECTION_PROTOCOLS[base] || base || 'db';
}

function buildConnectionStringOptions(connection) {
  const pairs = [];
  for (const field of CONNECTION_STRING_OPTION_FIELDS) {
    const value = connection[field];
    if (value === undefined || value === null || value === '') continue;
    pairs.push(`${field}=${encodeURIComponent(value)}`);
  }
  return pairs.length > 0 ? `?${pairs.join('&')}` : '';
}

// Builds a full connection string (including username, password, database and options)
// from a decrypted connection object. Passwords are included in plaintext, so this must
// only be called with an already-decrypted connection.
export function getConnectionString(connection) {
  if (!connection) return null;

  if (connection.useDatabaseUrl && connection.databaseUrl) {
    return connection.databaseUrl;
  }

  const protocol = getConnectionProtocol(connection.engine);

  if (connection.databaseFile) {
    return `${protocol}://${connection.databaseFile}`;
  }

  const auth = connection.user
    ? `${encodeURIComponent(connection.user)}${
        connection.password != null && connection.password !== ''
          ? `:${encodeURIComponent(connection.password)}`
          : ''
      }@`
    : '';
  const host = connection.server || 'localhost';
  const port = connection.port ? `:${connection.port}` : '';
  const database = connection.defaultDatabase ? `/${encodeURIComponent(connection.defaultDatabase)}` : '';
  const options = buildConnectionStringOptions(connection);

  return `${protocol}://${auth}${host}${port}${database}${options}`;
}
