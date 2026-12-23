// js/dialogue.js — Sistem dialog mesin taip dengan potret ekspresi wajah (Tenang / Gelisah / Terkejut)

const EMOTION_LABELS = {
  calm: 'TENANG',
  thinking: 'ANALISIS',
  nervous: 'GELISAH',
  shocked: 'TERKEJUT',
  alert: 'WASPADA',
  happy: 'LEGA',
  captive: 'TAWANAN',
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
    this.portraitNpcId = 'PLAYER';
    this.portraitRaf = null;
    this.portraitT = 0;
    this.portraitLastTs = 0;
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
    this.btnCompanion = document.getElementById('btn-ask-companion');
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

    if (this.btnCompanion) {
      this.btnCompanion.addEventListener('click', () => {
        this.assets.playSfx('click');
        this.askCompanion();
      });
    }
  }

  _setPortrait(npcId, emotion = 'calm') {
    this.portraitNpcId = npcId || 'PLAYER';
    this.emotion = emotion;
    this.portraitT = 0;
    this.assets.drawNpcPortrait(this.elPortrait, this.portraitNpcId, emotion);
    if (this.elEmotion) {
      this.elEmotion.textContent = EMOTION_LABELS[emotion] || 'TENANG';
      this.elEmotion.className = `emotion-badge emo-${emotion}`;
    }
    if (this.elPortraitWrap) {
      this.elPortraitWrap.classList.remove('pulse-shock', 'pulse-nervous');
      void this.elPortraitWrap.offsetWidth;
      if (emotion === 'shocked' || emotion === 'evil' || emotion === 'captive') {
        this.elPortraitWrap.classList.add('pulse-shock');
      } else if (emotion === 'nervous' || emotion === 'alert') {
        this.elPortraitWrap.classList.add('pulse-nervous');
      }
    }
    this._startPortraitAnim();
  }

  _startPortraitAnim() {
    if (this.portraitRaf) return;
    this.portraitLastTs = performance.now();
    const tick = (ts) => {
      if (this.elBox.classList.contains('hidden')) {
        this.portraitRaf = null;
        return;
      }
      const dt = Math.min(0.05, (ts - this.portraitLastTs) / 1000);
      this.portraitLastTs = ts;
      this.portraitT += dt;
      this._renderAnimatedPortrait();
      this.portraitRaf = requestAnimationFrame(tick);
    };
    this.portraitRaf = requestAnimationFrame(tick);
  }

  _stopPortraitAnim() {
    if (this.portraitRaf) {
      cancelAnimationFrame(this.portraitRaf);
      this.portraitRaf = null;
    }
  }

  _renderAnimatedPortrait() {
    const c = this.elPortrait;
    if (!c) return;
    const ctx = c.getContext('2d');
    const t = this.portraitT;
    const emo = this.emotion;
    const isSpeaking = Boolean(this.typeTimer);

    const breathe = Math.sin(t * 2.2) * 1.6;
    const speakBob = isSpeaking ? Math.abs(Math.sin(t * 16.0)) * 2.4 : 0;
    let dx = 0, dy = breathe * 0.55 - speakBob, scale = 1.0 + Math.sin(t * 2.2) * 0.008;

    if (emo === 'nervous') {
      dx = Math.sin(t * 18.0) * 1.0;
      dy += Math.sin(t * 3.8) * 1.2;
      scale = 1.02 + Math.sin(t * 3.2) * 0.012;
    } else if (emo === 'shocked' || emo === 'evil' || emo === 'captive') {
      dx = Math.sin(t * 30.0) * (this.portraitT < 0.7 ? 2.4 : 0.9);
      dy += Math.cos(t * 25.0) * 0.8;
      scale = 1.035 + Math.sin(t * 6.2) * 0.015;
    } else if (emo === 'whistle' || emo === 'police' || emo === 'alert') {
      scale = 1.02 + Math.abs(Math.sin(t * 7.5)) * 0.02;
    } else if (emo === 'thinking') {
      dy += Math.sin(t * 2.6) * 1.0;
      scale = 1.015 + Math.sin(t * 2.4) * 0.008;
    } else if (emo === 'happy') {
      dy -= Math.abs(Math.sin(t * 3.4)) * 1.1;
      scale = 1.015 + Math.sin(t * 3.0) * 0.01;
    }

    ctx.save();
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2 + dx, c.height / 2 + dy);
    ctx.scale(scale, scale);
    ctx.translate(-c.width / 2, -c.height / 2);
    this.assets.drawNpcPortrait(c, this.portraitNpcId, emo);
    ctx.restore();

    // Subtle live expression FX overlays at 60Hz
    if (emo === 'nervous') {
      for (let i = 0; i < 2; i++) {
        const dropY = 36 + ((t * 24 + i * 26) % 52);
        const dropX = i === 0 ? 118 : 128;
        ctx.fillStyle = `rgba(186, 230, 253, ${0.85 * (1 - ((dropY - 36) / 52) * 0.5)})`;
        ctx.beginPath(); ctx.ellipse(dropX, dropY, 2.2, 4.2, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (emo === 'evil' || emo === 'shocked' || emo === 'captive') {
      const pulse = 0.14 + 0.12 * Math.sin(t * 9.0);
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse + 0.45})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, c.width - 4, c.height - 4);
    } else if (emo === 'whistle' || emo === 'police') {
      const ring = (t * 65) % 60;
      ctx.strokeStyle = `rgba(147, 197, 253, ${(1 - ring / 60) * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.width / 2, c.height / 2, 28 + ring, 0, Math.PI * 2); ctx.stroke();
    } else if (emo === 'thinking') {
      const pulse = 0.28 + 0.18 * Math.sin(t * 4.5);
      ctx.strokeStyle = `rgba(45, 212, 191, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, c.width - 4, c.height - 4);
    } else if (emo === 'alert') {
      const pulse = 0.35 + 0.2 * Math.sin(t * 7.0);
      ctx.strokeStyle = `rgba(245, 158, 11, ${pulse})`;
      ctx.lineWidth = 3.5;
      ctx.strokeRect(2, 2, c.width - 4, c.height - 4);
    } else if (emo === 'happy') {
      const pulse = 0.28 + 0.16 * Math.sin(t * 3.8);
      ctx.strokeStyle = `rgba(52, 211, 153, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, c.width - 4, c.height - 4);
    }
  }

  setCase(caseData) {
    this.activeCase = caseData;
    if (this.btnCompanion) {
      this.btnCompanion.classList.toggle('hidden', !(caseData && caseData.companionEnabled));
    }
    this.close();
  }

  openNpc(npc) {
    this.activeNpc = npc;
    this.mode = 'npc';
    this.elBox.classList.remove('hidden');
    this.storage.markQuestioned(this.activeCase.id, npc.id);

    const meta = this.assets.npcsById[npc.id];
    const roleTag = npc.isSuspect ? ' (Suspek)' : (npc.cost ? ' (Informan)' : '');
    this.elSpeaker.textContent = `${meta ? meta.name : (npc.label || npc.id)}${roleTag}`;
    this._setPortrait(npc.id, 'calm');

    this.btnAsk.disabled = false;
    this.btnShow.disabled = !npc.isSuspect && !npc.showResponses;
    if (this.btnCompanion) this.btnCompanion.classList.toggle('hidden', !this.activeCase.companionEnabled);
    this.typeText(npc.intro || npc.greeting || '...');
    this._renderQuestionChips();

    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(npc.id);
    if (this.ui.onLockChange) this.ui.onLockChange(true);
  }

  openCompanion(compRuntime) {
    if (!this.activeCase || !this.activeCase.companionEnabled) return;
    const compId = (compRuntime && compRuntime.id) || this.storage.data.companionId || 'COMP-HARITH';
    const meta = this.assets.npcsById[compId];
    const compName = meta ? meta.name : 'Rakan Setugas';
    const trust = this.storage.data.companionTrust;
    const cs = this.storage.getCaseState(this.activeCase.id);
    const isCaptive = Boolean(compRuntime && compRuntime.captive);

    this.activeNpc = null;
    this.mode = 'companion';
    this.elBox.classList.remove('hidden');
    this.btnAsk.disabled = true;
    this.btnShow.disabled = true;
    if (this.btnCompanion) this.btnCompanion.classList.remove('hidden');
    this.elChips.innerHTML = '';

    const addChip = (label, emo, reply, animPose = null) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        this.assets.playSfx('click');
        this._setPortrait(compId, emo);
        if (animPose && this.ui.onCompanionPose) this.ui.onCompanionPose(animPose);
        this.typeText(reply);
      });
      this.elChips.appendChild(btn);
    };

    if (isCaptive) {
      this.elSpeaker.textContent = `${compName} (Tawanan Menara Jam!)`;
      this._setPortrait(compId, 'captive');
      this.typeText('Detektif Armand! Syukur anda sampai! Inspektor Besar Gerald mengikat saya di pelantar gear ini — patahkan semua dalihnya dengan tiga bukti pemutus sebelum jam 12:00 berdentang!');
      addChip('Kelemahan Tuan Bayang?', 'captive', 'Gunakan tiga bukti gabungan: Manifest + Jam 10:15, Cop Lilin Biru + Surat Ugutan, dan Cincin Meterai Emas untuk membuktikan Gerald ialah Tuan Bayang!');
      addChip('Bertahan! Saya selamatkan awak!', 'alert', 'Berhati-hati dengan orang suruhannya, Detektif! Sebaik sahaja dalihnya runtuh, kunci tuas gear itu segera!');
    } else if (cs.solved) {
      this.elSpeaker.textContent = `${compName} (Kes Selesai)`;
      this._setPortrait(compId, 'happy');
      this.typeText('Kerjasama yang cemerlang, Detektif Armand! Semua bukti berkait kemas dan pelaku sebenar sudah tumpas.');
      addChip('Ulasan Kes Ini', 'thinking', `"${(this.activeCase.companionHints && this.activeCase.companionHints.general) || 'Rangkaian Tuan Bayang semakin jelas terbongkar!'}"`, 'inspect');
      addChip('Sedia Ke Babak Seterusnya', 'happy', 'Saya sentiasa bersedia mengiringi anda ke lokasi seterusnya, Detektif!');
    } else {
      const initEmo = (compRuntime && compRuntime.dangerAlert) ? 'alert' : (trust < 35 ? 'nervous' : 'calm');
      this.elSpeaker.textContent = `${compName} (Rakan Setugas • Kepercayaan ${trust}%)`;
      this._setPortrait(compId, initEmo);
      const greet = initEmo === 'alert'
        ? 'Awas, Detektif Armand! Saya mengesan gerakan penyerang sindiket berhampiran kita — bersedia dengan [F] Silau Lentera atau [Shift] Elak!'
        : (trust < 35
          ? 'Detektif... kita perlu lebih berhati-hati sebelum menuduh. Mari kumpul bukti tulen dan pecahkan alibi suspek dahulu.'
          : 'Saya di belakang anda, Detektif Armand. Perhatikan setiap butiran bukti dan percanggahan masa suspek.');

      this.typeText(greet);
      const hints = this.activeCase.companionHints || {};
      addChip('Pandangan Kedua Kes', 'thinking', `"${hints.general || 'Semak semula bukti yang mengaitkan akses lokasi dan masa kejadian!'}"`, 'inspect');
      addChip('Tinjau Ancaman Lorong', 'alert', 'Penyerang sindiket bersembunyi di sudut gelap. Tekan [Q] Deria Detektif untuk mengesan kedudukan mereka dan bukti palsu!', 'alert');
      addChip(
        `Kepercayaan (${trust}%)`,
        trust >= 70 ? 'happy' : (trust >= 35 ? 'calm' : 'nervous'),
        trust >= 70
          ? `Kepercayaan saya penuh (${trust}%)! Anda masih boleh menggunakan Analisis Pantas pada mana-mana bukti dalam Beg Bukti untuk mengesan Red Herring.`
          : (trust >= 35
            ? `Kepercayaan kita sederhana (${trust}%). Elakkan menunjukkan bukti yang salah supaya analisis kita kekal tajam.`
            : `Kepercayaan merosot (${trust}%)! Pecahkan alibi suspek dengan bukti tulen (+25%) untuk memulihkan kerjasama kita.`)
      );
      addChip('Sedia Wisel Polis?', 'whistle', 'Wisel polis saya sentiasa di tangan! Sebaik sahaja anda mendedahkan pembunuh sebenar, tekan [P] untuk kita kepung dan berkas dia!', 'alert');
    }

    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(null);
    if (this.ui.onLockChange) this.ui.onLockChange(true);
  }

  askCompanion() {
    if (!this.activeCase || !this.activeCase.companionEnabled) return;
    const compState = this.ui.getCompanionState ? this.ui.getCompanionState() : null;
    const compId = (compState && compState.id) || this.storage.data.companionId || 'COMP-HARITH';
    const meta = this.assets.npcsById[compId];
    const compName = meta ? meta.name : 'Rakan Setugas';
    const trust = this.storage.data.companionTrust;

    if (compState && compState.captive) {
      this.elBox.classList.remove('hidden');
      this.elSpeaker.textContent = `${compName} (Tawanan Menara Jam!)`;
      this._setPortrait(compId, 'captive');
      this.typeText('Detektif Armand! Jangan risaukan ikatan saya dahulu — kumpulkan tiga bukti pemutus di menara ini dan tumpaskan dalih Inspektor Besar Gerald sebelum jam 12:00!');
      if (this.ui.onToast) this.ui.onToast(`${compName} sedang ditawan di Pelantar Gear!`);
      return;
    }

    if (trust < 35) {
      this.elBox.classList.remove('hidden');
      this.elSpeaker.textContent = `${compName} (Kepercayaan Rendah: ${trust}%)`;
      this._setPortrait(compId, 'nervous');
      this.typeText('Maaf, Detektif... terlalu banyak tuduhan salah menyebabkan kepercayaan saya tergugat. Pecahkan alibi suspek dengan bukti tulen dahulu untuk memulihkan keyakinan saya!');
      if (this.ui.onToast) this.ui.onToast(`Kepercayaan Rakan terlalu rendah (${trust}%)!`);
      return;
    }

    const hints = this.activeCase.companionHints || {};
    const hintText = (this.activeNpc && hints[this.activeNpc.id]) || hints.general || 'Periksa semula kaitan bukti antara babak terdahulu dan suspek yang mempunyai akses lokasi!';
    const isDanger = Boolean(compState && compState.dangerAlert && !this.activeNpc);
    this.elBox.classList.remove('hidden');
    this.elSpeaker.textContent = `${compName} (${isDanger ? 'Amaran & Pandangan' : 'Pandangan Kedua'})`;
    this._setPortrait(compId, isDanger ? 'alert' : 'thinking');
    if (this.ui.onCompanionPose) this.ui.onCompanionPose(isDanger ? 'alert' : 'inspect');
    this.typeText(isDanger ? `⚠ Awas ancaman berdekatan! "${hintText}"` : `"${hintText}"`);
    if (this.ui.onToast) this.ui.onToast(`Pandangan Kedua daripada ${compName}`);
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
    if (this.btnCompanion) {
      this.btnCompanion.classList.toggle('hidden', !(this.activeCase && this.activeCase.companionEnabled));
    }
    this.typeText(text);
    if (this.ui.onTalkingNpcChange) this.ui.onTalkingNpcChange(null);
    if (this.ui.onLockChange) this.ui.onLockChange(false);
  }

  close() {
    this._stopTyping();
    this._stopPortraitAnim();
    this.assets.stopSpeech();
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

    // Gender-matched voice playback!
    this.assets.speakDialogue(this.portraitNpcId, text, this.emotion);

    this.typeTimer = setInterval(() => {
      this.charIdx += 1;
      this.elText.textContent = this.fullText.slice(0, this.charIdx);
      if (this.charIdx % 3 === 0) {
        this.assets.playVoiceSyllable(this.portraitNpcId, this.emotion);
      }
      if (this.charIdx >= this.fullText.length) this._stopTyping();
    }, 22);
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

    const meta = this.assets.npcsById[this.activeNpc.id];
    const roleTag = this.activeNpc.isSuspect ? ' (Suspek)' : (this.activeNpc.cost ? ' (Informan)' : '');
    this.elSpeaker.textContent = `${meta ? meta.name : (this.activeNpc.label || this.activeNpc.id)}${roleTag}`;

    const map = this.activeNpc.showResponses || {};
    const resp = map[evId] || map.default || { status: 'neutral', reply: 'Menarik, tetapi saya tidak pasti kaitan bukti itu.' };

    if (resp.status === 'break') {
      this.assets.playSfx('alibi_break');
      this.storage.markAlibiBroken(this.activeCase.id);
      if (this.activeCase.companionEnabled) {
        this.storage.adjustTrust(25);
        if (this.ui.onHudRefresh) this.ui.onHudRefresh();
      }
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
      if (this.activeCase.companionEnabled) {
        this.storage.adjustTrust(-20);
      }
      this._setPortrait(this.activeNpc.id, 'shocked');
      this.typeText(`✗ BUKTI TIDAK RELEVAN (-1 ★): "${resp.reply}"`);
      if (this.ui.onHudRefresh) this.ui.onHudRefresh();
      if (this.ui.onToast) this.ui.onToast(this.activeCase.companionEnabled ? 'Kredibiliti -1★ • Kepercayaan Rakan -20%!' : 'Kredibiliti dipotong 1 Bintang!');
      if (left <= 0 && this.ui.onCaseFail) setTimeout(() => this.ui.onCaseFail(), 950);
    } else {
      this.assets.playSfx('click');
      this._setPortrait(this.activeNpc.id, 'nervous');
      this.typeText(resp.reply);
    }

    this._renderQuestionChips();
  }
}
