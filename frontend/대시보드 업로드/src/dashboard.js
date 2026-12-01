(() => {
  const config = window.ZZANGBOARD_CONFIG;
  const data = window.ZZANGBOARD_DATA;
  const charts = window.ZZANGBOARD_CHARTS;
  const $ = (selector) => document.querySelector(selector);
  const icons = {
    activity: '<path d="M4 19h16M6 15v-3m6 3V6m6 9v-6"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    thermometer: '<path d="M10 14.5V6a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0ZM12 9v8"/><circle cx="12" cy="18" r="1"/>',
    drop: '<path d="M12 3c3.4 4.3 6 7.7 6 11a6 6 0 0 1-12 0c0-3.3 2.6-6.7 6-11Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
    sound: '<path d="M3 10v4h4l4 4V6l-4 4H3Zm12-1a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
    motion: '<circle cx="14" cy="5" r="2"/><path d="m10 22 2-6-3-3 2-5 4 4h4M5 11l3-3h3m-4 7-3 4m9-3 4 4"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 4 4v2"/>',
    door: '<path d="M3 20h18M7 20V4h10v16m-3-8h.01"/>',
    book: '<path d="M12 6c-3-3-6-3-9-2v14c3-1 6-1 9 2 3-3 6-3 9-2V4c-3-1-6-1-9 2Zm0 0v14"/>',
    game: '<path d="M7 7h10a4 4 0 0 1 4 3l1 5a3 3 0 0 1-5 3l-2-2H9l-2 2a3 3 0 0 1-5-3l1-5a4 4 0 0 1 4-3Zm0 5h4m-2-2v4m7-2h.01m2 2h.01"/>',
    moon: '<path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/>',
    question: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .6-1 1.4-1 2m0 3h.01"/>',
  };
  const icon = (name) => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
  const defaultState = { label: "확인할 수 없음", color: "gray", icon: "question" };
  const comfort = {
    good: { label: "좋음", color: "green" },
    moderate: { label: "보통", color: "amber" },
    bad: { label: "나쁨", color: "red" },
  };
  const mood = {
    study: { label: "과제/공부 모드", color: "blue", icon: "book" },
    social: { label: "게임/노가리 모드", color: "amber", icon: "game" },
    sleep: { label: "취침/수면 모드", color: "purple", icon: "moon" },
    empty: { label: "동아리방에 아무도 없음", color: "gray", icon: "door" },
  };
  const noiseLabels = { low: "낮음", medium: "보통", high: "높음" };
  const historyGraphs = [
    ["온도 · 습도", [["temperature", "온도", "#be4759", "°C"], ["humidity", "습도", "#2665cb", "%", [0, 100]]]],
    ["조도", [["illuminance", "조도", "#a96c1d", " lx"]]],
    ["소음", [["noise", "소음", "#744bb1", " dB"]]],
    ["시간대별 동아리방 사용 여부", [["occupancy", "재실", "#67778f", "", [0, 2]]]],
  ];
  const entry = (map, key) => typeof key === "string" && Object.hasOwn(map, key) ? map[key] : null;
  const number = (value, digits = 1) => Number.isFinite(value) ? value.toLocaleString("ko-KR", { maximumFractionDigits: digits }) : "—";
  const quantity = (value, unit, digits) => Number.isFinite(value) ? number(value, digits) + "<small>" + unit + "</small>" : "—";
  const clock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const since = (value) => {
    const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 1000));
    if (!Number.isFinite(elapsed)) return "시각 없음";
    if (elapsed < 60) return elapsed + "초 전";
    if (elapsed < 3600) return Math.floor(elapsed / 60) + "분 전";
    if (elapsed < 86400) return Math.floor(elapsed / 3600) + "시간 전";
    return Math.floor(elapsed / 86400) + "일 전";
  };
  const lightLabel = (status) => status === true ? "조명 켜짐" : status === false ? "조명 꺼짐" : "조명 상태 확인 불가";
  const timeTag = (value) => Number.isFinite(Date.parse(value))
    ? ' datetime="' + new Date(value).toISOString() + '"' : "";
  const dateInput = $("#history-date");
  const metrics = $("#metrics");
  const historyContent = $("#history-content");
  const usageContent = $("#usage-content");
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const periodButtons = [...document.querySelectorAll("[data-period]")];
  const graphButtons = [...document.querySelectorAll("[data-graph]")];
  const errors = new Map();
  const requests = {};
  const cache = { history: new Map(), usage: new Map() };
  let current;
  let activeTab = "current";
  let period = "week";
  let selectedGraph = 0;
  let pendingCurrent = false;

  function renderConnection() {
    const failed = errors.has("current");
    const stale = current && Date.now() - Date.parse(current.receivedAt) >= config.offlineAfterMs;
    const status = $("#connection");
    status.className = "connection";
    if (failed || stale) {
      status.classList.add("offline");
      status.textContent = "센서 오프라인";
    } else if (data.demo) {
      status.classList.add("demo");
      status.textContent = "샘플 데이터";
    } else if (current) {
      status.classList.add("online");
      status.textContent = "센서 연결됨";
    } else {
      status.textContent = "연결 확인 중";
    }
    const received = current ? clock.format(new Date(current.receivedAt)) + " KST" : "—";
    $("#last-received").textContent = "마지막 수신 " + received;
    const error = errors.get(activeTab === "analysis" ? "usage" : activeTab) || errors.get("current");
    const notice = $("#notice");
    notice.hidden = !error;
    if (error) $("#error-detail").textContent = error + " 마지막 수신 " + received;
  }

  function metric(label, value, detail, iconName, color) {
    return '<article class="metric"><span class="metric-icon ' + color + '">' + icon(iconName) + '</span><h3>' + label +
      '</h3><p class="metric-value">' + value + '</p><p class="metric-detail">' + detail + '</p></article>';
  }
  function stateBadge(state) {
    return '<div class="state-icon ' + state.color + '" aria-hidden="true">' + icon(state.icon) + '</div>';
  }
  function stateCard(label, headingIcon, body, updated) {
    return '<article class="state"><h3><span class="heading-icon" aria-hidden="true">' + icon(headingIcon) + '</span>' + label +
      '</h3><div class="state-body">' + body + '</div><time' + timeTag(updated) + '>마지막 갱신 ' + since(updated) + '</time></article>';
  }
  function renderCurrent() {
    const sensors = current?.sensors || {};
    const analysis = current?.analysis || {};
    const sound = entry(noiseLabels, sensors.noiseLevel);
    const motion = sensors.motionRecent === true ? "있음" : sensors.motionRecent === false ? "없음" : "—";
    const motionTime = sensors.lastMotionAt ? "마지막 움직임 " + since(sensors.lastMotionAt) : "마지막 움직임 기록 없음";
    metrics.innerHTML = [
      metric("온도", quantity(sensors.temperature, "°C"), "", "thermometer", "red"),
      metric("습도", quantity(sensors.humidity, "%"), "", "drop", "blue"),
      metric("조도", quantity(sensors.illuminance, "lx", 0), lightLabel(sensors.lightsOn), "sun", "amber"),
      metric("소음", quantity(sensors.noise, "dB"), sound || "소음 단계 확인 불가", "sound", "purple"),
      metric("최근 움직임", motion, motionTime, "motion", "green"),
    ].join("");
    metrics.setAttribute("aria-busy", "false");
    const occupancyState = entry(charts.occupancy, analysis.occupancy) || defaultState;
    const lightClass = sensors.lightsOn === true ? "state-light light-on" : "state-light";
    const occupancyContent = stateBadge(occupancyState) + '<strong class="' + occupancyState.color + '">' +
      occupancyState.label + '</strong><span class="' + lightClass + '">' + lightLabel(sensors.lightsOn) + '</span>';
    const comfortState = entry(comfort, analysis.comfort) || defaultState;
    const levels = Object.values(comfort).map((level) => '<span class="' + level.color +
      (level === comfortState ? ' active" aria-current="true"' : '"') + '>' + level.label + '</span>').join("");
    const comfortContent = '<strong class="' + comfortState.color + '">' + comfortState.label +
      '</strong><div class="comfort-scale ' + comfortState.color + '" aria-label="불쾌지수 단계">' + levels +
      '</div><div class="comfort-measurements"><span>온도 ' + quantity(sensors.temperature, "°C") +
      '</span><span>습도 ' + quantity(sensors.humidity, "%") + '</span></div>';
    const moodState = entry(mood, analysis.mood) || defaultState;
    const moodContent = stateBadge(moodState) + '<strong class="mood-value">' + moodState.label + '</strong>';
    const cards = [
      stateCard("동아리방 사용 여부", "people", occupancyContent, analysis.occupancyAt || analysis.analyzedAt),
      stateCard("불쾌지수", "drop", comfortContent, analysis.comfortAt || analysis.analyzedAt),
      stateCard("동아리방 분위기", "book", moodContent, analysis.moodAt || analysis.analyzedAt),
    ].join("");
    $("#analysis-cards").innerHTML = cards;
  }
  async function refreshCurrent() {
    if (pendingCurrent) return;
    pendingCurrent = true;
    try {
      current = await data.current();
      if (Date.now() - Date.parse(current.receivedAt) >= config.offlineAfterMs) errors.set("current", "새 센서 데이터가 수신되지 않았어요.");
      else errors.delete("current");
    } catch {
      errors.set("current", "현재 센서 데이터를 가져오지 못했어요.");
    } finally {
      pendingCurrent = false;
      renderCurrent();
      renderConnection();
    }
  }

  function renderHistory(date, result) {
    const [title, series] = historyGraphs[selectedGraph];
    historyContent.innerHTML = charts.historyChart(date, result.points, title, series);
  }
  function renderUsage(view, { start, end }, result) {
    const byDate = new Map(result.days.map((record) => [record?.date, record?.usageMinutes]));
    const days = data.daysBetween(start, end).map((date) => {
      const minutes = byDate.get(date);
      const usageMinutes = Number.isFinite(minutes) && minutes >= 0 && minutes <= 1440 ? minutes : null;
      return { date, usageMinutes };
    });
    const knownDays = days.filter(({ usageMinutes }) => usageMinutes !== null);
    const total = knownDays.reduce((sum, day) => sum + day.usageMinutes, 0);
    const peak = knownDays.reduce((best, day) => day.usageMinutes > (best?.usageMinutes || 0) ? day : best, null);
    const weekly = view === "week";
    const title = weekly ? charts.dayLabel(start) + " ~ " + charts.dayLabel(end) : Number(start.slice(5, 7)) + "월";
    const chart = weekly ? charts.weekly(days) : charts.calendar(days, config.monthlyUsageHours);
    const summary = '<dl class="summary"><div><dt>평균 온도</dt><dd>' + quantity(result.averageTemperature, "°C") +
      '</dd></div><div><dt>총 사용 시간</dt><dd>' + charts.duration(knownDays.length ? total : null) +
      '</dd></div><div><dt>' + (weekly ? "가장 붐빈 요일" : "붐빈 날") + '</dt><dd>' +
      (peak ? weekly ? charts.weekdays[data.weekday(peak.date)] + "요일" : charts.dayLabel(peak.date) : "—") + '</dd></div></dl>';
    usageContent.innerHTML = '<div class="usage-layout"><div class="usage-main"><h3>' + title +
      '</h3>' + chart + '</div>' + summary + '</div>';
  }

  async function loadView(kind, key, element, getData, render, force = false) {
    if (!force && requests[kind]?.key === key) return;
    const cached = cache[kind].get(key);
    const request = { key };
    requests[kind] = request;
    errors.delete(kind);
    renderConnection();
    if (cached) {
      if (element.dataset.key !== key) {
        hideTip();
        render(cached);
      }
    } else {
      hideTip();
      element.innerHTML = '<p class="loading-text" role="status">데이터를 불러오는 중이에요…</p>';
    }
    element.dataset.key = key;
    element.setAttribute("aria-busy", "true");
    try {
      const result = await getData();
      if (requests[kind] !== request) return;
      cache[kind].set(key, result);
      // Keep keyboard focus and its tooltip in place during a background refresh.
      if (!element.contains(document.activeElement) && !(tipTarget && element.contains(tipTarget))) render(result);
      else if (!cached) render(result);
    } catch {
      if (requests[kind] !== request) return;
      errors.set(kind, kind === "history" ? "센서 기록을 가져오지 못했어요." : "사용 통계를 가져오지 못했어요.");
      if (!cached) element.innerHTML = charts.empty("재시도 버튼으로 다시 불러올 수 있어요.");
    } finally {
      if (requests[kind] === request) {
        delete requests[kind];
        element.setAttribute("aria-busy", "false");
        renderConnection();
      }
    }
  }
  function loadHistory(force) {
    const date = dateInput.value || data.dateKey();
    return loadView("history", date, historyContent, () => data.history(date), (result) => renderHistory(date, result), force);
  }
  function loadUsage(force) {
    const view = period;
    const range = data.previousPeriod(view);
    const key = view + ":" + range.start;
    return loadView("usage", key, usageContent, () => data.usage(view, range), (result) => renderUsage(view, range, result), force);
  }
  function selectTab(id, updateHash) {
    activeTab = id;
    for (const tab of tabs) {
      const selected = tab.getAttribute("aria-controls") === id;
      tab.setAttribute("aria-selected", selected);
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    }
    if (updateHash) window.history.pushState(null, "", "#" + id);
    hideTip();
    renderConnection();
    if (id === "history") loadHistory();
    if (id === "analysis") loadUsage();
  }

  const tooltip = $("#tooltip");
  let tipTarget;
  function hideTip() {
    tooltip.hidden = true;
    tipTarget = null;
  }
  function showTip(target) {
    tipTarget = target;
    tooltip.textContent = target.dataset.tip;
    tooltip.hidden = false;
    const bounds = target.getBoundingClientRect();
    const left = Math.min(window.innerWidth - tooltip.offsetWidth - 8, bounds.left + (bounds.width - tooltip.offsetWidth) / 2);
    const top = bounds.top - tooltip.offsetHeight - 8;
    tooltip.style.left = Math.max(8, left) + "px";
    tooltip.style.top = (top < 8 ? bounds.bottom + 8 : top) + "px";
  }
  function updateTipPosition() {
    if (!tipTarget) return;
    const bounds = tipTarget.getBoundingClientRect();
    if (tipTarget === document.activeElement && bounds.bottom >= 0 && bounds.top < window.innerHeight) {
      showTip(tipTarget);
    } else {
      hideTip();
    }
  }

  document.querySelectorAll("[data-icon]").forEach((element) => { element.innerHTML = icon(element.dataset.icon); });
  metrics.innerHTML = Array.from({ length: 5 }, () => '<div class="metric skeleton" aria-hidden="true"></div>').join("") +
    '<span role="status" class="loading-text">센서 데이터를 불러오는 중이에요…</span>';
  const initialDate = data.dateKey();
  dateInput.max = initialDate;
  dateInput.value = initialDate;
  $("#refresh-label").textContent = config.refreshMs / 1000 + "초마다 자동 갱신";
  dateInput.addEventListener("change", () => {
    if (!dateInput.value || dateInput.value > data.dateKey()) dateInput.value = data.dateKey();
    loadHistory();
  });
  graphButtons.forEach((button) => button.addEventListener("click", () => {
    selectedGraph = Number(button.dataset.graph);
    graphButtons.forEach((item) => item.setAttribute("aria-pressed", item === button));
    const date = dateInput.value;
    const result = cache.history.get(date);
    if (result) {
      hideTip();
      renderHistory(date, result);
    }
  }));
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab.getAttribute("aria-controls"), true));
    tab.addEventListener("keydown", (event) => {
      const keys = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      tabs[keys[event.key]].focus();
      tabs[keys[event.key]].click();
    });
  });
  const tabFromHash = () => {
    const hash = location.hash.slice(1);
    selectTab(tabs.some((tab) => tab.getAttribute("aria-controls") === hash) ? hash : "current");
  };
  window.addEventListener("hashchange", tabFromHash);
  periodButtons.forEach((button) => button.addEventListener("click", () => {
    period = button.dataset.period;
    periodButtons.forEach((item) => item.setAttribute("aria-pressed", item === button));
    loadUsage();
  }));
  $("#retry").addEventListener("click", () => {
    if (errors.has("current")) refreshCurrent();
    if (activeTab === "history" && errors.has("history")) loadHistory(true);
    if (activeTab === "analysis" && errors.has("usage")) loadUsage(true);
  });
  document.addEventListener("pointerover", (event) => {
    const target = event.target.closest("[data-tip]");
    if (target && event.pointerType === "mouse") showTip(target);
  });
  document.addEventListener("pointerout", (event) => {
    const target = event.target.closest("[data-tip]");
    if (target && !target.contains(event.relatedTarget)) hideTip();
  });
  document.addEventListener("focusin", (event) => {
    const target = event.target.closest("[data-tip]");
    if (target) showTip(target);
  });
  document.addEventListener("focusout", (event) => {
    if (event.target.closest("[data-tip]")) hideTip();
  });
  document.addEventListener("click", (event) => {
    const target = event.target.closest("[data-tip]");
    if (target) showTip(target);
    else hideTip();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hideTip(); });
  window.addEventListener("scroll", updateTipPosition, true);
  window.addEventListener("resize", hideTip);

  tabFromHash();
  refreshCurrent();
  setInterval(() => {
    refreshCurrent();
    const today = data.dateKey();
    const wasToday = dateInput.value === dateInput.max;
    dateInput.max = today;
    if (wasToday) dateInput.value = today;
    if (activeTab === "history" && dateInput.value === today) loadHistory();
  }, config.refreshMs);
})();
