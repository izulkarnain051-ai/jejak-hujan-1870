// js/dialogue.js — Sistem dialog mesin taip dengan potret ekspresi wajah (Tenang / Gelisah / Terkejut)

const EMOTION_LABELS = {
  calm: 'TENANG',
  nervous: 'GELISAH',
  shocked: 'TERKEJUT',
  whistle: 'WISEL POLIS',
  police: 'ARAHAN POLIS',
  evil: 'TERBONGKAR'
};

export class DialogueSystem {
  constructor(assets, storage, player, uiCallbacks) {
    this.assets = assets;
    this.storage = storage;
    this.player = player;
    this.ui = uiCallbacks;

    this.activeCase = null;
    this.activeNpc = null;
    this.mode = 'idle';
    this.emotion = 'calm';
    this.typeTimer = null;
    this.fullText = '';
    this.charIdx = 0;

    this.elBox = document.getElementById('dialogue-panel');
    this.elPortrait = document.getElementById('dialogue-portrait');
    this.elPortraitWrap = document.getElementById('portrait-stage');
    this.elEmotion = document.getElementById('portrait-emotion');
    this.elSpeaker = document.getElementById('dialogue-speaker');
    this.elText = document.getElementById('dialogue-text');
    this.elChips = document.getElementById('dialogue-chips');
    this.btnAsk = document.getElementById('btn-ask');
    this.btnShow = document.getElementById('btn-show');
    this.btnAccuse = document.getElementById('btn-accuse');
    this.btnClose = document.getElementById('btn-dialogue-close');

    this._bindEvents();
  }

  _bindEvents() {
    this.elText.addEventListener('click', () => this.finishTyping());
    this.btnClose.addEventListener('click', () => {
      this.assets.playSfx('click');
      this.close();
    });

    this.btnAsk.addEventListener('click', () => {
      this.assets.playSfx('click');
      if (!this.activeNpc) {
        this.showNarration('DETEKTIF ARMAND', 'PLAYER', 'Hampiri suspek atau saksi dan tekan [SIASAT] untuk memulakan soal siasat.', false, 'calm');
        return;
      }
      this._renderQuestionChips();
    });

    this.btnShow.addEventListener('click', () => {
      this.assets.playSfx('click');
      if (!this.activeNpc) {
        this.showNarration('DETEKTIF ARMAND', 'PLAYER', 'Pilih suspek terlebih dahulu sebelum menunjukkan bukti.', false, 'calm');
        return;
      }
      this._enterEvidencePick();
    });

    this.btnAccuse.addEventListener('click', () => {
      this.assets.playSfx('click');
      if (this.ui.onOpenAccuse) this.ui.onOpenAccuse(this.activeNpc);
    });
  }

  _setPortrait(npcId, emotion = 'calm') {
    this.emotion = emotion;
    this.assets.drawNpcPortrait(this.elPortrait, npcId, emotion);
    if (this.elEmotion) {
      this.elEmotion.textContent = EMOTION_LABELS[emotion] || 'TENANG';
      this.elEmotion.className = `emotion-badge emo-${emotion}`;
    }
    if (this.elPortraitWrap) {
      this.elPortraitWrap.classList.remove('pulse-shock', 'pulse-nervous');
      void this.elPortraitWrap.offsetWidth;
      if (emotion === 'shocked') this.elPortraitWrap.classList.add('pulse-shock');
      else if (emotion === 'nervous') this.elPortraitWrap.classList.add('pulse-nervous');
    }
  }

  setCase(caseData) {
    this.activeCase = caseData;
    this.close();
  }

  openNpc(npc) {
    this.activeNpc = npc;
    this.mode = 'npc';
    this.elBox.classList.remove('hidden');
    this.storage.markQuestioned(this.activeCase.id, npc.id);

    const meta = this.assets.npcsById[npc.id];
    const roleTag = npc.isSuspect ? ' (Suspek)' : (npc.cost ? ' (Informan)' : '');
    this.elSpeaker.textContent = `${meta ? meta.name : npc.label}${roleTag}`;
    this._setPortrait(npc.id, 'calm');

    this.btnAsk.disabled = false;
    this.btnShow.disabled = !npc.isSuspect && !npc.showResponses;
    this.typeText(npc.intro || '...');
    this._renderQuestionChips();

    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(npc.id);
    if (this.ui.onLockChange) this.ui.onLockChange(true);
  }

  showNarration(speakerName, portraitId, text, autoButtons = false, emotion = 'calm') {
    this.activeNpc = null;
    this.mode = 'narration';
    this.elBox.classList.remove('hidden');
    this.elSpeaker.textContent = speakerName;
    this._setPortrait(portraitId || 'PLAYER', emotion);
    this.elChips.innerHTML = '';
    this.btnAsk.disabled = !autoButtons;
    this.btnShow.disabled = true;
    this.typeText(text);
    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(null);
    if (this.ui.onLockChange) this.ui.onLockChange(false);
  }

  close() {
    this._stopTyping();
    this.activeNpc = null;
    this.mode = 'idle';
    this.elBox.classList.add('hidden');
    this.elChips.innerHTML = '';
    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(null);
    if (this.ui.onLockChange) this.ui.onLockChange(false);
  }

  _stopTyping() {
    if (this.typeTimer) {
      clearInterval(this.typeTimer);
      this.typeTimer = null;
    }
  }

