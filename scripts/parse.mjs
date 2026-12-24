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

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const optional = (s) => { const n = parseFloat(String(s).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };

// 證交所個股本益比表。欄位順序在不同年份可能不同，所以依欄名找
export function parseValuation(json) {
  if (json.stat !== 'OK' || !json.data?.length) return null; // 休市日
  const col = (name) => { const i = json.fields.findIndex((f) => f.startsWith(name)); if (i < 0) throw new Error(`本益比表缺少欄位：${name}`); return i; };
  const [id, pe, pb, dy] = ['證券代號', '本益比', '股價淨值比', '殖利率'].map(col);
  const pick = (i) => json.data.map((r) => optional(r[i])).filter((n) => n != null && n > 0);
  const tsmc = json.data.find((r) => r[id] === '2330');
  const stocks = Object.fromEntries(json.data.map((r) => [r[id], { pe: optional(r[pe]), pb: optional(r[pb]), yield: optional(r[dy]) }]));
  return { stocks, date: toISODate(json.date), pe: median(pick(pe)), pb: median(pick(pb)), yield: median(pick(dy)), tsmcPe: tsmc ? optional(tsmc[pe]) : null, tsmcPb: tsmc ? optional(tsmc[pb]) : null };
}

// 目前數值在歷史中的位置：0 最低、100 最高
export const percentile = (history, value) => Math.round((history.filter((h) => h < value).length / history.length) * 100);

export function parseMargin(json) {
  if (json.stat !== 'OK') throw new Error(json.stat ?? '沒有資料');
  const row = json.tables?.[0]?.data?.find((r) => r[0].startsWith('融資金額'));
  if (!row) throw new Error('找不到融資金額');
  return { date: toISODate(json.date), value: toNum(row[5]) * 1000 };
}

export function parseBreadth(json) {
  const rows = json.tables?.find((t) => t.title?.includes('漲跌證券數'))?.data;
  if (!rows) throw new Error('找不到漲跌家數');
  const count = (name) => toNum(rows.find((r) => r[0].startsWith(name))[2]);
  return { up: count('上漲'), down: count('下跌'), flat: count('持平') };
}

export function parseForeignFutures(rows) {
  const row = rows.find((r) => r.ContractCode === '臺股期貨' && r.Item.startsWith('外資'));
  if (!row) throw new Error('找不到外資臺股期貨');
  return { date: toISODate(row.Date), net: toNum(row['OpenInterest(Net)']) };
}

export function parseTaiexMonth(json) {
  if (json.stat !== 'OK') return [];
  return (json.data ?? []).map((r) => ({ date: toISODate(r[0]), close: toNum(r[4]) }));
}

// 台積電每變動 1 元，大盤約變動 pointPerDollar 點；扣掉它的影響後，推算其他股票的漲跌
export function exTsmc({ taiex, tsmc, pointPerDollar }) {
  const before = taiex.price - taiex.change;
  const tsmcBefore = tsmc.price - tsmc.change;
  const contribution = tsmc.change * pointPerDollar;
  return { contribution, restPct: ((taiex.change - contribution) / (before - tsmcBefore * pointPerDollar)) * 100 };
}

// 1 單位 ADR 等於 5 股
export const adrPremium = ({ adr, usdtwd, tsmc }) => ({ inTwd: (adr * usdtwd) / 5, premiumPct: ((adr * usdtwd) / 5 / tsmc - 1) * 100 });

// 三大法人買賣超股數（每檔股票）
export function parseStockFlows(json, ids) {
  if (json.stat !== 'OK') throw new Error(json.stat ?? '沒有資料');
  const col = (test) => { const i = json.fields.findIndex(test); if (i < 0) throw new Error('法人個股表格式改變'); return i; };
  const foreign = col((f) => f.startsWith('外陸資買賣超')), trust = col((f) => f.startsWith('投信買賣超')), total = col((f) => f.startsWith('三大法人買賣超'));
  const rows = new Map(json.data.map((r) => [r[0].trim(), r]));
  // 當天沒有法人進出的股票不會列在表上
  return { date: toISODate(json.date), stocks: Object.fromEntries(ids.map((id) => { const r = rows.get(id); return [id, r ? { foreign: toNum(r[foreign]), trust: toNum(r[trust]), total: toNum(r[total]) } : { foreign: 0, trust: 0, total: 0 }]; })) };
}

export function parseRevenue(rows, ids) {
  return Object.fromEntries(rows.filter((r) => ids.includes(r['公司代號'])).map((r) => [r['公司代號'], {
    month: `${Number(r['資料年月'].slice(0, -2)) + 1911}-${r['資料年月'].slice(-2)}`,
    value: toNum(r['營業收入-當月營收']) * 1000, yoy: toNum(r['營業收入-去年同月增減(%)']), mom: toNum(r['營業收入-上月比較增減(%)']), ytdYoy: toNum(r['累計營業收入-前期比較增減(%)']),
  }]));
}

// 財報是當年度到該季的累計數字
export function parseEarnings(rows, ids) {
  return Object.fromEntries(rows.filter((r) => ids.includes(r['公司代號'])).map((r) => {
    const revenue = toNum(r['營業收入']), profit = optional(r['營業利益']); // 金融業沒有營業利益
    return [r['公司代號'], { year: Number(r['年度']) + 1911, quarter: Number(r['季別']), eps: toNum(r['基本每股盈餘(元)']), operatingMargin: revenue && profit != null ? (profit / revenue) * 100 : null }];
  }));
}
