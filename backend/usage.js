const mysql = require('mysql2/promise');
const { toKst } = require('./panda');
const { getSummaryDatabase } = require('./summary-db');

const dayMs = 24 * 60 * 60 * 1000;
let database;

// 한국 시간으로 오늘 날짜를 정한 뒤, 날짜 간 계산은 UTC 자정으로 통일합니다.
function parseDay(date) {
  if (typeof date !== 'string') return NaN;
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) && dayKey(time) === date ? time : NaN;
}

function dayKey(time) {
  return new Date(time).toISOString().slice(0, 10);
}

function monthEnd(start) {
  const date = new Date(start);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.getTime() - dayMs;
}

function getRange(period, start, end, now) {
  const today = toKst(now).slice(0, 10);
  const todayMs = parseDay(today);
  const provided = start !== undefined || end !== undefined;
  let from = parseDay(start);
  let to = parseDay(end);

  if (!provided && period === 'week') {
    const weekday = new Date(todayMs).getUTCDay();
    to = todayMs - (weekday + 1) * dayMs;
    from = to - 6 * dayMs;
  }
  if (!provided && period === 'month') {
    to = parseDay(`${today.slice(0, 7)}-01`) - dayMs;
    from = parseDay(`${dayKey(to).slice(0, 7)}-01`);
  }
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || to >= todayMs) {
    return null;
  }
  const matchesPeriod = period === 'week'
    ? new Date(from).getUTCDay() === 0 && to - from === 6 * dayMs
    : new Date(from).getUTCDate() === 1 && to === monthEnd(from);
  return matchesPeriod ? { from, to } : null;
}

function toHours(minutes) {
  return minutes === null ? null : Number((minutes / 60).toFixed(2));
}

async function getUsage(req, res) {
  res.set('Cache-Control', 'no-store');
  const period = req.query.period ?? 'week';
  if (period !== 'week' && period !== 'month') {
    return res.status(400).json({ error: 'INVALID_PERIOD' });
  }
  const range = getRange(period, req.query.start, req.query.end, new Date());
  if (!range) {
    return res.status(400).json({ error: 'INVALID_RANGE' });
  }
  const { from, to } = range;
  const start = dayKey(from);
  const end = dayKey(to);

  try {
    if (!database) {
      const { options, table } = getSummaryDatabase();
      const pool = mysql.createPool({
        ...options, connectionLimit: 4, waitForConnections: false, connectTimeout: 2000,
      });
      database = { pool, table };
    }
    const [rows] = await database.pool.execute({
      sql: `SELECT CAST(summary_date AS CHAR) AS summary_date, temperature, usage_minutes
            FROM ${database.table} WHERE summary_date BETWEEN ? AND ?`,
      timeout: 2500,
    }, [start, end]);
    const byDate = new Map(rows.map((row) => [row.summary_date, row]));

    const days = [];
    let usageTotal = null;
    let temperatureTotal = 0;
    let temperatureCount = 0;
    for (let time = from; time <= to; time += dayMs) {
      const date = dayKey(time);
      const row = byDate.get(date);
      const usageMinutes = row?.usage_minutes == null ? null : Number(row.usage_minutes);
      const temperature = row?.temperature == null ? null : Number(row.temperature);
      // 행이 없거나 값이 NULL이면 그대로 반환하고, 실제 0분은 합계에 포함합니다.
      if (usageMinutes !== null) usageTotal = (usageTotal ?? 0) + usageMinutes;
      if (temperature !== null) {
        temperatureTotal += temperature;
        temperatureCount += 1;
      }
      days.push({ date, temperature, usageMinutes, usageHours: toHours(usageMinutes) });
    }
    const averageTemperature = temperatureCount === 0
      ? null
      : Number((temperatureTotal / temperatureCount).toFixed(1));

    return res.json({
      period, start, end,
      rangeLabel: `${start} ~ ${end}`,
      averageTemperature,
      totalUsageMinutes: usageTotal,
      totalUsageHours: toHours(usageTotal),
      days,
    });
  } catch (error) {
    return res.status(503).json({
      error: error.code === 'DB_CONFIG_MISSING' ? 'DB_CONFIG_MISSING' : 'DB_UNAVAILABLE',
    });
  }
}

module.exports = { getUsage };
