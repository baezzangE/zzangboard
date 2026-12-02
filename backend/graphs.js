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

async function calculateTodayGraph(now) {
  const to = toKst(now);
  const from = `${to.slice(0, 10)}T00:00:00.000+09:00`;
  const startMs = Date.parse(from);
  const endMs = now.getTime();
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
          const value = row[field];
          if (Number.isFinite(value)) {
            bucket[field].sum += value;
            bucket[field].count += 1;
          }
        }
      }
    }
  }));

  const points = buckets.map((bucket, index) => {
    const point = { start_at: toKst(new Date(startMs + index * intervalMs)) };
    for (const field of fields) {
      const { sum, count } = bucket[field];
      const average = count === 0 ? 0 : sum / count;
      // JSON 숫자로 보내면서도 20.0과 같이 소수 첫째 자리를 표시합니다.
      point[field] = JSON.rawJSON(average.toFixed(1));
    }
    return point;
  });

  return { from, to, interval_minutes: intervalMinutes, points };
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

module.exports = { getTodayGraph };
