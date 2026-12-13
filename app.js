'use strict';
/* 灵感库 —— 随手记下好观点、好项目、好工具，DeepSeek 帮你提炼成卡片。
   所有数据只存在本机浏览器（IndexedDB）。只有点「提炼 / 问 / 复盘 / 测试连接」时，才把相关内容发给 DeepSeek。 */

const VERSION = '1.0.0';
const DEFAULTS = { apiKey: '', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', extra: '', noThinking: true };
const MODELS = [
  ['deepseek-flash', 'deepseek-flash（快、便宜，推荐）'],
  ['deepseek-v4-pro', 'deepseek-v4-pro（更聪明，贵约 3 倍）'],
];
const TYPES = [
  { k: '认知', i: '💡', c: 'cog' },
  { k: '商业', i: '💰', c: 'biz' },
  { k: '项目', i: '🚀', c: 'proj' },
  { k: '工具', i: '🛠️', c: 'tool' },
  { k: '方法', i: '🧭', c: 'way' },
  { k: '其他', i: '📌', c: 'misc' },
];
const TYPE = Object.fromEntries(TYPES.map(t => [t.k, t]));
const TRY = [['', '不打算'], ['want', '想试'], ['doing', '在试'], ['done', '试过了'], ['drop', '放弃了']];
const TRY_LABEL = Object.fromEntries(TRY);
const ASK_EXAMPLES = ['我最近最关注什么？', '哪个赚钱想法最适合我现在开始？', '把我收藏的工具按用途分分类', '这些想法里有没有互相矛盾的？'];

/* ---------------------------------------------------------------- 小工具 */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const WEEK = '日一二三四五六';
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOf = iso => ymd(new Date(iso));
const cnToday = () => { const d = new Date(); return `${d.getMonth() + 1}月${d.getDate()}日 · 星期${WEEK[d.getDay()]}`; };
const shortDate = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
const fullTime = iso => { const d = new Date(iso); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const daysAgo = iso => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
/* 按日历算的“几天前”：昨天记的就是 1 */
const calDaysAgo = iso => Math.round((new Date(ymd(new Date()) + 'T00:00') - new Date(dayOf(iso) + 'T00:00')) / 864e5);
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/* 和「每晚日记」在同一个网站下，localStorage 是共用的，所以都加个前缀 */
const LS = {
  get: k => localStorage.getItem('iv.' + k),
  set: (k, v) => localStorage.setItem('iv.' + k, v),
  del: k => localStorage.removeItem('iv.' + k),
};
function groupBy(list, keyFn) {
  const m = new Map();
  for (const x of list) { const k = keyFn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()];
}
const firstText = s => {
  const lines = (s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const body = lines.find(x => !x.startsWith('#')) || lines[0] || '';
  return body.replace(/^([-*•>]|\d+[.)、])\s*/, '').replace(/\*\*/g, '');
};

let toastTimer;
function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* AI 返回的字段整理成统一的样子 */
const str = v => (typeof v === 'string' ? v : v == null ? '' : Array.isArray(v) ? v.map(str).join('\n')
  : typeof v === 'object' ? JSON.stringify(v) : String(v)).trim();
const mdList = v => (Array.isArray(v)
  ? v.map(str).filter(Boolean).map(x => (/^([-*•]\s|\d+[.)、]\s?)/.test(x) ? x : '- ' + x)).join('\n')
  : str(v));
function cleanTags(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[,，、;；\s]+/);
  const out = [];
  for (const x of list) {
    const t = str(x).replace(/^#+/, '').trim().slice(0, 12);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 6);
}
const cleanType = t => (TYPE[t] ? t : (TYPES.find(x => String(t || '').includes(x.k))?.k || '其他'));
const URL_RE = /https?:\/\/[^\s<>"'，。！？、；：（）【】《》「」]+/g;
const linksOf = s => [...new Set((String(s || '').match(URL_RE) || []).map(u => u.replace(/[.,;:!?)\]]+$/, '')))];

/* ---------------------------------------------------------------- 本机存储 */
let dbPromise;
function openDB() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const r = indexedDB.open('idea-vault', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('notes', { keyPath: 'id' });
      d.createObjectStore('reviews', { keyPath: 'id' });
      d.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const store = async (name, mode = 'readonly') => (await openDB()).transaction(name, mode).objectStore(name);
const db = {
  get: async (s, k) => req((await store(s)).get(k)),
  put: async (s, v, k) => { const o = await store(s, 'readwrite'); return req(k === undefined ? o.put(v) : o.put(v, k)); },
  del: async (s, k) => req((await store(s, 'readwrite')).delete(k)),
  all: async s => req((await store(s)).getAll()),
};

let SETTINGS = null;
async function getSettings() {
  if (!SETTINGS) SETTINGS = { ...DEFAULTS, ...((await db.get('kv', 'settings')) || {}) };
  return SETTINGS;
}
async function saveSettings(patch) {
  SETTINGS = { ...(await getSettings()), ...patch };
  await db.put('kv', SETTINGS, 'settings');
}
const getAbout = async () => (await db.get('kv', 'about')) || '';
const allNotes = async () => (await db.all('notes')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

async function requestPersist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) { /* 不支持就算了 */ }
}

/* ---------------------------------------------------------------- 提示词（prompts.txt） */
let PROMPTS;
async function loadPrompts() {
  if (PROMPTS) return PROMPTS;
  const text = await (await fetch('prompts.txt')).text();
  const secs = {};
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^========\s*([①②③④])/);
    if (m) { cur = m[1]; secs[cur] = []; continue; }
    if (line.startsWith('========')) { cur = null; continue; }
    if (cur) secs[cur].push(line);
  }
  if (!['①', '②', '③', '④'].every(k => secs[k])) throw new AppError('提示词文件不完整', '重新联网打开一次试试。');
  const get = k => secs[k].join('\n').trim();
  PROMPTS = { card: get('①'), review: get('②'), ask: get('③'), exportHead: get('④') };
  return PROMPTS;
}
const withExtra = (prompt, s) => (s.extra?.trim()
  ? `${prompt}\n\n我的额外要求（尽量照做，但不要改变上面规定的 JSON 格式）：\n${s.extra.trim()}`
  : prompt);

/* ---------------------------------------------------------------- DeepSeek */
class AppError extends Error {
  constructor(title, hint = '', detail = '') { super(title); this.title = title; this.hint = hint; this.detail = detail; }
}
const toAppError = e => (e instanceof AppError ? e : new AppError('出错了', '再试一次。', String(e?.message || e)));

function httpError(status, text) {
  let msg = text;
  try { msg = JSON.parse(text).error?.message || text; } catch (e) { /* 不是 JSON */ }
  const low = String(msg).toLowerCase();
  if (status === 401) return new AppError('API key 不对', '去「设置」重新粘贴 key，注意前后不要有空格。', msg);
  if (status === 402) return new AppError('DeepSeek 账户余额不足', '去 platform.deepseek.com 充值后再试。', msg);
  if (status === 429) return new AppError('请求太频繁了', '等一分钟再试。', msg);
  if (low.includes('thinking')) return new AppError('DeepSeek 不认识“关闭深度思考”这个参数', '去「设置 → 高级」取消勾选“关闭深度思考”，再试一次。', msg);
  if (low.includes('model')) return new AppError('模型名不对', '去「设置」把模型改成 deepseek-flash，或者查 DeepSeek 官网文档里现在的模型名。', msg);
  if (status >= 500) return new AppError('DeepSeek 服务器暂时忙', '过几分钟再试。', msg);
  return new AppError(`DeepSeek 返回了错误（${status}）`, '可以把下面的原文拿去问问帮你做这个的人。', msg);
}

async function askAI(system, user) {
  const s = await getSettings();
  if (!s.apiKey.trim()) throw new AppError('还没有填 API key', '去「设置」里粘贴你的 DeepSeek API key。记下的内容已经保存好了。');
  const body = {
    model: s.model,
    response_format: { type: 'json_object' },
    max_tokens: 8000,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
  if (s.noThinking !== false) body.thinking = { type: 'disabled' };
  const url = (s.baseUrl || DEFAULTS.baseUrl).trim().replace(/\/+$/, '') + '/chat/completions';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180e3);
    let res, text;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.apiKey.trim() },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      text = await res.text();
    } catch (e) {
      if (e.name === 'AbortError') throw new AppError('等了 3 分钟还没有回复', '可能网络不好，稍后再试。');
      throw new AppError('连不上 DeepSeek', '检查一下网络。记下的内容已经保存好了，有网的时候再提炼就行。', String(e?.message || e));
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw httpError(res.status, text);
    let content = '';
    try { content = JSON.parse(text).choices?.[0]?.message?.content || ''; } catch (e) { /* 下面统一处理 */ }
    if (content.trim()) {
      try { return JSON.parse(content); } catch (e) { /* 格式不对，再试一次 */ }
    }
    if (attempt === 2) throw new AppError('AI 这次的回复格式不对', '再点一次试试。', text.slice(0, 600));
  }
}

