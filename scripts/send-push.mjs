// 今天的報告還沒通知過時，送出一則無聲推播，並記在 state/notified.json。
import * as webpush from 'web-push';
import { readJSON, writeJSON, taipeiDate } from './lib.mjs';
import { decodeSubscriptions, buildPayload } from './push-lib.mjs';

const today = taipeiDate();
const [latest] = await readJSON('site/data/index.json', []);
const state = await readJSON('state/notified.json', { date: null });
if (latest?.date !== today) { console.log('今天還沒有報告，不通知'); process.exit(0); }
if (state.date === today) { console.log('今天已經通知過'); process.exit(0); }

const { VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS, SITE_URL } = process.env;
if (!VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTIONS) { console.log('::warning::推播金鑰或訂閱碼還沒設定，略過通知'); process.exit(0); }
const { vapidPublicKey } = await readJSON('site/config.json');
webpush.setVapidDetails(new URL(SITE_URL).origin, vapidPublicKey, VAPID_PRIVATE_KEY);

const report = await readJSON(`site/data/reports/${today}.json`);
const subs = decodeSubscriptions(PUSH_SUBSCRIPTIONS);
const results = await Promise.allSettled(subs.map((s) => webpush.sendNotification(s, JSON.stringify(buildPayload(report, SITE_URL)), { TTL: 12 * 3600 })));
let sent = 0;
results.forEach((r, i) => {
  if (r.status === 'fulfilled') { sent++; return; }
  const gone = [404, 410].includes(r.reason.statusCode);
  console.log(`::error::第 ${i + 1} 台裝置通知失敗（${r.reason.statusCode ?? r.reason.message}）${gone ? '，訂閱已失效，請在該裝置重新複製訂閱碼' : ''}`);
});
if (sent) await writeJSON('state/notified.json', { date: today });
console.log(`已通知 ${sent}／${subs.length} 台裝置`);
if (sent < subs.length) process.exitCode = 1;