  typeText(text) {
    this._stopTyping();
    this.fullText = text;
    this.charIdx = 0;
    this.elText.textContent = '';

    this.typeTimer = setInterval(() => {
      this.charIdx += 1;
      this.elText.textContent = this.fullText.slice(0, this.charIdx);
      if (this.charIdx % 4 === 0) this.assets.playSfx('typewriter');
      if (this.charIdx >= this.fullText.length) this._stopTyping();
    }, 17);
  }

  finishTyping() {
    if (this.typeTimer) {
      this._stopTyping();
      this.elText.textContent = this.fullText;
    }
  }

  _renderQuestionChips() {
    this.elChips.innerHTML = '';
    if (!this.activeNpc) return;

    const cs = this.storage.getCaseState(this.activeCase.id);
    const questions = this.activeNpc.questions || [];

    for (const q of questions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = q.label;
      btn.addEventListener('click', () => {
        this.assets.playSfx('click');
        const tense = this.activeNpc.isSuspect && /alibi|hutang|asid|sindiket|rekod/i.test(q.label);
        this._setPortrait(this.activeNpc.id, tense ? 'nervous' : 'calm');
        this.typeText(q.reply);
      });
      this.elChips.appendChild(btn);
    }

    if (this.activeNpc.cost) {
      const alreadyPaid = cs.paidInformants.includes(this.activeNpc.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn gold-chip';
      btn.textContent = alreadyPaid ? 'Baca Semula Rahsia' : `Bayar ${this.activeNpc.cost} Syiling (Rahsia)`;
      btn.addEventListener('click', () => {
        this.assets.playSfx('click');
        if (alreadyPaid) {
          this._setPortrait(this.activeNpc.id, 'calm');
          this.typeText(this.activeNpc.paidTip);
        } else if (this.storage.spendCoin()) {
          this.storage.markInformantPaid(this.activeCase.id, this.activeNpc.id);
          this.assets.playSfx('clue');
          this._setPortrait(this.activeNpc.id, 'nervous');
          this.typeText(this.activeNpc.paidTip);
          if (this.ui.onHudRefresh) this.ui.onHudRefresh();
          this._renderQuestionChips();
        } else {
          this.assets.playSfx('penalty');
          this._setPortrait(this.activeNpc.id, 'shocked');
          this.typeText('Syiling Emas Victoria tidak mencukupi! Kutip syiling berkilau di atas jalanan atau dalam bangunan dahulu.');
        }
      });
      this.elChips.appendChild(btn);
    }
  }

  _enterEvidencePick() {
    const cs = this.storage.getCaseState(this.activeCase.id);
    this.elChips.innerHTML = '';

    if (cs.evidence.length === 0) {
      this.typeText('Beg Bukti anda masih kosong! Kutip petunjuk berkilau di luar atau di dalam bangunan dahulu.');
      return;
    }

    this._setPortrait(this.activeNpc.id, 'nervous');
    this.typeText('Pilih satu bukti daripada Beg Bukti untuk ditunjukkan kepada suspek ini:');
    for (const evId of cs.evidence) {
      const def = this.assets.propsById[evId];
      if (!def) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn clue-chip';
      btn.textContent = def.name;
      btn.addEventListener('click', () => this.presentEvidenceToNpc(evId));
      this.elChips.appendChild(btn);
    }
  }

  presentEvidenceToNpc(evId) {
    if (!this.activeNpc) return;
    this.player.triggerState('accuse', 0.65);

    const map = this.activeNpc.showResponses || {};
    const resp = map[evId] || map.default || { status: 'neutral', reply: 'Menarik, tetapi saya tidak pasti kaitan bukti itu.' };

    if (resp.status === 'break') {
      this.assets.playSfx('alibi_break');
      this.storage.markAlibiBroken(this.activeCase.id);
      this._setPortrait(this.activeNpc.id, 'shocked');
      this.typeText(`⚡ ALIBI RUNTUH! "${resp.reply}" — Tekan [TUDUH PEMBUNUH] untuk menangkap pelaku sebenar!`);
      if (this.ui.onToast) this.ui.onToast('ALIBI SUSPEK BERJAYA DIPECAHKAN!');
    } else if (resp.status === 'clear') {
      this.assets.playSfx('clue');
      this._setPortrait(this.activeNpc.id, 'calm');
      this.typeText(`✓ ALIBI DISAHKAN: "${resp.reply}"`);
    } else if (resp.status === 'wrong') {
      this.assets.playSfx('penalty');
      const left = this.storage.loseStar(this.activeCase.id);
      this._setPortrait(this.activeNpc.id, 'shocked');
      this.typeText(`✗ BUKTI TIDAK RELEVAN (-1 ★): "${resp.reply}"`);
      if (this.ui.onHudRefresh) this.ui.onHudRefresh();
      if (this.ui.onToast) this.ui.onToast('Kredibiliti dipotong 1 Bintang!');
      if (left <= 0 && this.ui.onCaseFail) setTimeout(() => this.ui.onCaseFail(), 950);
    } else {
      this.assets.playSfx('click');
      this._setPortrait(this.activeNpc.id, 'nervous');
      this.typeText(resp.reply);
    }

    this._renderQuestionChips();
  }
}
