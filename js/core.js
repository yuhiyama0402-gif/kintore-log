// 画面に依存しない処理（日付・重量・Markdown・CSV）。test/core.test.mjs で検証する。

export const PARTS = ['胸', '背中', '脚', '肩', '腕', '腹', '有酸素', '他'];
export const CARDIO = '有酸素';

const SEED = {
  胸: ['ベンチプレス', 'インクラインチェストプレス（プレート）', 'チェストプレス', 'ペクトラルフライ', 'インクラインダンベルプレス', 'チェストプレス（プレート）'],
  背中: ['デッドリフト', 'チンニング（イージーチン）', 'ラットプルダウン', 'ハイロウ（プレート）', 'ダンベルローイング', 'シーテッドロウ（プレート）', 'ベントオーバーロー', 'ローロー', 'ローワーバックベンチ'],
  脚: ['パワーレッグプレス（プレート）', 'スクワット', 'レッグプレス', 'レッグカール', 'スミスマシンスクワット', 'アブダクター', 'レッグエクステンション', 'プローンレッグカール', 'アダクター', 'ヒップスラスト'],
  腕: ['バーベルカール', 'カールベンチ', 'イージーディップ'],
  肩: ['リバースフライ', 'ショルダープレス', 'ショルダープレス（プレート）', 'ラテラルレイズ（マシン）'],
  腹: ['アブドミナルクランチ', 'ロータリートルソー', 'クランチベンチ'],
  他: ['ケーブル（デュアルプーリー）'],
  有酸素: ['ランニングマシン', 'アップライトバイク', 'クロストレーナー'],
};

export function seedExercises() {
  let n = 0;
  return Object.entries(SEED).flatMap(([part, names]) => names.map((name) => ({
    id: 'seed-' + String(++n).padStart(2, '0'),
    name, part, memo: '', order: n,
    assist: name.startsWith('チンニング'),
    oneHand: name.includes('ダンベル'),
  })));
}

// 過去記録CSVの種目名 → アプリの表示名
export const ALIASES = {
  'インクラインプレス': 'インクラインチェストプレス（プレート）',
  'ハイロー': 'ハイロウ（プレート）',
  'シーテッドローイング': 'シーテッドロウ（プレート）',
  'チンニング（懸垂）': 'チンニング（イージーチン）',
  'ヒップアブダクション': 'アブダクター',
  'パワーレッグプレス（プレートロード）': 'パワーレッグプレス（プレート）',
};

