// js/main.js — Pengawal utama Jejak Hujan: 1870 v3.0 (Pertempuran, Elak/Silau, & Konfrontasi Pembunuh)

import { AssetManager } from './assets.js';
import { StorageManager } from './storage.js';
import { PlayerController } from './player.js';
import { IsometricEngine } from './engine.js';
import { DialogueSystem } from './dialogue.js';

class JejakHujanApp {
  constructor() {
    this.assets = new AssetManager();
    this.storage = new StorageManager();
    this.player = new PlayerController(this.assets);
    this.engine = null;
    this.dialogue = null;
    this.currentCaseId = this.storage.data.currentCase || 1;
    this.deferredInstallPrompt = null;
    this.evidenceUrls = {};
    this.accuseSuspectId = null;
    this.accuseEvidenceId = null;
    this.toastTimer = null;
    this.hurtFlashTimer = null;
    this.showdown = { active: false, round: 0, total: 2, required: 'dodge', timer: 0, maxTime: 2.0, rafId: null, lastTs: 0 };
  }

  async init() {
    this._bindPwaInstall();
    this._registerServiceWorker();

    const loadBar = document.getElementById('loading-fill');
    const loadText = document.getElementById('loading-text');
    try {
      await this.assets.loadAll((p) => {
        if (loadBar) loadBar.style.width = `${Math.round(p * 100)}%`;
        if (loadText) loadText.textContent = `Membuka arkib kes 1870... ${Math.round(p * 100)}%`;
      });
    } catch (err) {
      if (loadText) loadText.textContent = `Ralat memuatkan aset: ${err.message}`;
      return;
    }

    this.assets.setSfxEnabled(this.storage.data.sfxEnabled);
    for (const p of (this.assets.propsCatalog && this.assets.propsCatalog.props) || []) {
      if (p.sheet === 'evidence') {
        this.evidenceUrls[p.id] = this.assets.getEvidenceDataUrl(p.id);
      }
    }

    const canvas = document.getElementById('game-canvas');
    this.dialogue = new DialogueSystem(this.assets, this.storage, this.player, {
      onLockChange: (locked) => { if (this.engine) this.engine.locked = locked; },
      onTalkingNpcChange: (npcId) => { if (this.engine) this.engine.talkingNpcId = npcId; },
      onHudRefresh: () => this.refreshHud(),
      onToast: (msg) => this.showToast(msg),
      onOpenAccuse: (npc) => this.openAccuseModal(npc ? npc.id : null),
      onCaseFail: (reason) => this.openFailModal(reason),
      getCompanionState: () => (this.engine ? this.engine.companion : null),
      onCompanionPose: (pose) => { if (this.engine) this.engine.triggerCompanionState(pose, 1.1); }
    });

    this.engine = new IsometricEngine(canvas, this.assets, this.storage, this.player, {
      onEvidencePickup: (ev) => this.handleEvidencePickup(ev),
      onCoinPickup: (coin) => this.handleCoinPickup(coin),
      onNpcInteract: (npc) => this.dialogue.openNpc(npc),
      onCompanionInteract: (cp) => this.dialogue.openCompanion(cp),
      onExitGate: () => this.handleExitGate(),
      onSceneChange: (room) => this.handleSceneChange(room),
      onNearestChange: (item) => this.updateActionPrompt(item),
      onPlayerHurt: (hpLeft, attackerName) => this.handlePlayerHurt(hpLeft, attackerName),
      onEnemyStun: (count) => this.showToast(`⚡ ${count} penjenayah dipengsankan dengan Silau Lentera!`),
      onPoliceCapture: (killer) => this.handlePoliceCapture(killer),
      onKillerArrested: (caseData) => this.handleKillerArrested(caseData)
    });

    this._bindKeyboard();
    this._bindVirtualPad();
    this._bindUiButtons();

    this.loadCase(this.currentCaseId, false);
    this.engine.start();

    setInterval(() => this._updateCooldownButtons(), 120);

    document.getElementById('loading-overlay').classList.add('hidden');
    this.showTitleScreen();
  }

  _updateCooldownButtons() {
    const sBtn = document.getElementById('btn-sense');
    if (sBtn) {
      if (this.player.senseTimer > 0) {
        sBtn.disabled = false;
        sBtn.classList.add('active');
        sBtn.textContent = `DERIA ${this.player.senseTimer.toFixed(1)}s`;
      } else {
        sBtn.classList.remove('active');
        const cd = this.player.senseCooldown;
        sBtn.disabled = cd > 0;
        sBtn.textContent = cd > 0 ? `DERIA ${cd.toFixed(1)}s` : 'DERIA [Q]';
      }
    }
    const dBtn = document.getElementById('btn-dodge');
    const fBtn = document.getElementById('btn-flare');
    if (dBtn) {
      const cd = this.player.dodgeCooldown;
      dBtn.disabled = cd > 0;
      dBtn.textContent = cd > 0 ? `ELAK ${cd.toFixed(1)}s` : 'ELAK';
    }
    if (fBtn) {
      const cd = this.player.flareCooldown;
      fBtn.disabled = cd > 0;
      fBtn.textContent = cd > 0 ? `SILAU ${cd.toFixed(1)}s` : 'SILAU';
    }
  }

  _getAllCaseEvidenceCount(caseData) {
    let n = (caseData.evidence || []).length;
    for (const r of caseData.interiors || []) n += (r.evidence || []).length;
    return n;
  }

  _getAllCaseSuspects(caseData) {
    const out = [], seen = new Set();
    const add = (arr) => {
      for (const npc of arr || []) {
        if (npc.isSuspect && !seen.has(npc.id)) { seen.add(npc.id); out.push(npc); }
      }
    };
    add(caseData.npcs);
    for (const r of caseData.interiors || []) add(r.npcs);
    return out;
  }