/* ---------------------------------------------------------------- 卡片 */
const isDone = n => n.status === 'done';
const titleOf = n => n.title || clip(n.raw, 22);
const noteText = n => [n.raw, n.title, n.gist, n.points, n.mine, n.action, n.doubt, (n.tags || []).join(' '),
  (n.thoughts || []).map(t => t.text).join(' ')].join('\n').toLowerCase();

function topTags(list, max) {
  const m = new Map();
  for (const n of list) for (const t of n.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, max);
}

/* 一张卡片的完整文字版（导出、分享、复盘时用） */
function cardMd(n, { raw = true, id = false } = {}) {
  const t = TYPE[n.type];
  const meta = [fullTime(n.createdAt), n.type || '待提炼'];
  if (n.tags?.length) meta.push(n.tags.map(x => '#' + x).join(' '));
  if (n.todo) meta.push('尝试：' + TRY_LABEL[n.todo]);
  if (n.star) meta.push('⭐ 收藏');
  const L = [`## ${t ? t.i + ' ' : ''}${titleOf(n)}`, (id ? `[${n.id}] ` : '') + meta.join('｜'), ''];
  if (n.gist) L.push(`> ${n.gist}`, '');
  if (n.points) L.push('**要点**', n.points, '');
  if (n.mine) L.push('**我的版本**', n.mine, '');
  if (n.action) L.push('**怎么用**', n.action, '');
  if (n.doubt) L.push('**冷静想想**', n.doubt, '');
  if (n.thoughts?.length) L.push('**我的补充**', ...n.thoughts.map(x => `- ${x.at.slice(0, 10)}：${x.text}`), '');
  if (n.links?.length) L.push('**链接**', ...n.links.map(u => '- ' + u), '');
  if (raw || !isDone(n)) L.push('**我记的原话**', n.raw, '');
  return L.join('\n').trim();
}
/* 一张卡片压成一行（提问时把整个灵感库交给 AI 用） */
function cardLine(n) {
  if (!isDone(n)) return `[${n.id}] ${dayOf(n.createdAt)}｜还没提炼｜原话：${clip(n.raw, 300)}`;
  return [`[${n.id}] ${dayOf(n.createdAt)}`, n.type, `《${titleOf(n)}》`, n.gist,
    n.mine && `我的版本：${clip(n.mine, 160)}`,
    n.tags?.length && `标签：${n.tags.join('、')}`,
    n.todo && `尝试：${TRY_LABEL[n.todo]}`,
    n.star && '收藏',
    n.thoughts?.length && `我的补充：${clip(n.thoughts.map(x => x.text).join('；'), 200)}`,
  ].filter(Boolean).join('｜');
}
/* 交给 AI 的卡片：太多时，新的给全文，旧的给一行，再多就省略 */
function packCards(list, full) {
  const FULL = 60000, ALL = 110000;
  const out = [];
  let used = 0, skipped = 0;
  for (const n of list) {
    const t = full && used < FULL ? cardMd(n, { raw: false, id: true }) : cardLine(n);
    if (used + t.length > ALL) { skipped++; continue; }
    out.push(t);
    used += t.length + 2;
  }
  return out.join(full ? '\n\n' : '\n') + (skipped ? `\n\n（更早的 ${skipped} 张卡片太多了，没有放进来）` : '');
}

async function analyze(note) {
  const [P, s, about, all] = await Promise.all([loadPrompts(), getSettings(), getAbout(), allNotes()]);
  const others = all.filter(n => n.id !== note.id && isDone(n));
  const siblings = all.filter(n => n.batch === note.batch && n.id !== note.id);
  const known = others.slice(0, 200).map(n => `${n.id}｜${n.type}｜${titleOf(n)}｜${n.gist || ''}`).join('\n');
  const tags = topTags(others, 80).map(x => x[0]).join('、');
  const focus = siblings.length && note.title ? `\n\n（这条记录以前被拆成了几张卡片。这次只整理关于「${note.title}」的那一部分，只整理成一张卡片。）` : '';
  const thoughts = (note.thoughts || []).map(x => `- ${x.at.slice(0, 10)}：${x.text}`).join('\n');
  const user = [
    `今天是：${ymd(new Date())}`, '',
    '【关于我】', about.trim() || '（还没有填）', '',
    '【已有标签】', tags || '（还没有）', '',
    '【已有卡片】', known || '（还没有，这是第一张）', '',
    '【新记录】', note.raw + focus,
    ...(thoughts ? ['', '【我后来的补充】', thoughts] : []),
  ].join('\n');
  const r = await askAI(withExtra(P.card, s), user);
  let cards = Array.isArray(r.cards) ? r.cards : r.title ? [r] : [];
  cards = cards.filter(c => c && typeof c === 'object' && str(c.title || c.gist));
  if (!cards.length) throw new AppError('AI 没整理出卡片', '再点一次试试。', JSON.stringify(r).slice(0, 600));
  cards = cards.slice(0, siblings.length ? 1 : 5);
  const ids = new Set(others.map(n => n.id));
  const fill = (n, c) => Object.assign(n, {
    title: str(c.title).slice(0, 40) || clip(n.raw, 18),
    type: cleanType(str(c.type)),
    gist: str(c.gist),
    points: mdList(c.points),
    mine: str(c.mine),
    action: mdList(c.action),
    doubt: mdList(c.doubt),
    tags: cleanTags(c.tags),
    related: (Array.isArray(c.related) ? c.related : []).map(String).filter(x => ids.has(x) && x !== n.id).slice(0, 3),
    status: 'done', error: null, edited: false, analyzedAt: new Date().toISOString(), model: s.model,
  });
  // 提炼的这几十秒里，你可能收藏了它、写了补充：所以重新从本机读一遍再写回去
  const cur = await db.get('notes', note.id);
  if (!cur) return [];
  fill(cur, cards[0]);
  // AI 觉得值得一试的，自动放进「待尝试」；你自己在卡片里选过的，就不动
  if (cards[0].try === true && !cur.todo && !cur.todoSet) cur.todo = 'want';
  await db.put('notes', cur);
  const made = [cur];
  for (const [i, c] of cards.slice(1).entries()) {
    const child = {
      id: uid('n'), batch: cur.batch, createdAt: new Date(Date.parse(cur.createdAt) - i - 1).toISOString(),
      raw: cur.raw, links: cur.links || [], star: false, todo: c.try === true ? 'want' : null, thoughts: [],
    };
    fill(child, c);
    await db.put('notes', child);
    made.push(child);
  }
  return made;
}

/* ---------------------------------------------------------------- 提炼队列：可以连着记好几条，一条条排队提炼 */
const Q = { list: [], cur: null, start: 0, err: null };
function enqueue(ids) {
  for (const id of ids) if (id && id !== Q.cur && !Q.list.includes(id)) Q.list.push(id);
  Q.err = null;
  pump();
}
async function pump() {
  if (Q.cur || !Q.list.length) return;
  const id = Q.list.shift();
  const note = await db.get('notes', id);
  if (!note) { pump(); return; }
  Q.cur = id;
  Q.start = Date.now();
  refresh(id);
  let made = [];
  try {
    made = await analyze(note);
    state.fresh = [...made.map(n => n.id), ...state.fresh.filter(x => !made.some(n => n.id === x))].slice(0, 6);
    if (made.length && state.tab !== 'record' && sheetCtx?.id !== id) {
      toast(`✓ 提炼好了：${titleOf(made[0])}${made.length > 1 ? ` 等 ${made.length} 张` : ''}`);
    }
  } catch (e) {
    const err = toAppError(e);
    const cur = await db.get('notes', id);
    if (cur && !isDone(cur)) { cur.error = err.title; await db.put('notes', cur); }
    Q.err = { id, err };
    Q.list = []; // 出错了（多半是没网、key 不对），后面的先不跑
  } finally {
    Q.cur = null;
  }
  refresh(id);
  pump();
}
const pendingIds = all => all.filter(n => !isDone(n) && n.id !== Q.cur && !Q.list.includes(n.id)).map(n => n.id).reverse();

