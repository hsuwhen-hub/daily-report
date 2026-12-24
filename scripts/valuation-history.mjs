// 取過去五年每個月最後一個交易日的上市公司本益比等資料，寫入 market-config/valuation-history.json。
// 已經有的月份會略過，所以每個月重跑只會補一筆：npm run valuation
import { readJSON, writeJSON } from './lib.mjs';
import { parseValuation } from './parse.mjs';
import { get, pause } from './http.mjs';

const FILE = 'market-config/valuation-history.json';
const rows = await readJSON(FILE, []);
const now = new Date();
for (let back = 60; back >= 1; back--) {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  if (rows.some((r) => r.date.startsWith(month))) continue;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
  for (let i = 0; i < 12; i++) {
    const day = new Date(last - i * 86400000);
    if ([0, 6].includes(day.getUTCDay())) continue;
    const ymd = day.toISOString().slice(0, 10).replaceAll('-', '');
    const v = parseValuation(await get(`https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${ymd}&selectType=ALL&response=json`));
    await pause(2500);
    if (v) { rows.push(v); rows.sort((a, b) => a.date.localeCompare(b.date)); await writeJSON(FILE, rows); break; }
  }
}
console.log(`共 ${rows.length} 個月`);
