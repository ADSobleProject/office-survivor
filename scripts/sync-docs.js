/* public/ → docs/ 미러 동기화 (GitHub Pages는 main의 /docs를 서빙한다)
 *   node scripts/sync-docs.js          동기화 후 검증 (docs에만 있는 파일은 삭제)
 *   node scripts/sync-docs.js --check  검증만 (차이가 있으면 종료 코드 1)
 * 윈도우·맥·리눅스 공통. 의존성 없음. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'public');
const DST = path.join(ROOT, 'docs');
const checkOnly = process.argv.includes('--check');

function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function diff() {
  const a = new Set(walk(SRC));
  const b = new Set(walk(DST));
  const out = [];
  for (const f of a) {
    if (!b.has(f)) out.push(`+ docs에 없음: ${f}`);
    else if (hash(path.join(SRC, f)) !== hash(path.join(DST, f))) out.push(`~ 내용 다름: ${f}`);
  }
  for (const f of b) if (!a.has(f)) out.push(`- public에 없음: ${f}`);
  return out;
}

if (!checkOnly) {
  for (const f of walk(DST)) if (!fs.existsSync(path.join(SRC, f))) fs.rmSync(path.join(DST, f));
  for (const f of walk(SRC)) {
    const to = path.join(DST, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(SRC, f), to);
  }
  /* 비어 버린 폴더 정리 */
  const prune = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(dir, e.name));
    if (dir !== DST && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  };
  prune(DST);
}

const d = diff();
if (d.length) {
  console.error('public ≠ docs\n' + d.join('\n'));
  process.exit(1);
}
const cache = (fs.readFileSync(path.join(SRC, 'sw.js'), 'utf8').match(/CACHE_NAME\s*=\s*'([^']+)'/) || [])[1];
console.log(`동기화 OK · 파일 ${walk(SRC).length}개 · sw 캐시 ${cache}`);
