// js/main.js — Pengawal utama Jejak Hujan: 1870 v2.0 (Poster Home, Ruang Dalaman, Zum Kamera & Potret Ekspresi)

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
  }

  async init() {
    this._bindPwaInstall();
    this._registerServiceWorker();

    const loadBar = document.getElementById('loading-fill');
    const loadText = document.getElementById('loading-text');
    try {
      await this.assets.loadAll((p) => {
        if (loadBar) loadBar.style.width = `${Math.round(p * 100)}%`;
        if (loadText) loadText.textContent = `Memuatkan dunia 1870... ${Math.round(p * 100)}%`;
      });
    } catch (err) {
      if (loadText) loadText.textContent = `Ralat memuatkan aset: ${err.message}`;
      return;
    }

    this.assets.setSfxEnabled(this.storage.data.sfxEnabled);

    for (let n = 61; n <= 80; n++) {
      const id = `P-${n}`;
      this.evidenceUrls[id] = this.assets.getEvidenceDataUrl(id);
    }

    const canvas = document.getElementById('game-canvas');
    this.dialogue = new DialogueSystem(this.assets, this.storage, this.player, {
      onLockChange: (locked) => {
        if (this.engine) this.engine.locked = locked;
      },
      onTalkingNpcChange: (npcId) => {
        if (this.engine) this.engine.talkingNpcId = npcId;
      },
      onHudRefresh: () => this.refreshHud(),
      onToast: (msg) => this.showToast(msg),
      onOpenAccuse: (npc) => this.openAccuseModal(npc ? npc.id : null),
      onCaseFail: () => this.openFailModal()
    });

    this.engine = new IsometricEngine(canvas, this.assets, this.storage, this.player, {
      onEvidencePickup: (ev) => this.handleEvidencePickup(ev),
      onCoinPickup: (coin) => this.handleCoinPickup(coin),
      onNpcInteract: (npc) => this.dialogue.openNpc(npc),
      onExitGate: () => this.handleExitGate(),
      onSceneChange: (room) => this.handleSceneChange(room),
      onNearestChange: (item) => this.updateActionPrompt(item)
    });

    this._bindKeyboard();
    this._bindVirtualPad();
    this._bindUiButtons();

    this.loadCase(this.currentCaseId, false);
    this.engine.start();

    document.getElementById('loading-overlay').classList.add('hidden');
    this.showTitleScreen();
  }

  _getAllCaseEvidenceCount(caseData) {
    let n = (caseData.evidence || []).length;
    for (const r of caseData.interiors || []) n += (r.evidence || []).length;
    return n;
  }

  _getAllCaseSuspects(caseData) {
    const out = [];
    const seen = new Set();
    const addFrom = (arr) => {
      for (const npc of arr || []) {
        if (npc.isSuspect && !seen.has(npc.id)) {
          seen.add(npc.id);
          out.push(npc);
        }
      }
    };
    addFrom(caseData.npcs);
    for (const r of caseData.interiors || []) addFrom(r.npcs);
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
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      this.player.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyE' || e.code === 'Space') {
        if (this.dialogue.mode === 'npc') {
          this.dialogue.finishTyping();
        } else if (!this.engine.locked) {
          this.assets.unlockAudio();
          this.engine.interactNearest();
        }
      } else if (e.code === 'Escape') {
        this.closeAllModals();
        this.dialogue.close();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.player.keys.delete(e.code);
    });
  }

  _bindVirtualPad() {
    const pad = document.getElementById('virtual-dpad');
    if (!pad) return;
    const dirs = pad.querySelectorAll('[data-dx]');
    for (const btn of dirs) {
      const dx = Number(btn.dataset.dx);
      const dy = Number(btn.dataset.dy);
      const start = (e) => {
        e.preventDefault();
        this.assets.unlockAudio();
        btn.classList.add('pressed');
        this.player.setVirtualDir(dx, dy);
      };
      const end = () => {
        btn.classList.remove('pressed');
        this.player.setVirtualDir(0, 0);
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      btn.addEventListener('pointerleave', end);
    }

    const actionBtn = document.getElementById('btn-touch-action');
    if (actionBtn) {
      actionBtn.addEventListener('click', () => {
        this.assets.unlockAudio();
        if (!this.engine.interactNearest()) {
          this.showToast('Hampiri bukti, pintu bercahaya, atau watak.');
        }
      });
    }
  }

  _bindUiButtons() {
    document.getElementById('btn-start-game').addEventListener('click', () => {
      this.assets.unlockAudio();
      this.assets.playSfx('click');
      document.getElementById('title-screen').classList.add('hidden');
      this.openIntroBanner();
    });

    document.getElementById('btn-title-cases').addEventListener('click', () => {
      this.assets.unlockAudio();
      this.assets.playSfx('click');
      document.getElementById('title-screen').classList.add('hidden');
      this.openCaseSelector();
    });

    document.getElementById('btn-open-cases').addEventListener('click', () => {
      this.assets.playSfx('click');
      this.openCaseSelector();
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      this.assets.playSfx('click');
      this.engine.adjustZoom(0.25);
    });

    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      this.assets.playSfx('click');
      this.engine.adjustZoom(-0.25);
    });

    document.getElementById('btn-exit-room').addEventListener('click', () => {
      this.assets.playSfx('click');
      this.engine.exitInterior();
    });

    document.getElementById('btn-toggle-audio').addEventListener('click', () => {
      this.assets.unlockAudio();
      const next = !this.storage.data.sfxEnabled;
      this.storage.data.sfxEnabled = next;
      this.storage.save();
      this.assets.setSfxEnabled(next);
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
      this.assets.playSfx('click');
      document.getElementById('case-modal').classList.add('hidden');
      this.engine.locked = false;
    });

    document.getElementById('btn-close-evidence').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('evidence-modal').classList.add('hidden');
      this.engine.locked = false;
    });

    document.getElementById('btn-close-accuse').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('accuse-modal').classList.add('hidden');
      this.engine.locked = this.dialogue.mode === 'npc';
    });

    document.getElementById('btn-confirm-accuse').addEventListener('click', () => {
      this.submitAccusation();
    });

    document.getElementById('btn-solved-continue').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('solved-modal').classList.add('hidden');
      const caseData = this.assets.cases[this.currentCaseId];
      if (caseData.isFinalCase) this.openEpilogue();
      else {
        this.engine.locked = false;
        this.showToast('Terokai Pintu Gerbang Kabus atau pilih babak seterusnya.');
      }
    });

    document.getElementById('btn-solved-next').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('solved-modal').classList.add('hidden');
      if (this.currentCaseId < 5) this.loadCase(this.currentCaseId + 1, true);
      else this.openEpilogue();
    });

    document.getElementById('btn-fail-retry').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('fail-modal').classList.add('hidden');
      this.storage.resetCase(this.currentCaseId);
      this.loadCase(this.currentCaseId, true);
    });

    document.getElementById('btn-epilogue-replay').addEventListener('click', () => {
      this.assets.playSfx('click');
      document.getElementById('epilogue-modal').classList.add('hidden');
      this.loadCase(1, false);
      this.openCaseSelector();
    });
  }

  handleSceneChange(room) {
    this.dialogue.close();
    const exitBtn = document.getElementById('btn-exit-room');
    if (room) {
      exitBtn.classList.remove('hidden');
      this.showToast(`Memasuki: ${room.name}`);
    } else {
      exitBtn.classList.add('hidden');
      this.showToast('Kembali ke kawasan luar');
    }
    this.refreshHud();
  }

  showTitleScreen() {
    document.getElementById('title-screen').classList.remove('hidden');
    document.getElementById('title-rank').textContent = `${this.storage.getRank()} • ${this.storage.data.xp} XP`;
    document.getElementById('title-progress').textContent = `${this.storage.data.completedCases.length} / 5 Babak Selesai`;
  }

  closeAllModals() {
    for (const id of ['intro-modal', 'case-modal', 'evidence-modal', 'accuse-modal']) {
      document.getElementById(id).classList.add('hidden');
    }
  }

  loadCase(caseId, showIntro = true) {
    const data = this.assets.cases[caseId];
    if (!data) return;
    this.currentCaseId = caseId;
    this.storage.setCurrentCase(caseId);
    this.engine.loadCase(data);
    this.dialogue.setCase(data);
    document.getElementById('btn-exit-room').classList.add('hidden');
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
    document.getElementById('intro-objective').textContent = data.intro.objective;
    document.getElementById('intro-modal').classList.remove('hidden');
  }

  refreshHud() {
    const data = this.assets.cases[this.currentCaseId];
    const cs = this.storage.getCaseState(this.currentCaseId);
    const room = this.engine ? this.engine.activeInterior : null;

    document.getElementById('hud-case-title').textContent = room
      ? `${data.shortTitle.toUpperCase()} — ${room.name.toUpperCase()}`
      : (data ? data.title.toUpperCase() : 'JEJAK HUJAN: 1870');

    const starsEl = document.getElementById('hud-stars');
    starsEl.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = i < cs.stars ? 'star filled' : 'star empty';
      s.textContent = '★';
      starsEl.appendChild(s);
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
      for (const evId of cs.evidence) {
        const def = this.assets.propsById[evId];
        if (!def) continue;
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'bag-item';
        const img = document.createElement('img');
        img.src = this.evidenceUrls[evId] || '';
        img.alt = def.name;
        const name = document.createElement('span');
        name.textContent = def.name;
        item.appendChild(img);
        item.appendChild(name);
        item.addEventListener('click', () => {
          this.assets.playSfx('click');
          this.openEvidenceDetail(evId);
        });
        bagList.appendChild(item);
      }
    }
  }

  updateActionPrompt(item) {
    const btn = document.getElementById('btn-touch-action');
    if (!btn) return;
    if (!item) {
      btn.textContent = 'SIASAT';
      btn.classList.remove('highlight');
    } else if (item.type === 'evidence') {
      btn.textContent = 'KUTIP';
      btn.classList.add('highlight');
    } else if (item.type === 'coin') {
      btn.textContent = 'SYILING';
      btn.classList.add('highlight');
    } else if (item.type === 'door') {
      btn.textContent = 'MASUK';
      btn.classList.add('highlight');
    } else if (item.type === 'exit_room') {
      btn.textContent = 'KELUAR';
      btn.classList.add('highlight');
    } else if (item.type === 'exit') {
      btn.textContent = 'TERUS';
      btn.classList.add('highlight');
    } else {
      btn.textContent = 'SOAL';
      btn.classList.add('highlight');
    }
  }

  handleEvidencePickup(ev) {
    const added = this.storage.addEvidence(this.currentCaseId, ev.id);
    if (!added) return;
    this.assets.playSfx('clue');
    this.refreshHud();
    const def = this.assets.propsById[ev.id];
    this.showToast(`Bukti ditemui: ${def ? def.name : ev.id}`);
    this.dialogue.showNarration(`BUKTI: ${def ? def.name : ev.id}`, 'PLAYER', ev.pickupText, false, 'calm');
  }

  handleCoinPickup(coin) {
    if (this.storage.addCoin(this.currentCaseId, coin.id)) {
      this.assets.playSfx('coin');
      this.refreshHud();
      this.showToast('+1 Syiling Emas Victoria!');
    }
  }

  handleExitGate() {
    const caseData = this.assets.cases[this.currentCaseId];
    if (caseData.isFinalCase) this.openEpilogue();
    else this.loadCase(this.currentCaseId + 1, true);
  }

  openEvidenceDetail(evId) {
    const def = this.assets.propsById[evId];
    if (!def) return;
    this.engine.locked = true;
    document.getElementById('ev-detail-img').src = this.evidenceUrls[evId] || '';
    document.getElementById('ev-detail-title').textContent = def.name;
    document.getElementById('ev-detail-desc').textContent = def.description;
    document.getElementById('evidence-modal').classList.remove('hidden');
  }

  openCaseSelector() {
    this.engine.locked = true;
    const grid = document.getElementById('case-grid');
    grid.innerHTML = '';

    for (let i = 1; i <= 5; i++) {
      const c = this.assets.cases[i];
      const cs = this.storage.getCaseState(i);
      const totalEv = this._getAllCaseEvidenceCount(c);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'case-card' + (i === this.currentCaseId ? ' active' : '') + (cs.solved ? ' solved' : '');
      card.innerHTML = `
        <div class="case-card-top">
          <span class="case-badge">BABAK ${i}</span>
          <span class="case-diff">${c.difficulty}</span>
        </div>
        <div class="case-card-title">${c.shortTitle}</div>
        <div class="case-card-sub">${c.subtitle}</div>
        <div class="case-card-meta">
          <span>${cs.solved ? '✓ SELESAI' : `${cs.evidence.length}/${totalEv} Bukti`}</span>
          <span class="case-stars">${'★'.repeat(cs.stars)}${'☆'.repeat(3 - cs.stars)}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.assets.playSfx('click');
        document.getElementById('case-modal').classList.add('hidden');
        this.loadCase(i, true);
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
    suspectWrap.innerHTML = '';
    evWrap.innerHTML = '';

    const suspects = this._getAllCaseSuspects(data);
    this.accuseSuspectId = suspects.some((s) => s.id === preselectNpcId)
      ? preselectNpcId
      : (suspects[0] ? suspects[0].id : null);
    this.accuseEvidenceId = cs.evidence[0] || null;

    for (const s of suspects) {
      const def = this.assets.npcsById[s.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pick-btn' + (s.id === this.accuseSuspectId ? ' selected' : '');
      btn.textContent = def ? def.name : s.label;
      btn.addEventListener('click', () => {
        this.assets.playSfx('click');
        this.accuseSuspectId = s.id;
        for (const el of suspectWrap.children) el.classList.remove('selected');
        btn.classList.add('selected');
      });
      suspectWrap.appendChild(btn);
    }

    if (cs.evidence.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bag-empty';
      empty.textContent = 'Anda mesti mengutip sekurang-kurangnya 1 bukti dahulu!';
      evWrap.appendChild(empty);
    } else {
      for (const evId of cs.evidence) {
        const def = this.assets.propsById[evId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pick-btn ev-pick' + (evId === this.accuseEvidenceId ? ' selected' : '');
        const img = document.createElement('img');
        img.src = this.evidenceUrls[evId] || '';
        img.alt = def.name;
        const lbl = document.createElement('span');
        lbl.textContent = def.name;
        btn.appendChild(img);
        btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          this.assets.playSfx('click');
          this.accuseEvidenceId = evId;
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
      this.assets.playSfx('solved');
      this.dialogue.close();
      const res = this.storage.completeCase(this.currentCaseId);
      this.refreshHud();

      document.getElementById('solved-title').textContent = `${data.shortTitle.toUpperCase()} DISELESAIKAN!`;
      document.getElementById('solved-killer').textContent = `Pelaku Sebenar: ${sol.killerName}`;
      document.getElementById('solved-confession').textContent = `"${sol.confession}"`;
      document.getElementById('solved-note').textContent = sol.epilogueNote;
      document.getElementById('solved-xp').textContent = `+${res.gainedXp} XP ${res.flawless ? '(Bonus Tanpa Bintang Hilang!)' : ''} • Pangkat: ${res.rank}`;
      document.getElementById('btn-solved-next').textContent = data.isFinalCase ? 'LIHAT EPILOG MATAHARI TERBIT' : `BABAK ${this.currentCaseId + 1} →`;
      document.getElementById('solved-modal').classList.remove('hidden');
      this.engine.locked = true;
    } else {
      this.assets.playSfx('penalty');
      const left = this.storage.loseStar(this.currentCaseId);
      this.refreshHud();
      this.showToast('DAKWAAN SALAH! Kredibiliti -1 Bintang ★');
      if (left <= 0) this.openFailModal();
      else {
        this.engine.locked = false;
        this.dialogue.showNarration(
          'DETEKTIF ARMAND',
          'PLAYER',
          'Bukti atau suspek itu tidak menepati fakta sebenar... Semak kembali bilik bangunan dan bukti pemutus!',
          false,
          'nervous'
        );
      }
    }
  }

  openFailModal() {
    this.engine.locked = true;
    document.getElementById('fail-modal').classList.remove('hidden');
  }

  openEpilogue() {
    this.engine.locked = true;
    this.assets.playSfx('solved');
    document.getElementById('epilogue-xp').textContent = `${this.storage.data.xp} XP`;
    document.getElementById('epilogue-rank').textContent = this.storage.getRank();
    document.getElementById('epilogue-cases').textContent = `${this.storage.data.completedCases.length} / 5 Babak`;
    document.getElementById('epilogue-modal').classList.remove('hidden');
  }

  showToast(message) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = message;
    el.classList.add('visible');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('visible'), 2800);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new JejakHujanApp();
  app.init();
});
