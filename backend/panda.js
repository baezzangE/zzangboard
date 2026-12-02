// 판다에 전달하거나 프론트에 보여 줄 시각을 한국 시간으로 바꿉니다.
function toKst(date) {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return shifted.toISOString().replace('Z', '+09:00');
}

// 하루 요약은 한국 시간 자정부터 다음 자정까지의 종료된 날짜를 처리합니다.
function getCompletedDay(summaryDate) {
  const start = new Date(`${summaryDate}T00:00:00.000+09:00`);
  if (!Number.isFinite(start.getTime()) || toKst(start).slice(0, 10) !== summaryDate) {
    throw new Error('요약 날짜를 YYYY-MM-DD로 입력하세요.');
  }
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  if (end.getTime() > Date.now()) {
    throw new Error('한국 시간으로 종료된 날짜만 하루 사용 시간을 계산할 수 있어요.');
  }
  return { start, end };
}

function hasPandaConfig() {
  return Boolean(process.env.PANDA_API_BASE_URL && process.env.API_READ_KEY?.trim());
}

// 판다에 보내는 요청의 헤더에 읽기용 키를 담습니다.
async function getPanda(path, params = {}) {
  const url = new URL(path, process.env.PANDA_API_BASE_URL);
  // 조회 시각의 +09:00에 있는 +도 URL에 맞게 변환합니다.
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

async function* getReadingPages(deviceId, from, to) {
  const limit = 10000;
  let cursor = from;
  let isFirstPage = true;

  while (true) {
    const response = await getPanda('/api/v1/readings', {
      device_id: deviceId,
      from: cursor,
      to,
      limit: String(limit),
    });
    const rows = response?.readings;

    if (!Array.isArray(rows) || rows.length > limit) {
      throw new Error('판다의 원본 센서 응답 형식을 확인하세요.');
    }

    // from과 같은 시각의 행도 응답에 들어오므로 앞 페이지와 겹친 첫 행을 뺍니다.
    const overlaps = !isFirstPage && Date.parse(rows[0]?.measured_at) === Date.parse(cursor);
    yield overlaps ? rows.slice(1) : rows;

    if (rows.length < limit) {
      return;
    }

    const nextCursor = rows.at(-1)?.measured_at;
    if (!(Date.parse(nextCursor) > Date.parse(cursor) && Date.parse(nextCursor) <= Date.parse(to))) {
      throw new Error('판다의 다음 조회 시각을 정할 수 없습니다.');
    }

    cursor = nextCursor;
    isFirstPage = false;
  }
}

module.exports = { getCompletedDay, getPanda, getReadingPages, hasPandaConfig, toKst };
