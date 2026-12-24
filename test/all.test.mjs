import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYahoo, parseTaiex, parseSectors, parseInstitutions, parseRSS, toISODate } from '../scripts/parse.mjs';
import { validateContent } from '../scripts/validate.mjs';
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
test('加權指數用前一日收盤算漲跌幅', () => {
  const r = parseTaiex([{ Date: '1151223', TradeValue: '1,000', TAIEX: '99', Change: '-1' }]);
  assert.equal(r.quote.changePct, -1); assert.equal(r.date, '2026-12-23');
});
test('類股：處理正負號、排除報酬與合併指數、由大到小', () => {
  const row = (n, s, p) => ({ 指數: n, 漲跌: s, 漲跌百分比: p });
  assert.deepEqual(parseSectors([row('水泥類指數', '-', '0.50'), row('半導體類指數', '+', '1.2'), row('鋼鐵類指數', '-', '-0.3'), row('機電類指數', '+', '9'), row('半導體類報酬指數', '+', '1.2'), row('航運類指數', '', '--')]),
    [{ name: '半導體', changePct: 1.2 }, { name: '鋼鐵', changePct: -0.3 }, { name: '水泥', changePct: -0.5 }]);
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
  const ok = { date: '2026-12-25', title: 't', generatedAt: '2026-12-24T23:00:00Z', summary: ['s'], taiwan: [item], global: [item] };
  assert.deepEqual(validateContent(ok, '2026-12-25'), []);
  assert.equal(validateContent({ ...ok, global: [{ ...item, sources: [] }] }, '2026-12-25').length, 1);
});
test('推播：訂閱碼來回轉換，內容標為無聲且網址完整', () => {
  const sub = { endpoint: 'https://p/1', keys: { p256dh: 'a', auth: 'b' } };
  assert.deepEqual(decodeSubscriptions(Buffer.from(JSON.stringify(sub)).toString('base64url') + '\n'), [sub]);
  assert.throws(() => decodeSubscriptions('abc'));
  const p = buildPayload({ date: '2026-12-25', title: 't', summary: ['s'] }, 'https://u.github.io/r/');
  assert.equal(p.notification.silent, true); assert.equal(p.notification.navigate, 'https://u.github.io/r/#/r/2026-12-25');
});