// ---- 日付 ----
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export function normDate(s) {
  const m = String(s).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? ymd(d) : null;
}
export function shortDate(s, baseYear) {
  const [y, m, d] = s.split('-').map(Number);
  return (baseYear && String(y) !== String(baseYear) ? y + '/' : '') + `${m}/${d}`;
}
export function longDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${m}/${d}（${'日月火水木金土'[new Date(y, m - 1, d).getDay()]}）`;
}

// ---- 数値とセット ----
export const blankSet = () => ({ w: '', a: '', r: '', rir: '', memo: '', t: '', k: '' });
export const hasInput = (s) => Object.values(s).some((v) => v !== '');
/** 保存対象になるセットか（「あと何回」だけの行は対象外） */
export const isFilled = (s) => ['w', 'a', 'r', 't', 'k', 'memo'].some((k) => s[k] !== '');
export const filledSets = (log) => (log ? log.sets.filter(isFilled) : []);

export const toHalf = (v) => String(v).normalize('NFKC').replace(/[，,。]/g, '.').replace(/ー/g, '-');
/** 入力途中の値を数字だけに整える */
export function cleanNumber(v, integer = false) {
  const s = toHalf(v).replace(/[^\d.]/g, '');
  if (integer) return s.replace(/\..*$/, '');
  const i = s.indexOf('.');
  return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '');
}
const round = (n) => String(Math.round(n * 100) / 100);

/** その日の体重。無ければそれ以前で一番新しいもの */
export function weightOn(body, date) {
  let best = null;
  for (const b of body) if (b.date <= date && (!best || b.date > best.date)) best = b;
  return best;
}
/** 実際の重量。補助の種目は 体重−補助 */
export function loadOf(set, bw) {
  return set.a !== '' && bw != null ? round(Number(bw) - Number(set.a)) : set.w;
}
/** 記録から補助の重さを求める（過去記録は重量しか無いので体重から逆算） */
export function assistOf(set, bw) {
  if (set.a !== '') return set.a;
  return set.w !== '' && bw != null ? round(Number(bw) - Number(set.w)) : '';
}

/** 種目の、date より前で一番新しい記録 */
export function previousLog(logs, exId, date) {
  let best = null;
  for (const l of logs) {
    if (l.exId === exId && l.date < date && (!best || l.date > best.date) && filledSets(l).length) best = l;
  }
  return best;
}

// ---- Markdown ----
const cell = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replace(/\|/g, '\\|');
const row = (cells) => '| ' + cells.map(cell).join(' | ') + ' |';

function exerciseBlock(log, ex, bw, level) {
  const sets = filledSets(log);
  const cardio = ex.part === CARDIO;
  const head = cardio ? ['回', '時間（分）', '距離km', 'メモ'] : ['セット', '重量kg', '回数', 'あと何回', 'メモ'];
  const rows = sets.map((s, i) => (cardio
    ? [i + 1, s.t, s.k, s.memo]
    : [i + 1, loadOf(s, bw), s.r, s.rir, s.memo]));
  return [`${level} ${ex.name}`, '', row(head), row(head.map(() => '-')), ...rows.map(row), ''];
}

export function logsOfDay(state, date) {
  return state.logs.filter((l) => l.date === date && filledSets(l).length).sort((a, b) => a.at - b.at);
}

export function dayMarkdown(state, date) {
  const bw = weightOn(state.body, date)?.weight;
  const byId = new Map(state.exercises.map((e) => [e.id, e]));
  return ['---', 'type: workout', `date: ${date}`, '---', '',
    ...logsOfDay(state, date).flatMap((l) => exerciseBlock(l, byId.get(l.exId), bw, '##')),
  ].join('\n').trimEnd() + '\n';
}

export function recentMarkdown(state, count) {
  const byId = new Map(state.exercises.map((e) => [e.id, e]));
  const days = [...new Set(state.logs.filter((l) => filledSets(l).length).map((l) => l.date))].sort().reverse().slice(0, count);
  const out = [`# 筋トレ記録（直近${days.length}回分・新しい順）`, '',
    '重量はkg。ダンベルは片手の重量、補助つきチンニングは体重−補助の重量。「あと何回」は余力（空欄は未記録）。', ''];
  for (const date of days) {
    const exact = state.body.find((b) => b.date === date);
    const bw = weightOn(state.body, date)?.weight;
    out.push(`## ${date}` + (exact ? `（体重 ${exact.weight}kg）` : ''), '');
    for (const l of logsOfDay(state, date)) out.push(...exerciseBlock(l, byId.get(l.exId), bw, '###'));
  }
  return { text: out.join('\n').trimEnd() + '\n', days: days.length };
}

// ---- Obsidian URI ----
export const URI_LIMIT = 8000;
export function obsidianUri({ vault, date, content, overwrite }) {
  const q = (k, v) => `${k}=${encodeURIComponent(v)}`;
  const base = [vault && q('vault', vault), q('file', `筋トレ/${date}`), overwrite && 'overwrite=true'].filter(Boolean);
  const full = 'obsidian://new?' + [...base, q('content', content)].join('&');
  if (full.length <= URI_LIMIT) return { uri: full, viaClipboard: false };
  return { uri: 'obsidian://new?' + [...base, 'clipboard=true'].join('&'), viaClipboard: true };
}

// ---- CSV ----
export function parseCSV(text) {
  const rows = [];
  let line = 1, start = 1, cells = [], cur = '', quoted = false;
  const push = () => { cells.push(cur); if (cells.some((c) => c.trim() !== '')) rows.push({ line: start, cells }); cells = []; cur = ''; };
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cur += c;
      else if (s[i + 1] === '"') { cur += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cur === '') quoted = true;
    else if (c === ',') { cells.push(cur); cur = ''; }
    else if (c === '\n') { push(); start = line; }
    else cur += c;
  }
  push();
  return rows;
}

