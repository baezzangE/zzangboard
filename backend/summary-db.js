const { existsSync } = require('node:fs');
const mysql = require('mysql2/promise');

const localHosts = ['127.0.0.1', 'localhost', '::1'];
const defaultSocket = '/run/mysqld/mysqld.sock';

function getSummaryDatabase() {
  const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_SUMMARY_TABLE } = process.env;
  const port = Number(process.env.DB_PORT ?? 3306);
  if (!DB_USER?.trim() || !DB_NAME?.trim() || !DB_SUMMARY_TABLE?.trim()
      || !Number.isInteger(port) || port < 1 || port > 65535) {
    const error = new Error('.env의 DB_USER, DB_NAME, DB_SUMMARY_TABLE, DB_PORT 설정을 확인하세요.');
    error.code = 'DB_CONFIG_MISSING';
    throw error;
  }

  const host = DB_HOST || '127.0.0.1';
  // MySQL이 재시작되면 인증 캐시가 비어 암호화되지 않은 TCP 접속이 거부됩니다.
  // 같은 서버의 MySQL에는 네트워크를 거치지 않는 로컬 소켓으로 접속합니다.
  const socketPath = process.env.DB_SOCKET
    || (localHosts.includes(host) && port === 3306 && existsSync(defaultSocket) ? defaultSocket : undefined);

  return {
    options: {
      ...(socketPath ? { socketPath } : { host, port }),
      user: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
    },
    tableName: DB_SUMMARY_TABLE,
    table: mysql.escapeId(DB_SUMMARY_TABLE, true),
  };
}

module.exports = { getSummaryDatabase };
