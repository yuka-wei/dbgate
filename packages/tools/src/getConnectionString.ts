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

// Query-string option that turns SSL/TLS on, keyed by URL scheme. Schemes not listed
// use DEFAULT_SSL_OPTION. Redis has no option; it switches the scheme to `rediss`.
const SSL_OPTIONS = {
  mongodb: ['tls', 'true'],
  postgresql: ['sslmode', 'require'],
  mysql: ['ssl-mode', 'REQUIRED'],
};
const DEFAULT_SSL_OPTION = ['ssl', 'true'];
const SSL_OPTION_REGEX = /[?&](tls|ssl|sslmode|ssl-mode)=/i;

// Mirrors the backend: certificates are only verified when CA/cert/key files are
// given and "Reject unauthorized" is on.
function isSslInsecure(connection) {
  const hasFiles = !!(connection.sslCaFile || connection.sslCertFile || connection.sslKeyFile);
  return !(hasFiles && connection.sslRejectUnauthorized);
}

function getSslOption(protocol, connection) {
  const [name, value] = SSL_OPTIONS[protocol] || DEFAULT_SSL_OPTION;
  const option = `${name}=${value}`;
  // MongoDB verifies certificates by default, so unverified SSL has to be spelled out
  return protocol == 'mongodb' && isSslInsecure(connection) ? `${option}&tlsInsecure=true` : option;
}

function buildConnectionStringOptions(connection, protocol) {
  const pairs = [];
  for (const field of CONNECTION_STRING_OPTION_FIELDS) {
    const value = connection[field];
    if (value === undefined || value === null || value === '') continue;
    pairs.push(`${field}=${encodeURIComponent(value)}`);
  }
  if (connection.useSsl && protocol != 'rediss') pairs.push(getSslOption(protocol, connection));
  return pairs.length > 0 ? `?${pairs.join('&')}` : '';
}

// Adds the SSL option to a user-provided database URL, unless the URL already says
// something about SSL itself.
function addSslToDatabaseUrl(connection) {
  const { databaseUrl } = connection;
  const match = String(databaseUrl).match(/^([a-z0-9+.-]+):\/\/(.*)$/i);
  if (!match) return databaseUrl;
  const scheme = match[1].toLowerCase();
  const rest = match[2];
  if (scheme == 'rediss') return databaseUrl;
  if (scheme == 'redis') return `rediss://${rest}`;
  if (SSL_OPTION_REGEX.test(rest)) return databaseUrl;

  const option = getSslOption(scheme.replace(/\+srv$/, ''), connection);
  if (rest.includes('?')) {
    return /[?&]$/.test(databaseUrl) ? `${databaseUrl}${option}` : `${databaseUrl}&${option}`;
  }
  // options must be separated from the host list by a slash
  return `${databaseUrl}${rest.includes('/') ? '' : '/'}?${option}`;
}

// Reads the SSL setting from URL query options. Returns undefined when the URL does
// not say (including modes like `sslmode=prefer`, which neither require nor forbid SSL).
function parseSslOption(searchParams) {
  for (const name of ['tls', 'ssl']) {
    if (!searchParams.has(name)) continue;
    const value = searchParams.get(name).toLowerCase();
    if (value === 'true' || value === '1' || value === '') return true;
    if (value === 'false' || value === '0') return false;
  }
  for (const name of ['sslmode', 'ssl-mode']) {
    if (!searchParams.has(name)) continue;
    const value = searchParams.get(name).toLowerCase().replace(/_/g, '-');
    if (['require', 'required', 'verify-ca', 'verify-full', 'verify-identity'].includes(value)) return true;
    if (['disable', 'disabled'].includes(value)) return false;
  }
  return undefined;
}

// Builds a full connection string (including username, password, database, SSL and options)
// from a decrypted connection object. Passwords are included in plaintext, so this must
// only be called with an already-decrypted connection.
export function getConnectionString(connection) {
  if (!connection) return null;

  if (connection.useDatabaseUrl && connection.databaseUrl) {
    return connection.useSsl ? addSslToDatabaseUrl(connection) : connection.databaseUrl;
  }

  let protocol = getConnectionProtocol(connection.engine);

  if (connection.databaseFile) {
    return `${protocol}://${connection.databaseFile}`;
  }

  if (connection.useSsl && protocol == 'redis') protocol = 'rediss';

  const auth = connection.user
    ? `${encodeURIComponent(connection.user)}${
        connection.password != null && connection.password !== '' ? `:${encodeURIComponent(connection.password)}` : ''
      }@`
    : '';
  const host = connection.server || 'localhost';
  const port = connection.port ? `:${connection.port}` : '';
  const database = connection.defaultDatabase ? `/${encodeURIComponent(connection.defaultDatabase)}` : '';
  const options = buildConnectionStringOptions(connection, protocol);

  return `${protocol}://${auth}${host}${port}${database}${options}`;
}

// Parses a connection string (URL form) into connection fields. Returns the URL
// scheme (lowercased, e.g. `postgresql`), whether it is a DNS-seedlist (`+srv`) URL,
// and a partial connection object with the individual fields. Returns null when the
// string cannot be parsed as a URL. `rediss` is reported as scheme `redis` with SSL on. Engine resolution from the scheme is left to the
// caller, which knows which drivers are installed.
export function parseConnectionString(connectionString) {
  if (!connectionString) return null;
  const trimmed = String(connectionString).trim();

  let url;
  try {
    url = new URL(trimmed);
  } catch (err) {
    return null;
  }

  let scheme = (url.protocol || '').replace(/:$/, '').toLowerCase();
  const isSrv = scheme.endsWith('+srv');
  const connection = {} as any;

  if (scheme == 'rediss') {
    scheme = 'redis';
    connection.useSsl = true;
  } else {
    const useSsl = parseSslOption(url.searchParams);
    if (useSsl !== undefined) connection.useSsl = useSsl;
    if (url.searchParams.has('tlsInsecure')) {
      const value = url.searchParams.get('tlsInsecure').toLowerCase();
      connection.sslRejectUnauthorized = !(value === 'true' || value === '1' || value === '');
    }
  }

  if (url.username) connection.user = decodeURIComponent(url.username);
  if (url.password) connection.password = decodeURIComponent(url.password);
  if (url.hostname) connection.server = decodeURIComponent(url.hostname);
  if (url.port) connection.port = url.port;

  const database = decodeURIComponent((url.pathname || '').replace(/^\//, ''));
  if (database) connection.defaultDatabase = database;

  if (url.searchParams.has('retryWrites')) {
    const value = url.searchParams.get('retryWrites');
    connection.retryWrites = value === 'true' || value === '1' || value === '';
  }

  return { scheme, isSrv, connection };
}
