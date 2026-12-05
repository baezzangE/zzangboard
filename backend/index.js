const express = require('express');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { getComfort, getComfortLevel } = require('./comfort');
const { getHistory, getTodayGraph } = require('./graphs');
const { getMood, getNoiseLevel, loadMood } = require('./mood');
const { hasPandaConfig, toKst } = require('./panda');
const { getCurrentSensors, loadCurrentSensors } = require('./sensors');
const { getUsage } = require('./usage');

const app = express();
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? '3001');
const frontendDir = path.resolve(__dirname, '..', 'frontend');
const comfortCodes = { 좋음: 'good', 보통: 'moderate', 나쁨: 'bad' };
const moodCodes = {
  '과제/공부': 'study',
  '게임/노가리': 'social',
  '취침/수면': 'sleep',
  '동아리방에 아무도 없음': 'empty',
  '조명 켜진 채 퇴실': 'left_on',
};
const noiseCodes = { 조용함: 'low', 소곤소곤: 'medium', 시끄러움: 'high' };
let lastCurrent;

// 우리 백엔드가 켜져 있는지 확인합니다.
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 판다에서 읽은 현재 센서값과 최근 움직임을 돌려줍니다.
app.get('/api/sensors/current', getCurrentSensors);

// 오늘 0시부터 지금까지의 센서값을 10분 단위로 돌려줍니다.
app.get('/api/sensors/graphs', getTodayGraph);

// 최신 온습도를 사용해 불쾌지수의 표시 단계만 돌려줍니다.
app.get('/api/analysis/comfort', getComfort);

// 직전 센서 기록으로 동아리방 분위기와 사용 여부를 판단합니다.
app.get('/api/analysis/mood', getMood);

app.get('/api/current', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!hasPandaConfig()) return res.status(503).json({ error: 'PANDA_CONFIG_MISSING' });

  try {
    const now = new Date();
    const [current, mood] = await Promise.all([loadCurrentSensors(now), loadMood(now)]);
    const { temperature, humidity, illuminance, noise } = current;
    const { level, message } = getComfortLevel(
      Number.isFinite(temperature) ? temperature : null,
      Number.isFinite(humidity) ? humidity : null,
    );
    lastCurrent = {
      receivedAt: current.measured_at,
      sensors: {
        temperature,
        humidity,
        illuminance,
        noise,
        lightsOn: current.light_on,
        motionRecent: current.recent_motion,
        lastMotionAt: current.lastMotionAt,
        noiseLevel: noiseCodes[getNoiseLevel(noise)] ?? null,
      },
      analysis: {
        comfort: comfortCodes[level] ?? null,
        message,
        mood: moodCodes[mood.mode],
        analyzedAt: toKst(now),
      },
    };
    return res.json(lastCurrent);
  } catch (error) {
    return res.status(lastCurrent ? 200 : 503).json({
      ...lastCurrent,
      stale: Boolean(lastCurrent),
      error: 'PANDA_UNAVAILABLE',
      upstream_status: Number.isInteger(error.cause) ? error.cause : null,
    });
  }
});

app.get('/api/history', getHistory);
app.get('/api/usage', getUsage);

// 저장소의 프론트 설정 파일은 그대로 두고, Express로 열면 같은 주소의 API를 사용합니다.
app.get('/src/config.js', async (req, res, next) => {
  try {
    const config = await readFile(path.join(frontendDir, 'src', 'config.js'), 'utf8');
    res.type('js').send(config + '\nwindow.ZZANGBOARD_CONFIG.apiBase = "/api";\n');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    next();
  }
});
app.use(express.static(frontendDir, { index: 'main.html' }));

app.listen(port, host, (error) => {
  if (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`서버 실행 중 http://${host}:${port}/api/health`);
});
