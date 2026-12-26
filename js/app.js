import {
  PARTS, CARDIO, seedExercises, ymd, shortDate, longDate, blankSet, hasInput, filledSets, cleanNumber,
  weightOn, loadOf, assistOf, previousLog, logsOfDay, dayMarkdown, recentMarkdown, obsidianUri,
  exportCSV, planImport, buildImport,
} from './core.js';
import { openDB, loadAll, write } from './db.js';

const $app = document.getElementById('app');
const $dlg = document.getElementById('dlg');
const $toast = document.getElementById('toast');

const CARRY_MS = 4 * 3600e3; // 日付をまたいだトレーニングを同じ日として続ける時間
const CLAUDE_LINKS = { web: 'https://claude.ai/new', scheme: 'claude://' };

const S = {
  exercises: [], logs: [], body: [], meta: {},
  date: ymd(new Date()), picked: false, lastActive: Date.now(),
  part: '全部', rows: null, plan: null, choices: {}, replace: false, listScroll: 0,
};

// ---- 小物 ----
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => crypto.randomUUID();
const exById = (id) => S.exercises.find((e) => e.id === id);
const bwOf = (date) => weightOn(S.body, date)?.weight;
const isCardio = (ex) => ex.part === CARDIO;
const svg = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  down: svg('<path d="M6 4v6a4 4 0 0 0 4 4h8"/><path d="M14 10l4 4-4 4"/>', 18),
};

let toastTimer;
function toast(msg, bad = false) {
  $toast.textContent = msg;
  $toast.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.className = ''; }, bad ? 8000 : 3500);
}

function save(ops) {
  return write(ops).then(() => true, (err) => {
    console.error(err);
    toast('端末に保存できませんでした。空き容量を確認し、アプリを開き直してください。', true);
    return false;
  });
}
function setMeta(key, value) {
  S.meta[key] = value;
  return save({ put: { meta: [{ key, value }] } });
}