/* ---------------------------------------------------------------- Markdown（只支持会用到的几种） */
function linkify(s) {
  return s.replace(URL_RE, m => {
    const cut = m.search(/&(quot|#39|lt|gt);/);
    let u = cut >= 0 ? m.slice(0, cut) : m;
    let tail = m.slice(u.length);
    const t = u.match(/[.,;:!?)\]]+$/);
    if (t) { u = u.slice(0, -t[0].length); tail = t[0] + tail; }
    return `<a href="${u}" target="_blank" rel="noopener">${u}</a>${tail}`;
  });
}
/* titles：把《标题》变成能点开的卡片链接 */
function md(src, titles) {
  const lines = esc(src || '').split(/\r?\n/);
  const inline = s => {
    s = linkify(s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>'));
    if (titles) s = s.replace(/《([^《》]{1,60})》/g, (m, t) => (titles.has(t) ? `<a class="cref" data-act="open" data-id="${titles.get(t)}">《${t}》</a>` : m));
    return s;
  };
  let html = '', list = null, para = [], quote = [];
  const flushP = () => { if (para.length) { html += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
  const flushL = () => { if (list) { html += `<${list.t}>` + list.items.map(i => `<li>${inline(i)}</li>`).join('') + `</${list.t}>`; list = null; } };
  const flushQ = () => { if (quote.length) { html += '<blockquote>' + quote.map(inline).join('<br>') + '</blockquote>'; quote = []; } };
  const flush = () => { flushP(); flushL(); flushQ(); };
  for (const raw of lines) {
    const l = raw.trimEnd();
    let m;
    if (!l.trim()) { flush(); continue; }
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { flush(); const lv = m[1].length <= 2 ? 3 : 4; html += `<h${lv}>${inline(m[2])}</h${lv}>`; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { flush(); html += '<hr>'; continue; }
    if ((m = l.match(/^\s*&gt;\s?(.*)$/))) { flushP(); flushL(); quote.push(m[1]); continue; }
    if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { flushP(); flushQ(); if (list?.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = l.match(/^\s*\d+[.)、]\s*(.*)$/))) { flushP(); flushQ(); if (list?.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    flushL(); flushQ(); para.push(l);
  }
  flush();
  return html;
}
const titleMap = all => new Map(all.filter(isDone).map(n => [esc(titleOf(n)), n.id]));

/* ---------------------------------------------------------------- 状态 */
const state = {
  tab: 'record',
  fresh: [],          // 这次打开以后刚提炼好的卡片 id，新的在前
  recall: null,       // 「温故」里手动换过的卡片
  lib: { type: 'all', tag: '', q: '' },
  task: null,         // 正在进行的提问 / 复盘：{ kind: 'ask'|'review', start, label }
  taskErr: null,      // { kind, err, arg }
  askDraft: '',
  exportRange: '30',
  updating: false,
  reg: null,
};
let sheetCtx = null;
const sheetStack = []; // 从一张卡片点到另一张时，记住来路，「返回」能回去

/* ---------------------------------------------------------------- 通用片段 */
function setTop(title, sub) { $('#top').innerHTML = `<h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`; }
function view(h) { $('#view').innerHTML = h; }
const secs = start => Math.round((Date.now() - start) / 1000);
const workingBox = (label, start, more = '') => `<div class="working"><div class="spinner"></div><div><b>${esc(label)}</b>
  <div class="muted small">已经 <span data-start="${start}">${secs(start)}</span> 秒，一般十几到几十秒。${more}</div></div></div>`;
function errorNotice(err) {
  return `<div class="notice err"><b>${esc(err.title)}</b>${esc(err.hint)}
    ${err.detail ? `<details class="fold"><summary>DeepSeek 的原话</summary><div class="tiny prose">${esc(err.detail)}</div></details>` : ''}</div>`;
}
const typeChip = n => {
  const t = TYPE[n.type];
  if (t && isDone(n)) return `<span class="tchip t-${t.c}">${t.i} ${t.k}</span>`;
  return `<span class="tchip wait">${Q.cur === n.id ? '提炼中…' : Q.list.includes(n.id) ? '排队中' : '⏳ 待提炼'}</span>`;
};
const todoBadge = n => (n.todo ? `<span class="badge try-${n.todo}">${TRY_LABEL[n.todo]}</span>` : '');
function cardPreview(n, more = false) {
  const t = isDone(n) && TYPE[n.type];
  return `<div class="nc ${t ? 't-' + t.c : 'wait'}" data-act="open" data-id="${n.id}">
    <div class="nc-top">${typeChip(n)}${todoBadge(n)}${n.star ? '<span class="star">★</span>' : ''}<span class="nc-date">${shortDate(n.createdAt)}</span></div>
    <div class="nc-title">${esc(titleOf(n))}</div>
    <div class="nc-gist">${esc(n.gist || clip(n.raw, 90))}</div>
    ${more && n.mine ? `<div class="nc-mine"><span>我的版本</span>${esc(clip(n.mine, 110))}</div>` : ''}
    ${n.tags?.length ? `<div class="nc-tags">${n.tags.map(x => `<span>#${esc(x)}</span>`).join('')}</div>` : ''}
  </div>`;
}
function noteRow(n) {
  const t = isDone(n) && TYPE[n.type];
  return `<div class="item" data-act="open" data-id="${n.id}"><div class="ic">${t ? t.i : '⏳'}</div>
    <div class="t"><div class="tl">${esc(titleOf(n))}${t ? '' : `<span class="badge">${Q.cur === n.id ? '提炼中' : Q.list.includes(n.id) ? '排队中' : '待提炼'}</span>`}${todoBadge(n)}</div>
    <div class="pv">${esc(n.gist || clip(n.raw, 90))}</div></div><div class="tm">${shortDate(n.createdAt)}</div></div>`;
}

/* ---------------------------------------------------------------- 记一条 */
function installCard() {
  return `<div class="notice warn"><b>先把它装到主屏幕</b>
    <ol class="steps"><li>点 Safari 底部的「分享」按钮（方框加向上的箭头）</li><li>往下找「添加到主屏幕」，点「添加」</li>
    <li>从主屏幕的「灵感库」图标打开。<b>第一次打开时保持联网</b>，看到“已可离线使用”就装好了</li></ol>
    <div class="small">在 Safari 里记的内容，主屏幕版本里看不到，所以请装好以后再开始用。</div>
    <div class="row" style="margin-top:6px"><button class="btn ghost small" data-act="hide-install">知道了，先在这里看看</button></div></div>`;
}
async function viewRecord() {
  const [s, all, lastBackup] = await Promise.all([getSettings(), allNotes(), db.get('kv', 'lastBackup')]);
  if (state.tab !== 'record') return; // 读数据的这一会儿，你可能已经点去别的页面了
  setTop('记一条', cnToday());
  let h = '';
  if (isIOS() && !isStandalone() && !LS.get('hideInstall')) h += installCard();
  if (!s.apiKey.trim()) {
    h += `<div class="notice info"><b>先填 DeepSeek API key</b>有了它，AI 才能帮你提炼。没填也可以先记，之后一键提炼。
      <div class="row" style="margin-top:8px"><button class="btn small primary" data-act="tab" data-tab="settings">去设置</button></div></div>`;
  }
  if (all.length >= 20 && (!lastBackup || daysAgo(lastBackup) > 30)) {
    h += `<div class="notice warn"><b>${lastBackup ? `已经 ${daysAgo(lastBackup)} 天没备份了` : '还没有备份过'}</b>卡片只存在这台手机里，导出一份更安心。
      <div class="row" style="margin-top:8px"><button class="btn small" data-act="tab" data-tab="settings">去备份</button></div></div>`;
  }
  h += `<div class="card writer"><textarea id="write" class="write" placeholder="看到什么好观点、好项目、好工具？&#10;&#10;直接粘贴文字或链接，或者点键盘上的 🎤 说出来。&#10;顺便说一句你自己怎么想，提炼得会更准。"></textarea>
      <div class="meta"><button class="btn ghost small" data-act="paste">📋 粘贴</button><span id="count">0 字</span></div></div>
    <button class="btn primary block" data-act="save-ai">保存，让 AI 提炼</button>
    <div class="row" style="justify-content:center;margin-top:4px"><button class="btn ghost small" data-act="save-only">只保存，稍后再提炼</button></div>
    <div id="live"></div>`;
  view(h);
  $('#write').value = LS.get('draft') || '';
  updateCount();
  await renderLive(all);
}
/* 「记一条」下半部分：单独刷新，免得冲掉正在写的字 */
async function renderLive(all) {
  if (!$('#live')) return;
  all = all || await allNotes();
  if (!$('#live')) return;
  const today = all.filter(n => dayOf(n.createdAt) === ymd(new Date())).length;
  setTop('记一条', `${cnToday()}${today ? ` · 今天记了 ${today} 条` : ''}`);
  let h = '';
  if (Q.cur) h += `<div class="card">${workingBox('DeepSeek 正在提炼…', Q.start, Q.list.length ? `后面还有 ${Q.list.length} 条排队。` : '可以接着记下一条。')}</div>`;
  if (Q.err) {
    h += `${errorNotice(Q.err.err)}<div class="row" style="margin:-4px 0 12px">
      <button class="btn small primary" data-act="retry-queue">再试一次</button><button class="btn small ghost" data-act="dismiss-qerr">先不管</button>
      <span class="tiny muted">记下的内容都保存好了</span></div>`;
  }
  const fresh = state.fresh.map(id => all.find(n => n.id === id)).filter(n => n && isDone(n)).slice(0, 3);
  if (fresh.length) {
    h += `<div class="section-title row">✨ 刚提炼好<span class="spacer"></span><button class="btn ghost small" data-act="dismiss-fresh">收起</button></div>${fresh.map(n => cardPreview(n, true)).join('')}`;
  }
  const pend = pendingIds(all);
  if (pend.length && !Q.err) {
    h += `<div class="notice warn"><b>有 ${pend.length} 条还没提炼</b>没网或者没填 key 时记下的，有网了点一下就行。
      <div class="row" style="margin-top:8px"><button class="btn small primary" data-act="run-pending">全部提炼</button></div></div>`;
  }
  const rc = recallNote(all);
  if (rc) {
    h += `<div class="section-title row">🔁 温故 · ${calDaysAgo(rc.createdAt)} 天前记的<span class="spacer"></span>
      <button class="btn ghost small" data-act="recall-next" data-id="${rc.id}">换一张</button></div>${cardPreview(rc, true)}`;
  }
  const recent = all.filter(n => !fresh.includes(n) && n !== rc).slice(0, 5);
  if (recent.length) h += `<div class="section-title">最近记的</div><div class="list">${recent.map(noteRow).join('')}</div>`;
  $('#live').innerHTML = h;
}
/* 温故：每天挑一张以前（至少是昨天）的卡片给你看；攒够 3 张才出现 */
function recallNote(all) {
  const pool = all.filter(n => isDone(n) && calDaysAgo(n.createdAt) >= 1);
  if (pool.length < 3) return null;
  const picked = state.recall && pool.find(x => x.id === state.recall);
  if (picked) return picked;
  let h = 7;
  for (const c of ymd(new Date())) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}
function updateCount() {
  const ta = $('#write'), c = $('#count');
  if (ta && c) c.textContent = `${ta.value.replace(/\s/g, '').length} 字`;
}
async function saveNote(withAI) {
  const ta = $('#write');
  const raw = (ta?.value || '').trim();
  if (!raw) { toast('先写点什么，或者粘贴进来'); return; }
  const id = uid('n');
  const note = { id, batch: id, createdAt: new Date().toISOString(), raw, links: linksOf(raw), status: 'pending', star: false, todo: null, thoughts: [] };
  await db.put('notes', note);
  ta.value = '';
  ta.blur();
  LS.del('draft');
  updateCount();
  requestPersist();
  const s = await getSettings();
  if (withAI && s.apiKey.trim()) { enqueue([id]); toast('已保存，正在提炼'); }
  else toast(withAI ? '已保存。填好 API key 后再提炼' : '已保存', 2600);
  renderLive();
}
async function pasteIn() {
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch (e) { toast('没读到剪贴板。长按输入框，选「粘贴」也行', 3000); return; }
  if (!t.trim()) { toast('剪贴板是空的'); return; }
  const ta = $('#write');
  ta.value = ta.value.trim() ? ta.value.trimEnd() + '\n' + t : t;
  LS.set('draft', ta.value);
  updateCount();
}

/* 后台任务结束后，只刷新跟它有关的地方，免得冲掉你正在填的东西 */
function refresh(noteId) {
  if (sheetCtx?.id && (noteId == null || sheetCtx.id === noteId) && !sheetCtx.editing) openNote(sheetCtx.id);
  if (state.tab === 'record') { renderLive(); }
  else if (state.tab === 'library') renderLib();
}

/* ---------------------------------------------------------------- 灵感库 */
async function viewLibrary() {
  const all = await allNotes();
  if (state.tab !== 'library') return;
  setTop('灵感库', all.length ? `${all.length} 张卡片` : '');
  view(`<input type="search" id="lq" placeholder="搜索标题、内容、标签" value="${esc(state.lib.q)}"><div id="lchips"></div><div id="llist"></div>`);
  renderLib(all);
}
async function renderLib(all) {
  if (!$('#llist')) return;
  all = all || await allNotes();
  const L = state.lib;
  const done = all.filter(isDone);
  const chip = (k, label, n) => `<button class="chip ${L.type === k ? 'on' : ''}" data-act="lib-type" data-k="${k}">${label}${n != null ? ` <i>${n}</i>` : ''}</button>`;
  const cnt = k => done.filter(n => n.type === k).length;
  const pend = all.length - done.length;
  const trying = all.filter(n => n.todo === 'want' || n.todo === 'doing').length;
  let c = '<div class="chips">' + chip('all', '全部', all.length) + chip('star', '★ 收藏', all.filter(n => n.star).length)
    + TYPES.map(t => (cnt(t.k) || L.type === t.k ? chip(t.k, `${t.i} ${t.k}`, cnt(t.k)) : '')).join('')
    + (trying || L.type === 'try' ? chip('try', '🧪 待尝试', trying) : '')
    + (pend || L.type === 'pending' ? chip('pending', '⏳ 待提炼', pend) : '') + '</div>';
  const tags = topTags(done, 40);
  if (L.tag) c += `<div class="chips"><button class="chip on" data-act="lib-tag" data-k="">#${esc(L.tag)} ✕</button></div>`;
  else if (tags.length) {
    c += `<details class="tagfold"><summary>按标签看</summary><div class="chips wrap">${tags.map(([t, n]) =>
      `<button class="chip" data-act="lib-tag" data-k="${esc(t)}">#${esc(t)} <i>${n}</i></button>`).join('')}</div></details>`;
  }
  $('#lchips').innerHTML = c;
  renderLibList(all);
}
async function renderLibList(all) {
  const box = $('#llist');
  if (!box) return;
  all = all || await allNotes();
  const L = state.lib;
  let list = all;
  if (L.type === 'star') list = list.filter(n => n.star);
  else if (L.type === 'pending') list = list.filter(n => !isDone(n));
  else if (L.type === 'try') list = list.filter(n => n.todo === 'want' || n.todo === 'doing');
  else if (L.type !== 'all') list = list.filter(n => isDone(n) && n.type === L.type);
  if (L.tag) list = list.filter(n => n.tags?.includes(L.tag));
  const q = L.q.trim().toLowerCase();
  if (q) list = list.filter(n => noteText(n).includes(q));
  let h = '';
  if (!all.length) h = '<div class="empty">还没有卡片。<br>去「记一条」记下第一个想法吧。</div>';
  else if (!list.length) h = '<div class="empty">没有符合条件的卡片</div>';
  for (const [ym, ns] of groupBy(list, n => dayOf(n.createdAt).slice(0, 7))) {
    h += `<div class="section-title">${+ym.slice(0, 4)}年${+ym.slice(5)}月 · ${ns.length} 张</div>${ns.map(n => cardPreview(n)).join('')}`;
  }
  box.innerHTML = h;
}

/* ---------------------------------------------------------------- 弹出页 */
function sheet(title, body, ctx = {}) {
  sheetCtx = ctx;
  const el = $('#sheet');
  el.innerHTML = `<div class="bar"><button class="btn ghost" data-act="close-sheet">‹ 返回</button><h2>${esc(title)}</h2><span style="min-width:64px"></span></div><div class="body">${body}</div>`;
  if (el.hidden) { el.hidden = false; el.scrollTop = 0; }
  document.body.style.overflow = 'hidden';
}
function hideSheet() { $('#sheet').hidden = true; sheetCtx = null; sheetStack.length = 0; document.body.style.overflow = ''; }
function closeSheet() { hideSheet(); render(); }
/* 没能自动复制时的退路：把文字摆出来，手动全选拷贝，或者用系统分享 */
function showTextSheet(title, text) {
  const back = sheetCtx?.reopen;
  sheet(title, `<div class="notice info">没能自动复制。点「全选」，再点弹出来的「拷贝」；或者点「分享…」，选「拷贝」或直接发到别的 App。</div>
    <div class="card"><textarea id="tsheet" class="mem" readonly>${esc(text)}</textarea></div>
    <div class="row" style="margin:8px 0 20px"><button class="btn primary" data-act="ts-select">全选</button>
      ${navigator.share ? '<button class="btn" data-act="ts-share">分享…</button>' : ''}</div>`, { back: back || closeSheet });
}

async function openNote(id) {
  const n = await db.get('notes', id);
  if (!n) { closeSheet(); return; }
  const all = await allNotes();
  const t = isDone(n) && TYPE[n.type];
  const running = Q.cur === id;
  const queued = Q.list.includes(id);
  const draft = sheetCtx?.id === id ? $('#thought')?.value || '' : '';
  const sec = (title, cls, text) => (text ? `<div class="sec ${cls}"><h4>${title}</h4><div class="md">${md(text)}</div></div>` : '');
  let h = `<div class="card detail ${t ? 't-' + t.c : ''}">
    <div class="row">${typeChip(n)}<span class="muted small">${fullTime(n.createdAt)}</span><span class="spacer"></span>
      <button class="starbtn ${n.star ? 'on' : ''}" data-act="star" data-id="${id}" aria-label="收藏">${n.star ? '★' : '☆'}</button></div>
    <h2 class="d-title">${esc(titleOf(n))}</h2>`;
  if (running) h += `<div class="notice info">${workingBox(isDone(n) ? '正在重新提炼…' : 'DeepSeek 正在提炼…', Q.start)}</div>`;
  if (Q.err?.id === id) h += errorNotice(Q.err.err);
  if (isDone(n)) {
    if (n.gist) h += `<div class="gist">${esc(n.gist)}</div>`;
    h += sec('📌 要点', '', n.points) + sec('🙋 我的版本', 'mine', n.mine) + sec('👣 怎么用', '', n.action) + sec('🤔 冷静想想', 'doubt', n.doubt);
    if (n.tags?.length) h += `<div class="d-tags">${n.tags.map(x => `<button class="chip" data-act="goto-tag" data-k="${esc(x)}">#${esc(x)}</button>`).join('')}</div>`;
  } else {
    if (!running) {
      h += `<div class="notice warn"><b>${queued ? '排队等提炼' : '还没有提炼'}</b>${esc(n.error ? `上次没成功：${n.error}。` : '')}有网的时候点下面的「让 AI 提炼」就行。</div>`;
    }
    h += `<div class="prose">${linkify(esc(n.raw))}</div>`;
  }
  if (n.links?.length) {
    h += `<div class="links">${n.links.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">🔗 ${esc(clip(u.replace(/^https?:\/\//, ''), 46))}</a>`).join('')}</div>`;
  }
  h += '</div>';
  if (isDone(n)) {
    h += `<div class="card"><h3 class="h">🧪 试一试</h3><div class="seg" id="seg">${TRY.map(([k, l]) =>
      `<button class="${(n.todo || '') === k ? 'on' : ''}" data-act="set-try" data-id="${id}" data-k="${k}">${l}</button>`).join('')}</div></div>`;
  }
  h += `<div class="card"><h3 class="h">✍️ 我的补充</h3>
    ${(n.thoughts || []).map((x, i) => `<div class="thought"><div class="tt">${fullTime(x.at)}</div><div class="prose">${linkify(esc(x.text))}</div>
      <button class="x" data-act="del-thought" data-id="${id}" data-k="${i}" aria-label="删除这条补充">✕</button></div>`).join('')}
    <textarea id="thought" rows="2" placeholder="后来又想到什么、试过以后的感受，都可以写在这里"></textarea>
    <div class="row" style="margin-top:8px"><button class="btn small" data-act="add-thought" data-id="${id}">添加</button>
      ${n.thoughts?.length && isDone(n) ? '<span class="tiny muted">点「重新提炼」，AI 会把补充也融进卡片</span>' : ''}</div></div>`;
  const relIds = new Set([...(n.related || []), ...all.filter(x => x.related?.includes(id)).map(x => x.id)]);
  const sib = all.filter(x => x.batch && x.batch === n.batch && x.id !== id);
  const rel = all.filter(x => relIds.has(x.id) && x.id !== id && !sib.includes(x));
  if (sib.length) h += `<div class="section-title">📎 同一次记录拆出来的</div>${sib.map(x => cardPreview(x)).join('')}`;
  if (rel.length) h += `<div class="section-title">🔗 相关的卡片</div>${rel.map(x => cardPreview(x)).join('')}`;
  if (isDone(n)) h += `<details class="fold"><summary>我记的原话</summary><div class="prose">${linkify(esc(n.raw))}</div></details>`;
  h += `<div class="row" style="margin:16px 0 20px">
    <button class="btn primary" data-act="reanalyze" data-id="${id}" ${running || queued ? 'disabled' : ''}>${isDone(n) ? '重新提炼' : '让 AI 提炼'}</button>
    <button class="btn" data-act="edit" data-id="${id}" ${running ? 'disabled' : ''}>编辑</button>
    <button class="btn" data-act="share-note" data-id="${id}">分享</button>
    <span class="spacer"></span>
    <button class="btn danger" data-act="delete" data-id="${id}" ${running ? 'disabled' : ''}>删除</button></div>`;
  sheet(t ? `${t.i} ${t.k}` : '待提炼', h, { id, reopen: () => openNote(id) });
  if (draft && $('#thought')) $('#thought').value = draft;
}
async function editNote(id) {
  const n = await db.get('notes', id);
  if (!n) return;
  const ta = (key, label, rows) => `<label class="field" for="e-${key}">${label}</label><textarea id="e-${key}" rows="${rows}">${esc(n[key] || '')}</textarea>`;
  let h = '<div class="card">';
  if (isDone(n)) {
    h += `<label class="field" for="e-title">标题</label><input id="e-title" type="text" value="${esc(n.title || '')}">
      <label class="field" for="e-type">类型</label><select id="e-type">${TYPES.map(t => `<option value="${t.k}" ${t.k === n.type ? 'selected' : ''}>${t.i} ${t.k}</option>`).join('')}</select>
      <label class="field" for="e-tags">标签（用空格隔开）</label><input id="e-tags" type="text" value="${esc((n.tags || []).join(' '))}">`
      + ta('gist', '一句话', 2) + ta('points', '要点', 6) + ta('mine', '我的版本', 4) + ta('action', '怎么用', 4) + ta('doubt', '冷静想想', 4);
  }
  h += ta('raw', '我记的原话', 6) + '</div>';
  h += `<div class="row" style="margin:8px 0 20px"><button class="btn primary" data-act="save-edit" data-id="${id}">保存</button><button class="btn" data-act="close-sheet">取消</button></div>`;
  sheet('编辑卡片', h, { id, editing: true, back: () => openNote(id) });
}
async function saveEdit(id) {
  const n = await db.get('notes', id);
  if (!n) return;
  const raw = $('#e-raw').value.trim();
  if (!raw) { toast('原话不能是空的'); return; }
  const rawChanged = raw !== n.raw;
  n.raw = raw;
  n.links = linksOf(raw);
  if (isDone(n)) {
    Object.assign(n, {
      title: $('#e-title').value.trim() || n.title,
      type: cleanType($('#e-type').value),
      tags: cleanTags($('#e-tags').value),
      gist: $('#e-gist').value.trim(), points: $('#e-points').value.trim(), mine: $('#e-mine').value.trim(),
      action: $('#e-action').value.trim(), doubt: $('#e-doubt').value.trim(),
      edited: true, updatedAt: new Date().toISOString(),
    });
  }
  await db.put('notes', n);
  toast(rawChanged && isDone(n) ? '已保存。原话改了，想让卡片跟着变，就点「重新提炼」' : '已保存', 3200);
  openNote(id);
}

/* ---------------------------------------------------------------- 复盘 */
async function viewReview() {
  const [all, revs] = await Promise.all([allNotes(), db.all('reviews')]);
  if (state.tab !== 'review') return;
  revs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  setTop('复盘', '把收集的想法用起来');
  const done = all.filter(isDone);
  const month = ymd(new Date()).slice(0, 7);
  const tries = all.filter(n => n.todo === 'doing').concat(all.filter(n => n.todo === 'want'));
  const busy = !!state.task;
  const errFor = k => (state.taskErr?.kind === k ? `${errorNotice(state.taskErr.err)}<div class="row" style="margin:-4px 0 4px">
    <button class="btn small ghost" data-act="dismiss-task-err">知道了</button></div>` : '');
  let h = `<div class="card"><div class="stats"><div><b>${all.length}</b><span>卡片</span></div>
    <div><b>${all.filter(n => dayOf(n.createdAt).startsWith(month)).length}</b><span>本月新增</span></div>
    <div><b>${tries.length}</b><span>待尝试</span></div><div><b>${all.filter(n => n.todo === 'done').length}</b><span>试过了</span></div></div>`;
  if (done.length) {
    const counts = TYPES.map(t => [t, done.filter(n => n.type === t.k).length]).filter(x => x[1]);
    h += `<div class="tbar">${counts.map(([t, c]) => `<span class="t-${t.c}" style="flex:${c}"></span>`).join('')}</div>
      <div class="legend">${counts.map(([t, c]) => `<span class="t-${t.c}">${t.k} ${c}</span>`).join('')}</div>`;
  }
  h += '</div>';
  h += `<div class="card"><h2>🔎 问问我的灵感库</h2><p class="muted small">AI 会读你所有的卡片来回答。</p>
    <textarea id="ask" rows="3" placeholder="想问什么都行，比如：我收藏的赚钱方法里，哪个最适合我现在开始？">${esc(state.askDraft)}</textarea>
    <div class="chips wrap">${ASK_EXAMPLES.map(q => `<button class="chip" data-act="ask-eg" data-k="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    ${state.task?.kind === 'ask' ? workingBox(state.task.label, state.task.start, '可以先去别的页面。')
    : `<div class="row" style="margin-top:6px"><button class="btn primary" data-act="ask" ${busy ? 'disabled' : ''}>问</button></div>`}
    ${errFor('ask')}</div>`;
  h += `<div class="card"><h2>🧠 阶段复盘</h2><p class="muted small">让 AI 读一段时间的卡片：你在关注什么、最值得留下的想法、想法之间的联系、最值得行动的一件事（附 7 天计划），以及哪些可以先放下。</p>
    ${state.task?.kind === 'review' ? workingBox(state.task.label, state.task.start, '可以先去别的页面。')
    : `<div class="row" style="margin-top:8px"><button class="btn primary" data-act="review" data-k="7" ${busy ? 'disabled' : ''}>最近 7 天</button>
      <button class="btn" data-act="review" data-k="30" ${busy ? 'disabled' : ''}>最近 30 天</button><button class="btn" data-act="review" data-k="0" ${busy ? 'disabled' : ''}>全部</button></div>`}
    ${errFor('review')}</div>`;
  h += `<div class="card"><h2>🧪 待尝试 <span class="muted small">${tries.length} 个</span></h2>
    ${tries.length ? `<div class="list flat">${tries.map(noteRow).join('')}</div>`
    : '<p class="muted small">工具、项目、方法类的卡片，提炼时会自动放进这里。试过以后在卡片里点「试过了」，再写一句感受。</p>'}</div>`;
  h += `<div class="card"><h2>📤 交给其他 AI</h2><p class="muted small">把一段时间的卡片导出成一份文字，开头已经写好了提问。直接粘贴给 DeepSeek、豆包、ChatGPT、Claude 等，让它审查你这段时间的想法、帮你定实现计划。</p>
    <select id="x-range">${[['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 90 天'], ['0', '全部']].map(([v, l]) =>
    `<option value="${v}" ${v === state.exportRange ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="row small" style="margin-top:10px;flex-wrap:nowrap"><input type="checkbox" id="x-star" style="width:auto"><span>只要收藏（★）的卡片</span></label>
    <div class="row" style="margin-top:10px"><button class="btn primary" data-act="export-ai-copy">复制全文</button><button class="btn" data-act="export-ai-file">导出成文件</button></div></div>`;
  if (revs.length) {
    h += `<div class="section-title">以前的问答和复盘</div><div class="list">${revs.map(r => `<div class="item" data-act="open-rev" data-id="${r.id}">
      <div class="ic">${r.kind === 'ask' ? '🔎' : '🧠'}</div><div class="t"><div class="tl">${esc(r.title)}</div><div class="pv">${esc(firstText(r.text))}</div></div>
      <div class="tm">${shortDate(r.createdAt)}</div></div>`).join('')}</div>`;
  }
  view(h);
}
async function runAsk() {
  if (state.task) return;
  const q = ($('#ask')?.value ?? state.askDraft).trim();
  if (!q) { toast('先写下你想问的'); return; }
  const all = await allNotes();
  if (!all.length) { toast('灵感库还是空的，先记几条吧'); return; }
  state.askDraft = q;
  await runTask('ask', 'AI 正在翻你的灵感库…', async (P, s, about) => {
    const user = `今天是：${ymd(new Date())}\n\n【关于我】\n${about.trim() || '（还没有填）'}\n\n【灵感卡片（共 ${all.length} 张，从新到旧）】\n${packCards(all, false)}\n\n【我的问题】\n${q}`;
    const r = await askAI(withExtra(P.ask, s), user);
    const text = str(r.answer);
    if (!text) throw new AppError('AI 没写出回答', '再试一次。', JSON.stringify(r).slice(0, 600));
    const ids = new Set(all.map(n => n.id));
    state.askDraft = '';
    return { kind: 'ask', title: q, text, n: all.length, cards: (Array.isArray(r.cards) ? r.cards : []).map(String).filter(x => ids.has(x)).slice(0, 8) };
  });
}
async function runReview(days) {
  if (state.task) return;
  const all = await allNotes();
  const since = days ? Date.now() - days * 864e5 : 0;
  const list = all.filter(n => Date.parse(n.createdAt) >= since);
  if (!list.length) { toast(days ? `最近 ${days} 天还没有卡片` : '灵感库还是空的'); return; }
  const label = days ? `最近 ${days} 天` : '全部';
  await runTask('review', `正在复盘${label}的 ${list.length} 张卡片…`, async (P, s, about) => {
    const user = `今天是：${ymd(new Date())}\n\n【关于我】\n${about.trim() || '（还没有填）'}\n\n【灵感卡片（${label}，共 ${list.length} 张，从新到旧）】\n${packCards(list, true)}`;
    const r = await askAI(withExtra(P.review, s), user);
    const text = str(r.review);
    if (!text) throw new AppError('AI 没写出复盘', '再试一次。', JSON.stringify(r).slice(0, 600));
    return { kind: 'review', title: `${label}复盘 · ${list.length} 张`, text, n: list.length, cards: [] };
  });
}
async function runTask(kind, label, work) {
  state.task = { kind, start: Date.now(), label };
  state.taskErr = null;
  if (state.tab === 'review') render();
  try {
    const [P, s, about] = await Promise.all([loadPrompts(), getSettings(), getAbout()]);
    const rec = { id: uid('r'), createdAt: new Date().toISOString(), ...(await work(P, s, about)) };
    await db.put('reviews', rec);
    state.task = null;
    if (state.tab === 'review') { render(); openRev(rec.id); } else toast(kind === 'ask' ? '回答好了，在「复盘」里' : '复盘写好了，在「复盘」里', 3000);
  } catch (e) {
    state.task = null;
    state.taskErr = { kind, err: toAppError(e) };
    if (state.tab === 'review') render(); else toast(`${kind === 'ask' ? '提问' : '复盘'}没成功，去「复盘」看看`, 3000);
  }
}
async function openRev(id) {
  const r = await db.get('reviews', id);
  if (!r) return;
  const all = await allNotes();
  const cards = (r.cards || []).map(x => all.find(n => n.id === x)).filter(Boolean);
  sheet(r.kind === 'ask' ? '问答' : '阶段复盘', `
    <div class="card">${r.kind === 'ask' ? `<div class="q">${esc(r.title)}</div>` : `<h2>${esc(r.title)}</h2>`}
      <div class="muted small" style="margin:6px 0 10px">${fullTime(r.createdAt)} · 参考了 ${r.n} 张卡片</div><div class="md">${md(r.text, titleMap(all))}</div></div>
    ${cards.length ? `<div class="section-title">提到的卡片</div>${cards.map(n => cardPreview(n)).join('')}` : ''}
    <div class="row" style="margin:12px 0 20px"><button class="btn" data-act="share-rev" data-id="${id}">分享 / 导出</button>
      ${r.kind === 'ask' ? `<button class="btn" data-act="ask-again" data-id="${id}">再问一次</button>` : ''}
      <span class="spacer"></span><button class="btn danger" data-act="delete-rev" data-id="${id}">删除</button></div>`,
  { rev: id, reopen: () => openRev(id) });
}

/* 导出给其他 AI */
async function buildExport(days, onlyStar) {
  const [all, P, about] = await Promise.all([allNotes(), loadPrompts(), getAbout()]);
  const since = days ? Date.now() - days * 864e5 : 0;
  const list = all.filter(n => Date.parse(n.createdAt) >= since && (!onlyStar || n.star)).reverse(); // 从旧到新，读起来顺
  if (!list.length) return { n: 0, text: '' };
  const from = dayOf(list[0].createdAt), to = dayOf(list[list.length - 1].createdAt);
  const range = days ? `最近 ${days} 天（${from} 至 ${to}）` : `${from} 至 ${to}`;
  const head = P.exportHead.replace('{范围}', range).replace('{数量}', String(list.length))
    .replace('{关于我}', about.trim() ? `【关于我】\n${about.trim()}` : '').trim();
  return { n: list.length, text: `# 我的灵感卡片\n\n${head}\n\n---\n\n${list.map(n => cardMd(n)).join('\n\n---\n\n')}\n` };
}

/* ---------------------------------------------------------------- 复制、分享、导出文件 */
/* Safari 要求在点按钮的那一刻就开始写剪贴板，所以先占好位置，内容随后异步交给它 */
async function copyText(getText) {
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      const blob = Promise.resolve(getText()).then(t => { if (!t) throw new Error('empty'); return new Blob([t], { type: 'text/plain' }); });
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return true;
    }
    const t = await getText();
    if (!t) return false;
    await navigator.clipboard.writeText(t);
    return true;
  } catch (e) {
    return false;
  }
}
async function shareText(title, text) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (await copyText(() => text)) toast('已复制，可以去别的 App 粘贴');
  else showTextSheet(title, text);
}
async function shareFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  return true;
}

/* ---------------------------------------------------------------- 设置 */
async function viewSettings() {
  const [s, about, all, lastBackup] = await Promise.all([getSettings(), getAbout(), allNotes(), db.get('kv', 'lastBackup')]);
  if (state.tab !== 'settings') return;
  setTop('设置', '所有数据只存在这台手机上');
  const custom = !MODELS.some(m => m[0] === s.model);
  view(`
  <div class="card"><h2>DeepSeek</h2>
    <label class="field" for="s-key">API key</label>
    <div class="inputwrap"><input id="s-key" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="sk-…" value="${esc(s.apiKey)}">
      <button class="btn small" data-act="toggle-key">显示</button></div>
    <div class="tiny muted" style="margin-top:4px">在 platform.deepseek.com 左边「API keys」里创建（可以和「每晚日记」用同一个）。只存在这台手机里，备份文件里也不会有它。</div>
    <label class="field" for="s-model">模型</label>
    <select id="s-model">${MODELS.map(([v, l]) => `<option value="${v}" ${v === s.model ? 'selected' : ''}>${l}</option>`).join('')}
      <option value="__custom" ${custom ? 'selected' : ''}>自己填写…</option></select>
    <input id="s-model-custom" type="text" autocapitalize="off" spellcheck="false" placeholder="模型名" value="${custom ? esc(s.model) : ''}" style="margin-top:8px;${custom ? '' : 'display:none'}">
    <details class="fold"><summary>高级</summary><div>
      <label class="field" for="s-extra">给 AI 的额外要求（每次提炼、提问、复盘都会带上）</label>
      <textarea id="s-extra" rows="3" placeholder="比如：说话再犀利一点；「冷静想想」多从投入产出算账">${esc(s.extra)}</textarea>
      <label class="field" for="s-url">接口地址</label>
      <input id="s-url" type="text" autocapitalize="off" spellcheck="false" value="${esc(s.baseUrl)}">
      <label class="row small" style="margin-top:12px;flex-wrap:nowrap"><input id="s-nothink" type="checkbox" ${s.noThinking !== false ? 'checked' : ''} style="width:auto">
        <span>关闭深度思考（更快更省钱；如果报错提到 thinking，就取消勾选）</span></label>
    </div></details>
    <div class="row" style="margin-top:14px"><button class="btn primary" data-act="save-settings">保存</button>
      <button class="btn" data-act="test-key">测试连接</button></div>
    <div id="test-result"></div>
  </div>

  <div class="card"><h2>🙋 关于我</h2>
    <p class="muted small">让 AI 更懂你。写了以后，卡片里的「我的版本」「怎么用」，还有提问和复盘，都会更贴合你的情况。随时可以改。</p>
    <textarea id="s-about" class="mem" placeholder="比如：&#10;- 现在在做什么：…&#10;- 想往哪个方向发展：副业、个人 IP、AI 相关…&#10;- 每天能投入多少时间、多少钱：…&#10;- 会什么、手上有什么资源：…&#10;- 不想做的事：…">${esc(about)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn primary" data-act="save-about">保存</button></div>
  </div>

  <div class="card"><h2>备份</h2>
    <p class="muted small">卡片只存在这台手机的这个 App 里。删掉主屏幕图标，或者在系统设置里清除 Safari 网站数据，卡片都会丢。建议每月导出一次，选「存储到文件」或发到电脑。</p>
    <div class="kv"><span>卡片</span><span>${all.length} 张</span>
      <span>上次备份</span><span>${lastBackup ? `${lastBackup.slice(0, 10)}（${daysAgo(lastBackup)} 天前）` : '还没备份过'}</span>
      <span>存储保护</span><span id="persist">…</span><span>离线可用</span><span id="offline">…</span></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-act="export-json">导出备份</button>
      <button class="btn" data-act="export-md">导出成文字</button><button class="btn" data-act="export-csv">导出表格</button></div>
    <div class="row" style="margin-top:6px"><button class="btn ghost small" data-act="import">从备份恢复…</button>
      <input id="importfile" type="file" accept=".json,application/json" hidden></div>
  </div>

  <div class="card"><h2>关于</h2>
    <p class="small muted">灵感库 v${VERSION}。只有在你点「提炼 / 问 / 复盘 / 测试连接」时，才会把相关内容发给 DeepSeek；其余什么都不上传。</p>
    ${isStandalone() ? '' : '<p class="small">提示：请从主屏幕图标打开使用，在浏览器里记的内容和主屏幕版本是分开的。</p>'}
    <div class="row"><button class="btn ghost small" data-act="check-update">检查更新</button></div>
  </div>`);
  let persisted;
  try { persisted = (await navigator.storage?.persisted?.()) ? '已开启 ✓' : '未开启（手机空间很紧张时，系统可能清理，记得备份）'; } catch (e) { persisted = '不支持'; }
  const pe = $('#persist'), off = $('#offline');
  if (pe) pe.textContent = persisted;
  if (off) off.textContent = navigator.serviceWorker?.controller ? '已就绪 ✓' : '还没有（联网打开一次就好）';
}
function readSettingsForm() {
  const sel = $('#s-model').value;
  const model = sel === '__custom' ? $('#s-model-custom').value.trim() : sel;
  return {
    apiKey: $('#s-key').value.trim(),
    model: model || DEFAULTS.model,
    extra: $('#s-extra').value.trim(),
    baseUrl: $('#s-url').value.trim() || DEFAULTS.baseUrl,
    noThinking: $('#s-nothink').checked,
  };
}
async function testKey() {
  await saveSettings(readSettingsForm());
  const box = $('#test-result');
  box.innerHTML = '<div class="working" style="margin-top:12px"><div class="spinner"></div><span>正在连接 DeepSeek…</span></div>';
  const t0 = Date.now();
  try {
    await askAI('这是一次连接测试。只输出 JSON：{"ok": true}', '测试');
    box.innerHTML = `<div class="notice info"><b>连接正常 ✓</b>用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒，设置已保存。</div>`;
    const pend = pendingIds(await allNotes());
    if (pend.length) { enqueue(pend); toast(`开始提炼之前记下的 ${pend.length} 条`); }
  } catch (e) {
    box.innerHTML = errorNotice(toAppError(e));
  }
}

/* ---------------------------------------------------------------- 备份 */
async function exportJSON() {
  const s = { ...(await getSettings()) };
  delete s.apiKey;
  const data = {
    app: 'idea-vault', format: 1, version: VERSION, exportedAt: new Date().toISOString(), settings: s,
    about: await getAbout(), notes: await db.all('notes'), reviews: await db.all('reviews'),
  };
  if (await shareFile(`灵感库备份-${ymd(new Date())}.json`, JSON.stringify(data, null, 1), 'application/json')) {
    await db.put('kv', new Date().toISOString(), 'lastBackup');
    toast('备份已导出');
    render();
  }
}
async function exportMD() {
  const list = (await allNotes()).reverse();
  const about = await getAbout();
  const text = `# 灵感库\n\n导出于 ${new Date().toLocaleString('zh-CN')}，共 ${list.length} 张卡片。\n\n${about.trim() ? `## 关于我\n\n${about.trim()}\n\n` : ''}---\n\n`
    + list.map(n => cardMd(n)).join('\n\n---\n\n');
  await shareFile(`灵感库-${ymd(new Date())}.md`, text, 'text/markdown');
}
async function exportCSV() {
  const list = (await allNotes()).reverse();
  const cell = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const head = ['日期', '类型', '标题', '一句话', '我的版本', '怎么用', '标签', '收藏', '尝试', '我的补充', '链接', '原话'];
  const rows = list.map(n => [fullTime(n.createdAt), n.type || '待提炼', titleOf(n), n.gist, n.mine, n.action, (n.tags || []).join(' '),
    n.star ? '★' : '', n.todo ? TRY_LABEL[n.todo] : '', (n.thoughts || []).map(x => x.text).join('\n'), (n.links || []).join('\n'), n.raw]);
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  await shareFile(`灵感库-${ymd(new Date())}.csv`, csv, 'text/csv');
}
async function importFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('这不是有效的备份文件'); return; }
  if (data?.app !== 'idea-vault') { toast('这不是灵感库的备份文件'); return; }
  const have = new Set((await db.all('notes')).map(n => n.id));
  let added = 0;
  for (const n of data.notes || []) if (n?.id && n.raw && !have.has(n.id)) { await db.put('notes', n); added++; }
  const haveR = new Set((await db.all('reviews')).map(r => r.id));
  for (const r of data.reviews || []) if (r?.id && !haveR.has(r.id)) await db.put('reviews', r);
  if (data.about) {
    const cur = await getAbout();
    if (!cur.trim()) await db.put('kv', data.about, 'about');
    else if (cur.trim() !== data.about.trim() && confirm('要用备份里的「关于我」替换现在的吗？\n点「取消」就保留现在的。')) await db.put('kv', data.about, 'about');
  }
  if (data.settings) {
    const { apiKey, ...rest } = data.settings;
    await saveSettings(rest);
  }
  toast(`恢复好了：新增 ${added} 张卡片`);
  render();
}

/* ---------------------------------------------------------------- 离线缓存和更新 */
function setupSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    state.reg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state !== 'installed') return;
        if (navigator.serviceWorker.controller) showUpdate();
        else toast('已可离线使用 ✓ 以后不联网也能打开', 3500);
      });
    });
  }).catch(() => { /* 本地直接打开文件时没有离线缓存，不影响使用 */ });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (state.updating) location.reload(); });
}
function showUpdate() {
  if ($('#upd')) return;
  const b = document.createElement('button');
  b.id = 'upd';
  b.className = 'btn primary small update';
  b.dataset.act = 'apply-update';
  b.textContent = '有新版本，点这里更新';
  document.body.appendChild(b);
}

