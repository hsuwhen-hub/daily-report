// 把 content/日期.json（分析）與 market/日期.json（數據）合成網頁用的報告。
// 加上 --fallback：今天沒有分析時，用數據與新聞標題產生簡易版。
import { readdir } from 'node:fs/promises';
import { readJSON, writeJSON, taipeiDate } from './lib.mjs';
import { review } from './review.mjs';
import { validateContent } from './validate.mjs';

const names = async (dir) => (await readdir(dir).catch(() => [])).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).map((f) => f.slice(0, 10));
const today = taipeiDate();
const fallback = process.argv.includes('--fallback');
const contents = await names('content');
const good = new Set();
const watchlist = (await readJSON('market-config/watchlist.json')).stocks.map((w) => w.id);
const write = (r) => writeJSON(`site/data/reports/${r.date}.json`, r);

for (const date of contents) {
  const content = await readJSON(`content/${date}.json`);
  const errors = validateContent(content, date, date === today ? watchlist : []);
  if (errors.length) { 
    console.error(`::error::content/${date}.json 有錯：${errors.join('；')}`);
    if (!fallback) process.exit(1);
    continue; // 補發時略過寫壞的分析，改用簡易版
  }
  good.add(date);
  const { headlines, ...market } = await readJSON(`market/${date}.json`, {});
  await write({ ...content, kind: 'full', market });
}

if (fallback && !good.has(today)) {
  const market = await readJSON(`market/${today}.json`, null);
  if (!market) throw new Error('今天沒有分析，也沒有市場數據');
  const { headlines, ...rest } = market;
  const word = (n) => (n > 0 ? '上漲' : n < 0 ? '下跌' : '持平');
  const line = (q) => q && `${q.name}${word(q.change)} ${Math.abs(q.changePct).toFixed(2)}%，收在 ${q.price.toLocaleString('zh-TW', { maximumFractionDigits: 2 })}。`;
  await write({
    date: today, kind: 'basic', title: '市場數據快報', generatedAt: market.fetchedAt,
    summary: [line(rest.tw?.[0]), line(rest.global?.find((q) => q.name === '標普 500')), line(rest.global?.find((q) => q.name === '費城半導體'))].filter(Boolean),
    headlines, market: rest,
  });
}

// 只回顧有預估的報告；基準日用當時最近的台股交易日
const forecasts = [];
for (const date of good) {
  const { outlook } = await readJSON(`content/${date}.json`);
  const { twDate } = await readJSON(`market/${date}.json`, {});
  if (outlook && twDate) forecasts.push({ date, twDate, stance: outlook.stance });
}
await writeJSON('site/data/review.json', review(forecasts, await readJSON('market-config/taiex.json', [])));

const index = [];
for (const date of (await names('site/data/reports')).sort().reverse()) {
  const r = await readJSON(`site/data/reports/${date}.json`);
  index.push({ date, title: r.title, kind: r.kind });
}
await writeJSON('site/data/index.json', index);
console.log(`共 ${index.length} 份報告，最新 ${index[0]?.date ?? '無'}`);
