const mysql = require('mysql2/promise');
const { calculateUsageMinutes } = require('./mood');
const { getCompletedDay, getPanda, getReadingPages, hasPandaConfig, toKst } = require('./panda');

const tenMinutesMs = 10 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

async function calculateDailySummary(summaryDate) {
  const { start, end } = getCompletedDay(summaryDate);
  if (!hasPandaConfig()) {
    throw new Error('판다 API 주소와 읽기용 키를 설정하세요.');
  }

  const from = toKst(start);
  const to = toKst(new Date(end.getTime() - 1));
  const buckets = Array.from({ length: dayMs / tenMinutesMs }, () => ({ sum: 0, count: 0 }));
  let hasTemperatureRows = false;

  // 하루 온도는 유효한 10분 구간 평균들의 평균입니다.
  for await (const rows of getReadingPages('pi-node-04', from, to)) {
    for (const row of rows) {
      const index = Math.floor((Date.parse(row?.measured_at) - start.getTime()) / tenMinutesMs);
      const bucket = buckets[index];
      if (!bucket) continue;
      hasTemperatureRows = true;
      if (Number.isFinite(row.temperature)) {
        bucket.sum += row.temperature;
        bucket.count += 1;
      }
    }
  }
  const averages = buckets.filter(({ count }) => count > 0).map(({ sum, count }) => sum / count);
  const temperature = averages.length === 0
    ? null
    : Number((averages.reduce((sum, value) => sum + value, 0) / averages.length).toFixed(1));

  const usageMinutes = await calculateUsageMinutes(summaryDate, { hasTemperatureRows });
  return { summary_date: summaryDate, temperature, usage_minutes: usageMinutes };
}

async function checkTable(connection, tableName, table) {
  const [columns] = await connection.query(`SHOW COLUMNS FROM ${table}`);
  const columnByName = new Map(columns.map((column) => [column.Field, column]));
  if (columnByName.get('summary_date')?.Type?.toLowerCase() !== 'date'
      || columnByName.get('temperature')?.Null !== 'YES'
      || columnByName.get('usage_minutes')?.Null !== 'YES') {
    throw new Error('하루 요약 테이블에 summary_date(DATE)와 NULL 가능한 temperature, usage_minutes가 필요합니다.');
  }

  const [dateKeys] = await connection.execute(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0
     GROUP BY INDEX_NAME
     HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = 'summary_date'`,
    [tableName],
  );
  if (dateKeys.length === 0) {
    throw new Error('summary_date 단독 PRIMARY KEY 또는 UNIQUE 인덱스가 필요합니다.');
  }
}

async function getSourceDates(yesterday) {
  if (!hasPandaConfig()) {
    throw new Error('판다 API 주소와 읽기용 키를 설정하세요.');
  }
  const devices = ['pi-node-01', 'pi-node-02', process.env.MOTION_DEVICE_ID ?? 'pi-node-03', 'pi-node-04'];
  const { end } = getCompletedDay(yesterday);
  const to = toKst(new Date(end.getTime() - 1));

  // 판다 원본 API는 오래된 순으로 응답하므로 장치별로 첫 행만 조회합니다.
  const firstTimes = await Promise.all(devices.map(async (deviceId) => {
    const response = await getPanda('/api/v1/readings', { device_id: deviceId, to, limit: '1' });
    if (!Array.isArray(response?.readings)) {
      throw new Error('판다의 원본 센서 응답 형식을 확인하세요.');
    }
    if (response.readings.length === 0) return Infinity;

    const measuredAt = Date.parse(response.readings[0]?.measured_at);
    if (!Number.isFinite(measuredAt)) {
      throw new Error('판다의 첫 측정 시각을 확인할 수 없습니다.');
    }
    return measuredAt;
  }));
  const oldest = Math.min(...firstTimes);
  if (!Number.isFinite(oldest)) return [];

  const firstDate = toKst(new Date(oldest)).slice(0, 10);
  const firstMidnight = Date.parse(`${firstDate}T00:00:00+09:00`);
  const dates = [];
  for (let time = firstMidnight; time < end.getTime(); time += dayMs) {
    dates.push(toKst(new Date(time)).slice(0, 10));
  }
  return dates;
}

async function main(args) {
  const [option, date] = args;
  const preview = option === '--preview';
  const backfill = option === '--backfill';
  const backfillAll = option === '--backfill-all';
  if ((preview && args.length !== 2)
      || (!preview && args.length > 1)
      || (option?.startsWith('--') && !preview && !backfill && !backfillAll)) {
    throw new Error('사용법: node --env-file=.env daily-summary.js [YYYY-MM-DD | --preview YYYY-MM-DD | --backfill | --backfill-all]');
  }

  const yesterday = toKst(new Date(Date.now() - dayMs)).slice(0, 10);
  if (preview) {
    console.log(JSON.stringify(await calculateDailySummary(date)));
    return;
  }
  if (!backfill && !backfillAll) {
    getCompletedDay(option ?? yesterday);
  }

  const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_SUMMARY_TABLE } = process.env;
  const port = Number(process.env.DB_PORT ?? 3306);
  if (!DB_USER?.trim() || !DB_NAME?.trim() || !DB_SUMMARY_TABLE?.trim()
      || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('.env의 DB_USER, DB_NAME, DB_SUMMARY_TABLE, DB_PORT 설정을 확인하세요.');
  }
  const connection = await mysql.createConnection({
    host: DB_HOST || '127.0.0.1',
    port,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
  });

  // 테이블 이름은 식별자로 이스케이프하고, 센서값은 SQL의 ? 자리에 전달합니다.
  const table = mysql.escapeId(DB_SUMMARY_TABLE, true);
  try {
    await checkTable(connection, DB_SUMMARY_TABLE, table);
    let dates = [option ?? yesterday];
    if (backfillAll) {
      dates = await getSourceDates(yesterday);
    } else if (backfill) {
      const [rows] = await connection.execute(
        `SELECT CAST(summary_date AS CHAR) AS summary_date FROM ${table}
         WHERE usage_minutes IS NULL AND summary_date <= ? ORDER BY summary_date`,
        [yesterday],
      );
      dates = rows.map((row) => row.summary_date);
    }

    if (dates.length === 0) {
      console.log('보충할 날짜가 없습니다.');
    }
    for (const summaryDate of dates) {
      const summary = await calculateDailySummary(summaryDate);
      const { temperature, usage_minutes: usageMinutes } = summary;
      // API 조회와 계산이 모두 끝난 뒤 날짜당 한 번의 SQL로 저장합니다.
      await connection.execute(
        `INSERT INTO ${table} (summary_date, temperature, usage_minutes) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE temperature = ?, usage_minutes = ?`,
        [summaryDate, temperature, usageMinutes, temperature, usageMinutes],
      );
      console.log(JSON.stringify(summary));
    }
  } finally {
    await connection.end();
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
