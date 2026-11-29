require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

/* v7: 브라우저(game.js)와 같은 모델 자동 탐색·폴백.
   .env의 GEMINI_MODEL이 있으면 그 모델을 1순위로, 404면 ListModels → 후보 순차 재시도. */
const MODEL_CANDIDATES = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash'
];
let activeModel = (process.env.GEMINI_MODEL || '').trim(); /* 이번 프로세스에서 성공한 모델(메모리 캐시) */

const MOCK = !GEMINI_API_KEY || GEMINI_API_KEY === 'your_gemini_api_key_here';

// Base64 이미지 업로드를 위해 JSON 용량 제한 확대
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

class GeminiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function callModel(model, payload) {
  const url = `${API_ROOT}/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new GeminiError(response.status, `Gemini API Error (${response.status}) [${model}]: ${errText.slice(0, 300)}`);
  }
  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new GeminiError(502, 'Gemini 응답에서 텍스트를 찾을 수 없습니다.');
  return JSON.parse(text);
}

/* 키로 실제 쓸 수 있는 generateContent 모델 목록 — game.js와 같은 필터·점수 */
async function listModels() {
  const names = [];
  let pageToken = '';
  for (let page = 0; page < 3; page++) {
    const url = `${API_ROOT}/models?pageSize=100&key=${GEMINI_API_KEY}` + (pageToken ? `&pageToken=${pageToken}` : '');
    const res = await fetch(url);
    if (!res.ok) break;
    const data = await res.json();
    for (const m of data.models || []) {
      const name = String(m.name || '').replace(/^models\//, '');
      const methods = m.supportedGenerationMethods || [];
      if (!methods.includes('generateContent')) continue;
      if (/embedding|aqa|tts|image|veo|live|audio|robotics|computer-use|learnlm/i.test(name)) continue;
      names.push(name);
    }
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }
  const score = (n) => (/flash/.test(n) ? 40 : 0) + (/pro/.test(n) ? 5 : 0)
    + (/gemini-3/.test(n) ? 25 : /2\.5/.test(n) ? 20 : /2\.0/.test(n) ? 16 : /1\.5/.test(n) ? 10 : 0)
    - (/lite/.test(n) ? 3 : 0) - (/thinking|exp|preview|latest/.test(n) ? 6 : 0);
  return names.sort((a, b) => score(b) - score(a)).slice(0, 8);
}

/* 404(모델 없음)일 때만 다음 모델로 넘어간다. 401·403·429·5xx는 바로 실패를 돌려준다. */
async function callGeminiAPI(payload) {
  const tried = new Set();
  const attempt = async (model) => {
    tried.add(model);
    const result = await callModel(model, payload);
    activeModel = model;
    return result;
  };
  const tryList = async (models) => {
    for (const m of models) {
      if (!m || tried.has(m)) continue;
      try { return { ok: true, value: await attempt(m) }; } catch (err) {
        if (err.status !== 404) throw err;
      }
    }
    return { ok: false };
  };

  let r = await tryList([activeModel || MODEL_CANDIDATES[0]]);
  if (r.ok) return r.value;
  let listed = [];
  try { listed = await listModels(); } catch (e) { listed = []; }
  r = await tryList(listed);
  if (r.ok) return r.value;
  r = await tryList(MODEL_CANDIDATES);
  if (r.ok) return r.value;
  throw new GeminiError(404, `사용 가능한 Gemini 모델을 찾지 못했습니다 · 시도한 모델 ${tried.size}개`);
}

// 1. 현실 사진 인증 (Gemini Vision API)
app.post('/api/verify-photo', async (req, res) => {
  const { imageBase64, mimeType = 'image/jpeg', criteria } = req.body;

  if (!imageBase64) {
    return res.status(400).json({ pass: false, comment: '이미지 데이터가 비어 있습니다.' });
  }

  // API 키 미설정 시 테스트용 Mock 통과 처리
  if (MOCK) {
    return res.json({ pass: true, comment: '[Mock 모드] 현실 인증 완료! 카페인 방어막 전개.' });
  }

  const visionPrompt = `
너는 직장인 멘탈 케어 게임의 유쾌한 심판관이다.
사용자가 올린 사진이 아래 미션 조건에 부합하는지 판정하고, 반드시 JSON 형식으로만 답하라.
지나치게 까다롭게 굴지 말고, 직장인의 현실 인증 노력이 보이면 관대하게 통과(true)시켜라.

[미션 조건]
${criteria}

출력 JSON 구조:
{
  "pass": true 또는 false,
  "comment": "한국어로 된 재치 있는 한 줄 판정 코멘트 (30자 이내)"
}
`;

  try {
    const result = await callGeminiAPI({
      contents: [
        {
          role: 'user',
          parts: [
            { text: visionPrompt },
            { inlineData: { mimeType, data: imageBase64 } }
          ]
        }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4
      }
    });
    res.json(result);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ pass: false, comment: 'AI 판독 중 오류가 발생했습니다.' });
  }
});

// 2. 회사 썰 -> 하루 시나리오(5개 구역) 생성 API (팀장 시점)
app.post('/api/generate-day', async (req, res) => {
  const { storyText } = req.body || {};

  if (!storyText || !String(storyText).trim()) {
    return res.status(400).json({ error: '썰 텍스트를 입력해주세요.' });
  }

  // 키가 없으면 비워서 돌려준다 → 클라이언트의 썰 엔진(content.js buildMockDay)이 이어받는다
  if (MOCK) {
    return res.json({ use_client_fallback: true });
  }

  const prompt = `
너는 직장인의 회사 하소연을 '팀장의 하루' 게임 데이터로 바꾸는 게임 디자이너다.
사용자는 외식 프랜차이즈 본사 마케팅 팀장이다. 위(부대표·본사)와 아래(팀원 셋), 외부(매장·인플루언서) 사이에서 선택한다.
전투는 없고, 선택으로 멘탈(내 컨디션)·팀워크(팀원 사기)·신뢰(윗선 신뢰)가 바뀐다.

[구역]
- myDesk (09:00 내 자리): 출근 직후 메시지·우선순위, 팀 일 배분
- teamA  (10:30 팀원 자리 A): 주니어 팀원에게 기준을 주고 맡길지, 내가 떠안을지
- pantry  (12:10 탕비실): 신입 팀원 케어와 5분의 여유 + 커피
- meeting (14:00 회의실): 부대표·본사의 수치 압박과 1장 보고
- teamB   (16:40 복도·자판기): 경력 팀원과 현장 변수(일정 변경·발주 마감) 수습

[규칙]
1. myDesk의 첫 대사에는 사용자 썰의 구체적인 상황을 넣어라.
2. 썰의 핵심 인물·사건(팀원·임원·마감·수정·행사·발주 등)이 5개 구역에 자연스럽게 이어져야 한다.
3. 각 구역 choices는 정확히 3개. 서로 트레이드오프가 있어야 한다(한 스탯만 오르지 않게).
4. meeting의 3번째 선택지는 req: "caffeine" 히든 선택지로 둔다(카페인 방어막 보유 시에만 열림).
5. pantry의 2번째 선택지는 photo: true, buff: "caffeine" 으로 둔다(effects는 게임이 고정값으로 덮어쓴다).
6. effects는 mental/team/trust 세 키, -20 ~ +20 정수. label은 20자 이내.
7. resultTitle은 14자 이내, result는 현실적이고 유쾌한 한국어 2줄(\\n) 이내.
8. 회사명·실명·실제 지점명은 쓰지 말고 완전히 일반화한다. 폭력·비하 없이.

[출력 JSON]
{
  "title": "하루 제목",
  "subtitle": "한 줄 요약",
  "keywords": ["반영한 키워드"],
  "zones": {
    "myDesk": { "speaker": "09:02 · 내 자리", "lines": ["...", "..."], "choices": [
      { "label": "...", "effects": { "mental": 2, "team": 7, "trust": 3 }, "resultTitle": "...", "result": "..." } ] },
    "teamA": { "speaker": "10:31 · 팀원 자리 A", "lines": ["..."], "choices": [ ... ] },
    "pantry": { "speaker": "12:10 · 탕비실", "lines": ["..."], "choices": [ ... ] },
    "meeting": { "speaker": "14:03 · 회의실", "lines": ["..."], "choices": [ ... ] },
    "teamB": { "speaker": "16:42 · 복도", "lines": ["..."], "choices": [ ... ] }
  },
  "elevator": { "speaker": "18:30 · 엘리베이터 앞", "lines": ["..."] }
}
`;

  try {
    const day = await callGeminiAPI({
      contents: [
        { role: 'user', parts: [{ text: `${prompt}\n\n[사용자 회사 썰]\n${String(storyText).slice(0, 2000)}` }] }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.85
      }
    });
    res.json(day);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: '하루 시나리오 생성 중 오류가 발생했습니다.', detail: err.message });
  }
});

app.listen(PORT, () => {
  const mode = MOCK
    ? 'MOCK 모드 (GEMINI_API_KEY 미설정)'
    : `LIVE 모드 (1순위 ${activeModel || MODEL_CANDIDATES[0]}, 404 시 자동 폴백)`;
  console.log(`🚀 Office Survivor 서버 실행 중: http://localhost:${PORT} [${mode}]`);
});
