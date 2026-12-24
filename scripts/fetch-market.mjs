// 抓取市場數據與新聞標題，存成 market/日期.json。個別來源失敗時記在 missing，不中斷其他來源。
import { readdir } from 'node:fs/promises';
import { taipeiDate, readJSON, writeJSON } from './lib.mjs';
import { get, pause } from './http.mjs';
import { parseYahoo, parseTwseIndex, parseTpex, parseInstitutions, parseRSS, parseValuation, percentile, parseMargin, parseBreadth, parseForeignFutures, parseTaiexMonth, parseStockFlows, parseRevenue, parseEarnings, exTsmc, adrPremium } from './parse.mjs';

const GLOBAL = [['^GSPC', '標普 500'], ['^IXIC', '那斯達克'], ['^DJI', '道瓊'], ['^SOX', '費城半導體'], ['TSM', '台積電 ADR'], ['^STOXX50E', '歐洲 STOXX 50'], ['^N225', '日經 225'], ['^KS11', '韓國 KOSPI'], ['^HSI', '香港恆生'], ['000001.SS', '上證指數']];
const AI_TW = [['2330.TW', '台積電', 1], ['2317.TW', '鴻海', 1], ['2382.TW', '廣達', 1], ['2454.TW', '聯發科', 1], ['2308.TW', '台達電', 1], ['3711.TW', '日月光投控', 1]];
// 個股分析用這份清單，要增減股票只改 watchlist.json（目前支援上市股票與 ETF）
const { stocks: WATCH, criteria, asOf: watchAsOf } = await readJSON('market-config/watchlist.json');
const WATCH_QUOTES = WATCH.map(({ id, name }) => [`${id}.TW`, name, 2]);
const AI_GLOBAL = [['NVDA', '輝達'], ['AMD', '超微'], ['AVGO', '博通'], ['MU', '美光'], ['ASML', '艾司摩爾 ADR'], ['MSFT', '微軟'], ['GOOGL', 'Alphabet'], ['AMZN', '亞馬遜'], ['META', 'Meta']];
const RATES = [['^IRX', '美國 3 個月期國庫券', 2, 'pt'], ['^FVX', '美國 5 年期公債', 2, 'pt'], ['^TNX', '美國 10 年期公債', 2, 'pt'], ['^TYX', '美國 30 年期公債', 2, 'pt']];
const COMMODITIES = [['GC=F', '黃金（美元／盎司）', 1], ['SI=F', '白銀（美元／盎司）', 2], ['HG=F', '銅（美元／磅）', 3], ['CL=F', '西德州原油（美元／桶）', 2], ['ZC=F', '玉米（美分／英斗）', 2], ['ZW=F', '小麥（美分／英斗）', 2], ['ZS=F', '黃豆（美分／英斗）', 2]];
const MACRO = [['TWD=X', '美元兌台幣', 3], ['JPY=X', '美元兌日圓', 2], ['DX-Y.NYB', '美元指數', 2], ['^VIX', '美股波動指數 VIX', 2], ['BTC-USD', '比特幣（美元）', 0]];
const NEWS = ['台股 產業 when:1d', '半導體 AI 供應鏈 when:1d', '美股 企業 when:1d', '全球 產業 投資 when:1d', '台積電 AI 需求 when:1d', '油價 中東 when:1d', '國際 地緣政治 關稅 when:1d', 'Fed 升息 利率 when:1d', '黃金 玉米 原物料 when:1d'];

