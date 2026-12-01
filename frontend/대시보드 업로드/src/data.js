(() => {
  const config = window.ZZANGBOARD_CONFIG;
  const demo = !config.apiBase;
  const dayMs = 86_400_000;
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const dateKey = (date = new Date()) => {
    const parts = Object.fromEntries(dateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
    return [parts.year, parts.month, parts.day].join("-");
  };
  const midnight = (key) => new Date(key + "T00:00:00+09:00");
  const shift = (key, days) => dateKey(new Date(+midnight(key) + days * dayMs));
  const weekday = (key) => new Date(key + "T00:00:00Z").getUTCDay();
  const previousPeriod = (period) => {
    const today = dateKey();
    if (period === "week") {
      const end = shift(today, -weekday(today) - 1);
      return { start: shift(end, -6), end };
    }
    const end = shift(today.slice(0, 7) + "-01", -1);
    return { start: end.slice(0, 7) + "-01", end };
  };
  const daysBetween = (start, end) => Array.from(
    { length: Math.round((midnight(end) - midnight(start)) / dayMs) + 1 },
    (_, index) => shift(start, index),
  );

  const demoSettings = {
    lightOnLux: 50,
    noiseStepsDb: [40, 60],
    discomfortSteps: [68, 75],
    recentMotionMs: 10 * 60_000,
  };
  function sampleCurrent() {
    const time = new Date(Math.floor(Date.now() / config.refreshMs) * config.refreshMs);
    const wave = Math.sin(+time / 49_000);
    const temperature = 24 + .6 * wave;
    const humidity = 53 + 2 * wave;
    const illuminance = 320 + Math.round(12 * wave);
    const noise = 36 + wave;
    const lastMotionAt = new Date(+time - 3 * 60_000).toISOString();
    const lightsOn = illuminance >= demoSettings.lightOnLux;
    const motionRecent = +time - Date.parse(lastMotionAt) < demoSettings.recentMotionMs;
    const discomfortIndex = .81 * temperature + .01 * humidity * (.99 * temperature - 14.3) + 46.3;
    const [noiseLow, noiseHigh] = demoSettings.noiseStepsDb;
    const [comfortGood, comfortBad] = demoSettings.discomfortSteps;
    return {
      receivedAt: time.toISOString(),
      sensors: {
        temperature, humidity, illuminance, noise, lastMotionAt, lightsOn, motionRecent,
        noiseLevel: noise < noiseLow ? "low" : noise < noiseHigh ? "medium" : "high",
      },
      analysis: {
        occupancy: "occupied",
        comfort: discomfortIndex < comfortGood ? "good" : discomfortIndex < comfortBad ? "moderate" : "bad",
        analyzedAt: time.toISOString(), mood: "study",
      },
    };
  }
  function sampleHistory(date) {
    const start = +midnight(date);
    const points = Array.from({ length: 144 }, (_, index) => {
      const time = start + index * 600_000;
      if (time > Date.now() || index === 45 || index === 46) return null;
      const active = index >= 54 && index < 128;
      const swing = Math.sin(index / 13);
      return {
        at: new Date(time).toISOString(),
        temperature: 22 + 2.3 * swing + (active ? 1.7 : 0),
        humidity: 51 - 5 * swing,
        illuminance: active ? 295 + 33 * swing : 12 + 7 * swing,
        noise: active ? 45 + 8 * Math.sin(index * .8) : 30 + 3 * swing,
        occupancy: active ? "occupied" : index >= 138 ? "lights_on" : "empty",
      };
    }).filter(Boolean);
    return { points };
  }
  function sampleUsage({ start, end }) {
    const days = daysBetween(start, end).map((date) => {
      const day = Number(date.slice(-2));
      return {
        date,
        usageMinutes: day % 13 === 0 ? null : day % 7 === 0 ? 0 : (day * 83 + weekday(date) * 47) % 670 + 35,
      };
    });
    return { days, averageTemperature: 23.6 };
  }

  async function fetchJson(path, params) {
    const base = new URL(config.apiBase.replace(/\/+$/, "") + "/", location.href);
    const url = new URL(path, base);
    url.search = new URLSearchParams(params);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  window.ZZANGBOARD_DATA = {
    demo, dateKey, midnight, weekday, previousPeriod, daysBetween,
    async current() {
      const result = demo ? sampleCurrent() : await fetchJson(config.paths.current);
      if (!result?.sensors || !result.analysis || !Number.isFinite(Date.parse(result.receivedAt))) {
        throw new Error("Invalid current response");
      }
      return result;
    },
    async history(date) {
      const result = demo ? sampleHistory(date) : await fetchJson(config.paths.history, { date });
      if (!Array.isArray(result?.points)) throw new Error("Invalid history response");
      return result;
    },
    async usage(period, range) {
      const result = demo ? sampleUsage(range) : await fetchJson(config.paths.usage, { period, ...range });
      if (!Array.isArray(result?.days)) throw new Error("Invalid usage response");
      return result;
    },
  };
})();
