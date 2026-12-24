const text = (v) => typeof v === 'string' && v.trim().length > 0;

export const FOCUS_AREAS = ['台積電與 AI 產業', '石油與能源', '世界情勢'];
const EFFECTS = ['有利', '中性', '不利'];
export const HEALTH_TOPICS = ['資金動向', '台股估值', '扣掉台積電的台股', '台積電 ADR', '出口與外銷訂單'];
export const STANCES = ['偏多', '中性', '偏保守'];

export function validateContent(c, date, watchlist = []) {
  const e = [];
  if (c.date !== date) e.push(`date 應為 ${date}`);
  if (!text(c.title)) e.push('缺少 title');
  if (Number.isNaN(Date.parse(c.generatedAt))) e.push('generatedAt 不是有效時間');
  if (!Array.isArray(c.summary) || c.summary.length < 1 || c.summary.length > 5 || !c.summary.every(text)) e.push('summary 要有 1 到 5 句');
  for (const key of ['taiwan', 'global']) {
    if (!Array.isArray(c[key]) || !c[key].length) { e.push(`${key} 至少要有一項`); continue; }
    c[key].forEach((i, n) => {
      for (const f of ['industry', 'headline', 'body']) if (!text(i[f])) e.push(`${key}[${n}] 缺少 ${f}`);
      if (!Array.isArray(i.sources) || !i.sources.length) e.push(`${key}[${n}] 至少要有一個來源`);
      else i.sources.forEach((s) => { if (!text(s.title) || !/^https?:\/\//.test(s.url ?? '')) e.push(`${key}[${n}] 的來源不完整`); });
    });
  }
  const sourced = (i, where) => {
    if (!Array.isArray(i.sources) || !i.sources.length || !i.sources.every((s) => text(s.title) && /^https?:\/\//.test(s.url ?? ''))) e.push(`${where} 至少要有一個完整來源`);
  };
  if (!Array.isArray(c.macro?.items) || !c.macro.items.length) e.push('macro.items 至少要有一項');
  else c.macro.items.forEach((i, n) => {
    for (const f of ['topic', 'headline', 'body']) if (!text(i[f])) e.push(`macro.items[${n}] 缺少 ${f}`);
    sourced(i, `macro.items[${n}]`);
  });
  (c.macro?.indicators ?? []).forEach((i, n) => {
    for (const f of ['name', 'value', 'period']) if (!text(i[f])) e.push(`macro.indicators[${n}] 缺少 ${f}`);
    if (!/^https?:\/\//.test(i.url ?? '')) e.push(`macro.indicators[${n}] 缺少來源網址`);
  });
  if (!Array.isArray(c.advice) || !c.advice.length) e.push('advice 至少要有一項');
  else c.advice.forEach((a, n) => {
    for (const f of ['area', 'horizon', 'view', 'changeIf']) if (!text(a[f])) e.push(`advice[${n}] 缺少 ${f}`);
    if (!STANCES.includes(a.stance)) e.push(`advice[${n}] 的 stance 只能是 ${STANCES.join('、')}`);
    for (const f of ['reasons', 'risks']) if (!Array.isArray(a[f]) || !a[f].length || !a[f].every(text)) e.push(`advice[${n}] 至少要有一項 ${f}`);
  });
  FOCUS_AREAS.forEach((area) => {
    const i = Array.isArray(c.focus) ? c.focus.find((x) => x.area === area) : null;
    if (!i) { e.push(`focus 缺少「${area}」`); return; }
    for (const f of ['headline', 'body', 'impact']) if (!text(i[f])) e.push(`focus「${area}」缺少 ${f}`);
    if (!EFFECTS.includes(i.effect)) e.push(`focus「${area}」的 effect 只能是 ${EFFECTS.join('、')}`);
    sourced(i, `focus「${area}」`);
  });
  HEALTH_TOPICS.forEach((topic) => {
    const i = Array.isArray(c.health) ? c.health.find((x) => x.topic === topic) : null;
    if (!i) { e.push(`health 缺少「${topic}」`); return; }
    for (const f of ['headline', 'body']) if (!text(i[f])) e.push(`health「${topic}」缺少 ${f}`);
    if (!EFFECTS.includes(i.effect)) e.push(`health「${topic}」的 effect 只能是 ${EFFECTS.join('、')}`);
    if (topic === '出口與外銷訂單') sourced(i, `health「${topic}」`);
  });
  if (!Array.isArray(c.stocks) || !c.stocks.length) e.push('stocks 至少要有一檔');
  else c.stocks.forEach((s, n) => {
    const at = `stocks[${n}]（${s.id ?? '沒有代號'}）`;
    for (const f of ['id', 'headline', 'body', 'watch']) if (!text(s[f])) e.push(`${at} 缺少 ${f}`);
    for (const f of ['strengths', 'risks']) if (!Array.isArray(s[f]) || !s[f].length || !s[f].every(text)) e.push(`${at} 至少要有一項 ${f}`);
    if (/目標價|買進|賣出|停損|建議(買|賣|持有)/.test(JSON.stringify({ ...s, sources: null }))) e.push(`${at} 不能寫目標價或買賣指示`);
    sourced(s, at);
  });
  watchlist.forEach((id) => { if (!c.stocks?.some((s) => s.id === id)) e.push(`stocks 缺少 ${id}`); });
  const o = c.outlook;
  if (!o) e.push('缺少 outlook');
  else {
    for (const f of ['horizon', 'view']) if (!text(o[f])) e.push(`outlook 缺少 ${f}`);
    if (!STANCES.includes(o.stance)) e.push(`outlook 的 stance 只能是 ${STANCES.join('、')}`);
    if (!['低', '中'].includes(o.confidence)) e.push('outlook 的 confidence 只能是低或中');
    if (!Array.isArray(o.scenarios) || o.scenarios.length < 2 || !o.scenarios.every((s) => text(s.name) && text(s.text))) e.push('outlook.scenarios 至少要有兩種情境');
    if (!Array.isArray(o.signals) || o.signals.length < 4) e.push('outlook.signals 至少要有四項');
    else o.signals.forEach((s, n) => {
      for (const f of ['name', 'reading', 'why']) if (!text(s[f])) e.push(`outlook.signals[${n}] 缺少 ${f}`);
      if (!EFFECTS.includes(s.effect)) e.push(`outlook.signals[${n}] 的 effect 只能是有利、中性、不利`);
    });
  }
  if (c.watch && !(Array.isArray(c.watch) && c.watch.every(text))) e.push('watch 格式錯誤');
  return e;
}
