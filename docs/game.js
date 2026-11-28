// 이미지 파일을 Base64로 변환하는 유틸리티
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(',')[1];
      resolve({ base64, mimeType: file.type || 'image/jpeg' });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// 정적 호스팅(GitHub Pages) 대비 — 백엔드가 없을 때의 브라우저 내장 Mock
//   server.js + public/ 로 띄우면 이 Mock은 쓰이지 않고 실제 API 응답을 그대로 쓴다.
//   · API 경로가 HTML 404/405/501 로 끝나거나(정적 서버) 네트워크가 끊기면 → Mock
//   · 실제 서버가 돌려준 400/500 JSON 에러(error/detail) → 숨기지 않고 화면에 표시
// ---------------------------------------------------------------------------
const OFFLINE_MODE_LABEL = '⚡ 오프라인 데모 (Mock) — AI 서버 없이 브라우저에서 동작 중';

function showOfflineBadge() {
  const badge = document.getElementById('offline-badge');
  if (!badge) return;
  badge.textContent = OFFLINE_MODE_LABEL;
  badge.style.display = 'block';
}

// server.js 의 GEMINI_API_KEY 미설정 Mock 응답과 같은 구조
function buildMockStage({ storyText = '', stageNumber = 1, sourceType = 'real_memory' } = {}) {
  const title = storyText.trim().slice(0, 18) || '회사에서 있었던 일';
  return {
    stage_meta: {
      stage_number: stageNumber,
      source_type: sourceType,
      theme_preset: 'office_night_overtime',
      bgm_preset: '8bit_urgent_boss'
    },
    narrative: {
      stage_title: `[Mock] ${title}...`,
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
      trigger_prompt_seed:
        storyText.trim()
          ? `${title} 이후, 같은 상사가 다음날 또 다른 수정을 요구하는 상황`
          : '지난 업무를 겨우 끝냈더니 다음날 아침 새로운 아이디어를 덧붙여 다시 수정을 요구하는 상황'
    }
  };
}

function buildMockPhotoResult() {
  return {
    pass: true,
    comment: '[Mock] 브라우저 데모 인증 완료! 보스를 즉시 퇴치합니다.'
  };
}

// 응답을 "백엔드 없음(offline)"과 "서버가 준 실제 응답/에러"로 구분해 돌려준다.
async function postApi(url, payload) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    return { offline: true, status: 0, data: null };
  }

  let body = null;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch (err) {
    body = null; // HTML 404/405/501 페이지 등 → JSON 아님
  }

  if (body && typeof body === 'object') {
    const serverError = !res.ok && (body.error || body.detail);
    return {
      offline: false,
      status: res.status,
      data: body,
      error: serverError ? (body.error || body.detail) : null
    };
  }

  // JSON 본문이 없는 실패 = 백엔드가 없는 정적 호스팅
  return { offline: true, status: res.status, data: null };
}

class OfficeBossScene extends Phaser.Scene {
  constructor() {
    super('OfficeBossScene');
  }

  init(data) {
    // 커스텀 생성된 스테이지 데이터가 넘어오면 우선 사용
    this.customStageData = data?.stageData || null;
    this.isCleared = false;
    this.jumpCount = 0;
    this.canJump = true;
    this.canAttack = true;
    this.canDash = true;
    this.isDashing = false;
    this.isInvincible = false;
    this.isEnraged = false;
    this.isGroggy = false;
  }

  preload() {
    if (!this.cache.json.exists('stage1')) {
      this.load.json('stage1', './data/stage1.json');
    }
  }

