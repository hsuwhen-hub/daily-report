// 判斷回顧：每份報告的預估，四週後對照加權指數實際漲跌
export const BAND = 3; // 漲跌在 3% 以內算「中性」
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const outcome = (pct) => (pct > BAND ? '偏多' : pct < -BAND ? '偏保守' : '中性');

export function review(forecasts, closes) {
  const days = [...closes].sort((a, b) => a.date.localeCompare(b.date));
  const items = forecasts.map(({ date, twDate, stance }) => {
    const base = days.findLast((d) => d.date <= twDate);
    if (!base) return null;
    const due = addDays(twDate, 28);
    const end = days.find((d) => d.date >= due);
    const now = end ?? days.at(-1);
    const pct = (now.close / base.close - 1) * 100;
    return { date, stance, due, done: Boolean(end), pct, hit: end ? outcome(pct) === stance : null };
  }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
  const done = items.filter((i) => i.done);
  return { band: BAND, total: done.length, hits: done.filter((i) => i.hit).length, nextDue: items.filter((i) => !i.done).at(-1)?.due ?? null, items: items.slice(0, 40) };
}
