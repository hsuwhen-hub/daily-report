// 用十年週資料檢查各指標與加權指數的關係，寫入 site/relations.json。偶爾手動執行：npm run relations
import { writeJSON, taipeiDate } from './lib.mjs';
import { BAND } from './review.mjs';

const SYMBOLS = { 台積電: '2330.TW', 費城半導體: '^SOX', 美元兌台幣: 'TWD=X', '美國 10 年期殖利率': '^TNX', 黃金: 'GC=F', 銅: 'HG=F', 原油: 'CL=F', 玉米: 'ZC=F' };
const WEEKS = 4;

async function weekly(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=1wk`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; daily-report)' } });
  if (!res.ok) throw new Error(`${symbol} HTTP ${res.status}`);
  const r = (await res.json()).chart.result[0];
  const out = new Map();
  // 各市場的週起始時間不同，統一換成週序號
  r.timestamp.forEach((t, i) => { const c = r.indicators.quote[0].close[i]; if (c) out.set(Math.floor((t + 43200 - 4 * 86400) / 604800), c); });
  return out;
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
function corr(a, b) {
  const ma = mean(a), mb = mean(b);
  const sum = (f) => a.reduce((s, _, i) => s + f(a[i] - ma, b[i] - mb), 0);
  return sum((x, y) => x * y) / Math.sqrt(sum((x) => x * x) * sum((_, y) => y * y));
}
const round = (n, d = 2) => Number(n.toFixed(d));

const tw = await weekly('^TWII');
const items = [];
for (const [name, symbol] of Object.entries(SYMBOLS)) {
  const s = await weekly(symbol);
  const weeks = [...tw.keys()].filter((w) => s.has(w)).sort((a, b) => a - b);
  const change = (m, a, b) => (symbol === '^TNX' ? m.get(b) - m.get(a) : m.get(b) / m.get(a) - 1);
  const x = [], same = [], next = [];
  for (let i = WEEKS; i < weeks.length - WEEKS; i++) {
    x.push(change(s, weeks[i - WEEKS], weeks[i]));
    same.push(tw.get(weeks[i]) / tw.get(weeks[i - WEEKS]) - 1);
    next.push(tw.get(weeks[i + WEEKS]) / tw.get(weeks[i]) - 1);
  }
  items.push({ name, same: round(corr(x, same)), next: round(corr(x, next)) });
}
const w = [...tw.keys()].sort((a, b) => a - b);
const returns = w.slice(0, -WEEKS).map((k, i) => (tw.get(w[i + WEEKS]) / tw.get(k) - 1) * 100).sort((a, b) => a - b);
const at = (q) => round(returns[Math.floor(returns.length * q)], 1);
const share = (f) => round((returns.filter(f).length / returns.length) * 100, 0);
await writeJSON('site/relations.json', { asOf: taipeiDate(), samples: returns.length, upShare: round((returns.filter((r) => r > 0).length / returns.length) * 100, 0), p10: at(0.1), median: at(0.5), p90: at(0.9),
  bands: { 偏多: share((r) => r > BAND), 中性: share((r) => Math.abs(r) <= BAND), 偏保守: share((r) => r < -BAND) }, items });
