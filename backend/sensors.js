const { lighting, mood } = require('./analysis-config.json');
const { toDecibel } = require('./noise');
const { getPanda, getReadingPages, hasPandaConfig, toKst } = require('./panda');

// 현재값과 움직임 이력을 모두 받은 마지막 응답을 메모리에 보관합니다.
let lastSuccess = { updated_at: null, data: null };
let lastMotionMs = null;
let searchedThrough = -Infinity;
let motionSearch;
const hourMs = 60 * 60 * 1000;
const motionRetentionMs = 366 * 24 * hourMs;

function latestMotion(rows, previous = null) {
  for (const row of rows) {
    const timestamp = Date.parse(row?.measured_at);
    if (row?.motion === true && Number.isFinite(timestamp)
        && (previous === null || timestamp > previous)) {
      previous = timestamp;
    }
  }
  return previous;
}

async function findEarlierMotion(deviceId, fromMs, toMs) {
  // 한 시간 단위로 움직임이 있었던 구간부터 찾고, 그 구간의 원본에서 정확한 시각을 구합니다.
  let end = toMs;
  for (const hours of [24, 7 * 24, 366 * 24]) {
    if (end < fromMs) break;
    const start = Math.max(fromMs, end - hours * hourMs + 1);
    const response = await getPanda('/api/v1/room', {
      from: toKst(new Date(start)),
      to: toKst(new Date(end)),
      step: '3600',
    });
    if (!Array.isArray(response?.room)) {
      throw new Error('판다의 방 이력 응답 형식을 확인하세요.');
    }

    for (const bucket of response.room.slice().reverse()) {
      const bucketStart = Date.parse(bucket?.time);
      if (bucket?.motion !== true || !Number.isFinite(bucketStart)) continue;
      const first = Math.max(start, bucketStart);
      const last = Math.min(end, bucketStart + hourMs - 1);
      if (first > last) continue;
      let found = null;
      for await (const rows of getReadingPages(deviceId, toKst(new Date(first)), toKst(new Date(last)))) {
        found = latestMotion(rows, found);
      }
      if (found !== null) return found;
    }
    end = start - 1;
  }
  return null;
}

async function getLastMotionAt(deviceId, rows, from, now) {
  const recent = latestMotion(rows);
  if (recent !== null) {
    lastMotionMs = Math.max(lastMotionMs ?? recent, recent);
    searchedThrough = Math.max(searchedThrough, now.getTime());
  } else if (searchedThrough < from.getTime() - 1) {
    const start = Math.max(searchedThrough + 1, now.getTime() - motionRetentionMs);
    motionSearch ??= findEarlierMotion(deviceId, start, from.getTime() - 1)
      .then((previous) => {
        if (previous !== null) lastMotionMs = Math.max(lastMotionMs ?? previous, previous);
        searchedThrough = Math.max(searchedThrough, from.getTime() - 1);
      })
      // 이력 조회에 실패해도 현재 센서값은 응답하고, 다음 요청에서 재시도합니다.
      .catch(() => {})
      .finally(() => { motionSearch = undefined; });
    await motionSearch;
  }
  if (searchedThrough >= from.getTime() - 1) {
    searchedThrough = Math.max(searchedThrough, now.getTime());
  }
  return lastMotionMs === null ? null : toKst(new Date(lastMotionMs));
}

async function loadCurrentSensors(now = new Date()) {
  const minutes = Number(process.env.MOTION_WINDOW_MINUTES ?? mood.windowMinutes);
  const from = new Date(now.getTime() - minutes * 60 * 1000);
  const deviceId = process.env.MOTION_DEVICE_ID ?? 'pi-node-03';
  // 현재값과 움직임 이력은 서로 독립적이므로 동시에 요청합니다.
  const [latestResponse, history] = await Promise.all([
    getPanda('/api/v1/room/latest'),
    getPanda('/api/v1/readings', {
      device_id: deviceId,
      from: toKst(from),
      to: toKst(now),
      limit: '10000',
    }),
  ]);
  const latest = latestResponse?.room;
  if (!Array.isArray(latest?.missing) || !Array.isArray(history?.readings)
      || history.readings.length >= 10000) {
    throw new Error('판다 응답 형식 또는 조회 범위를 확인하세요.');
  }

  return {
    measured_at: latest.time ?? null,
    temperature: latest.temperature ?? null,
    humidity: latest.humidity ?? null,
    illuminance: latest.illuminance ?? null,
    noise: toDecibel(latest.noise, latest.noise_unit),
    motion: latest.motion === true,
    missing: latest.missing,
    light_on: latest.illuminance == null ? null : latest.illuminance >= lighting.onMin,
    recent_motion: history.readings.some((row) => row.motion === true),
    lastMotionAt: await getLastMotionAt(deviceId, history.readings, from, now),
    motion_window_minutes: minutes,
  };
}

async function getCurrentSensors(req, res) {
  res.set('Cache-Control', 'no-store');

  if (!hasPandaConfig()) {
    return res.status(503).json({
      ...lastSuccess,
      stale: lastSuccess.data !== null,
      error: 'PANDA_CONFIG_MISSING',
    });
  }

  try {
    const data = await loadCurrentSensors();
    lastSuccess = {
      updated_at: toKst(new Date()),
      data,
    };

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

module.exports = { getCurrentSensors, loadCurrentSensors };
