// 판다에 전달하거나 프론트에 보여 줄 시각을 한국 시간으로 바꿉니다.
function toKst(date) {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return shifted.toISOString().replace('Z', '+09:00');
}

// 판다에 보내는 요청의 헤더에 읽기용 키를 담습니다.
async function getPanda(path, params = {}) {
  const url = new URL(path, process.env.PANDA_API_BASE_URL);
  url.search = new URLSearchParams(params).toString();

  const response = await fetch(url, {
    headers: { 'X-API-Key': process.env.API_READ_KEY },
    signal: AbortSignal.timeout(2000),
  });

  if (!response.ok) {
    throw new Error('판다 API 요청 실패', { cause: response.status });
  }

  return response.json();
}

// 현재값과 움직임 이력을 모두 받은 마지막 응답을 메모리에 보관합니다.
let lastSuccess = { updated_at: null, data: null };

async function getCurrentSensors(req, res) {
  res.set('Cache-Control', 'no-store');

  if (!process.env.PANDA_API_BASE_URL || !process.env.API_READ_KEY?.trim()) {
    return res.status(503).json({
      ...lastSuccess,
      stale: lastSuccess.data !== null,
      error: 'PANDA_CONFIG_MISSING',
    });
  }

  const now = new Date();
  const minutes = Number(process.env.MOTION_WINDOW_MINUTES ?? '10');
  const from = new Date(now.getTime() - minutes * 60 * 1000);
  const threshold = Number(process.env.LIGHT_ON_THRESHOLD ?? '100');

  try {
    // 현재값과 움직임 이력은 서로 독립적이므로 동시에 요청합니다.
    const [latestResponse, history] = await Promise.all([
      getPanda('/api/v1/room/latest'),
      getPanda('/api/v1/readings', {
        device_id: process.env.MOTION_DEVICE_ID ?? 'pi-node-03',
        from: toKst(from),
        to: toKst(now),
        limit: '10000',
      }),
    ]);

    const latest = latestResponse.room;

    // 최대 행 수에 닿으면 최신 쪽이 잘렸을 수 있습니다.
    if (!Array.isArray(latest?.missing) || !Array.isArray(history.readings)
        || history.readings.length >= 10000) {
      throw new Error('판다 응답 형식 또는 조회 범위를 확인하세요.');
    }

    lastSuccess = {
      updated_at: toKst(new Date()),
      data: {
        measured_at: latest.time ?? null,
        temperature: latest.temperature ?? null,
        humidity: latest.humidity ?? null,
        illuminance: latest.illuminance ?? null,
        noise: latest.noise ?? null,
        motion: latest.motion === true,
        missing: latest.missing,
        light_on: latest.illuminance == null ? null : latest.illuminance >= threshold,
        recent_motion: history.readings.some((row) => row.motion === true),
        motion_window_minutes: minutes,
      },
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

module.exports = { getCurrentSensors };