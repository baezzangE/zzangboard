const { mood, noise: settings } = require('./analysis-config.json');

// 판다의 소음값을 표시용 dB로 바꿉니다. dBFS는 0 이하의 상대값이므로 보정값을 더합니다.
// 보정값은 조용한 방을 40dB로 가정한 추정치이며, 소음계로 측정하면 dbfsOffset을 바꿉니다.
function toDecibel(value, unit) {
  if (!Number.isFinite(value)) return null;
  if (unit === 'dB SPL') return value;
  // 센서 연결이 불안정할 때 나오는 지나치게 낮은 값은 결측으로 봅니다.
  if (unit !== 'dBFS' || value < settings.dbfsMin) return null;
  return Number((value + settings.dbfsOffset).toFixed(1));
}

// 이전 펌웨어의 ADC 값은 dB로 환산할 수 없어 당시 기준으로 단계만 판단합니다.
function toAdc(value, unit) {
  return Number.isFinite(value) && (unit == null || unit === 'adc') ? value : null;
}

function levelOf(value, quietMax, loudMin) {
  if (value <= quietMax) return '조용함';
  if (value >= loudMin) return '시끄러움';
  return '소곤소곤';
}

function getNoiseLevel(decibel, adc = null) {
  if (decibel !== null) return levelOf(decibel, mood.quietMax, mood.loudMin);
  if (adc !== null) return levelOf(adc, mood.adcQuietMax, mood.adcLoudMin);
  return null;
}

module.exports = { getNoiseLevel, toAdc, toDecibel };