  _bindPwaInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      const btn = document.getElementById('btn-install-pwa');
      if (btn) btn.classList.remove('hidden');
    });
    const btn = document.getElementById('btn-install-pwa');
    if (btn) {
      btn.addEventListener('click', async () => {
        if (!this.deferredInstallPrompt) return;
        this.deferredInstallPrompt.prompt();
        await this.deferredInstallPrompt.userChoice;
        this.deferredInstallPrompt = null;
        btn.classList.add('hidden');
      });
    }
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (this.showdown.active) {
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); this.resolveShowdownInput('dodge'); }
        else if (e.code === 'KeyF') { e.preventDefault(); this.resolveShowdownInput('flare'); }
        return;
      }

      this.player.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();

      if (e.code === 'KeyE' || e.code === 'Space') {
        if (this.dialogue.mode === 'npc') this.dialogue.finishTyping();
        else if (!this.engine.locked) { this.assets.unlockAudio(); this.engine.interactNearest(); }
      } else if (e.code === 'KeyQ') {
        if (!this.engine.locked) {
          this.assets.unlockAudio();
          if (this.player.triggerSense(this.engine)) this.showToast('🔍 Deria Detektif Aktif — menjejaki bukti, pintu & ancaman!');
        }
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        if (!this.engine.locked) { this.assets.unlockAudio(); this.player.triggerDodge(); }
      } else if (e.code === 'KeyF') {
        if (!this.engine.locked) { this.assets.unlockAudio(); this.player.triggerFlare(this.engine); }
      } else if (e.code === 'KeyP') {
        if (!this.engine.locked) { this.assets.unlockAudio(); this.handleCallPolice(); }
      } else if (e.code === 'Escape') {
        this.closeAllModals();
        this.dialogue.close();
      }
    });
    window.addEventListener('keyup', (e) => this.player.keys.delete(e.code));
  }

  _bindVirtualPad() {
    const pad = document.getElementById('virtual-dpad');
    if (pad) {
      for (const btn of pad.querySelectorAll('[data-dx]')) {
        const dx = Number(btn.dataset.dx), dy = Number(btn.dataset.dy);
        const start = (e) => { e.preventDefault(); this.assets.unlockAudio(); btn.classList.add('pressed'); this.player.setVirtualDir(dx, dy); };
        const end = () => { btn.classList.remove('pressed'); this.player.setVirtualDir(0, 0); };
        btn.addEventListener('pointerdown', start);
        btn.addEventListener('pointerup', end);
        btn.addEventListener('pointercancel', end);
        btn.addEventListener('pointerleave', end);
      }
    }
    const actionBtn = document.getElementById('btn-touch-action');
    if (actionBtn) {
      actionBtn.addEventListener('click', () => {
        this.assets.unlockAudio();
        if (!this.engine.interactNearest()) this.showToast('Hampiri bukti, pintu bercahaya, atau watak.');
      });
    }
    const sBtn = document.getElementById('btn-sense');
    if (sBtn) sBtn.addEventListener('click', () => {
      this.assets.unlockAudio();
      if (!this.engine.locked && this.player.triggerSense(this.engine)) {
        this.showToast('🔍 Deria Detektif Aktif — menjejaki bukti, pintu & ancaman!');
      }
    });
    const pBtn = document.getElementById('btn-call-police');
    if (pBtn) pBtn.addEventListener('click', () => { this.assets.unlockAudio(); if (!this.engine.locked) this.handleCallPolice(); });
    const dBtn = document.getElementById('btn-dodge');
    if (dBtn) dBtn.addEventListener('click', () => { this.assets.unlockAudio(); if (!this.engine.locked) this.player.triggerDodge(); });
    const fBtn = document.getElementById('btn-flare');
    if (fBtn) fBtn.addEventListener('click', () => { this.assets.unlockAudio(); if (!this.engine.locked) this.player.triggerFlare(this.engine); });
  }

  _bindUiButtons() {
    document.getElementById('btn-start-game').addEventListener('click', () => {
      this.assets.unlockAudio(); this.assets.playSfx('click');
      document.getElementById('title-screen').classList.add('hidden');
      this.openIntroBanner();
    });
    document.getElementById('btn-title-cases').addEventListener('click', () => {
      this.assets.unlockAudio(); this.assets.playSfx('click');
      document.getElementById('title-screen').classList.add('hidden');
      this.openCaseSelector();
    });
    document.getElementById('btn-open-cases').addEventListener('click', () => { this.assets.playSfx('click'); this.openCaseSelector(); });
    document.getElementById('btn-zoom-in').addEventListener('click', () => { this.assets.playSfx('click'); this.engine.adjustZoom(0.25); });
    document.getElementById('btn-zoom-out').addEventListener('click', () => { this.assets.playSfx('click'); this.engine.adjustZoom(-0.25); });
    document.getElementById('btn-exit-room').addEventListener('click', () => { this.assets.playSfx('click'); this.engine.exitInterior(); });
    document.getElementById('btn-toggle-audio').addEventListener('click', () => {
      this.assets.unlockAudio();
      this.storage.data.sfxEnabled = !this.storage.data.sfxEnabled;
      this.storage.save();
      this.assets.setSfxEnabled(this.storage.data.sfxEnabled);
      this.refreshHud();
    });
    document.getElementById('btn-toggle-bag').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('bag-panel').classList.toggle('collapsed');
    });
    document.getElementById('btn-intro-begin').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('intro-modal').classList.add('hidden');
      this.engine.locked = false;
    });
    document.getElementById('btn-close-cases').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('case-modal').classList.add('hidden'); this.engine.locked = false;
    });
    document.getElementById('btn-close-evidence').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('evidence-modal').classList.add('hidden'); this.engine.locked = false;
    });
    document.getElementById('btn-close-accuse').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('accuse-modal').classList.add('hidden'); this.engine.locked = this.dialogue.mode === 'npc';
    });
    document.getElementById('btn-confirm-accuse').addEventListener('click', () => this.submitAccusation());
    document.getElementById('btn-sd-dodge').addEventListener('click', () => this.resolveShowdownInput('dodge'));
    document.getElementById('btn-sd-flare').addEventListener('click', () => this.resolveShowdownInput('flare'));
    document.getElementById('btn-solved-continue').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('solved-modal').classList.add('hidden');
      if (this.assets.cases[this.currentCaseId].isFinalCase) this.openEpilogue();
      else { this.engine.locked = false; this.showToast('Terokai Pintu Gerbang Kabus atau pilih babak seterusnya.'); }
    });
    document.getElementById('btn-solved-next').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('solved-modal').classList.add('hidden');
      if (this.currentCaseId < 10) this.loadCase(this.currentCaseId + 1, true);
      else this.openEpilogue();
    });
    document.getElementById('btn-fail-retry').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('fail-modal').classList.add('hidden');
      this.storage.resetCase(this.currentCaseId);
      this.loadCase(this.currentCaseId, true);
    });
    document.getElementById('btn-epilogue-replay').addEventListener('click', () => {
      this.assets.playSfx('click'); document.getElementById('epilogue-modal').classList.add('hidden');
      this.loadCase(1, false); this.openCaseSelector();
    });
  }

  handlePlayerHurt(hpLeft, attackerName) {
    this.flashHurt();
    this.refreshHud();
    this.showToast(`⚠ Diserang oleh ${attackerName}! (-1 ♥ Nyawa) — Tekan F (Silau) atau Shift (Elak)!`);
    if (hpLeft <= 0) {
      this.openFailModal('Nyawa Detektif Armand habis akibat serangan hendap!');
    }
  }

  flashHurt() {
    const el = document.getElementById('hurt-flash');
    if (!el) return;
    el.classList.add('active');
    if (this.hurtFlashTimer) clearTimeout(this.hurtFlashTimer);
    this.hurtFlashTimer = setTimeout(() => el.classList.remove('active'), 360);
  }

  handleSceneChange(room) {
    this.dialogue.close();
    const exitBtn = document.getElementById('btn-exit-room');
    if (room) { exitBtn.classList.remove('hidden'); this.showToast(`Memasuki: ${room.name}`); }
    else { exitBtn.classList.add('hidden'); this.showToast('Kembali ke kawasan luar'); }
    this.refreshHud();
  }

  showTitleScreen() {
    document.getElementById('title-screen').classList.remove('hidden');
    document.getElementById('title-rank').textContent = `${this.storage.getRank()} • ${this.storage.data.xp} XP`;
    document.getElementById('title-progress').textContent = `${this.storage.data.completedCases.length} / 10 Babak Selesai`;
  }

  _renderCompanionPicker(containerId) {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    wrap.innerHTML = '';
    const options = [
      { id: 'COMP-HARITH', label: 'Inspektor Muda Harith' },
      { id: 'COMP-CLARA', label: 'Inspektor Muda Clara' }
    ];
    for (const opt of options) {
      const isActive = this.storage.data.companionId === opt.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'comp-btn' + (isActive ? ' active' : '');
      const cv = document.createElement('canvas');
      cv.width = 68;
      cv.height = 68;
      this.assets.drawNpcPortrait(cv, opt.id, isActive ? 'happy' : 'calm');
      const span = document.createElement('span');
      span.textContent = opt.label;
      btn.appendChild(cv);
      btn.appendChild(span);
      btn.addEventListener('click', () => {
        this.assets.playSfx('click');
        this.storage.setCompanion(opt.id);
        if (this.engine) this.engine.refreshCompanionSprite();
        this._renderCompanionPicker('intro-companion-btns');
        this._renderCompanionPicker('arkib-companion-btns');
        this.showToast(`Rakan Setugas dipilih: ${opt.label}`);
      });
      wrap.appendChild(btn);
    }
  }

  closeAllModals() {
    for (const id of ['intro-modal', 'case-modal', 'evidence-modal', 'accuse-modal']) {
      document.getElementById(id).classList.add('hidden');
    }
  }

  loadCase(caseId, showIntro = true) {
    const data = this.assets.cases[caseId];
    if (!data) return;
    this.stopShowdown();
    const lb = document.getElementById('logic-battle-modal');
    if (lb) lb.classList.add('hidden');
    this.currentCaseId = caseId;
    this.storage.setCurrentCase(caseId);
    this.engine.loadCase(data);
    this.dialogue.setCase(data);
    document.getElementById('btn-exit-room').classList.add('hidden');
    const cb = document.getElementById('chase-banner');
    if (cb) { cb.classList.add('hidden'); cb.classList.remove('police-enroute'); }
    const pb = document.getElementById('btn-call-police');
    if (pb) pb.classList.remove('police-ready');
    this.refreshHud();
    if (showIntro) this.openIntroBanner();
  }

  openIntroBanner() {
    const data = this.assets.cases[this.currentCaseId];
    if (!data) return;
    this.engine.locked = true;
    document.getElementById('intro-kicker').textContent = `${data.difficulty} • ${data.timeLabel}`;
    document.getElementById('intro-title').textContent = data.intro.title;
    document.getElementById('intro-summary').textContent = data.intro.summary;
    const compWrap = document.getElementById('intro-companion-wrap');
    if (compWrap) {
      compWrap.classList.toggle('hidden', !data.companionEnabled);
      if (data.companionEnabled) this._renderCompanionPicker('intro-companion-btns');
    }
    document.getElementById('intro-objective').textContent = `${data.intro.objective} Awas penyerang sindiket di lorong gelap — guna [Shift] Elak, [F] Silau & [Q] Deria!`;
    document.getElementById('intro-modal').classList.remove('hidden');
  }

  refreshHud() {
    const data = this.assets.cases[this.currentCaseId];
    const cs = this.storage.getCaseState(this.currentCaseId);
    const room = this.engine ? this.engine.activeInterior : null;

    document.getElementById('hud-case-title').textContent = room
      ? `${data.shortTitle.toUpperCase()} — ${room.name.toUpperCase()}`
      : (data ? data.title.toUpperCase() : 'JEJAK HUJAN: 1870');

    const hpEl = document.getElementById('hud-hp');
    if (hpEl) {
      hpEl.innerHTML = '';
      for (let i = 0; i < this.player.maxHp; i++) {
        const h = document.createElement('span');
        h.className = i < this.player.hp ? 'heart filled' : 'heart empty';
        h.textContent = '♥';
        hpEl.appendChild(h);
      }
    }

    const starsEl = document.getElementById('hud-stars');
    starsEl.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = i < cs.stars ? 'star filled' : 'star empty';
      s.textContent = '★';
      starsEl.appendChild(s);
    }

    const trustEl = document.getElementById('hud-trust');
    const trustVal = document.getElementById('hud-trust-val');
    if (trustEl && trustVal) {
      const t = this.storage.data.companionTrust;
      trustEl.classList.toggle('hidden', !(data && data.companionEnabled));
      trustEl.classList.toggle('warn', t >= 35 && t < 65);
      trustEl.classList.toggle('low', t < 35);
      trustVal.textContent = `${t}%`;
    }

    const statusEl = document.getElementById('hud-status');
    statusEl.textContent = cs.solved ? 'SELESAI' : 'AKTIF';
    statusEl.classList.toggle('solved', cs.solved);

    document.getElementById('hud-coins').textContent = String(this.storage.data.coins);
    document.getElementById('hud-xp').textContent = `${this.storage.data.xp} XP`;
    document.getElementById('hud-rank').textContent = this.storage.getRank();
    document.getElementById('btn-toggle-audio').textContent = this.storage.data.sfxEnabled ? '🔊' : '🔇';

    const bagList = document.getElementById('bag-list');
    const bagCount = document.getElementById('bag-count');
    const totalEv = this._getAllCaseEvidenceCount(data);
    bagList.innerHTML = '';
    bagCount.textContent = `${cs.evidence.length}/${totalEv}`;

    if (cs.evidence.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bag-empty';
      empty.textContent = 'Cari kilauan emas di jalanan & dalam bangunan.';
      bagList.appendChild(empty);
    } else {
      const analyzed = cs.analyzedEvidence || {};
      for (const evId of cs.evidence) {
        const def = this.assets.propsById[evId];
        if (!def) continue;
        const item = document.createElement('button');
        item.type = 'button'; item.className = 'bag-item';
        const img = document.createElement('img'); img.src = this.evidenceUrls[evId] || ''; img.alt = def.name;
        const name = document.createElement('span'); name.textContent = def.name;
        item.appendChild(img); item.appendChild(name);
        if (analyzed[evId] === 'red_herring') {
          const tag = document.createElement('span'); tag.className = 'bag-tag fake'; tag.textContent = 'PALSU';
          item.appendChild(tag);
        } else if (analyzed[evId] === 'genuine') {
          const tag = document.createElement('span'); tag.className = 'bag-tag genuine'; tag.textContent = 'TULEN';
          item.appendChild(tag);
        }
        item.addEventListener('click', () => { this.assets.playSfx('click'); this.openEvidenceDetail(evId); });
        bagList.appendChild(item);
      }
    }
  }

  updateActionPrompt(item) {
    const btn = document.getElementById('btn-touch-action');
    if (!btn) return;
    const labels = { evidence: 'KUTIP', coin: 'SYILING', door: 'MASUK', exit_room: 'KELUAR', exit: 'TERUS', npc: 'SOAL', companion: 'RAKAN' };
    if (!item) { btn.textContent = 'SIASAT'; btn.classList.remove('highlight'); }
    else { btn.textContent = labels[item.type] || 'SIASAT'; btn.classList.add('highlight'); }
  }

  handleEvidencePickup(ev) {
    const added = this.storage.addEvidence(this.currentCaseId, ev.id);
    if (!added) return;
    this.assets.playSfx('clue'); this.refreshHud();
    const def = this.assets.propsById[ev.id];
    this.showToast(`Bukti ditemui: ${def ? def.name : ev.id}`);
    this.dialogue.showNarration(`BUKTI: ${def ? def.name : ev.id}`, 'PLAYER', ev.pickupText, false, 'calm');
  }

  handleCoinPickup(coin) {
    if (this.storage.addCoin(this.currentCaseId, coin.id)) {
      this.assets.playSfx('coin'); this.refreshHud();
      this.showToast('+1 Syiling Emas Victoria!');
    }
  }

  handleExitGate() {
    if (this.assets.cases[this.currentCaseId].isFinalCase) this.openEpilogue();
    else this.loadCase(this.currentCaseId + 1, true);
  }

  openEvidenceDetail(evId) {
    const def = this.assets.propsById[evId];
    const data = this.assets.cases[this.currentCaseId];
    const cs = this.storage.getCaseState(this.currentCaseId);
    if (!def) return;
    this.engine.locked = true;
    document.getElementById('ev-detail-img').src = this.evidenceUrls[evId] || '';
    document.getElementById('ev-detail-title').textContent = def.name;
    document.getElementById('ev-detail-desc').textContent = def.description;

    const aBox = document.getElementById('ev-analysis-box');
    const aBtn = document.getElementById('btn-quick-analysis');
    const aRes = document.getElementById('ev-analysis-result');
    const renderAnalysisCard = (isFake, noteText) => {
      const compId = this.storage.data.companionId || 'COMP-HARITH';
      aRes.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'analysis-head';
      const cv = document.createElement('canvas');
      cv.width = 96;
      cv.height = 96;
      this.assets.drawNpcPortrait(cv, compId, isFake ? 'shocked' : 'thinking');
      const txt = document.createElement('div');
      txt.textContent = noteText;
      row.appendChild(cv);
      row.appendChild(txt);
      aRes.appendChild(row);
      aRes.className = `analysis-result ${isFake ? 'fake' : 'genuine'}`;
    };

    if (aBox && aBtn && aRes) {
      if (data && data.companionEnabled) {
        aBox.classList.remove('hidden');
        const analyzed = (cs.analyzedEvidence || {})[evId];
        if (analyzed) {
          aBtn.disabled = true;
          aBtn.textContent = '✓ TELAH DIANALISIS';
          renderAnalysisCard(Boolean(def.isRedHerring), def.analysisNote || (def.isRedHerring ? 'BUKTI PALSU (Red Herring)!' : 'BUKTI TULEN!'));
        } else if (cs.quickAnalysisUsed) {
          aBtn.disabled = true;
          aBtn.textContent = 'ANALISIS PANTAS TELAH DIGUNAKAN (1/1)';
          aRes.className = 'analysis-result hidden';
        } else if (this.storage.data.companionTrust < 35) {
          aBtn.disabled = true;
          aBtn.textContent = `KEPERCAYAAN RAKAN RENDAH (${this.storage.data.companionTrust}%)`;
          aRes.className = 'analysis-result hidden';
        } else {
          aBtn.disabled = false;
          aBtn.textContent = '🔬 ANALISIS PANTAS RAKAN (1×)';
          aRes.className = 'analysis-result hidden';
          aBtn.onclick = () => {
            this.assets.playSfx('clue');
            this.storage.markQuickAnalysisUsed(this.currentCaseId, evId, Boolean(def.isRedHerring));
            if (this.engine) this.engine.triggerCompanionState(def.isRedHerring ? 'alert' : 'inspect', 1.2);
            aBtn.disabled = true;
            aBtn.textContent = '✓ ANALISIS SELESAI';
            renderAnalysisCard(Boolean(def.isRedHerring), def.analysisNote || (def.isRedHerring ? 'BUKTI PALSU (Red Herring)!' : 'BUKTI TULEN!'));
            this.refreshHud();
            this.showToast(def.isRedHerring ? '⚠ Amaran Forensik: Bukti Palsu (Red Herring)!' : '✓ Disahkan: Bukti Tulen!');
          };
        }
      } else {
        aBox.classList.add('hidden');
      }
    }
    document.getElementById('evidence-modal').classList.remove('hidden');
  }

  openCaseSelector() {
    this.engine.locked = true;
    this._renderCompanionPicker('arkib-companion-btns');
    const grid = document.getElementById('case-grid');
    grid.innerHTML = '';
    for (let i = 1; i <= 10; i++) {
      const c = this.assets.cases[i];
      if (!c) continue;
      const cs = this.storage.getCaseState(i);
      const totalEv = this._getAllCaseEvidenceCount(c);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'case-card' + (i === this.currentCaseId ? ' active' : '') + (cs.solved ? ' solved' : '');
      card.innerHTML = `
        <div class="case-card-top"><span class="case-badge">BABAK ${i}</span><span class="case-diff">${c.difficulty}</span></div>
        <div class="case-card-title">${c.shortTitle}</div>
        <div class="case-card-sub">${c.subtitle}</div>
        <div class="case-card-meta"><span>${cs.solved ? '✓ SELESAI' : `${cs.evidence.length}/${totalEv} Bukti`}</span><span class="case-stars">${'★'.repeat(cs.stars)}${'☆'.repeat(3 - cs.stars)}</span></div>
      `;
      card.addEventListener('click', () => {
        this.assets.playSfx('click'); document.getElementById('case-modal').classList.add('hidden'); this.loadCase(i, true);
      });
      grid.appendChild(card);
    }
    document.getElementById('case-modal').classList.remove('hidden');
  }

  openAccuseModal(preselectNpcId = null) {
    const data = this.assets.cases[this.currentCaseId];
    const cs = this.storage.getCaseState(this.currentCaseId);
    this.engine.locked = true;
    const suspectWrap = document.getElementById('accuse-suspects');
    const evWrap = document.getElementById('accuse-evidence');
    suspectWrap.innerHTML = ''; evWrap.innerHTML = '';
    const suspects = this._getAllCaseSuspects(data);
    this.accuseSuspectId = suspects.some((s) => s.id === preselectNpcId) ? preselectNpcId : (suspects[0] ? suspects[0].id : null);
    this.accuseEvidenceId = cs.evidence[0] || null;

    for (const s of suspects) {
      const def = this.assets.npcsById[s.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pick-btn' + (s.id === this.accuseSuspectId ? ' selected' : '');
      btn.textContent = def ? def.name : s.label;
      btn.addEventListener('click', () => {
        this.assets.playSfx('click'); this.accuseSuspectId = s.id;
        for (const el of suspectWrap.children) el.classList.remove('selected');
        btn.classList.add('selected');
      });
      suspectWrap.appendChild(btn);
    }

    if (cs.evidence.length === 0) {
      const empty = document.createElement('div'); empty.className = 'bag-empty';
      empty.textContent = 'Anda mesti mengutip sekurang-kurangnya 1 bukti dahulu!'; evWrap.appendChild(empty);
    } else {
      for (const evId of cs.evidence) {
        const def = this.assets.propsById[evId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pick-btn ev-pick' + (evId === this.accuseEvidenceId ? ' selected' : '');
        const img = document.createElement('img'); img.src = this.evidenceUrls[evId] || ''; img.alt = def.name;
        const lbl = document.createElement('span'); lbl.textContent = def.name;
        btn.appendChild(img); btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          this.assets.playSfx('click'); this.accuseEvidenceId = evId;
          for (const el of evWrap.children) el.classList.remove('selected');
          btn.classList.add('selected');
        });
        evWrap.appendChild(btn);
      }
    }
    document.getElementById('btn-confirm-accuse').disabled = !this.accuseSuspectId || !this.accuseEvidenceId;
    document.getElementById('accuse-modal').classList.remove('hidden');
  }

  submitAccusation() {
    const data = this.assets.cases[this.currentCaseId];
    const sol = data.solution;
    const isCorrect = this.accuseSuspectId === sol.killerId && sol.decisiveEvidence.includes(this.accuseEvidenceId);
    document.getElementById('accuse-modal').classList.add('hidden');
    this.player.triggerState('accuse', 0.8);

    if (isCorrect) {
      if (data.companionEnabled) {
        this.storage.adjustTrust(30);
        this.refreshHud();
      }
      if (sol.finalLogicBattle && sol.finalLogicBattle.length > 0) {
        this.dialogue.close();
        this.startFinalLogicBattle(data);
        return;
      }
      this.dialogue.close();
      this.engine.locked = false;
      this.engine.exposeKiller(data);
      this.assets.playSfx('alibi_break');
      const cb = document.getElementById('chase-banner');
      if (cb) {
        cb.innerHTML = `⚠ ${sol.killerName.toUpperCase()} TERBONGKAR! <button id="btn-banner-police" type="button" class="banner-police-btn">📣 PANGGIL POLIS [P]</button>`;
        cb.classList.remove('hidden', 'police-enroute');
        const bp = document.getElementById('btn-banner-police');
        if (bp) bp.addEventListener('click', () => { this.assets.unlockAudio(); this.handleCallPolice(); });
      }
      const pb = document.getElementById('btn-call-police');
      if (pb) pb.classList.add('police-ready');
      this.dialogue.showNarration(
        `${sol.killerName.toUpperCase()} (PENJENAYAH!)`,
        `VILLAIN-${sol.killerId}`,
        `"Cis! Kau membongkar penyamaranku! Jangan harap aku menyerah dengan mudah!" — Tekan [P] atau butang PANGGIL POLIS untuk memberkasnya!`,
        false,
        'evil'
      );
      this.showToast(`⚠ ${sol.killerName} bertukar menjadi penjenayah! Tekan [P] untuk PANGGIL POLIS!`);
    } else {
      this.assets.playSfx('penalty');
      const left = this.storage.loseStar(this.currentCaseId);
      if (data.companionEnabled) {
        this.storage.adjustTrust(-25);
      }
      this.refreshHud();
      this.showToast(data.companionEnabled ? 'DAKWAAN SALAH! -1★ & Kepercayaan Rakan -25%!' : 'DAKWAAN SALAH! Kredibiliti -1 Bintang ★');
      if (left <= 0) this.openFailModal('Kredibiliti habis! Pembunuh melarikan diri ke dalam kabus 1870.');
      else {
        this.engine.locked = false;
        if (data.companionEnabled) {
          const compId = this.storage.data.companionId || 'COMP-HARITH';
          const cMeta = this.assets.npcsById[compId];
          this.dialogue.showNarration(
            `${cMeta ? cMeta.name.toUpperCase() : 'RAKAN SETUGAS'} (TERKEJUT!)`,
            compId,
            'Tunggu, Detektif Armand! Dakwaan atau bukti itu tidak sepadan dengan fakta sebenar kes — mari semak semula bukti tulen sebelum menuduh!',
            false,
            'shocked'
          );
        } else {
          this.dialogue.showNarration('DETEKTIF ARMAND', 'PLAYER', 'Bukti atau suspek itu tidak menepati fakta sebenar... Semak kembali bukti pemutus!', false, 'nervous');
        }
      }
    }
  }

  startFinalLogicBattle(caseData) {
    const steps = caseData.solution.finalLogicBattle || [];
    if (steps.length === 0) { this._finishCaseSolved(caseData); return; }
    let idx = 0;
    this.engine.locked = true;
    const modal = document.getElementById('logic-battle-modal');
    const rEl = document.getElementById('lb-round');
    const pEl = document.getElementById('lb-prompt');
    const oEl = document.getElementById('lb-options');
    const cEl = document.getElementById('lb-portrait');
    this.assets.drawNpcPortrait(cEl, caseData.solution.killerId, 'shocked');
    this.assets.playSfx('alibi_break');

    const renderStep = () => {
      const st = steps[idx];
      rEl.textContent = `PERTEMPURAN LOGIK TERAKHIR • ${idx + 1} / ${steps.length}`;
      pEl.textContent = st.prompt;
      oEl.innerHTML = '';
      for (const evId of st.options) {
        const def = this.assets.propsById[evId];
        if (!def) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'logic-opt-btn';
        const img = document.createElement('img'); img.src = this.evidenceUrls[evId] || ''; img.alt = def.name;
        const lbl = document.createElement('span'); lbl.textContent = def.name;
        btn.appendChild(img); btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          if (evId === st.correct) {
            this.assets.playSfx('clue');
            this.showToast(`✓ Hujah ${idx + 1}/${steps.length} tepat!`);
            idx += 1;
            if (idx >= steps.length) {
              modal.classList.add('hidden');
              this.engine.locked = false;
              this.engine.triggerClocktowerVictory(caseData);
              const compId = this.storage.data.companionId || 'COMP-HARITH';
              const cMeta = this.assets.npcsById[compId];
              this.dialogue.showNarration(
                `${cMeta ? cMeta.name.toUpperCase() : 'RAKAN SETUGAS'} (DISELAMATKAN!)`,
                compId,
                'Syukur, Detektif Armand! Ikatan saya sudah terlerai dan tuas gear berjaya mengunci laluan Tuan Bayang tepat jam 12:00 tengah malam!',
                false,
                'happy'
              );
              const cb = document.getElementById('chase-banner');
              if (cb) {
                cb.textContent = '⏱ 12:00 TENGAH MALAM! Tuas gear dikunci — "Tuan Bayang" terperangkap & hujan berhenti!';
                cb.classList.remove('hidden');
                cb.classList.add('police-enroute');
              }
              this.showToast('⏱ Gear dikunci! Rakan diselamatkan & hujan berhenti tepat 12:00 tengah malam!');
            } else {
              renderStep();
            }
          } else {
            this.assets.playSfx('penalty');
            const left = this.storage.loseStar(caseData.id);
            this.refreshHud();
            this.showToast('Hujah tersasar! Kredibiliti -1★!');
            if (left <= 0) {
              modal.classList.add('hidden');
              this.openFailModal('Tuan Bayang sempat melepaskan diri ketika jam berdentang tengah malam!');
            }
          }
        });
        oEl.appendChild(btn);
      }
    };
    renderStep();
    modal.classList.remove('hidden');
  }

  handleCallPolice() {
    const status = this.engine.callPoliceBackup();
    const cb = document.getElementById('chase-banner');
    const pb = document.getElementById('btn-call-police');
    if (status === 'no_target') {
      this.showToast('Belum ada suspek didakwa! Siasat bukti & tekan [TUDUH PEMBUNUH] dahulu.');
      this.dialogue.showNarration(
        'KONSTABEL MILLER',
        'NPC-03',
        'Saya sentiasa bersedia, Detektif Armand. Kumpulkan bukti dan dakwa suspek yang sebenar dahulu sebelum meniup wisel polis!',
        false,
        'calm'
      );
      return;
    }
    if (status === 'already_called') {
      this.showToast('Polis sudah dalam perjalanan menangkap penjenayah!');
      return;
    }
    // Dispatched!
    this.player.triggerState('accuse', 0.85);
    this.engine.triggerCompanionState('alert', 1.25);
    if (pb) pb.classList.remove('police-ready');
    if (cb) {
      cb.textContent = '📣 Wisel ditiup! Konstabel Miller & Inspektor Garret sedang mengejar penjenayah...';
      cb.classList.remove('hidden');
      cb.classList.add('police-enroute');
    }
    this.dialogue.showNarration(
      'DETEKTIF ARMAND',
      'PLAYER',
      'WISEL POLIS DITIUP! "Konstabel Miller! Tangkap penjenayah itu sekarang!"',
      false,
      'whistle'
    );
    this.showToast('📣 Polis sedang bergegas ke lokasi untuk memberkas penjenayah!');
  }

  handlePoliceCapture(killer) {
    const cb = document.getElementById('chase-banner');
    if (cb) {
      cb.textContent = `✓ ${killer.name.toUpperCase()} BERJAYA DIBERKAS OLEH POLIS!`;
      cb.classList.remove('hidden');
      cb.classList.add('police-enroute');
    }
    this.dialogue.showNarration(
      'KONSTABEL MILLER (POLIS)',
      'NPC-03',
      `"BERHENTI ATAS NAMA UNDANG-UNDANG 1870! ${killer.name}, tangan anda digari — kes ini ditutup!"`,
      false,
      'police'
    );
    this.showToast(`✓ ${killer.name} telah diberkas oleh polis!`);
  }

  handleKillerArrested(caseData) {
    const cb = document.getElementById('chase-banner');
    if (cb) { cb.classList.add('hidden'); cb.classList.remove('police-enroute'); }
    const pb = document.getElementById('btn-call-police');
    if (pb) pb.classList.remove('police-ready');
    this.dialogue.close();
    this._finishCaseSolved(caseData);
  }

  // Dramatic Killer Counter-Attack Showdown!
  startKillerShowdown(caseData) {
    const sd = caseData.showdown || { weapon: 'Pisau Lipat', rounds: 2, windowSec: 2.2 };
    this.showdown = { active: true, round: 1, total: sd.rounds, required: 'dodge', timer: sd.windowSec, maxTime: sd.windowSec, rafId: null, lastTs: performance.now() };
    this.engine.locked = true;

    const modal = document.getElementById('showdown-modal');
    this.assets.drawNpcPortrait(document.getElementById('sd-portrait'), caseData.solution.killerId, 'shocked');
    document.getElementById('sd-title').textContent = `AWAS! ${caseData.solution.killerName.toUpperCase()} MELAWAN!`;
    this._renderShowdownRound(caseData, sd);
    modal.classList.remove('hidden');
    this.assets.playSfx('alibi_break');

    const loop = (ts) => {
      if (!this.showdown.active) return;
      const dt = Math.min(0.1, (ts - this.showdown.lastTs) / 1000);
      this.showdown.lastTs = ts;
      this.showdown.timer -= dt;
      const bar = document.getElementById('sd-timer-fill');
      if (bar) bar.style.width = `${Math.max(0, (this.showdown.timer / this.showdown.maxTime) * 100)}%`;
      if (this.showdown.timer <= 0) {
        this.resolveShowdownInput('timeout');
        return;
      }
      this.showdown.rafId = requestAnimationFrame(loop);
    };
    this.showdown.rafId = requestAnimationFrame(loop);
  }

  _renderShowdownRound(caseData, sd) {
    this.showdown.required = this.showdown.round % 2 === 1 ? 'dodge' : 'flare';
    this.showdown.timer = sd.windowSec;
    this.showdown.maxTime = sd.windowSec;
    const isDodge = this.showdown.required === 'dodge';
    document.getElementById('sd-round').textContent = `PUSINGAN ${this.showdown.round} / ${this.showdown.total}`;
    document.getElementById('sd-prompt').textContent = isDodge
      ? `Dia menerkam dengan ${sd.weapon}! Tekan [ELAK / SHIFT]!`
      : `Dia mengacukan ${sd.weapon}! Tekan [SILAU LENTERA / F]!`;
    document.getElementById('btn-sd-dodge').classList.toggle('req-pulse', isDodge);
    document.getElementById('btn-sd-flare').classList.toggle('req-pulse', !isDodge);
  }

  resolveShowdownInput(action) {
    if (!this.showdown.active) return;
    const caseData = this.assets.cases[this.currentCaseId];
    const sd = caseData.showdown || { weapon: 'Pisau Lipat', rounds: 2, windowSec: 2.2 };

    if (action === this.showdown.required) {
      this.assets.playSfx('alibi_break');
      this.showToast(action === 'dodge' ? '⚡ Elakan tepat!' : '⚡ Silau lentera membutakan pelaku!');
      if (this.showdown.round >= this.showdown.total) {
        this.stopShowdown();
        this._finishCaseSolved(caseData);
      } else {
        this.showdown.round += 1;
        this._renderShowdownRound(caseData, sd);
        this.showdown.lastTs = performance.now();
      }
    } else {
      this.flashHurt();
      this.player.invulnTimer = 0;
      this.player.takeDamage(1);
      this.refreshHud();
      if (this.player.hp <= 0) {
        this.stopShowdown();
        this.openFailModal(`${caseData.solution.killerName} berjaya mencederakan Detektif Armand!`);
      } else {
        this.showToast('Terkena serangan! (-1 ♥) — Cuba bertindak pantas!');
        this._renderShowdownRound(caseData, sd);
        this.showdown.lastTs = performance.now();
        this.showdown.rafId = requestAnimationFrame((ts) => {
          if (!this.showdown.active) return;
          this.showdown.lastTs = ts;
          this.resolveTick(ts);
        });
      }
    }
  }

  resolveTick(ts) {
    if (!this.showdown.active) return;
    const dt = Math.min(0.1, (ts - this.showdown.lastTs) / 1000);
    this.showdown.lastTs = ts;
    this.showdown.timer -= dt;
    const bar = document.getElementById('sd-timer-fill');
    if (bar) bar.style.width = `${Math.max(0, (this.showdown.timer / this.showdown.maxTime) * 100)}%`;
    if (this.showdown.timer <= 0) { this.resolveShowdownInput('timeout'); return; }
    this.showdown.rafId = requestAnimationFrame((t) => this.resolveTick(t));
  }

  stopShowdown() {
    this.showdown.active = false;
    if (this.showdown.rafId) { cancelAnimationFrame(this.showdown.rafId); this.showdown.rafId = null; }
    const m = document.getElementById('showdown-modal');
    if (m) m.classList.add('hidden');
  }

  _finishCaseSolved(data) {
    this.assets.playSfx('solved');
    const res = this.storage.completeCase(this.currentCaseId);
    this.storage.data.xp += 30; // Bonus menewaskan konfrontasi
    this.storage.save();
    this.refreshHud();

    const sol = data.solution;
    document.getElementById('solved-title').textContent = `${data.shortTitle.toUpperCase()} DISELESAIKAN!`;
    document.getElementById('solved-killer').textContent = `Pelaku Berjaya Ditangkap: ${sol.killerName}`;
    document.getElementById('solved-confession').textContent = `"${sol.confession}"`;
    document.getElementById('solved-note').textContent = sol.epilogueNote;
    document.getElementById('solved-xp').textContent = `+${res.gainedXp + 30} XP (Termasuk +30 XP Konfrontasi!) • Pangkat: ${this.storage.getRank()}`;
    document.getElementById('btn-solved-next').textContent = data.isFinalCase ? 'LIHAT EPILOG TENGAH MALAM' : `BABAK ${this.currentCaseId + 1} →`;
    document.getElementById('solved-modal').classList.remove('hidden');
    this.engine.locked = true;
  }

  openFailModal(reason = 'Suspek sempat menghilangkan diri ke dalam kabus malam 1870. Ulang babak ini dan semak bukti dengan teliti.') {
    this.stopShowdown();
    this.engine.locked = true;
    const p = document.getElementById('fail-reason');
    if (p) p.textContent = reason;
    document.getElementById('fail-modal').classList.remove('hidden');
  }

  openEpilogue() {
    this.engine.locked = true;
    this.assets.playSfx('solved');
    document.getElementById('epilogue-xp').textContent = `${this.storage.data.xp} XP`;
    document.getElementById('epilogue-rank').textContent = this.storage.getRank();
    document.getElementById('epilogue-cases').textContent = `${this.storage.data.completedCases.length} / 10 Babak`;
    document.getElementById('epilogue-modal').classList.remove('hidden');
  }

  showToast(message) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = message;
    el.classList.add('visible');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('visible'), 3000);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new JejakHujanApp();
  app.init();
});