  create() {
    this.stageData = this.customStageData || this.cache.json.get('stage1');
    document.getElementById('btn-next-stage').style.display = 'none';

    if (!this.textures.exists('player_tex')) {
      this.createPixelTextures();
    }

    const { width, height } = this.scale;

    // 1. 사무실 배경 및 바닥
    this.add.rectangle(width / 2, height / 2, width, height, 0x1a1a2e);
    for (let i = 0; i < 4; i++) {
      this.add.rectangle(140 + i * 170, 130, 110, 80, 0x16213e).setStrokeStyle(3, 0x0f3460);
    }
    const ground = this.add.rectangle(width / 2, height - 30, width, 60, 0x2d2d44);
    this.physics.add.existing(ground, true);

    // 2. 플레이어 생성
    this.player = this.physics.add.sprite(120, height - 100, 'player_tex');
    this.player.setCollideWorldBounds(true);
    this.playerHp = 100;

    // 3. 보스 생성
    this.bossMaxHp = this.stageData.boss.max_hp || 100;
    this.bossHp = this.bossMaxHp;
    this.boss = this.physics.add.sprite(width - 130, height - 120, 'boss_tex');
    this.boss.setCollideWorldBounds(true);

    // 4. 그룹 및 충돌 판정
    this.playerBullets = this.physics.add.group();
    this.bossProjectiles = this.physics.add.group();

    this.physics.add.collider(this.player, ground, () => { this.jumpCount = 0; });
    this.physics.add.collider(this.boss, ground);

    this.physics.add.overlap(this.playerBullets, this.boss, (boss, bullet) => {
      bullet.destroy();
      this.damageBoss(this.isGroggy ? 15 : 8);
    });

    this.physics.add.overlap(this.player, this.bossProjectiles, (player, proj) => {
      proj.destroy();
      this.damagePlayer(15);
    });

    // 5. HUD
    this.add.text(16, 12, `[STAGE ${this.stageData.stage_meta.stage_number}] ${this.stageData.narrative.stage_title}`, {
      fontSize: '15px', fontStyle: 'bold', color: '#00ff88'
    });

    this.add.text(16, 38, '내 멘탈', { fontSize: '12px', color: '#ccc' });
    this.add.rectangle(120, 44, 120, 12, 0x444444);
    this.playerHpBar = this.add.rectangle(120, 44, 120, 12, 0x00ff88);

    this.add.text(width / 2 - 70, 38, this.stageData.boss.name, { fontSize: '12px', color: '#ff6b6b', fontStyle: 'bold' });
    this.add.rectangle(width / 2 + 65, 44, 180, 12, 0x444444);
    this.bossHpBar = this.add.rectangle(width / 2 + 65, 44, 180, 12, 0xff2e63);

    this.dialogueText = this.add.text(width / 2, 85, `"${this.stageData.narrative.intro_dialogue}"`, {
      fontSize: '14px', color: '#ffffff', backgroundColor: '#00000099', padding: { x: 10, y: 6 }
    }).setOrigin(0.5);

    // 6. 키보드 바인딩
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keyAttack = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.keyDash = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X);

    // 7. 보스 패턴 타이머
    this.attackTimer = this.time.addEvent({
      delay: 2200,
      callback: this.bossAttackCycle,
      callbackScope: this,
      loop: true
    });