/** 確認ダイアログ。選んだボタンの値を返す（閉じたら ''） */
function ask({ title, text = '', html = '', buttons }) {
  $dlg.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}
    <div class="btns">${buttons.map((b) => (b.href
      ? `<a class="btn ${b.cls ?? ''}" href="${esc(b.href)}" data-close>${esc(b.label)}</a>`
      : `<button class="btn ${b.cls ?? ''}" value="${esc(b.value ?? '')}">${esc(b.label)}</button>`)).join('')}</div></form>`;
  $dlg.returnValue = '';
  $dlg.showModal();
  return new Promise((res) => $dlg.addEventListener('close', () => res($dlg.returnValue), { once: true }));
}
$dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) setTimeout(() => $dlg.close(), 0); });

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 下の方法で試す */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

// ---- 記録する日付 ----
function resolveDate() {
  const now = Date.now();
  if (S.picked && now - S.lastActive < CARRY_MS) return;
  S.picked = false;
  const today = ymd(new Date());
  const ses = S.meta.session;
  S.date = ses && ses.date < today && now - ses.at < CARRY_MS ? ses.date : today;
}

// ---- 画面遷移 ----
const route = () => location.hash.replace(/^#\/?/, '').split('/');
function go(path) { history.pushState({ depth: (history.state?.depth ?? 0) + 1 }, '', '#/' + path); render(); }
function back() {
  if (history.state?.depth) history.back();
  else { history.replaceState(null, '', '#/'); render(); }
}

function render() {
  const [name, id] = route();
  const view = { ex: viewRecord, done: viewDone, settings: viewSettings, edit: viewEdit, import: viewImport, body: viewBody }[name] ?? viewList;
  $app.innerHTML = view(id) ?? viewList();
}
/** 画面を開き直さずに中身だけ更新する（スクロール位置を保つ） */
function refresh() {
  const top = $app.querySelector('.scroll')?.scrollTop ?? 0;
  render();
  const el = $app.querySelector('.scroll');
  if (el) el.scrollTop = top;
}

const topbar = (title) => `<header class="top"><button class="btn icon" data-act="back" aria-label="戻る">${ICON.back}</button><h1>${esc(title)}</h1></header>`;

// ---- 種目選択 ----
function setText(ex, s, date) {
  if (isCardio(ex)) return [s.t && `${s.t}分`, s.k && `${s.k}km`].filter(Boolean).join(' / ');
  const w = loadOf(s, bwOf(date));
  return [w !== '' ? `${w}kg` : s.a !== '' ? `補助${s.a}kg` : '', s.r !== '' && `${s.r}回`].filter(Boolean).join(' × ');
}

function viewList() {
  const last = new Map();
  for (const l of S.logs) {
    if (l.date > S.date || !filledSets(l).length) continue;
    const c = last.get(l.exId);
    if (!c || l.date > c.date) last.set(l.exId, l);
  }
  const list = S.exercises.filter((e) => S.part === '全部' || e.part === S.part).sort((a, b) => {
    const x = last.get(a.id), y = last.get(b.id);
    if (x && y) return x.date === y.date ? y.at - x.at : (x.date < y.date ? 1 : -1);
    return x ? -1 : y ? 1 : a.order - b.order;
  });
  const items = list.map((e) => {
    const prev = previousLog(S.logs, e.id, S.date);
    const done = filledSets(S.logs.find((l) => l.key === `${S.date}|${e.id}`)).length;
    return `<button class="ex" data-act="open" data-id="${e.id}">
      <span class="l"><b>${esc(e.name)}</b><small>${prev ? '前回 ' + shortDate(prev.date, S.date.slice(0, 4)) : '前回の記録なし'}</small></span>
      <span class="r"><span>${prev ? esc(setText(e, filledSets(prev).at(-1), prev.date)) : ''}</span>${done ? `<small class="done">${isToday() ? '今日' : 'この日'} ${done}${isCardio(e) ? '回' : 'セット'}</small>` : ''}</span>
    </button>`;
  }).join('');
  const bw = S.body.find((b) => b.date === S.date);
  const chips = ['全部', ...PARTS].map((p) => `<button class="chip" aria-pressed="${S.part === p}" data-act="part" data-v="${p}">${p}</button>`).join('');
  return `<header class="top list">
      <div class="ttl"><label class="date">${longDate(S.date)}<input type="date" id="date" value="${S.date}" max="${ymd(new Date())}" aria-label="記録する日付"></label><h1>種目を選ぶ</h1></div>
      <div class="acts"><button class="btn sm" data-act="claude">記録コピー<br>→ Claude</button><button class="btn sm pri" data-act="finish">トレーニング<br>終了</button></div>
    </header>
    <main class="scroll">
      ${isToday() ? '' : `<div class="note row"><span>${longDate(S.date)}の記録を入力中です</span><button class="link" data-act="today">今日に戻す</button></div>`}
      <button class="bw" data-act="go" data-v="body"><span>体重</span><span>${bw ? `<b>${esc(bw.weight)}kg</b>` : `${isToday() ? '今日' : 'この日'}は未入力`}</span></button>
      ${items}
      <button class="btn dash" data-act="go" data-v="edit/new">＋ 種目を追加</button>
    </main>
    <nav class="bottom chips">${chips}<button class="chip" data-act="go" data-v="settings">設定</button></nav>`;
}
const isToday = () => S.date === ymd(new Date());

// ---- 記録 ----
const FIELDS = {
  w: { label: '重量', unit: 'kg' }, a: { label: '補助の重さ', unit: 'kg' }, r: { label: '回数', unit: '回', int: true },
  t: { label: '時間', unit: '分' }, k: { label: '距離', unit: 'km' }, memo: { label: 'メモ' },
};
const fieldsOf = (ex) => (isCardio(ex) ? ['t', 'k'] : [ex.assist ? 'a' : 'w', 'r']);
const recordRef = () => { const ex = exById(route()[1]); return { ex, prev: previousLog(S.logs, ex.id, S.date), key: `${S.date}|${ex.id}` }; };

/** 入力欄の行。保存済みがあればそれ、無ければ前回のセット数（最低3行）の空行 */
function loadRows(ex, prev, key) {
  if (S.rows?.key === key) return S.rows.sets;
  const log = S.logs.find((l) => l.key === key);
  const sets = log ? log.sets.map((s) => ({ ...s })) : Array.from({ length: Math.max(isCardio(ex) ? 1 : 3, filledSets(prev).length) }, blankSet);
  S.rows = { key, sets };
  return sets;
}
/** 表示用の値。取り込んだチンニングは重量しか無いので補助を逆算する */
const shown = (s, f, date) => (f === 'a' ? assistOf(s, bwOf(date)) : s[f]);

function persistRows() {
  const { key, sets } = S.rows;
  const [date, exId] = key.split('|');
  const i = S.logs.findIndex((l) => l.key === key);
  if (!sets.some(hasInput)) {
    if (i >= 0) S.logs.splice(i, 1);
    return save({ del: { logs: [key] } });
  }
  const log = { key, date, exId, at: i >= 0 ? S.logs[i].at : Date.now(), sets: sets.map((s) => ({ ...s })) };
  if (i >= 0) S.logs[i] = log; else S.logs.push(log);
  if (!S.picked) setMeta('session', { date, at: Date.now() });
  return save({ put: { logs: [log] } });
}

function assistLine(s) {
  const b = weightOn(S.body, S.date);
  if (s.a !== '' && b) return `体重${b.weight}kg − 補助 ＝ ${loadOf(s, b.weight)}kg`;
  if (s.a !== '') return '体重を入れると重量を計算します';
  return s.w !== '' ? `重量 ${s.w}kg の記録` : '';
}

function viewRecord(id) {
  const ex = exById(id);
  if (!ex) return null;
  const { prev, key } = recordRef();
  const sets = loadRows(ex, prev, key);
  const fs = fieldsOf(ex);
  const prevRows = filledSets(prev).map((s, i) => {
    const extra = [ex.assist && s.a !== '' && `補助${s.a}kg`, s.rir !== '' && `あと${s.rir === '3+' ? '3回以上' : s.rir + '回'}`, s.memo].filter(Boolean).join('・');
    return `<li><span class="no">${i + 1}</span><span>${esc(setText(ex, s, prev.date))}${extra ? `<small>${esc(extra)}</small>` : ''}</span></li>`;
  }).join('');
  const head = (f) => (f === 'w' ? (ex.oneHand ? '重さ（片手）' : '重さ') : FIELDS[f].label);
  const copyBtn = (n, f) => `<button class="cp" data-act="copy" data-n="${n}" data-f="${f}" aria-label="${n ? '真上' : '前回の1セット目'}の${FIELDS[f].label}をコピー"><i>${ICON.down}</i></button>`;
  const rows = sets.map((s, n) => `<div class="set">
      <div class="line"><span class="no">${n + 1}</span>${fs.map((f) => `${copyBtn(n, f)}<input class="num" type="text" inputmode="${FIELDS[f].int ? 'numeric' : 'decimal'}" autocomplete="off" aria-label="${n + 1}セット目の${FIELDS[f].label}" data-n="${n}" data-f="${f}" value="${esc(shown(s, f, S.date))}"><span class="unit">${FIELDS[f].unit}</span>`).join('')}</div>
      ${ex.assist ? `<div class="load" data-load="${n}">${esc(assistLine(s))}</div>` : ''}
      ${isCardio(ex) ? '' : `<div class="line sub" role="group" aria-label="あと何回"><span class="cap">あと何回</span>${['0', '1', '2', '3+'].map((v) => `<button class="chip" aria-pressed="${s.rir === v}" data-act="rir" data-n="${n}" data-v="${v}">${v === '3+' ? '3以上' : v}</button>`).join('')}</div>`}
      <div class="line sub">${copyBtn(n, 'memo')}<input class="memo" type="text" placeholder="メモ" autocomplete="off" aria-label="${n + 1}セット目のメモ" data-n="${n}" data-f="memo" value="${esc(s.memo)}"></div>
    </div>`).join('');
  return `<main class="scroll rec">
      ${isToday() ? '' : `<div class="note">${longDate(S.date)}の記録を入力中です</div>`}
      <section class="card prev"><div><h2>${prev ? '前回 ' + shortDate(prev.date, S.date.slice(0, 4)) : '前回の記録なし'}</h2><ol>${prevRows}</ol></div>
        <div class="acts"><button class="btn sm dan" data-act="clear">全消し</button><button class="btn sm" data-act="copyall" ${prev ? '' : 'disabled'}>全部<br>コピー</button></div></section>
      ${ex.assist && bwOf(S.date) == null ? '<div class="note row"><span>体重が未入力のため重量を計算できません</span><button class="link" data-act="go" data-v="body">体重を入れる</button></div>' : ''}
      <section class="card"><div class="heads"><span>${isCardio(ex) ? '回' : 'セット'}</span>${fs.map((f) => `<span>${head(f)}</span>`).join('')}</div>${rows}
        <div class="add"><button class="btn dash" data-act="addset">＋ セットを追加</button></div></section>
      <label class="fld">いつものメモ（フォーム・シート位置）<textarea id="fixed" rows="2">${esc(ex.memo)}</textarea></label>
    </main>
    <nav class="bottom bar"><button class="btn icon" data-act="back" aria-label="戻る">${ICON.back}</button><h1>${esc(ex.name)}</h1><button class="btn sm" data-act="go" data-v="edit/${ex.id}">種目を<br>編集</button></nav>`;
}

/** コピー元の値。無ければ '' */
function sourceValue(n, f) {
  const { prev } = recordRef();
  if (n > 0) return shown(S.rows.sets[n - 1], f, S.date);
  const first = filledSets(prev)[0];
  return first ? prevValue(first, f) : '';
}
// 前回の補助は、記録に残っていればその値、無ければ今の体重から逆算
const prevValue = (s, f) => (f === 'a' ? assistOf(s, bwOf(S.date)) : s[f]);
function setValue(s, f, v) { s[f] = v; if (f === 'a') s.w = ''; }

const recordActs = {
  copy(el) {
    const n = +el.dataset.n, f = el.dataset.f;
    const v = sourceValue(n, f);
    if (v === '') return toast('コピーする値がありません');
    setValue(S.rows.sets[n], f, v);
    persistRows(); refresh();
  },
  rir(el) {
    const s = S.rows.sets[+el.dataset.n];
    s.rir = s.rir === el.dataset.v ? '' : el.dataset.v;
    persistRows(); refresh();
  },
  addset() {
    S.rows.sets.push(blankSet());
    if (S.rows.sets.some(hasInput)) persistRows();
    refresh();
    const el = $app.querySelector('.scroll');
    el.querySelector('.set:last-of-type')?.scrollIntoView({ block: 'nearest' });
  },
  async copyall() {
    const { ex, prev } = recordRef();
    if (S.rows.sets.some(hasInput) && await ask({ title: '前回の内容で置き換えますか？', text: 'この種目に入力した内容は消えます。', buttons: [{ label: 'やめる' }, { label: '置き換える', value: 'ok', cls: 'pri' }] }) !== 'ok') return;
    S.rows.sets = filledSets(prev).map((s) => {
      const o = blankSet();
      for (const f of fieldsOf(ex)) o[f] = prevValue(s, f);
      return o;
    });
    persistRows(); refresh();
  },
  async clear() {
    const { ex } = recordRef();
    if (!S.rows.sets.some(hasInput)) return toast('消す入力がありません');
    const r = await ask({ title: `${ex.name} の${isToday() ? '今日' : longDate(S.date)}の入力を全部消しますか？`, text: '重さ・回数・あと何回・メモが消えます。前回の記録は消えません。', buttons: [{ label: 'やめる' }, { label: '全部消す', value: 'ok', cls: 'danfill' }] });
    if (r !== 'ok') return;
    S.rows.sets = S.rows.sets.map(blankSet);
    persistRows();
    S.rows = null;
    refresh();
  },
};

// ---- 終了・Obsidian ----
function viewDone() {
  const n = logsOfDay(S, S.date).length;
  const bw = bwOf(S.date);
  const noBw = bw == null && logsOfDay(S, S.date).some((l) => filledSets(l).some((s) => s.a !== ''));
  const saved = S.meta.saved?.[S.date];
  return `${topbar('保存内容の確認')}
    <p class="dest">保存先：${S.meta.vault ? esc(S.meta.vault) + ' / ' : ''}筋トレ/${S.date}</p>
    ${noBw ? '<div class="note row in"><span>体重が未入力のため、補助つきの重量が空欄です</span><button class="link" data-act="go" data-v="body">体重を入れる</button></div>' : ''}
    <main class="scroll pad">${n ? `<pre class="card md">${esc(dayMarkdown(S, S.date))}</pre>` : '<p class="empty">この日の記録はまだありません。</p>'}</main>
    <nav class="bottom col">${saved ? '<p class="hint">一度Obsidianに送っています。もう一度送ると上書きします。</p>' : ''}
      <button class="btn big pri" data-act="obsidian" ${n ? '' : 'disabled'}>Obsidianに保存</button>
      <button class="btn" data-act="copymd" ${n ? '' : 'disabled'}>内容をコピー</button></nav>`;
}

async function sendToObsidian() {
  const date = S.date, content = dayMarkdown(S, date);
  const again = !!S.meta.saved?.[date];
  if (again && await ask({ title: '同じ日のノートを上書きしますか？', text: `「筋トレ/${date}」をアプリの内容で置き換えます。Obsidian側で書き足した内容は消えます。`, buttons: [{ label: 'やめる' }, { label: '上書きする', value: 'ok', cls: 'pri' }] }) !== 'ok') return;
  const { uri, viaClipboard } = obsidianUri({ vault: S.meta.vault, date, content, overwrite: again });
  if (viaClipboard && !await copyText(content)) return toast('クリップボードにコピーできず、保存を中止しました。', true);
  location.href = uri;
  S.meta.session = null;
  setMeta('saved', { ...S.meta.saved, [date]: Date.now() });
  save({ del: { meta: ['session'] } });
  render();
  toast('Obsidianに送りました。ノートができたか確認してください。');
}

async function copyForClaude() {
  const { text, days } = recentMarkdown(S, S.meta.recent ?? 10);
  if (!days) return toast('コピーする記録がありません');
  if (!await copyText(text)) return toast('コピーできませんでした', true);
  ask({ title: '記録をコピーしました', text: `直近${days}回分です。Claudeを開いて貼り付けてください。`, buttons: [{ label: '閉じる' }, { label: 'Claudeを開く', cls: 'pri', href: CLAUDE_LINKS[S.meta.claudeLink] ?? CLAUDE_LINKS.web }] });
}

// ---- 種目の追加・編集 ----
function viewEdit(id) {
  const ex = id === 'new' ? { name: '', part: PARTS.includes(S.part) ? S.part : '胸', memo: '', assist: false, oneHand: false } : exById(id);
  if (!ex) return null;
  const used = S.logs.some((l) => l.exId === ex.id);
  const parts = used ? PARTS.filter((p) => (p === CARDIO) === isCardio(ex)) : PARTS;
  return `${topbar(id === 'new' ? '種目を追加' : '種目を編集')}
    <main class="scroll"><form id="editform" class="form">
      <label class="fld">種目名<input name="name" type="text" required maxlength="60" autocomplete="off" value="${esc(ex.name)}"></label>
      <fieldset class="fld"><legend>部位</legend><div class="radios">${parts.map((p) => `<label class="chip"><input type="radio" name="part" value="${p}" ${p === ex.part ? 'checked' : ''}>${p}</label>`).join('')}</div>
        <small>有酸素にすると、重さと回数の代わりに時間と距離を記録します。${used ? '記録がある種目は、有酸素とそれ以外を切り替えられません。' : ''}</small></fieldset>
      <label class="check"><input type="checkbox" name="oneHand" ${ex.oneHand ? 'checked' : ''}><span>ダンベル種目<small>重さの見出しを「片手」と表示します</small></span></label>
      <label class="check"><input type="checkbox" name="assist" ${ex.assist ? 'checked' : ''}><span>補助つき<small>補助の重さを入力し、体重−補助を重量にします</small></span></label>
      <label class="fld">いつものメモ（フォーム・シート位置）<textarea name="memo" rows="3">${esc(ex.memo)}</textarea></label>
      <button class="btn big pri">${id === 'new' ? '追加する' : '保存する'}</button>
      ${id !== 'new' && !used ? '<button type="button" class="btn dan" data-act="delex">この種目を削除</button>' : ''}
    </form></main>`;
}
async function submitEdit(form) {
  const id = route()[1], d = new FormData(form);
  const name = d.get('name').trim(), part = d.get('part');
  if (!name) return toast('種目名を入れてください', true);
  if (S.exercises.some((e) => e.name === name && e.id !== id)) return toast('同じ名前の種目があります', true);
  const old = exById(id);
  const ex = {
    id: old?.id ?? newId(), order: old?.order ?? Math.max(0, ...S.exercises.map((e) => e.order)) + 1,
    name, part, memo: d.get('memo').trim(), oneHand: part !== CARDIO && d.has('oneHand'), assist: part !== CARDIO && d.has('assist'),
  };
  if (!await save({ put: { exercises: [ex] } })) return;
  if (old) Object.assign(old, ex); else S.exercises.push(ex);
  S.rows = null;
  toast(old ? '保存しました' : `「${name}」を追加しました`);
  back();
}

// ---- 体重 ----
function viewBody() {
  const cur = S.body.find((b) => b.date === S.date);
  const list = [...S.body].sort((a, b) => (a.date < b.date ? 1 : -1));
  return `${topbar('体重')}
    <main class="scroll"><form id="bodyform" class="form">
      <div class="two"><label class="fld">日付<input type="date" name="date" id="bodydate" required max="${ymd(new Date())}" value="${S.date}"></label>
      <label class="fld">体重（kg）<input type="text" inputmode="decimal" name="weight" class="dec" required autocomplete="off" value="${esc(cur?.weight ?? '')}"></label></div>
      <button class="btn big pri">記録する</button></form>
      <h2 class="sec">これまでの記録</h2>
      ${list.length ? `<ul class="card rows">${list.map((b) => `<li><span>${b.date.replace(/-/g, '/')}</span><b>${esc(b.weight)}kg</b><button class="link dan" data-act="delbody" data-v="${b.date}" aria-label="${b.date}の体重を削除">削除</button></li>`).join('')}</ul>` : '<p class="empty">まだありません。</p>'}
      <p class="hint">補助つきチンニングの重量は、その日（無ければ直前）の体重で計算します。</p></main>`;
}
async function submitBody(form) {
  const d = new FormData(form), date = d.get('date'), weight = cleanNumber(d.get('weight')).replace(/\.$/, '');
  if (!(Number(weight) > 0)) return toast('体重を数字で入れてください', true);
  const rec = { ...S.body.find((b) => b.date === date), date, weight };
  if (!await save({ put: { body: [rec] } })) return;
  S.body = [...S.body.filter((b) => b.date !== date), rec];
  toast('体重を記録しました');
  back();
}

// ---- 設定・CSV ----
function viewSettings() {
  const opt = (v, label, cur) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
  const days = new Set(S.logs.map((l) => l.date)).size;
  return `${topbar('設定')}
    <main class="scroll">
      <h2 class="sec">バックアップ（CSV）</h2>
      <section class="card box"><p>${days}日分の記録、体重${S.body.length}件、種目${S.exercises.length}件</p>
        <button class="btn" data-act="export">CSVを書き出す</button>
        <label class="btn file">CSVを読み込む<input type="file" id="csv" accept=".csv,text/csv"></label>
        <p class="hint">記録はこの端末のこのアプリの中だけにあります。Safariとホーム画面のアプリでは別々に保存されるので、読み込みはホーム画面から開いて行ってください。</p></section>
      <h2 class="sec">Obsidian</h2>
      <section class="card box"><label class="fld">ボルト名（空欄なら最後に開いたボルト）<input type="text" id="vault" autocomplete="off" autocapitalize="off" value="${esc(S.meta.vault ?? '')}"></label></section>
      <h2 class="sec">Claude</h2>
      <section class="card box"><label class="fld">コピーする範囲<select id="recent">${[5, 10, 20, 50].map((n) => opt(n, `直近${n}回分`, S.meta.recent ?? 10)).join('')}</select></label>
        <label class="fld">「Claudeを開く」の開き方<select id="claudeLink">${opt('web', 'リンク（claude.ai/new）', S.meta.claudeLink ?? 'web')}${opt('scheme', 'アプリを直接起動（claude://）', S.meta.claudeLink)}</select></label>
        <p class="hint">Claudeアプリが開かないときは、もう一方を試してください。</p></section>
    </main>`;
}

async function doExport() {
  const name = `筋トレ記録_${ymd(new Date())}.csv`;
  const file = new File([exportCSV(S)], name, { type: 'text/csv' });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function readCSV(file) {
  const buf = await file.arrayBuffer();
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
  try {
    S.plan = planImport(text, S.exercises);
    S.choices = {}; S.replace = false;
    go('import');
  } catch (e) { toast(e.message, true); }
}

function viewImport() {
  const p = S.plan;
  if (!p) return null;
  const names = [...new Set([...S.exercises, ...p.defs].map((e) => e.name))];
  const ready = p.unknown.every((u) => S.choices[u.name]);
  return `${topbar('取り込みの確認')}
    <main class="scroll">
      ${p.warnings.map((w) => `<div class="note bad">${esc(w)}</div>`).join('')}
      <section class="card box"><p><b>${p.days}日分・${p.records.length}セット</b>${p.body.length ? `、体重${p.body.length}件` : ''}${p.defs.length ? `、種目${p.defs.length}件` : ''}</p></section>
      ${p.unknown.length ? `<h2 class="sec">一致しない種目名</h2><section class="card box">${p.unknown.map((u, i) => `<label class="fld">${esc(u.name)}（${u.count}セット）
        <select data-unknown="${i}"><option value="">選んでください</option><option value="__new" ${S.choices[u.name] === '__new' ? 'selected' : ''}>新しい種目として追加（${u.part}）</option>${names.map((n) => `<option value="${esc(n)}" ${S.choices[u.name] === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`).join('')}</section>` : ''}
      ${p.aliased.length ? `<h2 class="sec">名前を読み替える種目</h2><ul class="card rows map">${p.aliased.map((a) => `<li><span>${esc(a.name)}</span><span>→ ${esc(a.to)}</span></li>`).join('')}</ul>` : ''}
      ${p.errors.length ? `<h2 class="sec">読めない行（取り込みません）</h2><ul class="card rows map">${p.errors.map((e) => `<li><span>${e.line}行目</span><span>${esc(e.why)}</span></li>`).join('')}</ul>` : ''}
      <h2 class="sec">同じ日・同じ種目の記録がすでにあるとき</h2>
      <section class="card box">
        <label class="check"><input type="radio" name="replace" value="" ${S.replace ? '' : 'checked'}><span>アプリの記録を残す</span></label>
        <label class="check"><input type="radio" name="replace" value="1" ${S.replace ? 'checked' : ''}><span>CSVの内容で置き換える</span></label></section>
    </main>
    <nav class="bottom col"><button class="btn big pri" data-act="import" ${ready ? '' : 'disabled'}>取り込む</button></nav>`;
}
async function doImport() {
  const r = buildImport(S.plan, S.choices, S.replace, S, newId);
  if (!await save({ put: { exercises: r.exercises, logs: r.logs, body: r.body } })) return;
  await reload();
  S.plan = null; S.rows = null;
  toast(`${r.logs.length}件（日付×種目）を取り込みました` + (r.skipped ? `。${r.skipped}件はアプリの記録を残しました` : ''));
  back();
}

