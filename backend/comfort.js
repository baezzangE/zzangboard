const { comfort } = require('./analysis-config.json');
const { getPanda, hasPandaConfig, toKst } = require('./panda');

let lastSuccess = { updated_at: null, data: null };

function getComfortLevel(temperature, humidity) {
  if (temperature === null || humidity === null) {
    return { level: null, message: '온도와 습도 값이 모두 있어야 판단할 수 있어요.' };
  }

  // 부산지방기상청 산식입니다. 습도 50%는 계산할 때 0.5로 바꿉니다.
  const fahrenheit = temperature * 9 / 5 + 32;
  const relativeHumidity = humidity / 100;
  const score = fahrenheit - 0.55 * (1 - relativeHumidity) * (fahrenheit - 58);

  if (score >= comfort.badMin) {
    return { level: '나쁨', message: '실내가 덥고 습하게 느껴질 수 있어요.' };
  }
  if (score >= comfort.moderateMin) {
    return { level: '보통', message: '실내가 조금 덥거나 습하게 느껴질 수 있어요.' };
  }
  return { level: '좋음', message: '온도와 습도로 볼 때 덥고 습한 느낌이 적어요.' };
}

async function getComfort(req, res) {
  res.set('Cache-Control', 'no-store');

  if (!hasPandaConfig()) {
    return res.status(503).json({ ...lastSuccess, stale: false, error: 'PANDA_CONFIG_MISSING' });
  }

  try {
    // 분석에 필요한 현재 온습도만 최신 센서값에서 가져옵니다.
    const response = await getPanda('/api/v1/room/latest');
    const room = response?.room;
    if (!Array.isArray(room?.missing)) {
      throw new Error('판다의 현재 센서 응답 형식을 확인하세요.');
    }

    const temperature = Number.isFinite(room.temperature) ? room.temperature : null;
    const humidity = Number.isFinite(room.humidity) ? room.humidity : null;
    lastSuccess = {
      updated_at: toKst(new Date()),
      data: {
        ...getComfortLevel(temperature, humidity),
        measured_at: room.time ?? null,
        temperature,
        humidity,
      },
    };

    return res.json({ ...lastSuccess, stale: false, error: null });
  } catch (error) {
    // 연결이 끊기면 마지막 성공 응답과 그때의 갱신 시각을 돌려줍니다.
    const hasLastSuccess = lastSuccess.data !== null;
    return res.status(hasLastSuccess ? 200 : 503).json({
      ...lastSuccess,
      stale: hasLastSuccess,
      error: 'PANDA_UNAVAILABLE',
      upstream_status: Number.isInteger(error.cause) ? error.cause : null,
    });
  }
}

module.exports = { getComfort, getComfortLevel };
