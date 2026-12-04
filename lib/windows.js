// 5-hour usage windows and weekly totals.
// Shared by the page (the builder inlines this file into it) and the Node tests,
// so the tested code is the code the page runs. Local time throughout.
//
// The window rule (the same idea as ccusage-style tools):
//   - Replies are taken in time order.
//   - A reply at or after the end of the current window opens a new window.
//   - A window starts at that reply's time rounded down to the whole hour,
//     and ends exactly 5 hours later. The end is exclusive: a reply at the end
//     time opens the next window.
//   - Gaps with no replies have no windows.
// Weeks start on Monday at 00:00 local time.
(function (root) {
  'use strict';
  const HOUR = 36e5;

  const hourFloor = ts => { const d = new Date(ts); d.setMinutes(0, 0, 0); return d.getTime(); };
  const weekStart = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); };
  const nextWeek = ws => { const d = new Date(ws); d.setDate(d.getDate() + 7); return d.getTime(); };

  // ts: ascending times in ms. include(k): row filter. Returns windows with their row indexes.
  function windows(ts, include, hours) {
    const len = (hours || 5) * HOUR, out = [];
    let cur = null;
    for (let k = 0; k < ts.length; k++) {
      if (include && !include(k)) continue;
      const t = ts[k];
      if (!cur || t >= cur.end) { const s = hourFloor(t); cur = { start: s, end: s + len, first: t, last: t, rows: [] }; out.push(cur); }
      cur.rows.push(k); cur.last = t;
    }
    return out;
  }

  // Sum value(k) per Monday-start week, for every week from the first to the last
  // included row (weeks with no use are 0). Returns [{ start, end, total, n }].
  function weekTotals(ts, value, include, fromTs, toTs) {
    const map = new Map();
    for (let k = 0; k < ts.length; k++) {
      if (include && !include(k)) continue;
      const w = weekStart(ts[k]); let e = map.get(w); if (!e) map.set(w, e = { total: 0, n: 0 }); e.total += value(k); e.n++;
    }
    const out = [];
    if (fromTs === undefined || toTs === undefined) { if (!map.size) return out; fromTs = Math.min(...map.keys()); toTs = Math.max(...map.keys()); }
    for (let w = weekStart(fromTs); w <= toTs; w = nextWeek(w)) { const e = map.get(w) || { total: 0, n: 0 }; out.push({ start: w, end: nextWeek(w), total: e.total, n: e.n }); }
    return out;
  }

  function median(a) {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // "Typical week" = median total of the full weeks: weeks that start on or after the
  // first log day (so the logs cover all of it) and end on or before the current week's start.
  function typicalWeek(weeks, firstTs, asOf) {
    const d = new Date(firstTs); d.setHours(0, 0, 0, 0);
    const first = d.getTime(), thisWeek = weekStart(asOf);
    const full = weeks.filter(w => w.start >= first && w.end <= thisWeek);
    return { median: median(full.map(w => w.total)), full: full.length };
  }

  const api = { HOUR, hourFloor, weekStart, nextWeek, windows, weekTotals, median, typicalWeek };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Windows = api;
})(this);