// ---- 操作の受け口 ----
const acts = {
  ...recordActs,
  back, finish: () => go('done'), claude: copyForClaude, obsidian: sendToObsidian, export: doExport, import: doImport,
  go: (el) => go(el.dataset.v),
  open(el) { S.listScroll = $app.querySelector('.scroll').scrollTop; S.rows = null; go('ex/' + el.dataset.id); },
  part(el) { S.part = el.dataset.v; render(); },
  today() { S.picked = false; S.meta.session = null; save({ del: { meta: ['session'] } }); S.date = ymd(new Date()); render(); },
  async copymd() { toast(await copyText(dayMarkdown(S, S.date)) ? 'コピーしました' : 'コピーできませんでした'); },
  async delex() {
    const ex = exById(route()[1]);
    if (await ask({ title: `「${ex.name}」を削除しますか？`, buttons: [{ label: 'やめる' }, { label: '削除する', value: 'ok', cls: 'danfill' }] }) !== 'ok') return;
    if (!await save({ del: { exercises: [ex.id] } })) return;
    S.exercises = S.exercises.filter((e) => e !== ex);
    toast('削除しました');
    history.go(-(Math.min(2, history.state?.depth ?? 0)) || 0);
  },
  async delbody(el) {
    const date = el.dataset.v;
    if (await ask({ title: `${date.replace(/-/g, '/')} の体重を削除しますか？`, buttons: [{ label: 'やめる' }, { label: '削除する', value: 'ok', cls: 'danfill' }] }) !== 'ok') return;
    if (!await save({ del: { body: [date] } })) return;
    S.body = S.body.filter((b) => b.date !== date);
    refresh();
  },
};
$app.addEventListener('click', (e) => {
  S.lastActive = Date.now();
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) acts[el.dataset.act](el);
});
$app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'editform') submitEdit(e.target);
  if (e.target.id === 'bodyform') submitBody(e.target);
});

