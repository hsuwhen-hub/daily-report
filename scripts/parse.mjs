// 各資料來源的解析，與網路抓取分開，方便測試

export const toNum = (s) => {
  const n = typeof s === 'number' ? s : parseFloat(String(s ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n)) throw new Error(`不是數字：${s}`);
  return n;
};

// 1151223 或 115/12/23 或 20261223 -> 2026-12-23
export function toISODate(s) {
  const d = String(s).replace(/\D/g, '');
  const year = d.length === 7 ? Number(d.slice(0, 3)) + 1911 : Number(d.slice(0, 4));
  const rest = d.slice(-4);
  if (d.length !== 7 && d.length !== 8) throw new Error(`看不懂的日期：${s}`);
  return `${year}-${rest.slice(0, 2)}-${rest.slice(2)}`;
}

export function parseYahoo(json, { name, digits, unit }) {
  const r = json.chart?.result?.[0];
  if (!r) throw new Error(json.chart?.error?.description ?? '沒有資料');
  const closes = r.indicators.quote[0].close;
  const day = (t) => new Date((t + (r.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10);
  // 亞洲市場當天的收盤價常晚一步才補上，先用同一天的最後成交價
  const last = r.timestamp.length - 1;
  if (closes[last] == null && r.meta.regularMarketPrice && day(r.meta.regularMarketTime) === day(r.timestamp[last])) closes[last] = r.meta.regularMarketPrice;
  const bars = r.timestamp.map((t, i) => [t, closes[i]]).filter(([, c]) => c != null);
  if (bars.length < 2) throw new Error('資料不足兩天');
  const [, prev] = bars.at(-2);
  const [t, price] = bars.at(-1);
  const change = price - prev;
  const [, first] = bars[0]; // 抓取範圍是一個月，第一筆就是約一個月前
  return { name, price, change, monthChange: price - first, monthPct: (price / first - 1) * 100, changePct: (change / prev) * 100, date: day(t), digits, unit };
}

export function parseTpex(rows) {
  const last = rows.at(-1);
  const price = toNum(last.Close);
  const change = toNum(last.Change);
  return { date: toISODate(last.Date), quote: { name: '櫃買指數', price, change, changePct: (change / (price - change)) * 100 } };
}

// 證交所當日指數表。只取類股價格指數；合併類與細項重複，不列入
const COMBINED = ['水泥窯製', '塑膠化工', '機電', '化學生技醫療', '電子工業'];
export function parseTwseIndex(json) {
  const rows = (json.tables ?? []).find((t) => t.title?.includes('價格指數(臺灣證券交易所)'))?.data;
  if (json.stat !== 'OK' || !rows?.length) return null; // 休市日
  const parsed = rows.map(([name, close, sign, points, pct]) => {
    const s = sign.replace(/<[^>]*>/g, '').includes('-') ? -1 : 1;
    const abs = (v) => Math.abs(parseFloat(String(v).replace(/,/g, '')));
    return { name: name.trim(), price: abs(close), change: s * abs(points), changePct: s * abs(pct) };
  }).filter((r) => Number.isFinite(r.price) && Number.isFinite(r.changePct) && Number.isFinite(r.change));
  const taiex = parsed.find((r) => r.name === '發行量加權股價指數');
  const sectors = parsed.filter((r) => r.name.endsWith('類指數'))
    .map((r) => ({ name: r.name.slice(0, -3), changePct: r.changePct || 0 }))
    .filter((r) => !COMBINED.includes(r.name)).sort((a, b) => b.changePct - a.changePct);
  if (!taiex || !sectors.length) throw new Error('證交所指數表格式改變');
  return { date: toISODate(json.date), taiex: { ...taiex, name: '加權指數' }, sectors };
}

export function parseInstitutions(json) {
  if (json.stat !== 'OK') throw new Error(json.stat ?? '沒有資料');
  const net = (test) => json.data.filter((r) => test(r[0])).reduce((sum, r) => sum + toNum(r[3]), 0);
  const rows = [
    { name: '外資', net: net((n) => n.startsWith('外資')) },
    { name: '投信', net: net((n) => n.startsWith('投信')) },
    { name: '自營商', net: net((n) => n.startsWith('自營商')) },
  ];
  return { date: toISODate(json.date), rows };
}

const unescape = (s) => s.replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export function parseRSS(xml, limit) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, limit).map(([, item]) => {
    const field = (t) => unescape(item.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1].trim() ?? '');
    return { title: field('title'), url: field('link'), published: field('pubDate') };
  });
}
