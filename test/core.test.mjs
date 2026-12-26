import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/core.js';

const set = (o) => ({ ...c.blankSet(), ...o });
const state = () => ({ exercises: c.seedExercises(), logs: [], body: [] });
const id = (s, name) => s.exercises.find((e) => e.name === name).id;
const add = (s, date, name, sets, at = 1) => { const exId = id(s, name); s.logs.push({ key: `${date}|${exId}`, date, exId, at, sets: sets.map(set) }); };
let n = 0;
const newId = () => 'n' + ++n;
const imp = (s, text, choices = {}, replace = false) => {
  const r = c.buildImport(c.planImport(text, s.exercises), choices, replace, s, newId);
  for (const [k, key] of [['exercises', 'id'], ['logs', 'key'], ['body', 'date']]) for (const v of r[k]) s[k] = [...s[k].filter((x) => x[key] !== v[key]), v];
  return r;
};

test('初期種目は39件で重複なし、別名の行き先が存在する', () => {
  const names = c.seedExercises().map((e) => e.name);
  assert.equal(new Set(names).size, 39);
  for (const to of Object.values(c.ALIASES)) assert.ok(names.includes(to), to);
});

test('Markdownは仕様の形式どおり', () => {
  const s = state();
  add(s, '2026-12-28', 'ベンチプレス', [{ w: '40', r: '10', rir: '3+' }, {}, { rir: '1' }]);
  add(s, '2026-12-28', 'ランニングマシン', [{ t: '20', k: '3.5', memo: 'a|b' }], 2);
  assert.equal(c.dayMarkdown(s, '2026-12-28'), `---
type: workout
date: 2026-12-28
---

## ベンチプレス

| セット | 重量kg | 回数 | あと何回 | メモ |
| - | - | - | - | - |
| 1 | 40 | 10 | 3+ |  |

## ランニングマシン

| 回 | 時間（分） | 距離km | メモ |
| - | - | - | - |
| 1 | 20 | 3.5 | a\\|b |
`);
});

test('補助つきは体重−補助。体重は当日か直前のもの', () => {
  const body = [{ date: '2026-12-01', weight: '66.3' }, { date: '2026-12-20', weight: '70' }];
  assert.equal(c.weightOn(body, '2026-12-19').weight, '66.3');
  assert.equal(c.weightOn(body, '2026-11-30'), null);
  assert.equal(c.loadOf(set({ a: '10' }), '66.3'), '56.3');
  assert.equal(c.loadOf(set({ w: '56' }), '66.3'), '56');
  assert.equal(c.assistOf(set({ w: '56' }), '66'), '10');
});

test('数字の整形', () => {
  assert.equal(c.cleanNumber('３７．５'), '37.5');
  assert.equal(c.cleanNumber('37,5kg'), '37.5');
  assert.equal(c.cleanNumber('10.5', true), '10');
  assert.equal(c.normDate('2026/2/3'), '2026-02-03');
  assert.equal(c.normDate('2026-02-30'), null);
});

test('CSV取り込み: 別名・不明な名前・重複・読めない行', () => {
  const s = state();
  const csv = '\uFEFF日付,種目,部位,セット番号,重量kg,回数,あと何回,メモ\r\n'
    + '2026-05-27,ハイロー,背中,2,20,10,,\r\n2026-05-27,ハイロー,背中,1,10,10,3+,"a,""b"""\r\n'
    + '2026-05-27,謎の種目,腕,1,5,10,,\r\n2026-05-28,ハイロー,背中,1,abc,10,,\r\n';
  const plan = c.planImport(csv, s.exercises);
  assert.deepEqual(plan.unknown.map((u) => u.name), ['謎の種目']);
  assert.deepEqual(plan.errors.map((e) => e.line), [5]);
  assert.throws(() => c.buildImport(plan, {}, false, s, newId), /謎の種目/);
  imp(s, csv, { 謎の種目: '__new' });
  assert.deepEqual(s.logs[0].sets.map((x) => [x.w, x.memo]), [['10', 'a,"b"'], ['20', '']]);
  assert.equal(s.logs[0].exId, id(s, 'ハイロウ（プレート）'));
  assert.equal(s.exercises.length, 40);
  const again = imp(s, csv);
  assert.equal(again.skipped, 2);
  assert.equal(s.logs.length, 2);
  assert.throws(() => c.planImport('a,b\n1,2', []), /読み込めません/);
});

test('書き出したCSVを空の端末に読み込むと元に戻る', () => {
  const s = state();
  s.exercises.push({ id: 'x', name: '自作, "種目"', part: '他', memo: '1行目\n2行目', assist: true, oneHand: true, order: 40 });
  s.body.push({ date: '2026-12-01', weight: '66' });
  add(s, '2026-12-02', 'チンニング（イージーチン）', [{ a: '10', r: '8', rir: '2', memo: 'm\nn' }]);
  add(s, '2026-12-02', 'クロストレーナー', [{ t: '15', k: '2.2' }], 2);
  add(s, '2026-12-01', '自作, "種目"', [{ a: '5', r: '3' }]);
  const out = state();
  const csv = c.exportCSV(s);
  assert.equal(c.planImport(csv, out.exercises).errors.length, 0);
  imp(out, csv);
  assert.equal(c.exportCSV(out), csv);
  assert.equal(out.logs.length, 3);
});

test('Obsidian URI: 短ければ本文、長ければクリップボード', () => {
  const short = c.obsidianUri({ vault: 'my vault', date: '2026-12-28', content: 'a&b\n#', overwrite: true });
  const q = new URL(short.uri).searchParams;
  assert.equal(q.get('file'), '筋トレ/2026-12-28');
  assert.equal(q.get('vault'), 'my vault');
  assert.equal(q.get('content'), 'a&b\n#');
  assert.equal(q.get('overwrite'), 'true');
  const long = c.obsidianUri({ date: '2026-12-28', content: '筋'.repeat(2000) });
  assert.ok(long.viaClipboard && long.uri.includes('clipboard=true') && !long.uri.includes('overwrite') && !long.uri.includes('content='));
});