// 先頭8列は過去記録CSVと同じ。以降はアプリの内容を丸ごと戻すための列。
export const CSV_COLUMNS = ['日付', '種目', '部位', 'セット番号', '重量kg', '回数', 'あと何回', 'メモ', '時間分', '距離km', '補助kg', '体重kg', '種別', '設定'];

export function exportCSV(state) {
  const q = (v) => (/[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [CSV_COLUMNS.join(',')];
  const add = (o) => lines.push(CSV_COLUMNS.map((c) => q(o[c] ?? '')).join(','));
  const byId = new Map(state.exercises.map((e) => [e.id, e]));
  for (const l of [...state.logs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at))) {
    const ex = byId.get(l.exId);
    const bw = weightOn(state.body, l.date)?.weight;
    filledSets(l).forEach((s, i) => add({
      日付: l.date, 種目: ex.name, 部位: ex.part, セット番号: i + 1, 重量kg: loadOf(s, bw), 回数: s.r,
      あと何回: s.rir, メモ: s.memo, 時間分: s.t, 距離km: s.k, 補助kg: s.a, 種別: '記録',
    }));
  }
  for (const b of [...state.body].sort((a, c) => (a.date < c.date ? -1 : 1))) add({ 日付: b.date, 体重kg: b.weight, 種別: '体重' });
  for (const e of [...state.exercises].sort((a, b) => a.order - b.order)) {
    add({ 種目: e.name, 部位: e.part, メモ: e.memo, 種別: '種目', 設定: [e.assist && '補助', e.oneHand && '片手'].filter(Boolean).join(' ') });
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

const RIR = { '': '', 0: '0', 1: '1', 2: '2', 3: '3+', '3+': '3+', '3以上': '3+' };

/** CSVを読み、取り込み内容の下見を作る（ここでは何も保存しない） */
export function planImport(text, exercises) {
  const rows = parseCSV(text);
  const plan = { records: [], body: [], defs: [], errors: [], unknown: [], aliased: [], warnings: [] };
  const header = rows.shift()?.cells.map((c) => c.trim()) ?? [];
  if (!['日付', '種目', '重量kg', '回数'].every((c) => header.includes(c))) {
    throw new Error('この形式のCSVは読み込めません（日付・種目・重量kg・回数の列が必要です）');
  }
  if (!header.includes('部位')) {
    plan.warnings.push('「部位」の列がありません。取り込み用に直す前のCSVかもしれません（種目の区別や片手の重量が直っていない可能性があります）。');
  }
  for (const { line, cells } of rows) {
    const o = Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()]));
    const g = (k) => o[k] ?? '';
    const bad = (why) => plan.errors.push({ line, why });
    const type = g('種別') || '記録';
    if (type === '種目') {
      if (!g('種目')) { bad('種目名がありません'); continue; }
      const flags = g('設定').split(/\s+/);
      plan.defs.push({ name: g('種目'), part: PARTS.includes(g('部位')) ? g('部位') : '他', memo: g('メモ'), assist: flags.includes('補助'), oneHand: flags.includes('片手') });
      continue;
    }
    const date = normDate(g('日付'));
    if (!date) { bad(`日付「${g('日付')}」を読めません`); continue; }
    const num = {};
    let ng = '';
    for (const c of ['重量kg', '回数', '時間分', '距離km', '補助kg', '体重kg']) {
      const v = g(c).normalize('NFKC');
      if (v !== '' && !/^-?\d+(\.\d+)?$/.test(v)) ng = `${c}「${g(c)}」が数字ではありません`;
      num[c] = v;
    }
    const rir = RIR[g('あと何回').normalize('NFKC')];
    if (rir === undefined) ng = `あと何回「${g('あと何回')}」を読めません`;
    if (ng) { bad(ng); continue; }
    if (type === '体重') {
      if (num['体重kg']) plan.body.push({ date, weight: num['体重kg'] }); else bad('体重がありません');
      continue;
    }
    if (type !== '記録') { bad(`種別「${type}」を読めません`); continue; }
    if (!g('種目')) { bad('種目名がありません'); continue; }
    const set = { w: num['重量kg'], a: num['補助kg'], r: num['回数'], rir, memo: g('メモ'), t: num['時間分'], k: num['距離km'] };
    if (!isFilled(set)) { bad('記録の中身がありません'); continue; }
    plan.records.push({ date, name: g('種目'), part: g('部位'), no: Number(g('セット番号')) || 0, set });
  }
  const known = new Set([...exercises, ...plan.defs].map((e) => e.name));
  const seen = new Map();
  for (const r of plan.records) {
    if (known.has(r.name)) continue;
    if (seen.has(r.name)) { seen.get(r.name).count++; continue; }
    const to = known.has(ALIASES[r.name]) ? ALIASES[r.name] : null;
    const item = { name: r.name, part: PARTS.includes(r.part) ? r.part : '他', to, count: 1 };
    seen.set(r.name, item);
    (to ? plan.aliased : plan.unknown).push(item);
  }
  plan.days = new Set(plan.records.map((r) => r.date)).size;
  return plan;
}