/* ---------------------------------------------------------------- 事件 */
const ACT = {
  tab: el => { state.tab = el.dataset.tab; hideSheet(); render(); window.scrollTo(0, 0); },
  paste: () => pasteIn(),
  'save-ai': () => saveNote(true),
  'save-only': () => saveNote(false),
  'run-pending': async () => {
    const s = await getSettings();
    if (!s.apiKey.trim()) { state.tab = 'settings'; render(); toast('先填好 DeepSeek API key'); return; }
    enqueue(pendingIds(await allNotes()));
  },
  'retry-queue': async () => { const first = Q.err?.id; enqueue([first, ...pendingIds(await allNotes()).filter(x => x !== first)]); },
  'dismiss-qerr': () => { Q.err = null; renderLive(); },
  'dismiss-fresh': () => { state.fresh = []; renderLive(); },
  'recall-next': async (el, id) => {
    const pool = (await allNotes()).filter(n => isDone(n) && calDaysAgo(n.createdAt) >= 1 && n.id !== id);
    if (pool.length) state.recall = pool[Math.floor(Math.random() * pool.length)].id;
    renderLive();
  },
  open: (el, id) => {
    if (!$('#sheet').hidden && sheetCtx?.reopen && sheetCtx.id !== id) sheetStack.push(sheetCtx.reopen);
    openNote(id);
  },
  'close-sheet': () => {
    if (sheetCtx?.back) { sheetCtx.back(); return; }
    const prev = sheetStack.pop();
    if (prev) prev(); else closeSheet();
  },
  'lib-type': el => { state.lib.type = el.dataset.k; renderLib(); },
  'lib-tag': el => { state.lib.tag = el.dataset.k; renderLib(); },
  'goto-tag': el => { hideSheet(); state.tab = 'library'; state.lib = { type: 'all', tag: el.dataset.k, q: '' }; render(); window.scrollTo(0, 0); },
  star: async (el, id) => {
    const n = await db.get('notes', id);
    n.star = !n.star;
    await db.put('notes', n);
    el.classList.toggle('on', n.star);
    el.textContent = n.star ? '★' : '☆';
    toast(n.star ? '已收藏' : '已取消收藏', 1200);
  },
  'set-try': async (el, id) => {
    const n = await db.get('notes', id);
    n.todo = el.dataset.k || null;
    n.todoSet = true;
    await db.put('notes', n);
    document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b === el));
    if (n.todo === 'done') toast('试过了 👍 在下面写一句感受吧', 2600);
  },
  'add-thought': async (el, id) => {
    const text = ($('#thought')?.value || '').trim();
    if (!text) { toast('先写点什么'); return; }
    const n = await db.get('notes', id);
    n.thoughts = [...(n.thoughts || []), { at: new Date().toISOString(), text }];
    await db.put('notes', n);
    $('#thought').value = '';
    openNote(id);
    toast('已添加');
  },
  'del-thought': async (el, id) => {
    if (!confirm('删除这条补充？')) return;
    const n = await db.get('notes', id);
    n.thoughts.splice(+el.dataset.k, 1);
    await db.put('notes', n);
    openNote(id);
  },
  reanalyze: async (el, id) => {
    const [n, s] = await Promise.all([db.get('notes', id), getSettings()]);
    if (!s.apiKey.trim()) { toast('先去「设置」填 DeepSeek API key'); return; }
    if (n.edited && !confirm('你手动改过这张卡片，重新提炼会覆盖你的修改（收藏、补充、尝试状态会保留）。继续吗？')) return;
    enqueue([id]);
  },
  edit: (el, id) => editNote(id),
  'save-edit': (el, id) => saveEdit(id),
  'share-note': async (el, id) => { const n = await db.get('notes', id); await shareText(titleOf(n), cardMd(n, { raw: false })); },
  delete: async (el, id) => {
    if (!confirm('确定删除这张卡片吗？删除后找不回来。')) return;
    await db.del('notes', id);
    Q.list = Q.list.filter(x => x !== id);
    state.fresh = state.fresh.filter(x => x !== id);
    if (Q.err?.id === id) Q.err = null;
    closeSheet();
    toast('已删除');
  },
  ask: () => runAsk(),
  'ask-eg': el => { state.askDraft = el.dataset.k; const a = $('#ask'); if (a) a.value = el.dataset.k; },
  'ask-again': async (el, id) => {
    const r = await db.get('reviews', id);
    hideSheet();
    state.tab = 'review';
    state.askDraft = r.title;
    render();
    window.scrollTo(0, 0);
  },
  'dismiss-task-err': () => { state.taskErr = null; render(); },
  review: el => runReview(+el.dataset.k),
  'open-rev': (el, id) => openRev(id),
  'share-rev': async (el, id) => {
    const r = await db.get('reviews', id);
    const text = r.kind === 'ask' ? `# ${r.title}\n\n${r.text}` : `# ${r.title}（${r.createdAt.slice(0, 10)}）\n\n${r.text}`;
    await shareText(r.title, text);
  },
  'delete-rev': async (el, id) => {
    if (!confirm('删除这条记录？')) return;
    await db.del('reviews', id);
    closeSheet();
  },
  'export-ai-copy': () => {
    const days = +$('#x-range').value, star = $('#x-star').checked;
    let got;
    const built = buildExport(days, star).then(x => (got = x));
    return copyText(() => built.then(x => x.text)).then(async ok => {
      const x = got || await built;
      if (!x.n) { toast('这个范围里还没有卡片'); return; }
      if (ok) toast(`已复制 ${x.n} 张卡片，去 AI 对话框里粘贴就行`, 3200);
      else showTextSheet('导出给其他 AI', x.text);
    });
  },
  'export-ai-file': async () => {
    const x = await buildExport(+$('#x-range').value, $('#x-star').checked);
    if (!x.n) { toast('这个范围里还没有卡片'); return; }
    await shareFile(`灵感卡片-${ymd(new Date())}.md`, x.text, 'text/markdown');
  },
  'ts-select': () => { const t = $('#tsheet'); t.focus(); t.setSelectionRange(0, t.value.length); },
  'ts-share': async () => { try { await navigator.share({ text: $('#tsheet').value }); } catch (e) { /* 取消了 */ } },
  'toggle-key': el => { const i = $('#s-key'); i.type = i.type === 'password' ? 'text' : 'password'; el.textContent = i.type === 'password' ? '显示' : '隐藏'; },
  'save-settings': async () => { await saveSettings(readSettingsForm()); toast('设置已保存'); },
  'test-key': () => testKey(),
  'save-about': async () => { await db.put('kv', $('#s-about').value.trim(), 'about'); toast('已保存，以后提炼会参考'); },
  'export-json': () => exportJSON(),
  'export-md': () => exportMD(),
  'export-csv': () => exportCSV(),
  import: () => $('#importfile').click(),
  'hide-install': () => { LS.set('hideInstall', '1'); render(); },
  'apply-update': () => {
    const w = state.reg?.waiting;
    if (!w) { location.reload(); return; }
    state.updating = true;
    w.postMessage('skipWaiting');
  },
  'check-update': async () => {
    if (!state.reg) { toast('现在没有离线缓存，刷新一下就是最新的'); return; }
    toast('正在检查…');
    try { await state.reg.update(); } catch (e) { toast('连不上更新服务器，稍后再试'); return; }
    setTimeout(() => { if (!state.reg.waiting && !state.reg.installing) toast('已经是最新版本'); }, 1500);
  },
};

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  ev.preventDefault();
  try { await fn(el, el.dataset.id); } catch (e) { console.error(e); toast(toAppError(e).title); }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'write') { LS.set('draft', t.value); updateCount(); }
  else if (t.id === 'lq') { state.lib.q = t.value; renderLibList(); }
  else if (t.id === 'ask') state.askDraft = t.value;
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.id === 's-model') $('#s-model-custom').style.display = t.value === '__custom' ? '' : 'none';
  else if (t.id === 'importfile' && t.files[0]) { importFile(t.files[0]); t.value = ''; }
  else if (t.id === 'x-range') state.exportRange = t.value;
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.tab === 'record' && $('#sheet').hidden) renderLive();
});
setInterval(() => {
  document.querySelectorAll('[data-start]').forEach(el => { el.textContent = secs(+el.dataset.start); });
}, 1000);

async function render() {
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
  try {
    if (state.tab === 'record') await viewRecord();
    else if (state.tab === 'library') await viewLibrary();
    else if (state.tab === 'review') await viewReview();
    else await viewSettings();
  } catch (e) {
    console.error(e);
    view(errorNotice(toAppError(e)));
  }
}

(async function init() {
  setupSW();
  try { await openDB(); } catch (e) {
    view(errorNotice(new AppError('打不开本机存储', '如果开了“无痕浏览”，请关掉后再打开。', String(e))));
    return;
  }
  render();
  loadPrompts().catch(() => { /* 用到时再报错 */ });
})();
