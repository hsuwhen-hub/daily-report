// 抓取市場數據與新聞標題，存成 market/日期.json。個別來源失敗時記在 missing，不中斷其他來源。
import { taipeiDate, writeJSON } from './lib.mjs';
import { parseYahoo, parseTaiex, parseTpex, parseSectors, parseInstitutions, parseRSS } from './parse.mjs';

const GLOBAL = [['^GSPC', '標普 500'], ['^IXIC', '那斯達克'], ['^DJI', '道瓊'], ['^SOX', '費城半導體'], ['TSM', '台積電 ADR'], ['^STOXX50E', '歐洲 STOXX 50'], ['^N225', '日經 225'], ['^KS11', '韓國 KOSPI'], ['^HSI', '香港恆生'], ['000001.SS', '上證指數']];
const MACRO = [['TWD=X', '美元兌台幣', 3], ['JPY=X', '美元兌日圓', 2], ['DX-Y.NYB', '美元指數', 2], ['^TNX', '美國 10 年期殖利率（%）', 2, 'pt'], ['GC=F', '黃金（美元／盎司）', 1], ['CL=F', '西德州原油（美元／桶）', 2], ['HG=F', '銅（美元／磅）', 3], ['BTC-USD', '比特幣（美元）', 0]];
const NEWS = ['台股 產業 when:1d', '半導體 AI 供應鏈 when:1d', '美股 企業 when:1d', '全球 產業 投資 when:1d'];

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

const [taiex, tpex, sectors, inst, global, macro, news] = await Promise.all([
  part('加權指數', async () => parseTaiex(await get('https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK'))),
  part('櫃買指數', async () => parseTpex(await get('https://www.tpex.org.tw/openapi/v1/tpex_index'))),
  part('台股類股', async () => parseSectors(await get('https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX'))),
  part('三大法人', async () => parseInstitutions(await get('https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json'))),
  yahoo(GLOBAL),
  yahoo(MACRO),
  Promise.all(NEWS.map((q) => part(`新聞（${q.split(' ')[0]}）`, async () =>
    parseRSS(await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, 'text'), 6)))),
]);

const date = taipeiDate();
const out = {
  date, fetchedAt: new Date().toISOString(),
  twDate: taiex?.date ?? tpex?.date ?? null,
  tw: [taiex?.quote, tpex?.quote].filter(Boolean),
  turnover: taiex?.turnover ?? null,
  // 法人資料若不是同一個交易日就不放，避免日期對不起來
  institutions: inst && (!taiex || inst.date === taiex.date) ? inst.rows : null,
  sectors, global: global.filter(Boolean), macro: macro.filter(Boolean), missing,
  headlines: news.filter(Boolean).flat().filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i),
};
if (!out.tw.length && !out.global.length) throw new Error('所有市場數據都抓不到，停止產生');
await writeJSON(`market/${date}.json`, out);
console.log(`market/${date}.json 完成，缺少 ${missing.length} 項`);
