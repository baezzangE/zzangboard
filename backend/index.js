const express = require('express');
const { getComfort } = require('./comfort');
const { getTodayGraph } = require('./graphs');
const { getMood } = require('./mood');
const { getCurrentSensors } = require('./sensors');

const app = express();
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? '3001');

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

app.listen(port, host, (error) => {
  if (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`서버 실행 중 http://${host}:${port}/api/health`);
});
