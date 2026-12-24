// 抓取市場數據與新聞標題，存成 market/日期.json。個別來源失敗時記在 missing，不中斷其他來源。
import { taipeiDate, writeJSON } from './lib.mjs';
import { parseYahoo, parseTwseIndex, parseTpex, parseInstitutions, parseRSS } from './parse.mjs';

const GLOBAL = [['^GSPC', '標普 500'], ['^IXIC', '那斯達克'], ['^DJI', '道瓊'], ['^SOX', '費城半導體'], ['TSM', '台積電 ADR'], ['^STOXX50E', '歐洲 STOXX 50'], ['^N225', '日經 225'], ['^KS11', '韓國 KOSPI'], ['^HSI', '香港恆生'], ['000001.SS', '上證指數']];
const AI_TW = [['2330.TW', '台積電', 0], ['2317.TW', '鴻海', 1], ['2382.TW', '廣達', 1], ['2454.TW', '聯發科', 0], ['2308.TW', '台達電', 0], ['3711.TW', '日月光投控', 1]];
const AI_GLOBAL = [['NVDA', '輝達'], ['AMD', '超微'], ['AVGO', '博通'], ['MU', '美光'], ['ASML', '艾司摩爾 ADR'], ['MSFT', '微軟'], ['GOOGL', 'Alphabet'], ['AMZN', '亞馬遜'], ['META', 'Meta']];
const RATES = [['^IRX', '美國 3 個月期國庫券', 2, 'pt'], ['^FVX', '美國 5 年期公債', 2, 'pt'], ['^TNX', '美國 10 年期公債', 2, 'pt'], ['^TYX', '美國 30 年期公債', 2, 'pt']];
const COMMODITIES = [['GC=F', '黃金（美元／盎司）', 1], ['SI=F', '白銀（美元／盎司）', 2], ['HG=F', '銅（美元／磅）', 3], ['CL=F', '西德州原油（美元／桶）', 2], ['ZC=F', '玉米（美分／英斗）', 2], ['ZW=F', '小麥（美分／英斗）', 2], ['ZS=F', '黃豆（美分／英斗）', 2]];
const MACRO = [['TWD=X', '美元兌台幣', 3], ['JPY=X', '美元兌日圓', 2], ['DX-Y.NYB', '美元指數', 2], ['^VIX', '美股波動指數 VIX', 2], ['BTC-USD', '比特幣（美元）', 0]];
const NEWS = ['台股 產業 when:1d', '半導體 AI 供應鏈 when:1d', '美股 企業 when:1d', '全球 產業 投資 when:1d', '台積電 AI 需求 when:1d', '油價 中東 when:1d', '國際 地緣政治 關稅 when:1d', 'Fed 升息 利率 when:1d', '黃金 玉米 原物料 when:1d'];

async function get(url, as = 'json') {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000 * attempt));
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; daily-report)' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res[as]();
    } catch (err) { last = err; }
  }
  throw last;
}

const missing = [];
async function part(name, fn) {
  try { return await fn(); }
  catch (err) { missing.push(name); console.error(`::warning::${name}：${err.message}`); return null; }
}
const yahoo = (list) => Promise.all(list.map(([symbol, name, digits, unit]) => part(name, async () =>
  parseYahoo(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`), { name, digits, unit }))));

// 證交所要指定日期查詢，從今天往回找最近的交易日（農曆年連假最長約 12 天）
async function latestTwse() {
  for (let back = 0; back < 15; back++) {
    const day = taipeiDate(new Date(Date.now() - back * 86400000)).replaceAll('-', '');
    const r = parseTwseIndex(await get(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${day}&type=IND&response=json`));
    if (r) return r;
    await new Promise((ok) => setTimeout(ok, 1500));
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

const [{ twse, inst, tpex }, aiTw, aiGlobal, global, rates, commodities, macro, news] = await Promise.all([
  taiwan(), yahoo(AI_TW), yahoo(AI_GLOBAL), yahoo(GLOBAL), yahoo(RATES), yahoo(COMMODITIES), yahoo(MACRO),
  Promise.all(NEWS.map((q) => part(`新聞（${q.split(' ')[0]}）`, async () =>
    parseRSS(await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, 'text'), 6)))),
]);

const date = taipeiDate();
const out = {
  date, fetchedAt: new Date().toISOString(),
  twDate: twse?.date ?? tpex?.date ?? null,
  tw: [twse?.taiex, tpex?.quote].filter(Boolean),
  institutions: inst, sectors: twse?.sectors ?? null, aiTw: aiTw.filter(Boolean), aiGlobal: aiGlobal.filter(Boolean), global: global.filter(Boolean), rates: rates.filter(Boolean), commodities: commodities.filter(Boolean), macro: macro.filter(Boolean), missing,
  headlines: news.filter(Boolean).flat().filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i),
};
if (!out.tw.length && !out.global.length) throw new Error('所有市場數據都抓不到，停止產生');
await writeJSON(`market/${date}.json`, out);
console.log(`market/${date}.json 完成，缺少 ${missing.length} 項`);
