const text = (v) => typeof v === 'string' && v.trim().length > 0;

export const STANCES = ['偏多', '中性', '偏保守'];

export function validateContent(c, date) {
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
  if (c.watch && !(Array.isArray(c.watch) && c.watch.every(text))) e.push('watch 格式錯誤');
  return e;
}
