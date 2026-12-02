(() => {
  const data = window.ZZANGBOARD_DATA;
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  const dayLabel = (date) => Number(date.slice(5, 7)) + "월 " + Number(date.slice(-2)) + "일(" + weekdays[data.weekday(date)] + ")";
  const duration = (minutes) => {
    if (!Number.isFinite(minutes)) return "데이터 없음";
    const rounded = Math.round(minutes);
    const hours = Math.floor(rounded / 60);
    const rest = rounded % 60;
    return (hours ? hours + "시간" : "") + (rest ? (hours ? " " : "") + rest + "분" : hours ? "" : "0시간");
  };
  const legend = (items) => '<div class="legend">' + items.map(([label, color, css]) =>
    '<span><i aria-hidden="true" class="' + (css || "") + '" style="' + (color ? "background:" + color : "") + '"></i>' + label + '</span>',
  ).join("") + '</div>';
  const empty = (message) => '<p class="empty">' + message + '</p>';
  const line = (x1, y1, x2, y2) => '<line class="grid-line" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
  const label = (x, y, value, anchor = "middle") => '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '">' + value + '</text>';
  const tip = (tag, content, text) => '<' + tag + ' tabindex="0" role="img" aria-label="' + text + '" data-tip="' + text + '">' + content + '</' + tag + '>';
  const chart = (width, height, name, contents) => '<div class="chart-scroll"><svg class="chart" viewBox="0 0 ' + width + " " + height + '" role="group" aria-label="' + name + '">' + contents + '</svg></div>';

  function historyChart(date, history, name, definitions) {
    const start = +data.midnight(date);
    const currentDay = date === data.dateKey();
    const hours = currentDay ? Math.max(1, Math.ceil((Date.now() - start) / 3_600_000)) : 24;
    const slots = new Map();
    for (const point of history) {
      const t = Date.parse(point?.at);
      if (t >= start && t < start + 86_400_000 && t <= Date.now()) slots.set(Math.floor((t - start) / 600_000), point);
    }
    const points = [...slots].sort(([a], [b]) => a - b);
    const series = definitions.map(([key, text, color, unit, fixed]) => ({
      key, text, color, unit, fixed,
      values: points.map(([slot, point]) => [slot, point[key]]).filter(([, value]) => Number.isFinite(value)),
    }));
    const legends = series.map((item) => [item.text, item.color]);
    const heading = '<div class="panel-heading"><h3>' + name + '</h3>' + legend(legends) + '</div>';
    if (!series.some((item) => item.values.length)) {
      return '<article class="history-graph">' + heading + empty("오늘 수신한 센서 데이터가 없어요.") + '</article>';
    }

    const width = 940;
    const height = 308;
    const left = 50;
    const right = width - 49;
    const top = 22;
    const bottom = 264;
    const x = (slot) => left + (right - left) * slot / (hours * 6);
    const parts = [];
    for (let hour = 0; hour <= hours; hour++) {
      parts.push(line(x(hour * 6), top, x(hour * 6), bottom));
      parts.push(label(x(hour * 6), bottom + 25, hour + "시"));
    }
    series.forEach((item, index) => {
      const values = item.values.map(([, value]) => value);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const step = Math.max(item.key === "illuminance" ? 10 : 1, Math.ceil((max - min) / 4));
      const low = item.fixed ? item.fixed[0] : values.length ? Math.floor(min / step) * step : 0;
      const high = item.fixed ? item.fixed[1] : values.length ? Math.max(low + 4 * step, Math.ceil(max / step) * step) : 4;
      const y = (value) => bottom - (bottom - top) * (value - low) / (high - low);
      for (let tick = 0; tick <= 4; tick++) {
        const value = low + (high - low) * tick / 4;
        if (index === 0) parts.push(line(left, y(value), right, y(value)));
        if (values.length) {
          const text = Number(value.toFixed(1)) + item.unit;
          parts.push(label(index ? right + 7 : left - 7, y(value) + 4, text, index ? "start" : "end"));
        }
      }

      let last;
      for (const [slot, value] of item.values) {
        if (last && slot === last[0] + 1) {
          const path = "M" + x(last[0]) + " " + y(last[1]) + " L" + x(slot) + " " + y(value);
          parts.push('<path d="' + path + '" fill="none" stroke="' + item.color + '" stroke-width="1.6"/>');
        }
        last = [slot, value];
      }
      for (const [slot, value] of item.values) {
        const time = String(Math.floor(slot / 6)).padStart(2, "0") + ":" + String(slot % 6 * 10).padStart(2, "0");
        const circle = (r, fill, css) => '<circle class="' + css + '" cx="' + x(slot) + '" cy="' + y(value) + '" r="' + r + '" fill="' + fill + '"/>';
        const caption = item.text + " " + Number(value.toFixed(1)) + item.unit;
        parts.push(tip("g", circle(8, "transparent", "") + circle(2.5, item.color, "point"), time + " · " + caption));
      }
    });
    return '<article class="history-graph">' + heading + chart(width, height, name, parts.join("")) + '</article>';
  }

  function weekly(days) {
    const parts = [];
    for (let hour = 0; hour <= 24; hour += 6) {
      const y = 167 - hour * 6;
      parts.push(line(4, y, 425, y), label(433, y + 4, hour + "시간", "start"));
    }
    days.forEach(({ date, usageMinutes }, index) => {
      const x = 34 + index * 60;
      const hasData = Number.isFinite(usageMinutes);
      const barHeight = hasData ? Math.max(3, Math.min(1440, usageMinutes) * 6 / 60) : 10;
      const bar = '<rect x="' + (x - 16) + '" y="' + (167 - barHeight) + '" width="32" height="' + barHeight +
        '" class="point" rx="4" fill="' + (hasData ? usageMinutes ? "#6899ef" : "#8492a7" : "#fff") +
        '"' + (hasData ? "" : ' stroke="#8492a7" stroke-dasharray="3 2"') + '/>';
      parts.push(label(x, 190, weekdays[data.weekday(date)]), tip("g", bar, dayLabel(date) + " · " + duration(usageMinutes)));
    });
    return chart(482, 202, "요일별 동아리방 사용 시간", parts.join(""));
  }

  function calendar(days, bounds) {
    const headings = weekdays.map((day) => '<span>' + day + '</span>').join("");
    const filler = '<span aria-hidden="true"></span>'.repeat(data.weekday(days[0].date));
    const cells = days.map(({ date, usageMinutes }) => {
      const level = usageMinutes === 0 ? 0 : 1 + bounds.filter((hours) => usageMinutes >= 60 * hours).length;
      const css = Number.isFinite(usageMinutes) ? "level-" + level : "missing";
      const caption = dayLabel(date) + " · " + duration(usageMinutes);
      return '<button type="button" class="' + css + '" data-tip="' + caption + '" aria-label="' + caption + '">' + Number(date.slice(-2)) + '</button>';
    }).join("");
    const [low, medium, high] = bounds;
    return '<div class="calendar" aria-label="일별 동아리방 사용 시간">' + headings + filler + cells + '</div>' + legend([
      ["사용 없음", "", "level-0"], [low + "시간 미만", "", "level-1"], [low + "~" + medium + "시간", "", "level-2"],
      [medium + "~" + high + "시간", "", "level-3"], [high + "시간 이상", "", "level-4"], ["데이터 없음", "", "missing"],
    ]);
  }

  window.ZZANGBOARD_CHARTS = { dayLabel, duration, empty, historyChart, weekly, calendar, weekdays };
})();
