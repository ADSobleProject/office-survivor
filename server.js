require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = 'gemini-2.5-flash';

// Base64 이미지 업로드를 위해 JSON 용량 제한 확대
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// 공통 Gemini REST API 호출 헬퍼
async function callGeminiAPI(payload) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API Error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini 응답에서 텍스트를 찾을 수 없습니다.');
  return JSON.parse(text);
}

// 1. 회사 에피소드 -> 스테이지 JSON 생성 API
app.post('/api/generate-stage', async (req, res) => {
  const { storyText, stageNumber = 1, sourceType = 'real_memory' } = req.body;

  if (!storyText || !storyText.trim()) {
    return res.status(400).json({ error: '에피소드 텍스트를 입력해주세요.' });
  }

  // API 키 미설정 시 테스트용 Mock 데이터 반환
  if (!GEMINI_API_KEY || GEMINI_API_KEY === 'your_gemini_api_key_here') {
    return res.json({
      stage_meta: {
        stage_number: stageNumber,
        source_type: sourceType,
        theme_preset: 'office_night_overtime',
        bgm_preset: '8bit_urgent_boss'
      },
      narrative: {
        stage_title: `[Mock] ${storyText.slice(0, 18)}...`,
        intro_dialogue: '아니, 내가 말한 건 이런 느낌이 아닌데? 다시 해와.',
        clear_dialogue_combat: '완벽한 논리 반박으로 상사의 말문을 막았습니다!',
        clear_dialogue_photo: '현실 인증 완료! 멘탈 방어막이 발동해 칼퇴합니다.'
      },
      boss: {
        name: '무한수정의 화신',
        sprite_preset: 'boss_suit_glasses',
        max_hp: 100 + (stageNumber - 1) * 20,
        patterns: {
          projectile_texts: ['이거 오늘까지', '느낌 좀 살려봐', '초안이 나은데?', '금방 하잖아'],
          aoe_warning_text: '갑작스러운 회의 소집',
          enrage_dialogue: '주말에 잠깐만 확인하면 되겠네!'
        }
      },
      real_life_mission: {
        title: '카페인 방어막 전개',
        description: '책상 위 커피/음료 또는 메모지를 찍어 올리면 즉시 클리어됩니다.',
        validation_criteria: 'A photo of a coffee cup, beverage bottle, or a note/sticky note on a desk or in hand.',
        skip_reward_bonus: '멘탈 방어력 +10'
      },
      next_stage_hypothesis: {
        predicted_title: '다음날 아침의 "어제 그거 어떻게 됐어?"',
        predicted_context: '겨우 넘겼지만 다음날 출근하자마자 또 다른 수정안을 요구할 가능성이 높습니다.',
        trigger_prompt_seed: '지난 업무를 겨우 끝냈더니 다음날 아침 새로운 아이디어를 덧붙여 다시 수정을 요구하는 상황'
      }
    });
  }

  const systemPrompt = `
너는 직장인의 회사 생활 하소연을 2D 픽셀 액션 보스전 게임 스테이지 JSON으로 변환하는 게임 디자이너다.
반드시 아래 JSON 스키마 규격을 100% 준수해 한국어(validation_criteria만 영어)로 출력하라.

규칙:
1. projectile_texts는 4개, 각 12자 이내의 짧고 킹받는 직장인 공감 대사로 작성하라.
2. real_life_mission은 회사에서 눈치 안 보고 보안 위반 없이 찍을 수 있는 일상 사물(커피, 텀블러, 포스트잇, 키보드, 엘리베이터, 하늘 등)로 설계하라.
3. next_stage_hypothesis는 이번 에피소드 직후 회사에서 벌어질 법한 현실적인 다음 위기 상황을 예측해 작성하라.

출력 JSON 구조:
{
  "stage_meta": {
    "stage_number": ${stageNumber},
    "source_type": "${sourceType}",
    "theme_preset": "office_night_overtime",
    "bgm_preset": "8bit_urgent_boss"
  },
  "narrative": {
    "stage_title": "스테이지 제목",
    "intro_dialogue": "보스 등장 대사",
    "clear_dialogue_combat": "전투 클리어 대사",
    "clear_dialogue_photo": "현실 사진 인증 클리어 대사"
  },
  "boss": {
    "name": "재치있는 보스 이름",
    "sprite_preset": "boss_suit_glasses",
    "max_hp": ${100 + (stageNumber - 1) * 20},
    "patterns": {
      "projectile_texts": ["탄막1", "탄막2", "탄막3", "탄막4"],
      "aoe_warning_text": "장판 공격 경고 문구",
      "enrage_dialogue": "체력 30% 이하 광폭화 대사"
    }
  },
  "real_life_mission": {
    "title": "미션 제목",
    "description": "유저에게 보여줄 사진 촬영 미션 설명",
    "validation_criteria": "English visual criteria for Vision AI to verify the photo",
    "skip_reward_bonus": "멘탈 방어력 +10"
  },
  "next_stage_hypothesis": {
    "predicted_title": "예상되는 다음 스테이지 제목",
    "predicted_context": "다음 에피소드 요약 설명",
    "trigger_prompt_seed": "다음 스테이지 생성에 넘길 구체적인 상황 시드"
  }
}
`;

  try {
    const stageJson = await callGeminiAPI({
      contents: [
        { role: 'user', parts: [{ text: `${systemPrompt}\n\n[사용자 회사 에피소드]\n${storyText}` }] }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.8
      }
    });
    res.json(stageJson);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '스테이지 생성 중 오류가 발생했습니다.', detail: err.message });
  }
});

// 2. 현실 사진 인증 (Gemini Vision API)
app.post('/api/verify-photo', async (req, res) => {
  const { imageBase64, mimeType = 'image/jpeg', criteria } = req.body;

  if (!imageBase64) {
    return res.status(400).json({ pass: false, comment: '이미지 데이터가 비어 있습니다.' });
  }

  // API 키 미설정 시 테스트용 Mock 통과 처리
  if (!GEMINI_API_KEY || GEMINI_API_KEY === 'your_gemini_api_key_here') {
    return res.json({
      pass: true,
      comment: '[Mock 모드] 현실 인증 사진 확인 완료! 보스를 즉시 퇴치합니다.'
    });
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
    console.error(err);
    res.status(500).json({ pass: false, comment: 'AI 판독 중 오류가 발생했습니다.' });
  }
});

app.listen(PORT, () => {
  const mode = (!GEMINI_API_KEY || GEMINI_API_KEY === 'your_gemini_api_key_here')
    ? 'MOCK 모드 (GEMINI_API_KEY 미설정)'
    : `LIVE 모드 (${GEMINI_MODEL})`;
  console.log(`🚀 Office Survivor 서버 실행 중: http://localhost:${PORT} [${mode}]`);
});
