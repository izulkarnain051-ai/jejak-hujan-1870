// js/assets.js — Pemuat aset JSON, PNG 2x, potret ekspresi & latar panorama 1870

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
      ['case5', './data/case5.json'],
      ['case6', './data/case6.json'],
      ['case7', './data/case7.json'],
      ['case8', './data/case8.json'],
      ['case9', './data/case9.json'],
      ['case10', './data/case10.json']
    ];

    const imgTasks = [
      ['armand', './assets/sprites/armand.png'],
      ['companions', './assets/sprites/companions.png'],
      ['npcs', './assets/sprites/npcs.png'],
      ['portraits', './assets/sprites/portraits.png'],
      ['tileset', './assets/props/tileset.png'],
      ['buildings', './assets/props/buildings.png'],
      ['props', './assets/props/props_sheet.png'],
      ['evidence', './assets/props/evidence.png'],
      ['bg_city_harbour', './assets/backgrounds/bg_city_harbour.jpg'],
      ['bg_hotel_factory', './assets/backgrounds/bg_hotel_factory.jpg'],
      ['bg_crypt_sunrise', './assets/backgrounds/bg_crypt_sunrise.jpg'],
      ['bg_station_clocktower', './assets/backgrounds/bg_station_clocktower.jpg']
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
      // Optional audio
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
          // Synthesized fallback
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
        if (!playBuf('step', 0.25, 0.92 + Math.random() * 0.16)) tone(140, 80, 0.07, 'triangle', 0.05);
        break;
      case 'metal_step':
        if (!playBuf('step', 0.28, 1.48 + Math.random() * 0.1)) tone(520, 320, 0.08, 'sine', 0.05);
        break;
      case 'door':
        tone(190, 95, 0.18, 'triangle', 0.09, 0);
        tone(130, 80, 0.16, 'sine', 0.07, 0.08);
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
        if (!playBuf('click', 0.2, 0.95 + Math.random() * 0.1)) tone(860, 500, 0.03, 'square', 0.03);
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
      case 'whistle': {
        // 1870 Victorian brass police pea-whistle trill
        const osc1 = this.audioCtx.createOscillator();
        const osc2 = this.audioCtx.createOscillator();
        const lfo = this.audioCtx.createOscillator();
        const lfoGain = this.audioCtx.createGain();
        const master = this.audioCtx.createGain();
        osc1.type = 'sine'; osc1.frequency.setValueAtTime(2650, now);
        osc2.type = 'triangle'; osc2.frequency.setValueAtTime(2920, now);
        lfo.type = 'sine'; lfo.frequency.setValueAtTime(28, now);
        lfoGain.gain.setValueAtTime(110, now);
        lfo.connect(lfoGain);
        lfoGain.connect(osc1.frequency);
        lfoGain.connect(osc2.frequency);
        master.gain.setValueAtTime(0.0001, now);
        master.gain.linearRampToValueAtTime(0.085, now + 0.03);
        master.gain.setValueAtTime(0.08, now + 0.52);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
        osc1.connect(master); osc2.connect(master); master.connect(this.audioCtx.destination);
        osc1.start(now); osc2.start(now); lfo.start(now);
        osc1.stop(now + 0.72); osc2.stop(now + 0.72); lfo.stop(now + 0.72);
        break;
      }
      case 'arrest':
        // Metallic handcuff snap + brass authority chord
        tone(1480, 420, 0.06, 'square', 0.07, 0);
        tone(1120, 320, 0.07, 'square', 0.07, 0.08);
        tone(293.66, 293.66, 0.28, 'triangle', 0.09, 0.16);
        tone(440, 440, 0.35, 'triangle', 0.09, 0.22);
        tone(587.33, 587.33, 0.48, 'sine', 0.1, 0.28);
        break;
      case 'splash': {
        // Soft water puddle step splash via filtered noise burst
        const len = Math.floor(this.audioCtx.sampleRate * 0.11);
        const buf = this.audioCtx.createBuffer(1, len, this.audioCtx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
        const src = this.audioCtx.createBufferSource();
        src.buffer = buf;
        const filt = this.audioCtx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(1100 + Math.random() * 350, now);
        filt.Q.setValueAtTime(1.4, now);
        const g = this.audioCtx.createGain();
        g.gain.setValueAtTime(0.14, now);
        src.connect(filt); filt.connect(g); g.connect(this.audioCtx.destination);
        src.start(now);
        break;
      }
      case 'sense':
        // Mystical Victorian brass Detective Sense chime swell
        tone(220, 330, 0.55, 'sine', 0.07, 0);
        tone(440, 587.33, 0.65, 'triangle', 0.06, 0.08);
        tone(880, 659.25, 0.85, 'sine', 0.05, 0.18);
        break;
      case 'gear_lock':
        // Heavy iron clocktower gear latch
        tone(140, 52, 0.22, 'sawtooth', 0.11, 0);
        tone(95, 42, 0.34, 'square', 0.08, 0.14);
        tone(520, 180, 0.12, 'triangle', 0.07, 0.22);
        break;
      case 'chime_midnight':
        // Deep bronze clocktower midnight bell toll
        tone(110, 108, 1.45, 'sine', 0.16, 0);
        tone(220, 218, 1.15, 'triangle', 0.09, 0);
        tone(330, 326, 0.85, 'sine', 0.06, 0);
        tone(110, 108, 1.4, 'sine', 0.14, 0.9);
        tone(220, 218, 1.0, 'triangle', 0.08, 0.9);
        break;
      default:
        break;
    }
  }

  getVoiceProfile(npcId) {
    if (npcId === 'PLAYER' && this.spritesCatalog && this.spritesCatalog.player) {
      const p = this.spritesCatalog.player;
      return { gender: p.gender || 'male', pitch: p.voicePitch || 0.86, rate: p.voiceRate || 0.96 };
    }
    const n = this.npcsById[npcId];
    if (n) {
      return { gender: n.gender || 'male', pitch: n.voicePitch || 0.92, rate: n.voiceRate || 0.96 };
    }
    return { gender: 'male', pitch: 0.9, rate: 0.96 };
  }

  playVoiceSyllable(npcId, emotion = 'calm') {
    if (!this.sfxEnabled || !this.audioCtx || this.audioCtx.state !== 'running') return;
    const prof = this.getVoiceProfile(npcId);
    const now = this.audioCtx.currentTime;
    const base = prof.gender === 'female' ? 275 * (prof.pitch / 1.25) : 138 * (prof.pitch / 0.86);
    const emoMult = (emotion === 'shocked' || emotion === 'evil' || emotion === 'captive')
      ? 1.18
      : ((emotion === 'nervous' || emotion === 'alert' || emotion === 'whistle') ? 1.07 : (emotion === 'happy' ? 1.04 : 1.0));
    const f = base * emoMult * (0.93 + Math.random() * 0.16);
    const osc = this.audioCtx.createOscillator();
    const g = this.audioCtx.createGain();
    osc.type = prof.gender === 'female' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * (0.95 + Math.random() * 0.12), now + 0.055);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(prof.gender === 'female' ? 0.032 : 0.038, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);
    osc.connect(g); g.connect(this.audioCtx.destination);
    osc.start(now); osc.stop(now + 0.068);
  }

  stopSpeech() {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore speech errors
    }
  }

  speakDialogue(npcId, text, emotion = 'calm') {
    if (!this.sfxEnabled || typeof window === 'undefined' || !window.speechSynthesis || !text) return;
    try {
      window.speechSynthesis.cancel();
      const clean = text.replace(/[⚡✓✗⚠📣]/g, '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const prof = this.getVoiceProfile(npcId);
      const utter = new SpeechSynthesisUtterance(clean);
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      if (voices.length > 0) {
        const isFemVoice = (v) => /female|woman|girl|siti|yasmin|zira|hazel|susan|aria|jenny|samantha|victoria|serena|kate|fiona|moira|karen|veena/i.test(v.name);
        const isMaleVoice = (v) => /male|man|osman|david|george|mark|daniel|oliver|arthur|thomas|guy|ryan|alex|fred/i.test(v.name);
        const matchLang = (v) => /^(ms|id)/i.test(v.lang);
        const pick =
          voices.find((v) => matchLang(v) && (prof.gender === 'female' ? isFemVoice(v) : isMaleVoice(v))) ||
          voices.find((v) => matchLang(v)) ||
          voices.find((v) => /^en/i.test(v.lang) && (prof.gender === 'female' ? isFemVoice(v) : isMaleVoice(v))) ||
          voices.find((v) => (prof.gender === 'female' ? isFemVoice(v) : isMaleVoice(v))) ||
          voices[0];
        if (pick) { utter.voice = pick; utter.lang = pick.lang; }
      } else {
        utter.lang = 'ms-MY';
      }
      const pMod = (emotion === 'shocked' || emotion === 'evil' || emotion === 'captive')
        ? 1.08
        : ((emotion === 'nervous' || emotion === 'alert') ? 1.04 : (emotion === 'happy' ? 1.03 : 1.0));
      const rMod = (emotion === 'shocked' || emotion === 'evil' || emotion === 'alert' || emotion === 'captive') ? 1.06 : 1.0;
      utter.pitch = Math.max(0.5, Math.min(1.8, prof.pitch * pMod));
      utter.rate = Math.max(0.75, Math.min(1.3, prof.rate * rMod));
      utter.volume = 0.85;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore if speech blocked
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
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sheet, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    return c.toDataURL();
  }

  drawNpcPortrait(canvas, npcId, emotion = 'calm') {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const sheet = this.images.portraits;
    let map = null;
    if (npcId === 'PLAYER') {
      map = this.spritesCatalog && this.spritesCatalog.player.portraits;
    } else if (this.npcsById[npcId]) {
      map = this.npcsById[npcId].portraits;
    }

    if (sheet && map) {
      let rect = map[emotion];
      if (!rect) {
        if (emotion === 'police' || emotion === 'evil' || emotion === 'captive' || emotion === 'whistle') {
          rect = map.shocked || map.nervous || map.calm;
        } else if (emotion === 'alert') {
          rect = map.nervous || map.shocked || map.calm;
        } else {
          rect = map.calm;
        }
      }
      if (rect) {
        ctx.drawImage(sheet, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
        return;
      }
    }

    // Fallback backdrop if portrait missing
    const grad = ctx.createRadialGradient(canvas.width * 0.5, canvas.height * 0.4, 6, canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.7);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}
