const view = document.getElementById('view');

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}
const show = (...kids) => view.replaceChildren(...kids.flat(Infinity).filter(Boolean));

async function getJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

const dateFmt = new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' });
const longDate = (d) => dateFmt.format(new Date(`${d}T00:00:00Z`));
const timeFmt = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' });
const num = (n, digits = 2) => n.toLocaleString('zh-TW', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dir = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const mark = { up: '▲', down: '▼', flat: '－' };
const signed = (n, suffix = '') => `${mark[dir(n)]} ${num(Math.abs(n))}${suffix}`;

function quoteTable(title, rows) {
  if (!rows?.length) return null;
  return h('table', {},
    h('caption', {}, title),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '項目'), h('th', { scope: 'col' }, '收盤／報價'), h('th', { scope: 'col' }, '漲跌'))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('th', { scope: 'row' }, r.name, r.date ? h('small', {}, ` ${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8))}`) : null),
      h('td', {}, num(r.price, r.digits ?? 2)),
      h('td', { class: dir(r.change) }, r.unit === 'pt' ? signed(r.change, ' 百分點') : signed(r.changePct, '%'),
        r.monthPct == null ? null : h('small', {}, `近一月 ${r.unit === 'pt' ? signed(r.monthChange, '') : signed(r.monthPct, '%')}`))))));
}

function sectorBars(sectors) {
  if (!sectors?.length) return null;
  const max = Math.max(...sectors.map((s) => Math.abs(s.changePct)), 0.01);
  return [
    h('h2', {}, '台股類股漲跌'),
    h('ul', { class: 'bars' }, sectors.map((s) => {
      const d = dir(s.changePct);
      return h('li', {}, h('span', {}, s.name),
        h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: `bar ${d}`, style: `width:${(Math.abs(s.changePct) / max) * 50}%` })),
        h('span', { class: `val ${d}` }, signed(s.changePct, '%')));
    })),
  ];
}

function institutions(rows) {
  if (!rows?.length) return null;
  return h('table', {}, h('caption', {}, '三大法人買賣超（億元）'),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.name),
      h('td', { class: dir(r.net) }, `${r.net > 0 ? '買超' : r.net < 0 ? '賣超' : '持平'} ${num(Math.abs(r.net) / 1e8, 1)}`)))));
}

const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : null);
const link = (s) => h('a', { href: safeUrl(s.url), target: '_blank', rel: 'noopener noreferrer' }, s.title);

function industries(title, items) {
  if (!items?.length) return null;
  return [h('h2', {}, title), items.map((i) => h('article', { class: 'item' },
    h('span', { class: 'tag' }, i.industry),
    h('h3', {}, i.headline),
    h('p', {}, i.body),
    i.sources?.length ? h('p', { class: 'sources' }, '來源：', i.sources.map(link)) : null))];
}

function macro(m) {
  if (!m) return null;
  return [h('h2', {}, '總體經濟'),
    m.items.map((i) => h('article', { class: 'item' }, h('span', { class: 'tag' }, i.topic), h('h3', {}, i.headline), h('p', {}, i.body), h('p', { class: 'sources' }, '來源：', i.sources.map(link)))),
    m.indicators?.length ? h('table', { class: 'gap' }, h('caption', {}, '重要指標'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '指標'), h('th', { scope: 'col' }, '數值'))),
      h('tbody', {}, m.indicators.map((x) => h('tr', {}, h('th', { scope: 'row' }, h('a', { href: safeUrl(x.url), target: '_blank', rel: 'noopener noreferrer' }, x.name), h('small', {}, ` ${x.period}`)), h('td', {}, x.value))))) : null];
}

const effectClass = (e) => ({ 有利: 'up', 不利: 'down' }[e] ?? 'flat');

function focus(items) {
  if (!items?.length) return null;
  return [h('h2', {}, '影響台股的三大因素'), items.map((i) => h('article', { class: 'item' },
    h('span', { class: 'tag' }, i.area),
    h('h3', {}, i.headline),
    h('p', {}, i.body),
    h('dl', {}, h('dt', {}, '對台股的影響：', h('strong', { class: effectClass(i.effect) }, i.effect)), h('dd', {}, i.impact)),
    h('p', { class: 'sources' }, '來源：', i.sources.map(link))))];
}

