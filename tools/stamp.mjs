// sw.js の VERSION を配信ファイルのハッシュに更新する。--check は確認だけ。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const files = JSON.parse(sw.match(/FILES = (\[.*?\])/)[1].replace(/'/g, '"'));
const h = createHash('sha256').update(sw.replace(/VERSION = '.*?'/, ''));
for (const f of files) h.update(readFileSync(new URL(f === './' ? 'index.html' : f, root)));
const version = h.digest('hex').slice(0, 10);
const next = sw.replace(/VERSION = '.*?'/, `VERSION = '${version}'`);
if (process.argv.includes('--check')) {
  if (next !== sw) { console.error('sw.js の VERSION が古いままです。npm run stamp を実行してください。'); process.exit(1); }
} else writeFileSync(new URL('sw.js', root), next);
console.log(version);
