import test from 'node:test';
import assert from 'node:assert/strict';
import { review } from '../scripts/review.mjs';
import { parseStockFlows, parseRevenue, parseEarnings, parseValuation, percentile, parseMargin, parseBreadth, parseForeignFutures, exTsmc, adrPremium, parseYahoo, parseTwseIndex, parseInstitutions, parseRSS, toISODate } from '../scripts/parse.mjs';
import { validateContent, FOCUS_AREAS, HEALTH_TOPICS } from '../scripts/validate.mjs';
import { decodeSubscriptions, buildPayload } from '../scripts/push-lib.mjs';

test('日期：民國與西元', () => {
  assert.equal(toISODate('1151223'), '2026-12-23');
  assert.equal(toISODate('115/12/23'), '2026-12-23');
  assert.equal(toISODate('20261223'), '2026-12-23');
});
test('Yahoo：略過空值並算出漲跌幅', () => {
  const q = parseYahoo({ chart: { result: [{ meta: { gmtoffset: 0 }, timestamp: [0, 86400, 172800], indicators: { quote: [{ close: [100, null, 110] }] } }] } }, { name: 'x' });
  assert.equal(q.change, 10); assert.equal(q.changePct, 10); assert.equal(q.date, '1970-01-03');
});
test('Yahoo：當天收盤還沒補上時用最後成交價', () => {
  const q = parseYahoo({ chart: { result: [{ meta: { gmtoffset: 0, regularMarketPrice: 120, regularMarketTime: 90000 }, timestamp: [0, 86400], indicators: { quote: [{ close: [100, null] }] } }] } }, { name: 'x' });
  assert.equal(q.price, 120); assert.equal(q.date, '1970-01-02');
});
test('證交所指數表：處理正負號、排除合併類、休市日回傳 null', () => {
  const up = "<p style ='color:red'>+</p>", down = "<p style ='color:green'>-</p>";
  const r = parseTwseIndex({ stat: 'OK', date: '20261224', tables: [{}, { title: '115年12月24日 價格指數(臺灣證券交易所)', data: [
    ['發行量加權股價指數', '38,040.02', up, '768.89', '2.06', ''], ['水泥類指數', '100', down, '0.5', '-0.50', ''],
    ['半導體類指數', '1,306.13', up, '27.68', '2.17', ''], ['機電類指數', '1', up, '1', '9', ''], ['其他類指數', '--', '', '--', '--', '']] }] });
  assert.equal(r.taiex.change, 768.89); assert.equal(r.date, '2026-12-24');
  assert.deepEqual(r.sectors, [{ name: '半導體', changePct: 2.17 }, { name: '水泥', changePct: -0.5 }]);
  assert.equal(parseTwseIndex({ stat: '很抱歉，沒有符合條件的資料!' }), null);
});
test('三大法人合併細項，不重複計算合計', () => {
  const r = parseInstitutions({ stat: 'OK', date: '20261223', data: [['自營商(自行買賣)', '', '', '100'], ['自營商(避險)', '', '', '-300'], ['投信', '', '', '50'], ['外資及陸資(不含外資自營商)', '', '', '1,000'], ['外資自營商', '', '', '0'], ['合計', '', '', '850']] });
  assert.deepEqual(r.rows.map((x) => x.net), [1000, 50, -200]);
});
test('RSS 解碼', () => {
  assert.deepEqual(parseRSS('<item><title>A &amp; B</title><link>https://a.b/?x=1&amp;y=2</link><pubDate>z</pubDate></item>', 5), [{ title: 'A & B', url: 'https://a.b/?x=1&y=2', published: 'z' }]);
});
test('分析內容沒有來源就擋下', () => {
  const item = { industry: 'a', headline: 'b', body: 'c', sources: [{ title: 't', url: 'https://x.y' }] };
  const ok = { date: '2026-12-25', title: 't', generatedAt: '2026-12-24T23:00:00Z', summary: ['s'], taiwan: [item], global: [item],
    focus: FOCUS_AREAS.map((area) => ({ ...item, area, impact: 'i', effect: '中性' })),
    health: HEALTH_TOPICS.map((topic) => ({ ...item, topic, effect: '中性' })),
    stocks: [{ id: '2330', headline: 'h', body: 'b', watch: 'w', strengths: ['s'], risks: ['r'], sources: item.sources }],
    outlook: { horizon: 'h', stance: '中性', confidence: '低', view: 'v', scenarios: [{ name: 'a', text: 'b' }, { name: 'a', text: 'b' }], signals: Array(4).fill({ name: 'n', reading: 'r', effect: '中性', why: 'w' }) },
    macro: { items: [{ ...item, topic: 'a' }] }, advice: [{ area: 'a', horizon: 'b', stance: '中性', view: 'v', reasons: ['r'], risks: ['k'], changeIf: 'c' }] };
  assert.deepEqual(validateContent(ok, '2026-12-25'), []);
  assert.equal(validateContent({ ...ok, global: [{ ...item, sources: [] }] }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, advice: [{ ...ok.advice[0], risks: [] }] }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, outlook: { ...ok.outlook, confidence: '高' } }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, focus: ok.focus.slice(1) }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, stocks: [{ ...ok.stocks[0], body: '目標價 100 元' }] }, '2026-12-25').length, 1);
  assert.equal(validateContent(ok, '2026-12-25', ['2330', '2317']).length, 1);
  assert.equal(validateContent({ ...ok, macro: undefined }, '2026-12-25').length, 1);
});
test('推播：訂閱碼來回轉換，內容標為無聲且網址完整', () => {
  const sub = { endpoint: 'https://p/1', keys: { p256dh: 'a', auth: 'b' } };
  assert.deepEqual(decodeSubscriptions(Buffer.from(JSON.stringify(sub)).toString('base64url') + '\n'), [sub]);
  assert.throws(() => decodeSubscriptions('abc'));
  const p = buildPayload({ date: '2026-12-25', title: 't', summary: ['s'] }, 'https://u.github.io/r/');
  assert.equal(p.notification.silent, true); assert.equal(p.notification.navigate, 'https://u.github.io/r/#/r/2026-12-25');
});
test('估值：依欄名取值、略過虧損公司，休市日回傳 null', () => {
  const r = parseValuation({ stat: 'OK', date: '20261224', fields: ['證券代號', '殖利率(%)', '本益比', '股價淨值比'], data: [['1', '1', '10', '1'], ['2', '3', '-', '2'], ['2330', '0.00', '1,020', '3']] });
  assert.equal(r.pe, 515); assert.equal(r.pb, 2); assert.equal(r.yield, 2); assert.equal(r.tsmcPe, 1020);
  assert.equal(parseValuation({ stat: '沒有符合條件的資料' }), null);
  assert.equal(percentile([1, 2, 3, 4], 3.5), 75);
});
test('融資、漲跌家數、外資期貨', () => {
  assert.equal(parseMargin({ stat: 'OK', date: '20261224', tables: [{ data: [['融資金額(仟元)', '', '', '', '1', '420,395,390']] }] }).value, 420395390000);
  assert.deepEqual(parseBreadth({ tables: [{}, { title: '漲跌證券數合計', data: [['上漲(漲停)', '5,024(48)', '651(18)'], ['下跌(跌停)', '1', '321(1)'], ['持平', '1', '105']] }] }), { up: 651, down: 321, flat: 105 });
  assert.equal(parseForeignFutures([{ Date: '20261223', ContractCode: '臺股期貨', Item: '外資及陸資', 'OpenInterest(Net)': '-98603' }]).net, -98603);
});
test('扣掉台積電與 ADR 價差', () => {
  const r = exTsmc({ taiex: { price: 110, change: 10 }, tsmc: { price: 12, change: 2 }, pointPerDollar: 4 });
  assert.equal(r.contribution, 8); assert.ok(Math.abs(r.restPct - 2 / 60 * 100) < 1e-9);
  assert.equal(adrPremium({ adr: 50, usdtwd: 30, tsmc: 250 }).premiumPct, 19.999999999999996);
});
test('判斷回顧：滿四週才計分，門檻 3%', () => {
  const closes = [{ date: '2026-01-02', close: 100 }, { date: '2026-01-05', close: 100 }, { date: '2026-01-30', close: 104 }];
  const r = review([{ date: '2026-01-03', twDate: '2026-01-02', stance: '偏多' }, { date: '2026-01-06', twDate: '2026-01-05', stance: '中性' }], closes);
  assert.equal(r.total, 1); assert.equal(r.hits, 1); assert.equal(r.items[0].done, false); assert.equal(r.nextDue, '2026-02-02');
});
test('個股：法人、月營收、累計獲利', () => {
  const fields = ['證券代號', '證券名稱', '外陸資買賣超股數(不含外資自營商)', '投信買賣超股數', '三大法人買賣超股數'];
  const f = parseStockFlows({ stat: 'OK', date: '20261224', fields, data: [['2330', '台積電 ', '3,014,681', '-1', '5']] }, ['2330', '9999']);
  assert.deepEqual(f.stocks, { 2330: { foreign: 3014681, trust: -1, total: 5 }, 9999: { foreign: 0, trust: 0, total: 0 } });
  const r = parseRevenue([{ 公司代號: '2330', 資料年月: '11511', '營業收入-當月營收': '561906541', '營業收入-去年同月增減(%)': '63.5', '營業收入-上月比較增減(%)': '-4.2', '累計營業收入-前期比較增減(%)': '45' }], ['2330']);
  assert.equal(r[2330].month, '2026-11'); assert.equal(r[2330].value, 561906541000);
  const e = parseEarnings([{ 公司代號: '2330', 年度: '115', 季別: '3', '基本每股盈餘(元)': '78.75', 營業收入: '100', 營業利益: '59' }], ['2330']);
  assert.equal(e[2330].operatingMargin, 59); assert.equal(e[2330].eps, 78.75);
});
