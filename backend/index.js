const express = require('express');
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

app.listen(port, host, (error) => {
  if (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`서버 실행 중 http://${host}:${port}/api/health`);
});