function onInput(e) {
  S.lastActive = Date.now();
  const el = e.target, { n, f } = el.dataset;
  if (el.id === 'fixed') {
    const ex = exById(route()[1]);
    ex.memo = el.value;
    save({ put: { exercises: [{ ...ex }] } });
  } else if (f && !e.isComposing) {
    const s = S.rows.sets[+n];
    if (f !== 'memo') {
      const v = cleanNumber(el.value, FIELDS[f].int);
      if (v !== el.value) el.value = v;
    }
    setValue(s, f, el.value.replace(/^\./, '0.').replace(/\.$/, ''));
    const line = $app.querySelector(`[data-load="${n}"]`);
    if (line) line.textContent = assistLine(s);
    persistRows();
  } else if (el.classList.contains('dec') && !e.isComposing) {
    const v = cleanNumber(el.value);
    if (v !== el.value) el.value = v;
  }
}
$app.addEventListener('input', onInput);
$app.addEventListener('compositionend', onInput);
$app.addEventListener('focusin', (e) => { if (e.target.matches('.num')) e.target.select(); });
$app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'date') {
    if (el.value && el.value <= ymd(new Date())) { S.date = el.value; S.picked = !isToday(); S.rows = null; }
    render();
  } else if (el.id === 'bodydate') {
    $app.querySelector('[name=weight]').value = S.body.find((b) => b.date === el.value)?.weight ?? '';
  } else if (el.id === 'csv') { if (el.files[0]) readCSV(el.files[0]); el.value = ''; }
  else if (el.id === 'vault') setMeta('vault', el.value.trim());
  else if (el.id === 'recent') setMeta('recent', Number(el.value));
  else if (el.id === 'claudeLink') setMeta('claudeLink', el.value);
  else if (el.name === 'replace') S.replace = !!el.value;
  else if (el.dataset.unknown) { S.choices[S.plan.unknown[+el.dataset.unknown].name] = el.value; refresh(); }
});
// 次の操作を始めたら通知を消す（入力欄に重ならないように）
document.addEventListener('pointerdown', () => { $toast.className = ''; });
addEventListener('popstate', () => {
  if ($dlg.open) $dlg.close();
  render();
  if (!route()[0]) $app.querySelector('.scroll').scrollTop = S.listScroll;
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const before = S.date;
  resolveDate();
  if (S.date !== before) { S.rows = null; refresh(); }
});

// ---- 起動 ----
async function reload() {
  const d = await loadAll();
  S.exercises = d.exercises; S.logs = d.logs; S.body = d.body;
  S.meta = Object.fromEntries(d.meta.map((m) => [m.key, m.value]));
}
async function start() {
  try {
    await openDB();
    await reload();
    if (!S.meta.seeded) {
      await write({ put: { exercises: seedExercises(), meta: [{ key: 'seeded', value: true }] } });
      await reload();
    }
  } catch (e) {
    console.error(e);
    $app.innerHTML = '<p class="empty">記録の保存場所を開けませんでした。アプリを開き直してください。プライベートブラウズでは使えません。</p>';
    return;
  }
  resolveDate();
  render();
  navigator.storage?.persist?.().catch(() => {});
  navigator.serviceWorker?.register('sw.js').catch((e) => console.error(e));
}
start();