function outlook(o, rel) {
  if (!o) return null;
  return [h('h2', {}, '台股預估'),
    h('article', { class: 'item' }, h('span', { class: 'tag' }, `${o.horizon}，信心${o.confidence}`),
      h('h3', {}, h('span', { class: 'stance' }, o.stance), o.view),
      h('dl', {}, o.scenarios.map((s) => [h('dt', {}, s.name), h('dd', {}, s.text)]))),
    h('table', { class: 'gap signals' }, h('caption', {}, '判斷依據'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '指標'), h('th', { scope: 'col' }, '對台股'))),
      h('tbody', {}, o.signals.map((s) => h('tr', {}, h('th', { scope: 'row' }, h('strong', {}, s.name), h('p', {}, `${s.reading}。${s.why}`)), h('td', { class: effectClass(s.effect) }, s.effect))))),
    rel ? h('details', { class: 'gap' }, h('summary', {}, '這些指標過去準不準？'),
      h('p', {}, `用過去十年的週資料檢查，台股四週後上漲的比例是 ${rel.upShare}%，八成的時候漲跌介於 ${rel.p10}% 到 ${rel.p90}%。`),
      h('p', {}, '下表數字越接近 1 或 -1，關係越強；接近 0 代表幾乎沒有關係。「領先」是指標先變動四週，再看台股後面四週，數字都很小，所以這些指標適合用來了解環境，不能準確預測漲跌。'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '指標'), h('th', { scope: 'col' }, '同期'), h('th', { scope: 'col' }, '領先'))),
        h('tbody', {}, rel.items.map((i) => h('tr', {}, h('th', { scope: 'row' }, i.name), h('td', {}, i.same.toFixed(2)), h('td', {}, i.next.toFixed(2))))))) : null];
}

function advice(items) {
  if (!items?.length) return null;
  return [h('h2', {}, '投資建議'),
    h('p', { class: 'meta' }, '這是針對市場與產業的一般看法，沒有考慮你的財務狀況、投資期限和風險承受度。'),
    items.map((a) => h('article', { class: 'item gap' },
      h('span', { class: 'tag' }, `${a.area}，${a.horizon}`),
      h('h3', {}, h('span', { class: 'stance' }, a.stance), a.view),
      h('dl', {}, h('dt', {}, '依據'), a.reasons.map((x) => h('dd', {}, x)), h('dt', {}, '風險'), a.risks.map((x) => h('dd', {}, x)), h('dt', {}, '什麼情況會改變看法'), h('dd', {}, a.changeIf))))];
}

async function renderReport(r) {
  const rel = r.outlook ? await getJSON('relations.json').catch(() => null) : null;
  const m = r.market ?? {};
  show(
    h('h1', {}, r.title),
    h('p', { class: 'meta' }, `${longDate(r.date)}，${timeFmt.format(new Date(r.generatedAt))} 更新`),
    r.kind === 'demo' ? h('p', { class: 'notice' }, '這是版面示範，數字與內容都是假的。') : null,
    r.kind === 'basic' ? h('p', { class: 'notice' }, '今天的產業分析沒有準時完成，先提供市場數據與新聞標題。') : null,
    r.summary?.length ? h('ul', { class: 'points' }, r.summary.map((s) => h('li', {}, s))) : null,
    focus(r.focus),
    macro(r.macro),
    outlook(r.outlook, rel),
    advice(r.advice),
    industries('台灣產業', r.taiwan),
    industries('全球產業', r.global),
    h('h2', {}, '市場數據'),
    m.missing?.length ? h('p', { class: 'notice' }, `以下資料今天沒有取得：${m.missing.join('、')}`) : null,
    quoteTable(m.twDate ? `台灣（${m.twDate} 收盤）` : '台灣', m.tw),
    institutions(m.institutions),
    quoteTable('台積電與台灣 AI 供應鏈（元）', m.aiTw),
    quoteTable('全球 AI 相關公司（美元）', m.aiGlobal),
    quoteTable('全球股市', m.global),
    quoteTable('公債殖利率（%）', m.rates),
    quoteTable('黃金、玉米與原物料', m.commodities),
    quoteTable('匯率與其他', m.macro),
    sectorBars(m.sectors),
    r.watch?.length ? [h('h2', {}, '接下來留意'), h('ul', { class: 'list' }, r.watch.map((w) => h('li', {}, w)))] : null,
    r.headlines?.length ? [h('h2', {}, '新聞標題'), h('ul', { class: 'list' }, r.headlines.map((x) => h('li', {}, link(x))))] : null,
    h('p', { class: 'foot' }, '本報告由程式與 AI 自動整理公開資訊，可能有誤或延遲。投資建議是一般性看法，不是個人化的投資顧問服務，請自行判斷並承擔風險。'),
  );
}

async function today() {
  const list = await getJSON('data/index.json');
  if (!list.length) return show(h('h1', {}, '每日產業投資報告'), h('p', { class: 'empty' }, '還沒有報告。第一份會在明天早上出現。'));
  await renderReport(await getJSON(`data/reports/${list[0].date}.json`));
}

