export const decodeSubscriptions = (raw) => raw.split(/\s+/).filter(Boolean).map((code, i) => {
  try {
    const sub = JSON.parse(Buffer.from(code, 'base64url').toString('utf8'));
    if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('缺少欄位');
    return sub;
  } catch { throw new Error(`第 ${i + 1} 個訂閱碼不完整，請重新複製`); }
});

// 這個格式同時相容 iOS 18.4 以上的 Declarative Web Push 和一般瀏覽器的 service worker
export function buildPayload(report, siteUrl) {
  const [, m, d] = report.date.split('-').map(Number);
  return {
    web_push: 8030,
    notification: {
      title: `${m}/${d} ${report.title}`, body: report.summary?.[0] ?? '點開看今天的報告', silent: true,
      tag: `report-${report.date}`, navigate: new URL(`#/r/${report.date}`, siteUrl).href,
    },
  };
}
