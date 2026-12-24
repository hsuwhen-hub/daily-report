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
  const bars = r.timestamp.map((t, i) => [t, closes[i]]).filter(([, c]) => c != null);
  if (bars.length < 2) throw new Error('資料不足兩天');
  const [, prev] = bars.at(-2);
  const [t, price] = bars.at(-1);
  const change = price - prev;
  return { name, price, change, changePct: (change / prev) * 100, date: new Date((t + (r.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10), digits, unit };
}

export function parseTaiex(rows) {
  const last = rows.at(-1);
  const price = toNum(last.TAIEX);
  const change = toNum(last.Change);
  return { date: toISODate(last.Date), quote: { name: '加權指數', price, change, changePct: (change / (price - change)) * 100 }, turnover: toNum(last.TradeValue) };
}

export function parseTpex(rows) {
  const last = rows.at(-1);
  const price = toNum(last.Close);
  const change = toNum(last.Change);
  return { date: toISODate(last.Date), quote: { name: '櫃買指數', price, change, changePct: (change / (price - change)) * 100 } };
}

// 只取上市類股價格指數，不含報酬指數與主題指數；水泥窯製、塑膠化工等是合併類，與細項重複
const COMBINED = ['水泥窯製', '塑膠化工', '機電', '化學生技醫療'];
export function parseSectors(rows) {
  const out = [];
  for (const r of rows) {
    const m = r['指數'].trim().match(/^(.+)類指數$/);
    if (!m || COMBINED.includes(m[1])) continue;
    const pct = Math.abs(parseFloat(r['漲跌百分比']));
    if (!Number.isFinite(pct)) continue;
    out.push({ name: m[1], changePct: r['漲跌'].includes('-') ? -pct : pct });
  }
  if (!out.length) throw new Error('找不到類股指數');
  return out.sort((a, b) => b.changePct - a.changePct);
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