async function history() {
  const list = await getJSON('data/index.json');
  show(h('h1', {}, '歷史報告'), list.length
    ? h('ul', { class: 'history' }, list.map((r) => h('li', {}, h('a', { href: `#/r/${r.date}` }, h('span', {}, longDate(r.date)), r.title))))
    : h('p', { class: 'empty' }, '還沒有報告。'));
}

// ---- 推播設定 ----
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const subCode = (sub) => btoa(JSON.stringify(sub)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const SAVED = 'copied-subscription';
const swError = 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').then(() => null, (err) => err) : Promise.resolve(null);

async function settings(message) {
  const parts = [h('h1', {}, '推播設定')];
  const say = (t) => parts.push(h('p', { style: 'margin-top:1rem' }, t));
  const { vapidPublicKey } = await getJSON('config.json');
  if (message) parts.push(h('p', { class: 'notice', role: 'status' }, message));

  if (isIOS && !standalone) {
    say('在 iPhone 上，要先把這個網頁加到主畫面，才能收推播：');
    parts.push(h('ol', { class: 'list' }, h('li', {}, '用 Safari 開啟這個網頁。'), h('li', {}, '點「分享」，選「加入主畫面」。'), h('li', {}, '從主畫面打開「產業日報」，再回到這一頁。')));
  } else if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    say('這個瀏覽器不支援推播。iPhone 需要 iOS 16.4 以上，Android 請用 Chrome。');
  } else if (!vapidPublicKey) {
    say('推播還沒設定完成，目前可以先看報告。');
  } else if (await swError) {
    say('這個瀏覽器無法啟用推播功能，請改用手機的 Safari（iPhone）或 Chrome（Android）開啟。');
  } else if (Notification.permission === 'denied') {
    say('通知被封鎖了。請到手機的「設定」裡找到這個網頁或「產業日報」，允許通知後再回來。');
  } else {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!/iPhone|iPad|Android/.test(navigator.userAgent) && !isIOS) parts.push(h('p', { class: 'notice' }, '你現在用的是電腦。想在手機收通知，請用手機打開這一頁，再複製手機上的訂閱碼。'));
    if (!sub) {
      say('每天早上報告更新後，會收到一則無聲通知。');
      parts.push(h('div', { class: 'actions' }, h('button', { onclick: async (e) => {
        e.target.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== 'granted') return settings('沒有允許通知，所以沒有開啟推播。');
          await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapidPublicKey) });
          settings();
        } catch (err) { settings(`開啟推播失敗：${err.message}`); }
      } }, '開啟推播')));
    } else {
      const code = subCode(sub);
      const saved = localStorage.getItem(SAVED);
      if (saved && saved !== code) say('這支裝置的訂閱碼已經更新，請重新複製並登記，否則會收不到通知。');
      else say('這支裝置已允許推播。複製下面的訂閱碼並完成登記，就會開始收到通知。');
      parts.push(h('textarea', { rows: 5, readonly: '', 'aria-label': '訂閱碼' }, code));
      parts.push(h('div', { class: 'actions' },
        h('button', { onclick: async () => {
          try { await navigator.clipboard.writeText(code); localStorage.setItem(SAVED, code); settings('已複製訂閱碼。'); }
          catch { settings('無法自動複製，請長按訂閱碼全選後複製。'); }
        } }, '複製訂閱碼'),
        h('button', { class: 'plain', onclick: () => reg.showNotification('測試通知', { body: '這則通知應該沒有聲音。', silent: true, icon: 'icons/icon-192.png', data: { url: './' } }) }, '傳一則測試通知'),
        h('button', { class: 'plain', onclick: async () => { await sub.unsubscribe(); localStorage.removeItem(SAVED); settings('已關閉推播。'); } }, '關閉推播')));
    }
    if (isIOS) {
      parts.push(h('h2', {}, '如果 iPhone 還是有聲音'));
      say('到「設定」→「通知」→「產業日報」，把「聲音」關掉。');
    }
  }
  show(parts);
}

async function route() {
  const hash = location.hash || '#/';
  const tab = hash.startsWith('#/settings') ? 'settings' : hash === '#/' ? 'today' : 'history';
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  try {
    const one = hash.match(/^#\/r\/(\d{4}-\d{2}-\d{2})$/);
    if (one) await renderReport(await getJSON(`data/reports/${one[1]}.json`));
    else if (tab === 'settings') await settings();
    else if (tab === 'history') await history();
    else await today();
  } catch (err) {
    console.error(err);
    show(h('h1', {}, '讀不到報告'), h('p', { class: 'empty' }, '請確認網路連線後再試一次。'), h('button', { onclick: route }, '重新載入'));
  }
  scrollTo(0, 0);
}

addEventListener('hashchange', route);
// 手機常把 PWA 留在背景，隔天打開時要重新抓最新報告
document.addEventListener('visibilitychange', () => { if (!document.hidden && (location.hash || '#/') === '#/') route(); });
route();
