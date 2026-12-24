import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYahoo, parseTwseIndex, parseInstitutions, parseRSS, toISODate } from '../scripts/parse.mjs';
import { validateContent, FOCUS_AREAS } from '../scripts/validate.mjs';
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
    outlook: { horizon: 'h', stance: '中性', confidence: '低', view: 'v', scenarios: [{ name: 'a', text: 'b' }, { name: 'a', text: 'b' }], signals: Array(4).fill({ name: 'n', reading: 'r', effect: '中性', why: 'w' }) },
    macro: { items: [{ ...item, topic: 'a' }] }, advice: [{ area: 'a', horizon: 'b', stance: '中性', view: 'v', reasons: ['r'], risks: ['k'], changeIf: 'c' }] };
  assert.deepEqual(validateContent(ok, '2026-12-25'), []);
  assert.equal(validateContent({ ...ok, global: [{ ...item, sources: [] }] }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, advice: [{ ...ok.advice[0], risks: [] }] }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, outlook: { ...ok.outlook, confidence: '高' } }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, focus: ok.focus.slice(1) }, '2026-12-25').length, 1);
  assert.equal(validateContent({ ...ok, macro: undefined }, '2026-12-25').length, 1);
});
test('推播：訂閱碼來回轉換，內容標為無聲且網址完整', () => {
  const sub = { endpoint: 'https://p/1', keys: { p256dh: 'a', auth: 'b' } };
  assert.deepEqual(decodeSubscriptions(Buffer.from(JSON.stringify(sub)).toString('base64url') + '\n'), [sub]);
  assert.throws(() => decodeSubscriptions('abc'));
  const p = buildPayload({ date: '2026-12-25', title: 't', summary: ['s'] }, 'https://u.github.io/r/');
  assert.equal(p.notification.silent, true); assert.equal(p.notification.navigate, 'https://u.github.io/r/#/r/2026-12-25');
});
