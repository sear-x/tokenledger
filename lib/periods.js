// Date ranges, previous-period deltas and the month-end projection.
// Shared by the page (the builder inlines this file into it) and the Node tests,
// so the tested code is the code the page runs. Local time throughout.
(function (root) {
  'use strict';
  const DAY = 864e5;
  const dayStart = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
  const monthStart = ts => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
  const nextMonthStart = ts => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); };

  // A preset gives the current range [start, end] and the previous range of the same
  // length [prevStart, prevEnd). prevOk is true only when the logs cover the whole
  // previous range, so a delta is never computed against a half-empty period.
  function rangeFor(preset, asOf, firstTs) {
    const today = dayStart(asOf), first = dayStart(firstTs);
    let start, prevStart = null, prevEnd = null;
    if (preset === '7d' || preset === '30d') {
      const n = preset === '7d' ? 7 : 30;
      start = addDays(today, -(n - 1));
      prevStart = addDays(start, -n); prevEnd = start;
    } else if (preset === 'month') {
      start = monthStart(asOf);
      prevStart = monthStart(addDays(start, -1));
      prevEnd = Math.min(prevStart + (asOf - start), start); // same elapsed span of last month
    } else { // 'all'
      start = first;
    }
    const prevOk = prevStart !== null && prevStart >= first;
    return { preset, start, end: asOf, prevStart, prevEnd, prevOk };
  }

  // Relative change; null when there is nothing fair to compare with.
  function delta(cur, prev) {
    if (prev === null || prev === undefined || !isFinite(prev) || prev === 0) return null;
    return (cur - prev) / prev;
  }

  // Projected month-end cost:
  //   projected = month-to-date cost + rate x days left in the month
  //   rate      = cost in the last 14 days / 14   (fewer days if the logs are younger)
  //   days left = (start of next month - as-of time) / 24 h, fractional
  // `include(k)` selects rows (filters); ts[k] in ms, cost[k] in USD.
  function project(ts, cost, include, asOf, firstTs, windowDays) {
    windowDays = windowDays || 14;
    const ms = monthStart(asOf), me = nextMonthStart(asOf);
    const wStart = Math.max(asOf - windowDays * DAY, dayStart(firstTs));
    const span = Math.max(0, (asOf - wStart) / DAY);
    let mtd = 0, win = 0;
    for (let k = 0; k < ts.length; k++) {
      if (!include(k) || ts[k] > asOf) continue;
      if (ts[k] >= ms) mtd += cost[k];
      if (ts[k] >= wStart) win += cost[k];
    }
    const rate = span > 0 ? win / span : 0;
    const remaining = (me - asOf) / DAY;
    return { mtd, rate, span, remaining, projected: mtd + rate * remaining, monthStart: ms, monthEnd: me, daysInMonth: Math.round((me - ms) / DAY) };
  }

  const api = { DAY, dayStart, addDays, monthStart, nextMonthStart, rangeFor, delta, project };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Periods = api;
})(this);
