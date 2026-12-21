// js/assets.js — Pemuat aset JSON, PNG & WAV dengan procedural fallback & Web Audio API

export class AssetManager {
  constructor() {
    this.images = {};
    this.tilesCatalog = null;
    this.tilesById = {};
    this.spritesCatalog = null;
    this.npcsById = {};
    this.propsCatalog = null;
    this.propsById = {};
    this.cases = {};
    this.audioBuffers = {};
    this.audioCtx = null;
    this.rainSource = null;
    this.rainGain = null;
    this.sfxEnabled = true;
    this.audioUnlocked = false;
  }

  async loadAll(onProgress = () => {}) {
    const jsonTasks = [
      ['tiles', './data/tiles.json'],
      ['sprites', './data/sprites.json'],
      ['props', './data/props.json'],
      ['case1', './data/case1.json'],
      ['case2', './data/case2.json'],
      ['case3', './data/case3.json'],
      ['case4', './data/case4.json'],
      ['case5', './data/case5.json']
    ];

    const imgTasks = [
      ['armand', './assets/sprites/armand.png'],
      ['npcs', './assets/sprites/npcs.png'],
      ['tileset', './assets/props/tileset.png'],
      ['buildings', './assets/props/buildings.png'],
      ['props', './assets/props/props_sheet.png'],
      ['evidence', './assets/props/evidence.png']
    ];

    const total = jsonTasks.length + imgTasks.length;
    let done = 0;

    const jsonResults = await Promise.all(
      jsonTasks.map(async ([key, url]) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Gagal memuat ${url}`);
        const data = await res.json();
        done += 1;
        onProgress(done / total);
        return [key, data];
      })
    );

    for (const [key, data] of jsonResults) {
      if (key === 'tiles') {
        this.tilesCatalog = data;
        for (const t of data.tiles) this.tilesById[t.id] = t;
      } else if (key === 'sprites') {
        this.spritesCatalog = data;
        for (const n of data.npcs) this.npcsById[n.id] = n;
      } else if (key === 'props') {
        this.propsCatalog = data;
        for (const p of data.props) this.propsById[p.id] = p;
      } else if (key.startsWith('case')) {
        const id = Number(key.replace('case', ''));
        this.cases[id] = data;
      }
    }

    await Promise.all(
      imgTasks.map(([key, src]) =>
        this._loadImage(key, src).then(() => {
          done += 1;
          onProgress(done / total);
        })
      )
    );
  }

  _loadImage(key, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.images[key] = img;
        resolve();
      };
      img.onerror = () => {
        this.images[key] = null;
        resolve();
      };
      img.src = src;
    });
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
    if (this.rainGain && this.audioCtx) {
      this.rainGain.gain.setTargetAtTime(
        this.sfxEnabled ? 0.16 : 0.0,
        this.audioCtx.currentTime,
        0.15
      );
    }
  }

  async unlockAudio() {
    if (this.audioUnlocked) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      this.audioUnlocked = true;
      await this._loadAudioFiles();
      this._startRainLoop();
    } catch {
      // Audio optional if browser blocks autoplay
    }
  }

  async _loadAudioFiles() {
    const files = [
      ['rain', './assets/audio/rain_loop.wav'],
      ['step', './assets/audio/step_stone.wav'],
      ['clue', './assets/audio/clue_chime.wav'],
      ['click', './assets/audio/ui_click.wav']
    ];
    await Promise.all(
      files.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          this.audioBuffers[key] = await this.audioCtx.decodeAudioData(arr);
        } catch {
          // Will fall back to Web Audio synth tones
        }
      })
    );
  }

  _startRainLoop() {
    if (!this.audioCtx || this.rainSource) return;
    if (this.audioBuffers.rain) {
      const src = this.audioCtx.createBufferSource();
      const gain = this.audioCtx.createGain();
      src.buffer = this.audioBuffers.rain;
      src.loop = true;
      gain.gain.value = this.sfxEnabled ? 0.16 : 0.0;
      src.connect(gain);
      gain.connect(this.audioCtx.destination);
      src.start();
      this.rainSource = src;
      this.rainGain = gain;
    }
  }

  playSfx(name) {
    if (!this.sfxEnabled || !this.audioCtx || this.audioCtx.state !== 'running') {
      return;
    }
    const now = this.audioCtx.currentTime;

    const playBuf = (key, volume = 0.45, playbackRate = 1.0) => {
      const buf = this.audioBuffers[key];
      if (!buf) return false;
      const src = this.audioCtx.createBufferSource();
      const gain = this.audioCtx.createGain();
      src.buffer = buf;
      src.playbackRate.value = playbackRate;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.audioCtx.destination);
      src.start(now);
      return true;
    };

    const tone = (f0, f1, dur, type = 'triangle', vol = 0.08, delay = 0) => {
      const osc = this.audioCtx.createOscillator();
      const g = this.audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now + delay);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + delay + dur);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(vol, now + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(this.audioCtx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    switch (name) {
      case 'step':
        if (!playBuf('step', 0.25, 0.92 + Math.random() * 0.16)) {
          tone(140, 80, 0.07, 'triangle', 0.05);
        }
        break;
      case 'metal_step':
        if (!playBuf('step', 0.28, 1.48 + Math.random() * 0.1)) {
          tone(520, 320, 0.08, 'sine', 0.05);
        }
        break;
      case 'clue':
        if (!playBuf('clue', 0.45, 1.0)) {
          tone(523, 523, 0.22, 'sine', 0.08, 0);
          tone(659, 659, 0.3, 'sine', 0.08, 0.08);
        }
        break;
      case 'coin':
        tone(880, 1175, 0.14, 'sine', 0.08, 0);
        tone(1175, 1568, 0.18, 'sine', 0.06, 0.07);
        break;
      case 'click':
        if (!playBuf('click', 0.2, 0.95 + Math.random() * 0.1)) {
          tone(860, 500, 0.03, 'square', 0.03);
        }
        break;
      case 'typewriter':
        playBuf('click', 0.06, 0.9 + Math.random() * 0.25);
        break;
      case 'alibi_break':
        tone(392, 196, 0.22, 'sawtooth', 0.09, 0);
        tone(523, 659, 0.38, 'triangle', 0.11, 0.1);
        tone(784, 784, 0.45, 'sine', 0.09, 0.18);
        break;
      case 'penalty':
        tone(210, 110, 0.32, 'sawtooth', 0.11, 0);
        tone(150, 95, 0.35, 'sawtooth', 0.1, 0.12);
        break;
      case 'solved':
        tone(392, 392, 0.22, 'triangle', 0.1, 0);
        tone(493.88, 493.88, 0.22, 'triangle', 0.1, 0.14);
        tone(587.33, 587.33, 0.24, 'triangle', 0.1, 0.28);
        tone(783.99, 783.99, 0.65, 'sine', 0.12, 0.42);
        break;
      default:
        break;
    }
  }

  getEvidenceDataUrl(evidenceId) {
    const prop = this.propsById[evidenceId];
    const sheet = this.images.evidence;
    if (!prop || !sheet) return '';
    const r = prop.spriteRect;
    const c = document.createElement('canvas');
    c.width = r.w;
    c.height = r.h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    return c.toDataURL();
  }

  drawNpcPortrait(canvas, npcId) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Subtle noir backdrop
    const grad = ctx.createRadialGradient(
      canvas.width * 0.5, canvas.height * 0.4, 4,
      canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.7
    );
    grad.addColorStop(0, '#334155');
    grad.addColorStop(1, '#0b1120');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (npcId === 'PLAYER' && this.images.armand) {
      ctx.drawImage(this.images.armand, 0, 4 * 64, 48, 48, 0, 2, canvas.width, canvas.height);
      return;
    }
    const npc = this.npcsById[npcId];
    if (npc && this.images.npcs) {
      if (npc.static) {
        ctx.drawImage(
          this.images.npcs,
          0, npc.rowIndex * 64 + 22, 48, 42,
          0, 6, canvas.width, Math.round(canvas.height * 0.88)
        );
      } else {
        ctx.drawImage(
          this.images.npcs,
          0, npc.rowIndex * 64, 48, 48,
          0, 2, canvas.width, canvas.height
        );
      }
      return;
    }
    // Procedural fallback emblem
    ctx.fillStyle = '#d4a853';
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, canvas.width * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
}
