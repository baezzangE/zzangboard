const { toDecibel } = require('./noise');
const { getReadingPages, hasPandaConfig, toKst } = require('./panda');

const intervalMinutes = 10;
const intervalMs = intervalMinutes * 60 * 1000;
const devices = [
  { id: 'pi-node-04', fields: ['temperature', 'humidity'] },
  { id: 'pi-node-02', fields: ['illuminance'] },
  { id: 'pi-node-01', fields: ['noise'] },
];
const fields = devices.flatMap((device) => device.fields);

let lastSuccess = { updated_at: null, data: null };
let cacheDay;
const graphCache = new Map();

async function readBuckets(startMs, endMs) {
  const to = toKst(new Date(endMs));
  const from = toKst(new Date(startMs));
  const bucketCount = Math.floor((endMs - startMs) / intervalMs) + 1;

  // 센서별로 합계와 유효한 값의 개수를 따로 보관합니다.
  const buckets = Array.from({ length: bucketCount }, () =>
    Object.fromEntries(fields.map((field) => [field, { sum: 0, count: 0 }]))
  );

  await Promise.all(devices.map(async (device) => {
    for await (const rows of getReadingPages(device.id, from, to)) {
      for (const row of rows) {
        const measuredMs = Date.parse(row?.measured_at);
        if (!Number.isFinite(measuredMs) || measuredMs < startMs || measuredMs > endMs) {
          continue;
        }

        // 예를 들어 00:09:59는 첫 칸, 00:10:00은 다음 칸에 넣습니다.
        const bucket = buckets[Math.floor((measuredMs - startMs) / intervalMs)];
        for (const field of device.fields) {
          const value = field === 'noise' ? toDecibel(row.noise, row.noise_unit) : row[field];
          if (Number.isFinite(value)) {
            bucket[field].sum += value;
            bucket[field].count += 1;
          }
        }
      }
    }
  }));

  return buckets.map((bucket, index) => ({
    at: toKst(new Date(startMs + index * intervalMs)),
    ...Object.fromEntries(fields.map((field) => {
      const { sum, count } = bucket[field];
      return [field, count === 0 ? null : sum / count];
    })),
  }));
}

function readDay(date, startMs, now) {
  const today = toKst(now).slice(0, 10);
  if (cacheDay !== today) {
    graphCache.clear();
    cacheDay = today;
  }

  const dayEndMs = startMs + 24 * 60 * 60 * 1000;
  const endMs = Math.min(now.getTime(), dayEndMs - 1);
  if (startMs > endMs) return Promise.resolve([]);

  if (!graphCache.has(date)) {
    graphCache.set(date, { completed: [], pending: Promise.resolve() });
  }
  const entry = graphCache.get(date);
  const request = entry.pending.then(async () => {
    const completedCount = Math.floor((Math.min(now.getTime(), dayEndMs) - startMs) / intervalMs);
    const totalCount = Math.floor((endMs - startMs) / intervalMs) + 1;
    const knownCount = entry.completed.length;
    if (knownCount >= totalCount) return entry.completed.slice(0, totalCount);

    // 끝난 구간만 저장하고, 진행 중인 구간은 다음 요청에서 다시 읽습니다.
    const tail = await readBuckets(startMs + knownCount * intervalMs, endMs);
    const points = entry.completed.concat(tail);
    entry.completed = points.slice(0, completedCount);
    return points;
  });
  // 같은 날짜를 동시에 조회해도 완료 구간의 결과를 한 번만 저장합니다.
  entry.pending = request.catch(() => {});
  return request;
}

async function calculateTodayGraph(now) {
  const to = toKst(now);
  const date = to.slice(0, 10);
  const from = `${date}T00:00:00.000+09:00`;
  const buckets = await readDay(date, Date.parse(from), now);
  const points = buckets.map(({ at, ...bucket }) => ({
    start_at: at,
    ...Object.fromEntries(fields.map((field) => [
      field, JSON.rawJSON((bucket[field] ?? 0).toFixed(1)),
    ])),
  }));
  return { from, to, interval_minutes: intervalMinutes, points };
}

async function getHistory(req, res) {
  res.set('Cache-Control', 'no-store');
  const date = req.query.date;
  const start = new Date(`${date}T00:00:00.000+09:00`);
  if (typeof date !== 'string' || !Number.isFinite(start.getTime()) || toKst(start).slice(0, 10) !== date) {
    return res.status(400).json({ error: 'INVALID_DATE' });
  }
  if (!hasPandaConfig()) {
    return res.status(503).json({ error: 'PANDA_CONFIG_MISSING' });
  }

  try {
    const buckets = await readDay(date, start.getTime(), new Date());
    const points = buckets.filter((bucket) => fields.some((field) => bucket[field] !== null));
    return res.json({ points });
  } catch (error) {
    return res.status(503).json({
      error: 'PANDA_UNAVAILABLE',
      upstream_status: Number.isInteger(error.cause) ? error.cause : null,
    });
  }
}

async function getTodayGraph(req, res) {
  res.set('Cache-Control', 'no-store');

  if (!hasPandaConfig()) {
    return res.status(503).json({ ...lastSuccess, stale: false, error: 'PANDA_CONFIG_MISSING' });
  }

  try {
    const data = await calculateTodayGraph(new Date());
    lastSuccess = { updated_at: toKst(new Date()), data };
    return res.json({ ...lastSuccess, stale: false, error: null });
  } catch (error) {
    const hasLastSuccess = lastSuccess.data !== null;
    return res.status(hasLastSuccess ? 200 : 503).json({
      ...lastSuccess,
      stale: hasLastSuccess,
      error: 'PANDA_UNAVAILABLE',
      upstream_status: Number.isInteger(error.cause) ? error.cause : null,
    });
  }
}

module.exports = { getHistory, getTodayGraph };
