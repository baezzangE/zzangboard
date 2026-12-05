const mysql = require('mysql2/promise');

function getSummaryDatabase() {
  const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_SUMMARY_TABLE } = process.env;
  const port = Number(process.env.DB_PORT ?? 3306);
  if (!DB_USER?.trim() || !DB_NAME?.trim() || !DB_SUMMARY_TABLE?.trim()
      || !Number.isInteger(port) || port < 1 || port > 65535) {
    const error = new Error('.env의 DB_USER, DB_NAME, DB_SUMMARY_TABLE, DB_PORT 설정을 확인하세요.');
    error.code = 'DB_CONFIG_MISSING';
    throw error;
  }

  return {
    options: {
      host: DB_HOST || '127.0.0.1',
      port,
      user: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
    },
    tableName: DB_SUMMARY_TABLE,
    table: mysql.escapeId(DB_SUMMARY_TABLE, true),
  };
}

module.exports = { getSummaryDatabase };