const missing = [];
async function part(name, fn) {
  try { return await fn(); }
  catch (err) { missing.push(name); console.error(`::warning::${name}：${err.message}`); return null; }
}
const find = (list, name) => list.find((q) => q?.name === name);
const yahoo = (list) => Promise.all(list.map(([symbol, name, digits, unit]) => part(name, async () =>
  parseYahoo(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`), { name, digits, unit }))));

// 證交所要指定日期查詢，從今天往回找最近的交易日（農曆年連假最長約 12 天）
async function latestTwse() {
  for (let back = 0; back < 15; back++) {
    const day = taipeiDate(new Date(Date.now() - back * 86400000)).replaceAll('-', '');
    const r = parseTwseIndex(await get(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${day}&type=IND&response=json`));
    if (r) return r;
    await pause(1500);
  }
  throw new Error('15 天內找不到交易日');
}
async function taiwan() {
  const twse = await part('加權指數與類股', latestTwse);
  const inst = twse && await part('三大法人', async () => {
    const r = parseInstitutions(await get(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${twse.date.replaceAll('-', '')}&response=json`));
    if (r.date !== twse.date) throw new Error(`日期不符：${r.date}`);
    return r.rows;
  });
  const tpex = await part('櫃買指數', async () => {
    const r = parseTpex(await get('https://www.tpex.org.tw/openapi/v1/tpex_index'));
    if (twse && r.date !== twse.date) throw new Error(`日期不符：${r.date}`);
    return r;
  });
  return { twse, inst, tpex };
}

const TWSE = 'https://www.twse.com.tw/rwd/zh';
const compact = (d) => d.replaceAll('-', '');
const date = taipeiDate();

// 前一份市場檔，用來沿用已抓過的歷史，減少對證交所的請求
async function previous() {
  const files = (await readdir('market')).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f) && f < `${date}.json`).sort();
  return files.length ? readJSON(`market/${files.at(-1)}`) : {};
}

// 個股：法人五日買賣超、月營收、累計獲利、本益比與自己過去五年比較
async function stockDetail(days, perStock, known, quotes) {
  const ids = WATCH.map((w) => w.id);
  const stockFlows = await part('個股法人買賣超', async () => {
    const out = {};
    for (const d of days) {
      if (known[d] && ids.every((id) => known[d][id])) { out[d] = known[d]; continue; }
      const r = parseStockFlows(await get(`${TWSE}/fund/T86?date=${compact(d)}&selectType=ALLBUT0999&response=json`), ids);
      if (r.date !== d) throw new Error(`日期不符：${r.date}`);
      out[d] = r.stocks;
      await pause(1500);
    }
    return out;
  });
  const revenue = await part('個股月營收', async () => parseRevenue(await get('https://openapi.twse.com.tw/v1/opendata/t187ap05_L'), ids)) ?? {};
  const earnings = await part('個股獲利', async () => parseEarnings(await get('https://openapi.twse.com.tw/v1/opendata/t187ap14_L'), ids)) ?? {};
  const history = Object.values(await readJSON('market-config/pe-history.json', {}));
  const stocks = WATCH.map(({ id, name, industry, why, type }) => {
    const past = history.map((m) => m[id]).filter((n) => n != null).sort((a, b) => a - b);
    const now = perStock[id] ?? null;
    const flow = stockFlows && Object.values(stockFlows).map((d) => d[id]);
    const sum = (key) => flow.reduce((t, f) => t + f[key], 0);
    return { id, name, industry, why, type: type ?? 'stock', quote: find(quotes, name) ?? null, revenue: revenue[id] ?? null, earnings: earnings[id] ?? null,
      valuation: now && { ...now, months: past.length, median: past.length ? past[past.length >> 1] : null, percentile: past.length && now.pe != null ? percentile(past, now.pe) : null },
      flow: flow?.length ? { days: flow.length, foreign: sum('foreign'), trust: sum('trust'), total: sum('total') } : null };
  });
  return { stockFlows, stocks, watch: { criteria, asOf: watchAsOf } };
}

// 資金動向、估值、漲跌家數。證交所的請求要依序並間隔，太快會被擋
async function taiwanDetail(twDate, quotes) {
  const before = await previous();
  const history = await part('加權指數歷史', async () => {
    const old = await readJSON('market-config/taiex.json', []);
    const months = [new Date(Date.parse(twDate) - 31 * 86400000).toISOString().slice(0, 7), twDate.slice(0, 7)];
    const fresh = [];
    for (const m of new Set(months)) { fresh.push(...parseTaiexMonth(await get(`${TWSE}/afterTrading/FMTQIK?date=${compact(m)}01&response=json`))); await pause(1500); }
    const merged = [...new Map([...old, ...fresh].map((d) => [d.date, d])).values()].sort((a, b) => a.date.localeCompare(b.date));
    await writeJSON('market-config/taiex.json', merged);
    return merged;
  });
  const days = (history ?? []).filter((d) => d.date <= twDate).slice(-10).map((d) => d.date);
  const flows = await part('法人十日買賣超', async () => {
    const known = new Map((before.flows ?? []).map((f) => [f.date, f]));
    const out = [];
    for (const d of days) {
      if (!known.has(d)) {
        const r = parseInstitutions(await get(`${TWSE}/fund/BFI82U?type=day&dayDate=${compact(d)}&response=json`));
        if (r.date !== d) throw new Error(`日期不符：${r.date}`);
        known.set(d, { date: d, foreign: r.rows[0].net, trust: r.rows[1].net, dealer: r.rows[2].net });
        await pause(1500);
      }
      out.push(known.get(d));
    }
    return out;
  });
  const margin = await part('融資餘額', async () => {
    const at = async (d) => { const r = parseMargin(await get(`${TWSE}/marginTrading/MI_MARGN?date=${compact(d)}&selectType=MS&response=json`)); await pause(1500); return r; };
    const now = await at(twDate);
    const then = days.length === 10 ? await at(days[0]) : null;
    return { ...now, since: then?.date ?? null, changePct: then ? (now.value / then.value - 1) * 100 : null };
  });
  const breadth = await part('漲跌家數', async () => { const r = parseBreadth(await get(`${TWSE}/afterTrading/MI_INDEX?date=${compact(twDate)}&type=MS&response=json`)); await pause(1500); return r; });
  let perStock = {};
  const valuation = await part('台股估值', async () => {
    const now = parseValuation(await get(`${TWSE}/afterTrading/BWIBBU_d?date=${compact(twDate)}&selectType=ALL&response=json`));
    if (!now) throw new Error('沒有資料');
    perStock = now.stocks;
    const past = await readJSON('market-config/valuation-history.json', []);
    const compare = (key) => ({ now: now[key], median: past.length ? [...past.map((p) => p[key])].sort((a, b) => a - b)[past.length >> 1] : null, percentile: past.length ? percentile(past.map((p) => p[key]), now[key]) : null });
    return { date: now.date, months: past.length, pe: compare('pe'), pb: compare('pb'), yield: compare('yield'), tsmcPe: compare('tsmcPe') };
  });
  const futures = await part('外資期貨部位', async () => {
    const now = parseForeignFutures(await get('https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate'));
    return [...(before.futures ?? []).filter((f) => f.date !== now.date), now].slice(-10);
  });
  const stocks = await stockDetail(days.slice(-5), perStock, before.stockFlows ?? {}, quotes);
  return { flows, margin, breadth, valuation, futures, ...stocks };
}

const [{ twse, inst, tpex }, aiTw, watchQuotes, aiGlobal, global, rates, commodities, macro, news] = await Promise.all([
  taiwan(), yahoo(AI_TW), yahoo(WATCH_QUOTES), yahoo(AI_GLOBAL), yahoo(GLOBAL), yahoo(RATES), yahoo(COMMODITIES), yahoo(MACRO),
  Promise.all(NEWS.map((q) => part(`新聞（${q.split(' ')[0]}）`, async () =>
    parseRSS(await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, 'text'), 6)))),
]);

const detail = twse ? await taiwanDetail(twse.date, watchQuotes) : {};
const tsmc = find(aiTw, '台積電');
const weight = await readJSON('market-config/tsmc-weight.json');
const rest = twse && tsmc?.date === twse.date ? { ...exTsmc({ taiex: twse.taiex, tsmc, pointPerDollar: weight.pointPerDollar }), weightPct: weight.weightPct, asOf: weight.asOf } : null;
const adr = find(global, '台積電 ADR'), usdtwd = find(macro, '美元兌台幣');
const adrGap = adr && usdtwd && tsmc ? { ...adrPremium({ adr: adr.price, usdtwd: usdtwd.price, tsmc: tsmc.price }), adrDate: adr.date, twDate: tsmc.date } : null;

const out = {
  date, fetchedAt: new Date().toISOString(),
  twDate: twse?.date ?? tpex?.date ?? null,
  tw: [twse?.taiex, tpex?.quote].filter(Boolean),
  ...detail, exTsmc: rest, adr: adrGap,
  institutions: inst, sectors: twse?.sectors ?? null, aiTw: aiTw.filter(Boolean), aiGlobal: aiGlobal.filter(Boolean), global: global.filter(Boolean), rates: rates.filter(Boolean), commodities: commodities.filter(Boolean), macro: macro.filter(Boolean), missing,
  headlines: news.filter(Boolean).flat().filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i),
};
if (!out.tw.length && !out.global.length) throw new Error('所有市場數據都抓不到，停止產生');
await writeJSON(`market/${date}.json`, out);
console.log(`market/${date}.json 完成，缺少 ${missing.length} 項`);
