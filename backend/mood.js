const { lighting, mood } = require('./analysis-config.json');
const { getNoiseLevel, toAdc, toDecibel } = require('./noise');
const { getCompletedDay, getPanda, getReadingPages, hasPandaConfig, toKst } = require('./panda');

const minuteMs = 60 * 1000;
const minutesPerDay = 24 * 60;
const fields = ['illuminance', 'noise', 'noiseAdc', 'motion'];
const emptyMode = '동아리방에 아무도 없음';
const leftOnMode = '조명 켜진 채 퇴실';

let lastSuccess = { updated_at: null, data: null };

function getWindowMinutes() {
  const minutes = Number(process.env.MOTION_WINDOW_MINUTES ?? mood.windowMinutes);
  if (!Number.isSafeInteger(minutes) || minutes < 1) {
    throw new Error('움직임 조회 시간은 1 이상의 정수로 설정하세요.');
  }
  return minutes;
}

function classifyMood({ illuminance, noise, noiseAdc, motion }) {
  const lightOn = illuminance === null ? null : illuminance >= lighting.onMin;
  const noiseLevel = getNoiseLevel(noise, noiseAdc);
  const quiet = noiseLevel === '조용함';
  if (lightOn === true && quiet && motion === 0) {
    return leftOnMode;
  }
  if (lightOn === false && motion === 0) {
    return emptyMode;
  }

  // 조명과 소음이 함께 가리키는 모드를 우선합니다.
  const loud = noiseLevel === '시끄러움';
  if (lightOn === true && quiet) {
    return '과제/공부';
  }
  if (lightOn === true && loud) {
    return '게임/노가리';
  }
  if (lightOn === false && quiet) {
    return '취침/수면';
  }

  // 조명·소음으로 정해지지 않으면 움직임만으로도 모드를 고릅니다.
  if (motion !== null) {
    if (motion >= mood.gameMotionMin) return '게임/노가리';
    if (motion <= mood.sleepMotionMax) return '취침/수면';
    return '과제/공부';
  }
  return emptyMode;
}

function isInUse(mode) {
  return mode !== emptyMode && mode !== leftOnMode;
}

async function loadMinutes(startMs, endMs) {
  const minutes = Array.from({ length: (endMs - startMs) / minuteMs }, () => ({
    hasRows: false,
    illuminance: { sum: 0, count: 0 },
    noise: { sum: 0, count: 0 },
    noiseAdc: { sum: 0, count: 0 },
    motion: { sum: 0, count: 0 },
  }));
  const from = toKst(new Date(startMs));
  // 판다의 to는 해당 시각을 포함하므로 판단 시각 직전까지만 조회합니다.
  const to = toKst(new Date(endMs - 1));
  const devices = [
    ['illuminance', 'pi-node-02'],
    ['noise', 'pi-node-01'],
    ['motion', process.env.MOTION_DEVICE_ID ?? 'pi-node-03'],
  ];

  await Promise.all(devices.map(async ([field, deviceId]) => {
    for await (const rows of getReadingPages(deviceId, from, to)) {
      for (const row of rows) {
        const measuredMs = Date.parse(row?.measured_at);
        if (!Number.isFinite(measuredMs) || measuredMs < startMs || measuredMs >= endMs) {
          continue;
        }
        const minute = minutes[Math.floor((measuredMs - startMs) / minuteMs)];
        minute.hasRows = true;
        // 움직임 결측은 0으로 세고, 조도와 소음 결측은 평균에서 뺍니다.
        const values = field === 'noise'
          ? { noise: toDecibel(row.noise, row.noise_unit), noiseAdc: toAdc(row.noise, row.noise_unit) }
          : { [field]: field === 'motion' ? Number(row.motion === true) : row[field] };
        for (const [key, value] of Object.entries(values)) {
          if (Number.isFinite(value)) {
            minute[key].sum += value;
            minute[key].count += 1;
          }
        }
      }
    }
  }));

  return minutes;
}

// 매분 같은 방법으로 직전 구간의 원본값 합계와 개수에서 평균을 구합니다.
function averageWindow(minutes, start, size) {
  return Object.fromEntries(fields.map((field) => {
    let sum = 0;
    let count = 0;
    for (let i = start; i < start + size; i += 1) {
      sum += minutes[i][field].sum;
      count += minutes[i][field].count;
    }
    return [field, count === 0 ? null : sum / count];
  }));
}

async function calculateUsageMinutes(summaryDate, { hasTemperatureRows } = {}) {
  const { start, end } = getCompletedDay(summaryDate);
  if (!hasPandaConfig()) {
    throw new Error('판다 API 주소와 읽기용 키를 설정하세요.');
  }

  const windowMinutes = getWindowMinutes();
  // 자정의 판단에도 직전 구간이 필요하므로 전날 마지막 10분부터 읽습니다.
  const minutes = await loadMinutes(start.getTime() - windowMinutes * minuteMs, end.getTime());
  if (!minutes.slice(windowMinutes).some((minute) => minute.hasRows)) {
    // 하루 요약에서 온습도를 이미 조회했다면 그 결과를 재사용합니다.
    if (!(hasTemperatureRows ?? await hasTemperatureData(start, end))) {
      return null;
    }
  }

  let used = 0;
  for (let minute = 0; minute < minutesPerDay; minute += 1) {
    const average = averageWindow(minutes, minute, windowMinutes);
    if (isInUse(classifyMood(average))) {
      used += 1;
    }
  }
  return used;
}

async function hasTemperatureData(start, end) {
  const response = await getPanda('/api/v1/readings', {
    device_id: 'pi-node-04',
    from: toKst(start),
    to: toKst(new Date(end.getTime() - 1)),
    limit: '1',
  });
  if (!Array.isArray(response?.readings)) {
    throw new Error('판다의 온습도 원본 응답 형식을 확인하세요.');
  }
  return response.readings.length > 0;
}

async function loadMood(now = new Date()) {
  const windowMinutes = getWindowMinutes();
  const start = new Date(now.getTime() - windowMinutes * minuteMs);
  const minutes = await loadMinutes(start.getTime(), now.getTime());
  const average = averageWindow(minutes, 0, windowMinutes);
  const mode = classifyMood(average);

  return {
    from: toKst(start),
    to: toKst(now),
    mode,
    in_use: isInUse(mode),
    illuminance: average.illuminance,
    noise: average.noise,
    noise_level: getNoiseLevel(average.noise, average.noiseAdc),
    motion_percent: average.motion === null ? null : Number((average.motion * 100).toFixed(2)),
  };
}

async function getMood(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!hasPandaConfig()) {
    return res.status(503).json({ ...lastSuccess, stale: false, error: 'PANDA_CONFIG_MISSING' });
  }

  try {
    const data = await loadMood();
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

module.exports = { calculateUsageMinutes, getMood, getNoiseLevel, loadMood };