    // 8. 외부 UI(사진 인증, 스토리 입력, 다음 스테이지) 바인딩
    this.setupUIEvents();
  }

  createPixelTextures() {
    const g = this.make.graphics({ x: 0, y: 0, add: false });

    g.fillStyle(0xffdbac).fillRect(8, 0, 16, 14);
    g.fillStyle(0x3498db).fillRect(6, 14, 20, 20);
    g.fillStyle(0x2c3e50).fillRect(8, 34, 16, 14);
    g.generateTexture('player_tex', 32, 48);
    g.clear();

    g.fillStyle(0xe0ac69).fillRect(14, 0, 20, 16);
    g.fillStyle(0x222222).fillRect(8, 16, 32, 32);
    g.fillStyle(0xff2e63).fillRect(22, 16, 4, 18);
    g.fillStyle(0x111111).fillRect(12, 48, 24, 16);
    g.generateTexture('boss_tex', 48, 64);
    g.clear();

    g.fillStyle(0xffc107).fillRect(0, 0, 18, 8);
    g.generateTexture('bullet_tex', 18, 8);
    g.destroy();
  }

  update() {
    if (this.isCleared) return;

    const v = window.virtualInput;
    const moveLeft = this.cursors.left.isDown || v.left;
    const moveRight = this.cursors.right.isDown || v.right;
    const jumpPressed = this.cursors.space.isDown || this.cursors.up.isDown || v.jump;
    const attackPressed = this.keyAttack.isDown || v.attack;
    const dashPressed = this.keyDash.isDown || v.dash;

    if (!this.isDashing) {
      if (moveLeft) {
        this.player.setVelocityX(-220);
        this.player.setFlipX(true);
      } else if (moveRight) {
        this.player.setVelocityX(220);
        this.player.setFlipX(false);
      } else {
        this.player.setVelocityX(0);
      }
    }

    if (jumpPressed && this.canJump && this.jumpCount < 2) {
      this.player.setVelocityY(-430);
      this.jumpCount++;
      this.canJump = false;
    } else if (!jumpPressed) {
      this.canJump = true;
    }

    if (attackPressed && this.canAttack) {
      this.fireRebuttal();
      this.canAttack = false;
      this.time.delayedCall(350, () => { this.canAttack = true; });
    }

    if (dashPressed && this.canDash) {
      this.performDash();
    }

    this.playerBullets.children.each((b) => { if (b.x > this.scale.width || b.x < 0) b.destroy(); });
    this.bossProjectiles.children.each((p) => { if (p.x < -150) p.destroy(); });
  }

  fireRebuttal() {
    const dir = this.player.flipX ? -1 : 1;
    const bullet = this.playerBullets.create(this.player.x + dir * 20, this.player.y, 'bullet_tex');
    bullet.body.setAllowGravity(false);
    bullet.setVelocityX(dir * 520);
  }

  performDash() {
    this.canDash = false;
    this.isDashing = true;
    this.isInvincible = true;
    this.player.setAlpha(0.5);

    const dir = this.player.flipX ? -1 : 1;
    this.player.setVelocityX(dir * 550);

    this.time.delayedCall(200, () => {
      this.isDashing = false;
      this.isInvincible = false;
      this.player.setAlpha(1);
    });
    this.time.delayedCall(2000, () => { this.canDash = true; });
  }

  bossAttackCycle() {
    if (this.isCleared || this.isGroggy) return;

    const roll = Phaser.Math.Between(1, 10);
    if (roll <= 7) {
      this.patternTextProjectile();
    } else {
      this.patternAoeZone();
    }

    if (this.isEnraged) {
      this.isGroggy = true;
      this.boss.setTint(0x8888ff);
      this.time.delayedCall(1000, () => {
        this.isGroggy = false;
        if (!this.isCleared) this.boss.setTint(0xff4444);
      });
    }
  }

  patternTextProjectile() {
    const texts = this.stageData.boss.patterns.projectile_texts;
    const msg = Phaser.Utils.Array.GetRandom(texts);
    const yPos = Phaser.Math.Between(this.scale.height - 150, this.scale.height - 75);

    const textObj = this.add.text(this.boss.x - 40, yPos, msg, {
      fontSize: '13px', fontStyle: 'bold', color: '#fff',
      backgroundColor: '#e94560', padding: { x: 8, y: 4 }
    });

    this.physics.add.existing(textObj);
    this.bossProjectiles.add(textObj);
    // 그룹 add()가 중력 설정을 덮어쓰므로 add 이후에 꺼야 탄막이 수평으로 날아간다
    textObj.body.setAllowGravity(false);

    textObj.body.setVelocityX(this.isEnraged ? -360 : -250);
  }

  patternAoeZone() {
    const targetX = Phaser.Math.Clamp(this.player.x, 80, this.scale.width - 200);
    const groundY = this.scale.height - 65;

    const warnBox = this.add.rectangle(targetX, groundY, 130, 14, 0xff0000, 0.45);
    const warnText = this.add.text(targetX, groundY - 22, this.stageData.boss.patterns.aoe_warning_text, {
      fontSize: '11px', color: '#ffeb3b', backgroundColor: '#000000aa', padding: { x: 4, y: 2 }
    }).setOrigin(0.5);

    this.time.delayedCall(1500, () => {
      if (this.isCleared) { warnBox.destroy(); warnText.destroy(); return; }

      warnBox.setFillStyle(0xff2e63, 0.9);
      warnBox.height = 120;
      warnBox.y -= 50;

      if (Math.abs(this.player.x - targetX) < 70 && this.player.y > this.scale.height - 150) {
        this.damagePlayer(20);
      }

      this.time.delayedCall(250, () => {
        warnBox.destroy();
        warnText.destroy();
      });
    });
  }

  damageBoss(amount) {
    if (this.isCleared) return;
    this.bossHp = Math.max(0, this.bossHp - amount);
    this.bossHpBar.width = (this.bossHp / this.bossMaxHp) * 180;

    this.boss.setAlpha(0.6);
    this.time.delayedCall(80, () => this.boss.setAlpha(1));

    if (!this.isEnraged && this.bossHp > 0 && this.bossHp <= this.bossMaxHp * 0.3) {
      this.isEnraged = true;
      this.boss.setTint(0xff4444);
      this.dialogueText.setText(`[광폭화] "${this.stageData.boss.patterns.enrage_dialogue}"`);
      this.attackTimer.delay = 1400;
    }

    if (this.bossHp <= 0) {
      this.clearStage('combat');
    }
  }

  damagePlayer(amount) {
    if (this.isInvincible || this.isCleared) return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.playerHpBar.width = (this.playerHp / 100) * 120;

    this.cameras.main.shake(150, 0.01);
    this.isInvincible = true;
    this.player.setTint(0xff0000);

    this.time.delayedCall(700, () => {
      this.isInvincible = false;
      this.player.clearTint();
    });

    if (this.playerHp <= 0) {
      this.dialogueText.setText('멘탈이 고갈되었습니다... 잠시 후 재도전합니다.');
      this.scene.pause();
      setTimeout(() => this.scene.restart({ stageData: this.stageData }), 2000);
    }
  }

  clearStage(method) {
    this.isCleared = true;
    this.attackTimer.remove();
    this.bossProjectiles.clear(true, true);

    this.tweens.add({
      targets: this.boss,
      alpha: 0,
      scale: 1.8,
      duration: 500,
      onComplete: () => this.boss.destroy()
    });

    const msg = method === 'photo'
      ? this.stageData.narrative.clear_dialogue_photo
      : this.stageData.narrative.clear_dialogue_combat;

    this.dialogueText.setText(`🎉 STAGE CLEAR! ${msg}`);

    const next = this.stageData.next_stage_hypothesis;
    this.add.text(this.scale.width / 2, this.scale.height / 2 - 10,
      `[다음 예고] ${next.predicted_title}\n${next.predicted_context}`, {
      fontSize: '13px', color: '#ffeb3b', align: 'center',
      backgroundColor: '#000000cc', padding: { x: 14, y: 10 }
    }).setOrigin(0.5);

    // 다음 스테이지 자동 생성 버튼 표시
    const btnNext = document.getElementById('btn-next-stage');
    btnNext.style.display = 'block';
    btnNext.textContent = `▶ STAGE ${this.stageData.stage_meta.stage_number + 1} 자동 생성 및 도전`;
  }

  setupUIEvents() {
    // --- 1) 현실 사진 인증 모달 ---
    const photoModal = document.getElementById('photo-modal');
    const photoStatus = document.getElementById('photo-status');
    const fileInput = document.getElementById('camera-input');

    document.getElementById('mission-title').textContent = `📷 ${this.stageData.real_life_mission.title}`;
    document.getElementById('mission-desc').textContent = this.stageData.real_life_mission.description;

    document.getElementById('btn-photo-bypass').onclick = () => {
      if (this.isCleared) return;
      this.scene.pause();
      photoModal.style.display = 'flex';
      photoStatus.textContent = '';
    };

    document.getElementById('btn-close-photo').onclick = () => {
      photoModal.style.display = 'none';
      this.scene.resume();
    };

    document.getElementById('btn-open-camera').onclick = () => fileInput.click();

    fileInput.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      photoStatus.textContent = 'AI가 현실 인증 사진을 판독하는 중...';

      try {
        const { base64, mimeType } = await fileToBase64(file);
        const res = await postApi('/api/verify-photo', {
          imageBase64: base64,
          mimeType,
          criteria: this.stageData.real_life_mission.validation_criteria
        });
        if (res.offline) showOfflineBadge();
        if (res.error) throw new Error(res.error);
        const result = res.offline ? buildMockPhotoResult() : res.data;

        if (result.pass) {
          photoStatus.textContent = `✅ 인증 성공! (${result.comment})`;
          setTimeout(() => {
            photoModal.style.display = 'none';
            this.scene.resume();
            this.bossHp = 0;
            this.bossHpBar.width = 0;
            this.clearStage('photo');
          }, 900);
        } else {
          photoStatus.textContent = `❌ 인증 실패: ${result.comment}`;
        }
      } catch (err) {
        photoStatus.textContent = `❌ 인증 처리 중 오류: ${err.message}`;
      }
      fileInput.value = '';
    };

    // --- 2) 내 회사 썰 입력 모달 ---
    const storyModal = document.getElementById('story-modal');
    const storyStatus = document.getElementById('story-status');
    const storyTextarea = document.getElementById('story-textarea');

    document.getElementById('btn-story-input').onclick = () => {
      this.scene.pause();
      storyModal.style.display = 'flex';
      storyStatus.textContent = '';
    };

    document.getElementById('btn-close-story').onclick = () => {
      storyModal.style.display = 'none';
      if (!this.isCleared) this.scene.resume();
    };

    document.getElementById('btn-generate-stage').onclick = async () => {
      const text = storyTextarea.value.trim();
      if (!text) {
        storyStatus.textContent = '회사에서 있었던 일을 한 줄 이상 입력해주세요.';
        return;
      }
      storyStatus.textContent = 'AI가 당신의 썰로 보스전 스테이지를 생성 중입니다...';

      try {
        const payload = { storyText: text, stageNumber: 1, sourceType: 'real_memory' };
        const res = await postApi('/api/generate-stage', payload);
        if (res.offline) showOfflineBadge();
        if (res.error) throw new Error(res.error);
        const newStage = res.offline ? buildMockStage(payload) : res.data;
        if (!newStage) throw new Error('스테이지 데이터를 받지 못했습니다.');
        if (newStage.error) throw new Error(newStage.error);

        storyModal.style.display = 'none';
        storyTextarea.value = '';
        this.scene.restart({ stageData: newStage });
      } catch (err) {
        storyStatus.textContent = `❌ 생성 실패: ${err.message}`;
      }
    };

    // --- 3) 다음 예상 스테이지 자동 생성 ---
    const btnNext = document.getElementById('btn-next-stage');
    btnNext.onclick = async () => {
      btnNext.disabled = true;
      btnNext.textContent = 'AI가 다음 위기 상황을 생성 중...';

      try {
        const payload = {
          storyText: this.stageData.next_stage_hypothesis.trigger_prompt_seed,
          stageNumber: this.stageData.stage_meta.stage_number + 1,
          sourceType: 'ai_hypothesis'
        };
        const res = await postApi('/api/generate-stage', payload);
        if (res.offline) showOfflineBadge();
        if (res.error) throw new Error(res.error);
        const nextStage = res.offline ? buildMockStage(payload) : res.data;
        if (!nextStage) throw new Error('스테이지 데이터를 받지 못했습니다.');
        if (nextStage.error) throw new Error(nextStage.error);

        btnNext.disabled = false;
        this.scene.restart({ stageData: nextStage });
      } catch (err) {
        btnNext.disabled = false;
        btnNext.textContent = '❌ 생성 실패 (다시 시도)';
      }
    };
  }
}

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: 800,
  height: 420,
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: 'arcade',
    arcade: { gravity: { y: 950 }, debug: false }
  },
  scene: [OfficeBossScene]
};

new Phaser.Game(config);