/**
 * 下見と選択から、保存する内容を作る。
 * choices: { CSVの種目名: 既存の種目名 | '__new' }、replace: 同じ日・同じ種目をCSV側で置き換えるか
 */
export function buildImport(plan, choices, replace, state, newId) {
  const out = { exercises: [], logs: [], body: [], skipped: 0 };
  const byName = new Map(state.exercises.map((e) => [e.name, { ...e }]));
  let order = Math.max(0, ...state.exercises.map((e) => e.order));
  const create = (d) => {
    const ex = { id: newId(), name: d.name, part: d.part, memo: d.memo ?? '', assist: !!d.assist, oneHand: d.oneHand ?? d.name.includes('ダンベル'), order: ++order };
    byName.set(ex.name, ex);
    out.exercises.push(ex);
  };
  for (const d of plan.defs) {
    const ex = byName.get(d.name);
    if (!ex) create(d);
    else if (replace || (!ex.memo && d.memo)) {
      // 有酸素とそれ以外では記録の形が違うので、既存の種目の部位は境をまたいで変えない
      const samePartKind = (ex.part === CARDIO) === (d.part === CARDIO);
      Object.assign(ex, replace ? { ...d, part: samePartKind ? d.part : ex.part } : { memo: d.memo });
      out.exercises.push(ex);
    }
  }
  const target = new Map(plan.aliased.map((a) => [a.name, a.to]));
  for (const u of plan.unknown) {
    const c = choices[u.name];
    if (!c) throw new Error(`「${u.name}」の対応づけを選んでください`);
    if (c === '__new') create(u); else target.set(u.name, c);
  }
  const groups = new Map();
  plan.records.forEach((r, i) => {
    const ex = byName.get(target.get(r.name) ?? r.name);
    const key = `${r.date}|${ex.id}`;
    if (!groups.has(key)) groups.set(key, { key, date: r.date, exId: ex.id, at: i, rows: [] });
    groups.get(key).rows.push(r);
  });
  const existing = new Set(state.logs.filter((l) => filledSets(l).length).map((l) => l.key));
  for (const { rows, ...log } of groups.values()) {
    if (existing.has(log.key) && !replace) { out.skipped++; continue; }
    // 別名どうしが同じ種目にまとまる場合は、名前ごとの並びを保ってつなげる
    const names = [...new Set(rows.map((r) => r.name))];
    out.logs.push({ ...log, sets: names.flatMap((n) => rows.filter((r) => r.name === n).sort((a, b) => a.no - b.no).map((r) => r.set)) });
  }
  const bodyDates = new Set(state.body.map((b) => b.date));
  out.body = plan.body.filter((b) => replace || !bodyDates.has(b.date));
  return out;
}
