// 取過去五年每個月最後一個交易日的上市公司本益比等資料，寫入 market-config/valuation-history.json。
// 已經有的月份會略過，所以每個月重跑只會補一筆：npm run valuation
import { writeFile } from 'node:fs/promises';
import { readJSON, writeJSON } from './lib.mjs';
import { parseValuation } from './parse.mjs';
import { get, pause } from './http.mjs';

const FILE = 'market-config/valuation-history.json';
const STOCKS = 'market-config/pe-history.json'; // { 月份日期: { 股票代號: 本益比 } }，存全部上市公司，之後增加股票不用重抓
const rows = await readJSON(FILE, []);
const stocks = await readJSON(STOCKS, {});
const now = new Date();
for (let back = 60; back >= 1; back--) {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  if (rows.some((r) => r.date.startsWith(month)) && Object.keys(stocks).some((d) => d.startsWith(month))) continue;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
  for (let i = 0; i < 12; i++) {
    const day = new Date(last - i * 86400000);
    if ([0, 6].includes(day.getUTCDay())) continue;
    const ymd = day.toISOString().slice(0, 10).replaceAll('-', '');
    const v = parseValuation(await get(`https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${ymd}&selectType=ALL&response=json`));
    await pause(1800);
    if (!v) continue;
    const { stocks: all, ...summary } = v;
    if (!rows.some((r) => r.date === v.date)) { rows.push(summary); rows.sort((a, b) => a.date.localeCompare(b.date)); await writeJSON(FILE, rows); }
    stocks[v.date] = Object.fromEntries(Object.entries(all).filter(([, s]) => s.pe != null).map(([id, s]) => [id, s.pe]));
    await writeFile(STOCKS, JSON.stringify(stocks));
    break;
  }
}
console.log(`共 ${rows.length} 個月`);
