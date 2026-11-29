/* server.js 모델 폴백 검증 — 실제 키 없이 Gemini 응답을 가로채 재현한다.
 *   node tests/server-fallback-test.js
 * 시나리오
 *   T1 1순위 404 → ListModels → 2.0-flash 성공 (호출: 2.5 404, list 1, 2.0 200)
 *   T2 두 번째 호출은 성공 모델로 1요청
 *   T3 429는 다른 모델로 넘어가지 않고 바로 실패(500 응답, 추가 시도 없음)
 *   T4 전부 404 → 500 + "시도한 모델 N개"
 *   T5 삭제된 /api/generate-stage → 404 */
const PORT = 3999;
process.env.PORT = String(PORT);
process.env.GEMINI_API_KEY = 'AIzaSyTESTKEY_server_fallback_dummy_000';
delete process.env.GEMINI_MODEL;

const realFetch = global.fetch;
let mode = 'fallback';
const calls = [];
const ok = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200 });

global.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.includes('generativelanguage.googleapis.com')) return realFetch(url, opts);
  const m = u.match(/models\/([^:?]+):generateContent/);
  if (!m) {
    calls.push('list');
    return new Response(JSON.stringify({ models: [
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] }
    ] }), { status: 200 });
  }
  const model = m[1];
  calls.push(model);
  if (mode === 'all404') return new Response('not found', { status: 404 });
  if (mode === '429') return new Response('quota', { status: 429 });
  if (model === 'gemini-2.0-flash') return ok({ title: '테스트 하루', zones: {} });
  return new Response('not found', { status: 404 });
};

require('../server.js');

const post = (p, body) => realFetch(`http://127.0.0.1:${PORT}${p}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
const results = [];
const check = (name, cond, info) => { results.push([name, !!cond]); console.log(`${cond ? '✅' : '❌'} ${name}${info ? ' · ' + info : ''}`); };

(async () => {
  await new Promise((r) => setTimeout(r, 300));

  calls.length = 0;
  let res = await post('/api/generate-day', { storyText: '마감이 당겨졌다' });
  let body = await res.json();
  check('T1 404 → ListModels → 2.0-flash 성공', res.status === 200 && body.title === '테스트 하루', `status ${res.status}`);
  check('T1 호출 순서 2.5 → list → 2.0', calls.join(',') === 'gemini-2.5-flash,list,gemini-2.0-flash', calls.join(','));

  calls.length = 0;
  res = await post('/api/generate-day', { storyText: '두 번째' });
  check('T2 성공 모델 캐시로 1요청', res.status === 200 && calls.join(',') === 'gemini-2.0-flash', calls.join(','));

  mode = '429'; calls.length = 0;
  res = await post('/api/generate-day', { storyText: '할당량' });
  body = await res.json();
  check('T3 429는 즉시 실패(추가 시도 없음)', res.status === 500 && calls.length === 1 && /429/.test(body.detail || ''), calls.join(','));

  mode = 'all404'; calls.length = 0;
  res = await post('/api/generate-day', { storyText: '전부 없음' });
  body = await res.json();
  check('T4 전부 404 → 500 + 시도 모델 수', res.status === 500 && /시도한 모델 \d+개/.test(body.detail || ''), body.detail);

  res = await post('/api/generate-stage', { storyText: 'x' });
  check('T5 /api/generate-stage 삭제됨(404)', res.status === 404, `status ${res.status}`);

  const pass = results.filter((r) => r[1]).length;
  console.log(`\n${pass}/${results.length} 통과`);
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
