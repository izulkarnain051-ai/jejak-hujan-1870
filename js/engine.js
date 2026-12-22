// js/engine.js — Enjin Isometrik 2:1 v3.0 (Musuh Sindiket, Serangan Hendap, Silau Lentera, Skrin Gegar & Ruang Dalaman)

export const TILE_W = 64;
export const TILE_H = 32;
export const SRC_TILE_W = 128;
export const SRC_TILE_H = 80;

export class IsometricEngine {
  constructor(canvas, assets, storage, player, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets;
    this.storage = storage;
    this.player = player;
    this.callbacks = callbacks || {};

    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d');

    this.currentCase = null;
    this.activeInterior = null;
    this.activeScene = null;
    this.solidBoxes = [];
    this.npcRuntime = [];
    this.enemyRuntime = [];
    this.flareWaves = [];
    this.whistleWaves = [];
    this.exposedKiller = null;
    this.policeBackup = [];
    this.arrestHoldTimer = 0;

    this.camX = 0;
    this.camY = 0;
    this.zoom = 2.35;
    this.targetZoom = 2.35;
    this.minZoom = 1.45;
    this.maxZoom = 3.15;
    this.shakeTimer = 0;
    this.fadeAlpha = 0;
    this.fadeDir = 0;
    this.pendingTransition = null;

    this.time = 0;
    this.rafId = null;
    this.lastTs = 0;
    this.locked = false;
    this.talkingNpcId = null;

    this.rainDrops = [];
    this.ripples = [];
    this.fogPuffs = [];
    this.shadowState = { visible: true, timer: 4.5 };
    this.nearestInteractable = null;

    this._initWeather();
    this._bindEvents();
    this.resize();
  }

  _initWeather() {
    this.rainDrops = [];
    for (let i = 0; i < 180; i++) {
      this.rainDrops.push({ x: Math.random() * 1600, y: Math.random() * 960, len: 11 + Math.random() * 16, speed: 520 + Math.random() * 240 });
    }
    this.fogPuffs = [];
    for (let i = 0; i < 14; i++) {
      this.fogPuffs.push({ x: Math.random() * 1600, y: Math.random() * 900, r: 95 + Math.random() * 130, vx: 14 + Math.random() * 18, alpha: 0.08 + Math.random() * 0.1 });
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.locked || this.fadeDir !== 0) return;
      this.assets.unlockAudio();
      const rect = this.canvas.getBoundingClientRect();
      this._handleCanvasTap(e.clientX - rect.left, e.clientY - rect.top);
    });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.adjustZoom(e.deltaY > 0 ? -0.18 : 0.18);
    }, { passive: false });
  }

  adjustZoom(delta) {
    this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.targetZoom + delta));
  }

  triggerScreenShake(sec = 0.28) {
    this.shakeTimer = Math.max(this.shakeTimer, sec);
  }

  triggerLanternFlare(col, row) {
    this.flareWaves.push({ col, row, r: 8, maxR: 130, alpha: 0.95 });
    let stunned = 0;
    for (const e of this.enemyRuntime) {
      const dist = Math.hypot(e.col - col, e.row - row);
      if (dist <= 2.9) {
        e.state = 'stunned';
        e.stunTimer = 3.5;
        e.windupTimer = 0;
        // Knock back slightly
        const dx = e.col - col;
        const dy = e.row - row;
        const d = Math.hypot(dx, dy) || 1;
        const kc = e.col + (dx / d) * 0.7;
        const kr = e.row + (dy / d) * 0.7;
        if (this.isWalkable(kc, kr, 0.22)) { e.col = kc; e.row = kr; }
        stunned++;
      }
    }
    if (this.exposedKiller && this.exposedKiller.state !== 'arrested') {
      const kdist = Math.hypot(this.exposedKiller.col - col, this.exposedKiller.row - row);
      if (kdist <= 3.4) {
        this.exposedKiller.state = 'stunned';
        this.exposedKiller.stunTimer = 5.0;
        this.exposedKiller.windupTimer = 0;
        const dx = this.exposedKiller.col - col;
        const dy = this.exposedKiller.row - row;
        const d = Math.hypot(dx, dy) || 1;
        const kc = this.exposedKiller.col + (dx / d) * 0.6;
        const kr = this.exposedKiller.row + (dy / d) * 0.6;
        if (this.isWalkable(kc, kr, 0.22)) {
          this.exposedKiller.col = kc;
          this.exposedKiller.row = kr;
        }
        stunned++;
      }
    }
    if (stunned > 0 && this.callbacks.onEnemyStun) this.callbacks.onEnemyStun(stunned);
  }

  resize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(w * dpr));
    this.canvas.height = Math.max(1, Math.floor(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = w;
    this.viewH = h;

    const defZoom = w < 640 ? 1.65 : (w < 1024 ? 1.95 : 2.35);
    this.zoom = defZoom;
    this.targetZoom = defZoom;
    this.lightCanvas.width = Math.max(1, Math.floor(w * 0.5));
    this.lightCanvas.height = Math.max(1, Math.floor(h * 0.5));
  }

  loadCase(caseData) {
    this.currentCase = caseData;
    this.activeInterior = null;
    this.exposedKiller = null;
    this.policeBackup = [];
    this.whistleWaves = [];
    this.arrestHoldTimer = 0;
    this._mountScene(caseData, caseData.spawn, true);
  }

  enterInterior(interiorId) {
    if (!this.currentCase || !this.currentCase.interiors) return;
    const room = this.currentCase.interiors.find((r) => r.id === interiorId);
    if (!room) return;
    this.assets.playSfx('door');
    this._beginTransition(() => {
      this.activeInterior = room;
      this._mountScene(room, room.spawn, false);
      if (this.callbacks.onSceneChange) this.callbacks.onSceneChange(room);
    });
  }

  exitInterior() {
    if (!this.activeInterior || !this.currentCase) return;
    const ret = this.activeInterior.exitDoor;
    this.assets.playSfx('door');
    this._beginTransition(() => {
      this.activeInterior = null;
      this._mountScene(this.currentCase, { col: ret.returnCol, row: ret.returnRow, dir: 'S' }, false);
      if (this.callbacks.onSceneChange) this.callbacks.onSceneChange(null);
    });
  }

  _beginTransition(onMid) {
    this.pendingTransition = onMid;
    this.fadeDir = 1;
    this.fadeAlpha = 0;
  }

  _mountScene(scene, spawn, resetHp) {
    this.activeScene = scene;
    this.ripples = [];
    this.flareWaves = [];
    this.whistleWaves = [];
    this.policeBackup = [];
    this.solidBoxes = [];
    for (const p of scene.props || []) {
      const def = this.assets.propsById[p.id];
      if (def && def.solid) {
        this.solidBoxes.push({
          id: p.id,
          minC: p.col + 0.08, maxC: p.col + def.gridW - 0.08,
          minR: p.row + 0.08, maxR: p.row + def.gridH - 0.08
        });
      }
    }

    this.npcRuntime = (scene.npcs || []).map((npc) => ({
      data: npc,
      def: this.assets.npcsById[npc.id],
      col: npc.col, row: npc.row, dir: 'SE', wpIdx: 0,
      pauseTimer: 1.0 + Math.random() * 2.2,
      moving: false, animTime: Math.random() * 4,
      speed: npc.transit ? 1.55 : 1.05
    }));

    this.enemyRuntime = (scene.enemies || []).map((e) => ({
      data: e,
      def: this.assets.npcsById[e.type],
      col: e.col, row: e.row, dir: 'SE', wpIdx: 0,
      state: 'patrol', // patrol | chase | windup | stunned
      speed: e.speed || 1.75,
      windupTimer: 0, stunTimer: 0, cooldown: 0, animTime: Math.random() * 4
    }));

    this.player.reset(spawn, resetHp);
    const iso = this.gridToIso(this.player.col, this.player.row);
    this.camX = iso.x;
    this.camY = iso.y - 16;
  }

  gridToIso(col, row) {
    return { x: (col - row) * (TILE_W / 2), y: (col + row) * (TILE_H / 2) };
  }

  screenToGrid(sx, sy) {
    const wx = (sx - this.viewW / 2) / this.zoom + this.camX;
    const wy = (sy - this.viewH / 2) / this.zoom + this.camY;
    return { col: wx / TILE_W + wy / TILE_H, row: wy / TILE_H - wx / TILE_W };
  }

  getTileAt(col, row) {
    if (!this.activeScene) return null;
    const c = Math.floor(col), r = Math.floor(row);
    if (r < 0 || r >= this.activeScene.mapHeight || c < 0 || c >= this.activeScene.mapWidth) return null;
    return this.assets.tilesById[this.activeScene.tiles[r][c]] || null;
  }

  isWalkable(col, row, radius = 0.22) {
    if (!this.activeScene) return false;
    for (const [cx, cy] of [[col-radius,row-radius],[col+radius,row-radius],[col-radius,row+radius],[col+radius,row+radius]]) {
      const t = this.getTileAt(cx, cy);
      if (!t || !t.walkable) return false;
    }
    for (const b of this.solidBoxes) {
      if (col + radius > b.minC && col - radius < b.maxC && row + radius > b.minR && row - radius < b.maxR) return false;
    }
    return true;
  }

  spawnRipple(col, row, isBlood = false) {
    if (this.ripples.length > 28 || Math.random() > 0.26) return;
    this.ripples.push({ col, row, r: 2, maxR: 15, alpha: 0.78, isBlood });
  }

  getInteractables() {
    if (!this.activeScene || !this.currentCase) return [];
    const cs = this.storage.getCaseState(this.currentCase.id);
    const list = [];
    for (const ev of this.activeScene.evidence || []) {
      if (!cs.evidence.includes(ev.id)) list.push({ type: 'evidence', col: ev.col + 0.5, row: ev.row + 0.5, data: ev, radius: 1.55 });
    }
    for (const coin of this.activeScene.coins || []) {
      if (!cs.collectedCoins.includes(coin.id)) list.push({ type: 'coin', col: coin.col + 0.5, row: coin.row + 0.5, data: coin, radius: 1.35 });
    }
    for (const rt of this.npcRuntime) {
      if (rt.data.shadowCameo && !this.shadowState.visible) continue;
      list.push({ type: 'npc', col: rt.col, row: rt.row, data: rt.data, radius: 1.75 });
    }
    if (!this.activeInterior) {
      for (const d of this.activeScene.doors || []) list.push({ type: 'door', col: d.col + 0.5, row: d.row + 0.5, data: d, radius: 1.65 });
      if (cs.solved && this.currentCase.exitGate) {
        list.push({ type: 'exit', col: this.currentCase.exitGate.col + 0.5, row: this.currentCase.exitGate.row + 0.5, data: this.currentCase.exitGate, radius: 1.75 });
      }
    } else if (this.activeInterior.exitDoor) {
      const ed = this.activeInterior.exitDoor;
      list.push({ type: 'exit_room', col: ed.col + 0.5, row: ed.row + 0.5, data: ed, radius: 1.55 });
    }
    return list;
  }

  findNearestInteractable() {
    let best = null, bestDist = Infinity;
    for (const item of this.getInteractables()) {
      const d = Math.hypot(item.col - this.player.col, item.row - this.player.row);
      if (d <= item.radius && d < bestDist) { best = item; bestDist = d; }
    }
    return best;
  }

  interactNearest() {
    const item = this.findNearestInteractable();
    if (!item) return false;
    this._triggerInteraction(item);
    return true;
  }

  _handleCanvasTap(sx, sy) {
    const g = this.screenToGrid(sx, sy);
    let clicked = null, bestDist = 1.25;
    for (const item of this.getInteractables()) {
      const d = Math.hypot(item.col - g.col, item.row - g.row);
      if (d < bestDist) { clicked = item; bestDist = d; }
    }
    if (clicked) {
      const pd = Math.hypot(clicked.col - this.player.col, clicked.row - this.player.row);
      if (pd <= clicked.radius + 0.3) this._triggerInteraction(clicked);
      else this.player.setWalkTarget(clicked.col, clicked.row, () => this._triggerInteraction(clicked));
      return;
    }
    if (g.col >= 1 && g.col <= this.activeScene.mapWidth - 1 && g.row >= 1 && g.row <= this.activeScene.mapHeight - 1) {
      this.player.setWalkTarget(g.col, g.row);
    }
  }

  _triggerInteraction(item) {
    if (item.type === 'evidence') { this.player.triggerState('inspect', 0.55); if (this.callbacks.onEvidencePickup) this.callbacks.onEvidencePickup(item.data); }
    else if (item.type === 'coin') { this.player.triggerState('inspect', 0.35); if (this.callbacks.onCoinPickup) this.callbacks.onCoinPickup(item.data); }
    else if (item.type === 'npc') { if (this.callbacks.onNpcInteract) this.callbacks.onNpcInteract(item.data); }
    else if (item.type === 'door') this.enterInterior(item.data.interiorId);
    else if (item.type === 'exit_room') this.exitInterior();
    else if (item.type === 'exit') { if (this.callbacks.onExitGate) this.callbacks.onExitGate(); }
  }

  start() {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const tick = (ts) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _updateNpcs(dt) {
    for (const rt of this.npcRuntime) {
      rt.animTime += dt;
      if (rt.def && rt.def.static) continue;
      if (this.talkingNpcId && rt.data.id === this.talkingNpcId) {
        rt.moving = false;
        const dx = this.player.col - rt.col, dy = this.player.row - rt.row;
        rt.dir = (dx + dy) < 0 ? ((dx - dy) < 0 ? 'NW' : 'NE') : ((dx - dy) < 0 ? 'SW' : 'SE');
        continue;
      }
      const wps = rt.data.waypoints;
      if (!wps || wps.length < 2) { rt.moving = false; continue; }
      if (rt.pauseTimer > 0) { rt.pauseTimer -= dt; rt.moving = false; continue; }
      const target = wps[rt.wpIdx];
      const dx = target[0] - rt.col, dy = target[1] - rt.row;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.14) {
        rt.wpIdx = (rt.wpIdx + 1) % wps.length;
        rt.pauseTimer = rt.data.transit ? 1.5 : (1.8 + Math.random() * 2.4);
        rt.moving = false;
      } else {
        const step = Math.min(dist, rt.speed * dt);
        const nc = rt.col + (dx / dist) * step, nr = rt.row + (dy / dist) * step;
        if (this.isWalkable(nc, nr, 0.2)) {
          rt.col = nc; rt.row = nr; rt.moving = true;
          rt.dir = (dx + dy) < 0 ? ((dx - dy) < 0 ? 'NW' : 'NE') : ((dx - dy) < 0 ? 'SW' : 'SE');
        } else { rt.wpIdx = (rt.wpIdx + 1) % wps.length; rt.pauseTimer = 1.4; rt.moving = false; }
      }
    }
  }

  _updateEnemies(dt) {
    if (this.locked || this.fadeDir !== 0) return;
    for (const e of this.enemyRuntime) {
      e.animTime += dt;
      if (e.cooldown > 0) e.cooldown = Math.max(0, e.cooldown - dt);

      if (e.state === 'stunned') {
        e.stunTimer -= dt;
        if (e.stunTimer <= 0) e.state = 'patrol';
        continue;
      }

      const pdx = this.player.col - e.col;
      const pdy = this.player.row - e.row;
      const pdist = Math.hypot(pdx, pdy);

      if (e.data.passive) {
        e.state = 'patrol';
        const wps = e.data.waypoints;
        if (wps && wps.length >= 2) {
          const t = wps[e.wpIdx];
          const dx = t[0] - e.col, dy = t[1] - e.row;
          const d = Math.hypot(dx, dy);
          if (d < 0.16) e.wpIdx = (e.wpIdx + 1) % wps.length;
          else {
            const step = e.speed * 0.72 * dt;
            const nc = e.col + (dx / d) * step, nr = e.row + (dy / d) * step;
            if (this.isWalkable(nc, nr, 0.22)) {
              e.col = nc; e.row = nr;
              e.dir = (dx + dy) < 0 ? ((dx - dy) < 0 ? 'NW' : 'NE') : ((dx - dy) < 0 ? 'SW' : 'SE');
            } else e.wpIdx = (e.wpIdx + 1) % wps.length;
          }
        }
        continue;
      }

      if (e.state === 'windup') {
        e.windupTimer -= dt;
        e.dir = (pdx + pdy) < 0 ? ((pdx - pdy) < 0 ? 'NW' : 'NE') : ((pdx - pdy) < 0 ? 'SW' : 'SE');
        if (e.windupTimer <= 0) {
          if (pdist <= 1.55) {
            if (this.player.takeDamage(1)) {
              this.triggerScreenShake(0.32);
              if (this.callbacks.onPlayerHurt) this.callbacks.onPlayerHurt(this.player.hp, e.data.name);
            }
          }
          e.cooldown = 1.0;
          e.state = 'chase';
        }
        continue;
      }

      if (pdist <= 4.3 && e.cooldown <= 0) {
        e.state = 'chase';
        if (pdist <= 1.28) {
          e.state = 'windup';
          e.windupTimer = 0.52;
        } else {
          const step = e.speed * dt;
          const nc = e.col + (pdx / pdist) * step;
          const nr = e.row + (pdy / pdist) * step;
          if (this.isWalkable(nc, e.row, 0.22)) e.col = nc;
          if (this.isWalkable(e.col, nr, 0.22)) e.row = nr;
          e.dir = (pdx + pdy) < 0 ? ((pdx - pdy) < 0 ? 'NW' : 'NE') : ((pdx - pdy) < 0 ? 'SW' : 'SE');
        }
      } else {
        e.state = 'patrol';
        const wps = e.data.waypoints;
        if (wps && wps.length >= 2) {
          const t = wps[e.wpIdx];
          const dx = t[0] - e.col, dy = t[1] - e.row;
          const d = Math.hypot(dx, dy);
          if (d < 0.16) e.wpIdx = (e.wpIdx + 1) % wps.length;
          else {
            const step = e.speed * 0.65 * dt;
            const nc = e.col + (dx / d) * step, nr = e.row + (dy / d) * step;
            if (this.isWalkable(nc, nr, 0.22)) {
              e.col = nc; e.row = nr;
              e.dir = (dx + dy) < 0 ? ((dx - dy) < 0 ? 'NW' : 'NE') : ((dx - dy) < 0 ? 'SW' : 'SE');
            } else e.wpIdx = (e.wpIdx + 1) % wps.length;
          }
        }
      }
    }
  }

  _findWalkableNear(targetCol, targetRow, minDist = 2.6, maxDist = 5.4) {
    const candidates = [];
    const mw = this.activeScene.mapWidth, mh = this.activeScene.mapHeight;
    for (let r = 1; r < mh - 1; r++) {
      for (let c = 1; c < mw - 1; c++) {
        const d = Math.hypot(c + 0.5 - targetCol, r + 0.5 - targetRow);
        if (d >= minDist && d <= maxDist && this.isWalkable(c + 0.5, r + 0.5, 0.26)) {
          candidates.push({ col: c + 0.5, row: r + 0.5, d });
        }
      }
    }
    if (candidates.length === 0) return { col: targetCol, row: targetRow };
    candidates.sort((a, b) => a.d - b.d);
    return candidates[Math.min(candidates.length - 1, Math.floor(candidates.length * 0.35))];
  }

  exposeKiller(caseData) {
    const sol = caseData.solution;
    const killerId = sol.killerId;
    let spawnCol = this.player.col + 2.8;
    let spawnRow = this.player.row;

    const idx = this.npcRuntime.findIndex((rt) => rt.data.id === killerId);
    if (idx !== -1) {
      spawnCol = this.npcRuntime[idx].col;
      spawnRow = this.npcRuntime[idx].row;
      this.npcRuntime.splice(idx, 1);
    } else {
      const spot = this._findWalkableNear(this.player.col, this.player.row, 2.8, 4.8);
      spawnCol = spot.col;
      spawnRow = spot.row;
    }

    const vDef = this.assets.npcsById[`VILLAIN-${killerId}`] || this.assets.npcsById[killerId] || this.assets.npcsById['ENEMY-ASSASSIN'];
    this.exposedKiller = {
      killerId,
      name: sol.killerName,
      def: vDef,
      col: spawnCol,
      row: spawnRow,
      dir: 'SE',
      state: 'evade', // evade | lunge_windup | stunned | arrested
      speed: 1.45,
      stunTimer: 0,
      windupTimer: 0,
      attackCooldown: 2.2,
      animTime: 0,
      policeCalled: false
    };
    this.policeBackup = [];
    this.arrestHoldTimer = 0;
    this.triggerScreenShake(0.24);
  }

  callPoliceBackup() {
    this.whistleWaves.push({ col: this.player.col, row: this.player.row, r: 8, maxR: 195, alpha: 0.96 });
    this.assets.playSfx('whistle');
    if (!this.exposedKiller || this.exposedKiller.state === 'arrested') return 'no_target';
    if (this.policeBackup.length > 0) return 'already_called';

    this.exposedKiller.policeCalled = true;
    const k = this.exposedKiller;
    const isSmall = this.activeScene.mapWidth <= 14;
    const s1 = this._findWalkableNear(k.col, k.row, isSmall ? 2.6 : 4.8, isSmall ? 5.2 : 7.8);
    const s2 = this._findWalkableNear(this.player.col, this.player.row, isSmall ? 2.4 : 4.2, isSmall ? 4.8 : 7.2);

    this.policeBackup = [
      { id: 'NPC-03', name: 'Konstabel Miller', def: this.assets.npcsById['NPC-03'], col: s1.col, row: s1.row, dir: 'SE', speed: 3.15, animTime: 0 },
      { id: 'NPC-13', name: 'Inspektor Garret', def: this.assets.npcsById['NPC-13'], col: s2.col, row: s2.row, dir: 'SW', speed: 3.05, animTime: 0.8 }
    ];
    return 'dispatched';
  }

  _updateExposedKiller(dt) {
    const k = this.exposedKiller;
    if (!k) return;
    k.animTime += dt;

    if (k.state === 'arrested') {
      this.arrestHoldTimer -= dt;
      if (this.arrestHoldTimer <= 0) {
        const doneCase = this.currentCase;
        this.exposedKiller = null;
        this.policeBackup = [];
        if (this.callbacks.onKillerArrested) this.callbacks.onKillerArrested(doneCase);
      }
      return;
    }

    if (k.attackCooldown > 0) k.attackCooldown = Math.max(0, k.attackCooldown - dt);

    if (k.state === 'stunned') {
      k.stunTimer -= dt;
      if (k.stunTimer <= 0) k.state = 'evade';
      return;
    }

    const pdx = this.player.col - k.col;
    const pdy = this.player.row - k.row;
    const pdist = Math.hypot(pdx, pdy) || 0.001;

    if (k.state === 'lunge_windup') {
      k.windupTimer -= dt;
      k.dir = (pdx + pdy) < 0 ? ((pdx - pdy) < 0 ? 'NW' : 'NE') : ((pdx - pdy) < 0 ? 'SW' : 'SE');
      if (k.windupTimer <= 0) {
        if (pdist <= 1.48) {
          if (this.player.takeDamage(1)) {
            this.triggerScreenShake(0.28);
            if (this.callbacks.onPlayerHurt) this.callbacks.onPlayerHurt(this.player.hp, k.name);
          }
        }
        k.attackCooldown = 2.8;
        k.state = 'evade';
      }
      return;
    }

    // Moderate non-aggressive AI: keep uneasy mid-distance, only slow-windup lunge if cornered close!
    if (pdist <= 1.45 && k.attackCooldown <= 0) {
      k.state = 'lunge_windup';
      k.windupTimer = 0.95;
      return;
    }

    let mdx = 0, mdy = 0;
    if (pdist < 2.3) {
      mdx = -pdx / pdist;
      mdy = -pdy / pdist;
    } else if (pdist > 4.2) {
      mdx = pdx / pdist * 0.45;
      mdy = pdy / pdist * 0.45;
    } else {
      // Nervous pacing tangent around Armand
      const tang = Math.sin(k.animTime * 0.9) >= 0 ? 1 : -1;
      mdx = (-pdy / pdist) * tang * 0.55;
      mdy = (pdx / pdist) * tang * 0.55;
    }
    const len = Math.hypot(mdx, mdy);
    if (len > 0.05) {
      const step = k.speed * dt;
      const nc = k.col + (mdx / len) * step;
      const nr = k.row + (mdy / len) * step;
      if (this.isWalkable(nc, k.row, 0.22)) k.col = nc;
      if (this.isWalkable(k.col, nr, 0.22)) k.row = nr;
      k.dir = (mdx + mdy) < 0 ? ((mdx - mdy) < 0 ? 'NW' : 'NE') : ((mdx - mdy) < 0 ? 'SW' : 'SE');
    }
  }

  _updatePoliceBackup(dt) {
    const k = this.exposedKiller;
    if (!k || this.policeBackup.length === 0) return;

    for (const off of this.policeBackup) {
      off.animTime += dt;
      if (k.state === 'arrested') continue;

      const dx = k.col - off.col;
      const dy = k.row - off.row;
      const d = Math.hypot(dx, dy);
      if (d <= 1.15) {
        k.state = 'arrested';
        k.windupTimer = 0;
        k.stunTimer = 0;
        this.arrestHoldTimer = 1.45;
        this.assets.playSfx('arrest');
        if (this.callbacks.onPoliceCapture) this.callbacks.onPoliceCapture(k);
        return;
      }

      const ux = dx / (d || 1), uy = dy / (d || 1);
      const step = Math.min(d, off.speed * dt);
      let moved = false;
      const nc = off.col + ux * step, nr = off.row + uy * step;
      if (this.isWalkable(nc, off.row, 0.18)) { off.col = nc; moved = true; }
      if (this.isWalkable(off.col, nr, 0.18)) { off.row = nr; moved = true; }
      if (!moved) {
        // Perpendicular slide around solid obstacle corners
        for (const [sx, sy] of [[-uy, ux], [uy, -ux]]) {
          if (this.isWalkable(off.col + sx * step, off.row + sy * step, 0.16)) {
            off.col += sx * step; off.row += sy * step; moved = true; break;
          }
        }
        if (!moved) {
          // Final anti-stuck nudge through tight props
          off.col += ux * step * 0.6;
          off.row += uy * step * 0.6;
        }
      }
      off.dir = (ux + uy) < 0 ? ((ux - uy) < 0 ? 'NW' : 'NE') : ((ux - uy) < 0 ? 'SW' : 'SE');
    }
  }

  update(dt) {
    this.time += dt;
    if (!this.activeScene) return;

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    if (this.fadeDir !== 0) {
      this.fadeAlpha += this.fadeDir * dt * 5.2;
      if (this.fadeDir > 0 && this.fadeAlpha >= 1) {
        this.fadeAlpha = 1;
        if (this.pendingTransition) { this.pendingTransition(); this.pendingTransition = null; }
        this.fadeDir = -1;
      } else if (this.fadeDir < 0 && this.fadeAlpha <= 0) {
        this.fadeAlpha = 0; this.fadeDir = 0;
      }
    }

    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-dt * 10));
    this.player.update(dt, this, this.locked || this.fadeDir !== 0);
    this._updateNpcs(dt);
    this._updateEnemies(dt);
    if (!this.locked && this.fadeDir === 0) {
      this._updateExposedKiller(dt);
      this._updatePoliceBackup(dt);
    }

    const targetIso = this.gridToIso(this.player.col, this.player.row);
    const lerp = 1 - Math.exp(-dt * 7.2);
    this.camX += (targetIso.x - this.camX) * lerp;
    this.camY += ((targetIso.y - 16) - this.camY) * lerp;

    this.nearestInteractable = this.findNearestInteractable();
    if (this.callbacks.onNearestChange) this.callbacks.onNearestChange(this.nearestInteractable);

    for (let i = this.flareWaves.length - 1; i >= 0; i--) {
      const f = this.flareWaves[i];
      f.r += dt * 320; f.alpha -= dt * 2.2;
      if (f.alpha <= 0 || f.r >= f.maxR) this.flareWaves.splice(i, 1);
    }
    for (let i = this.whistleWaves.length - 1; i >= 0; i--) {
      const w = this.whistleWaves[i];
      w.r += dt * 280; w.alpha -= dt * 1.15;
      if (w.alpha <= 0 || w.r >= w.maxR) this.whistleWaves.splice(i, 1);
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.r += dt * 20; r.alpha -= dt * 0.9;
      if (r.alpha <= 0 || r.r >= r.maxR) this.ripples.splice(i, 1);
    }

    this.shadowState.timer -= dt;
    if (this.shadowState.timer <= 0) {
      this.shadowState.visible = !this.shadowState.visible;
      this.shadowState.timer = this.shadowState.visible ? 4.0 : 8.5;
    }

    if (!this.activeInterior) {
      for (const d of this.rainDrops) {
        d.x -= d.speed * 0.24 * dt; d.y += d.speed * dt;
        if (d.y > this.viewH + 30 || d.x < -40) { d.x = Math.random() * (this.viewW + 220); d.y = -20 - Math.random() * 140; }
      }
      for (const f of this.fogPuffs) {
        f.x += f.vx * dt;
        if (f.x - f.r > this.viewW) { f.x = -f.r; f.y = Math.random() * this.viewH; }
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = true;

    const bgKey = this.currentCase && this.currentCase.background;
    const bgImg = bgKey ? this.assets.images[bgKey] : null;
    if (this.activeInterior) {
      ctx.fillStyle = '#0a0807';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else if (bgImg) {
      const scale = Math.max(this.viewW / bgImg.width, this.viewH / bgImg.height) * 1.1;
      const dw = bgImg.width * scale, dh = bgImg.height * scale;
      ctx.drawImage(bgImg, (this.viewW - dw) / 2 - this.camX * 0.045, (this.viewH - dh) / 2 - this.camY * 0.045, dw, dh);
      ctx.fillStyle = 'rgba(10, 8, 8, 0.45)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else {
      ctx.fillStyle = '#0b0908'; ctx.fillRect(0, 0, this.viewW, this.viewH);
    }

    if (!this.activeScene) return;

    const cs = this.storage.getCaseState(this.currentCase.id);
    const tileSheet = this.assets.images.tileset;
    const shX = this.shakeTimer > 0 ? (Math.random() - 0.5) * 10 : 0;
    const shY = this.shakeTimer > 0 ? (Math.random() - 0.5) * 8 : 0;

    ctx.save();
    ctx.translate(Math.round(this.viewW / 2 + shX), Math.round(this.viewH / 2 + shY));
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(this.camX), -Math.round(this.camY));

    // Tiles
    for (let r = 0; r < this.activeScene.mapHeight; r++) {
      for (let c = 0; c < this.activeScene.mapWidth; c++) {
        const tid = this.activeScene.tiles[r][c];
        const tDef = this.assets.tilesById[tid];
        const iso = this.gridToIso(c, r);
        if (tileSheet && tDef) {
          ctx.drawImage(tileSheet, (tDef.index % 6) * SRC_TILE_W, Math.floor(tDef.index / 6) * SRC_TILE_H, SRC_TILE_W, SRC_TILE_H, iso.x - TILE_W / 2, iso.y - (tDef.elevation || 0) * 0.5, TILE_W, 40);
        }
        if (tid === 'TL-24') {
          const pulse = 0.45 + 0.4 * Math.sin(this.time * 4.5);
          ctx.strokeStyle = cs.solved ? `rgba(251, 191, 36, ${pulse})` : 'rgba(148, 163, 184, 0.2)';
          ctx.lineWidth = cs.solved ? 2.2 : 1;
          ctx.beginPath(); ctx.moveTo(iso.x, iso.y+2); ctx.lineTo(iso.x+28, iso.y+16); ctx.lineTo(iso.x, iso.y+30); ctx.lineTo(iso.x-28, iso.y+16); ctx.closePath(); ctx.stroke();
        }
      }
    }

    // Footprints & ripples
    for (const fp of this.player.footprints) {
      const iso = this.gridToIso(fp.col, fp.row);
      ctx.fillStyle = `rgba(18, 12, 8, ${(fp.life / fp.maxLife) * 0.52})`;
      ctx.fillRect(iso.x - 3, iso.y + 15, 2.5, 2.5); ctx.fillRect(iso.x + 1, iso.y + 17, 2.5, 2.5);
    }
    for (const rp of this.ripples) {
      const iso = this.gridToIso(rp.col, rp.row);
      ctx.strokeStyle = rp.isBlood ? `rgba(185, 28, 28, ${rp.alpha})` : `rgba(147, 197, 253, ${rp.alpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, rp.r, rp.r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    }

    // Lantern flare shockwave rings
    for (const fw of this.flareWaves) {
      const iso = this.gridToIso(fw.col, fw.row);
      ctx.strokeStyle = `rgba(254, 240, 138, ${fw.alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, fw.r, fw.r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    }

    // Police whistle expanding blue-gold soundwave rings
    for (const ww of this.whistleWaves) {
      const iso = this.gridToIso(ww.col, ww.row);
      ctx.strokeStyle = `rgba(96, 165, 250, ${ww.alpha})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, ww.r, ww.r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    }

    // Enemy crimson danger cones / windup rings (skip calm passive watchers!)
    for (const e of this.enemyRuntime) {
      if (e.data.passive) continue;
      const iso = this.gridToIso(e.col, e.row);
      if (e.state === 'windup') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.32)';
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 36, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (e.state === 'chase') {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 20, 10, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (e.state === 'patrol') {
        ctx.strokeStyle = 'rgba(185, 28, 28, 0.32)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 18, 9, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Exposed killer dramatic crimson/warning ring (or gold capture ring when arrested)
    if (this.exposedKiller) {
      const k = this.exposedKiller;
      const iso = this.gridToIso(k.col, k.row);
      const pulse = 0.6 + 0.35 * Math.sin(this.time * 6.5);
      if (k.state === 'arrested') {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.28)';
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.95)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 26, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (k.state === 'lunge_windup') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.38)';
        ctx.strokeStyle = 'rgba(252, 165, 165, 0.98)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 36, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = `rgba(220, 38, 38, ${0.18 * pulse})`;
        ctx.strokeStyle = `rgba(248, 113, 113, ${0.88 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 22, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // Police officer blue-gold rings
    for (const off of this.policeBackup) {
      const iso = this.gridToIso(off.col, off.row);
      ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 19, 9.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    const lightSources = [];
    const drawDoorGlow = (col, row) => {
      const iso = this.gridToIso(col + 0.5, row + 0.5);
      const pulse = 0.55 + 0.35 * Math.sin(this.time * 3.8);
      ctx.fillStyle = `rgba(251, 191, 36, ${0.22 * pulse})`;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 20, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(253, 224, 71, ${0.78 * pulse})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 13, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
      const by = iso.y + 6 + Math.sin(this.time * 4) * 2;
      ctx.beginPath(); ctx.moveTo(iso.x - 5, by + 3); ctx.lineTo(iso.x, by - 2); ctx.lineTo(iso.x + 5, by + 3); ctx.stroke();
      lightSources.push({ x: iso.x, y: iso.y + 10, radius: 68, color: '#ffcc66', flicker: 0.08 });
    };
    if (!this.activeInterior) {
      for (const d of this.activeScene.doors || []) drawDoorGlow(d.col, d.row);
    } else if (this.activeInterior.exitDoor) {
      drawDoorGlow(this.activeInterior.exitDoor.col, this.activeInterior.exitDoor.row);
    }

    const renderList = [];
    for (const p of this.activeScene.props || []) {
      const def = this.assets.propsById[p.id];
      if (!def) continue;
      renderList.push({ kind: 'prop', depth: p.col + def.gridW + p.row + def.gridH, p, def });
      if (def.light) {
        const lIso = this.gridToIso(p.col + def.gridW * 0.5, p.row + def.gridH * 0.5);
        lightSources.push({ x: lIso.x, y: lIso.y + 12 + (def.light.offsetY || 0) * 0.5, radius: def.light.radius * 1.15, color: def.light.color, flicker: def.light.flicker || 0, rotating: def.light.rotating });
      }
      if (['P-01','P-02','P-03','P-09','P-10'].includes(p.id)) {
        const wIso = this.gridToIso(p.col + def.gridW * 0.5, p.row + def.gridH + 0.35);
        lightSources.push({ x: wIso.x, y: wIso.y, radius: 72, color: '#ffbe55', flicker: 0.04 });
      }
    }
    for (const ev of this.activeScene.evidence || []) {
      if (cs.evidence.includes(ev.id)) continue;
      renderList.push({ kind: 'evidence', depth: ev.col + 0.5 + ev.row + 0.5, ev, def: this.assets.propsById[ev.id] });
    }
    for (const coin of this.activeScene.coins || []) {
      if (cs.collectedCoins.includes(coin.id)) continue;
      renderList.push({ kind: 'coin', depth: coin.col + 0.5 + coin.row + 0.5, coin, def: this.assets.propsById['P-94'] });
    }
    for (const rt of this.npcRuntime) {
      if (rt.data.shadowCameo && !this.shadowState.visible) continue;
      renderList.push({ kind: 'npc', depth: rt.col + rt.row, rt });
    }
    for (const e of this.enemyRuntime) {
      renderList.push({ kind: 'enemy', depth: e.col + e.row, e });
    }
    if (this.exposedKiller) {
      const k = this.exposedKiller;
      renderList.push({ kind: 'enemy', depth: k.col + k.row, e: k });
      const kIso = this.gridToIso(k.col, k.row);
      lightSources.push({ x: kIso.x, y: kIso.y - 6, radius: 72, color: '#f87171', flicker: 0.09 });
    }
    for (const off of this.policeBackup) {
      renderList.push({ kind: 'enemy', depth: off.col + off.row, e: { ...off, state: 'chase' } });
      const oIso = this.gridToIso(off.col, off.row);
      lightSources.push({ x: oIso.x, y: oIso.y - 6, radius: 78, color: '#93c5fd', flicker: 0.04 });
    }
    renderList.push({ kind: 'player', depth: this.player.col + this.player.row });

    const pIso = this.gridToIso(this.player.col, this.player.row);
    const lVec = this.player.getLanternVector();
    const flareBoost = this.player.flareTimer > 0 ? 185 : 0;
    lightSources.push({ x: pIso.x, y: pIso.y - 6, radius: 66 + flareBoost, color: '#ffcf70', flicker: 0.06 });
    lightSources.push({ x: pIso.x + lVec.x * 42, y: pIso.y - 4 + lVec.y * 28, radius: 92, color: '#ffe08a', flicker: 0.05 });

    renderList.sort((a, b) => Math.abs(a.depth - b.depth) > 0.001 ? a.depth - b.depth : (a.kind === 'prop' ? -1 : 1));

    for (const item of renderList) {
      if (item.kind === 'prop') this._drawProp(ctx, item.p, item.def);
      else if (item.kind === 'evidence') this._drawEvidence(ctx, item.ev, item.def);
      else if (item.kind === 'coin') this._drawCoin(ctx, item.coin, item.def);
      else if (item.kind === 'npc') this._drawNpc(ctx, item.rt);
      else if (item.kind === 'enemy') this._drawEnemy(ctx, item.e);
      else if (item.kind === 'player') this._drawPlayer(ctx);
    }
    ctx.restore();

    this._renderLighting(ctx, lightSources);
    if (!this.activeInterior) this._renderWeather(ctx);
    if (this.fadeAlpha > 0.01) { ctx.fillStyle = `rgba(6, 9, 16, ${this.fadeAlpha})`; ctx.fillRect(0, 0, this.viewW, this.viewH); }
  }

  _drawProp(ctx, p, def) {
    const sheet = this.assets.images[def.sheet];
    if (!sheet) return;
    const r = def.spriteRect, sc = def.renderScale || 1.0;
    const fi = this.gridToIso(p.col + def.gridW, p.row + def.gridH);
    const ax = (def.anchorX !== undefined ? def.anchorX : r.w / 2) * sc;
    const ay = (def.anchorY !== undefined ? def.anchorY : r.h - 4) * sc;
    ctx.drawImage(sheet, r.x, r.y, r.w, r.h, fi.x - ax, fi.y - ay, r.w * sc, r.h * sc);
  }

  _drawEvidence(ctx, ev, def) {
    if (!def) return;
    const iso = this.gridToIso(ev.col + 0.5, ev.row + 0.5);
    const bob = Math.sin(this.time * 3.8 + ev.col) * 2.4;
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'evidence' && this.nearestInteractable.data.id === ev.id;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5 + ev.row);
    ctx.fillStyle = isNear ? 'rgba(253, 224, 71, 0.55)' : `rgba(251, 191, 36, ${0.18 + 0.2 * pulse})`;
    ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, isNear ? 16 : 11, isNear ? 8 : 5.5, 0, 0, Math.PI * 2); ctx.fill();
    if (this.assets.images.evidence) {
      const r = def.spriteRect;
      ctx.drawImage(this.assets.images.evidence, r.x, r.y, r.w, r.h, iso.x - 13, iso.y - 10 + bob, 26, 26);
    }
    const sp = 2.5 + pulse * 3;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(iso.x+10-sp, iso.y-6+bob); ctx.lineTo(iso.x+10+sp, iso.y-6+bob); ctx.moveTo(iso.x+10, iso.y-6+bob-sp); ctx.lineTo(iso.x+10, iso.y-6+bob+sp); ctx.stroke();
  }

  _drawCoin(ctx, coin, def) {
    const iso = this.gridToIso(coin.col + 0.5, coin.row + 0.5);
    const bob = Math.sin(this.time * 4.5 + coin.col) * 2;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
    ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
    if (this.assets.images.evidence && def) {
      const r = def.spriteRect;
      ctx.drawImage(this.assets.images.evidence, r.x, r.y, r.w, r.h, iso.x - 9, iso.y - 3 + bob, 18, 18);
    }
  }

  _drawNpc(ctx, rt) {
    const iso = this.gridToIso(rt.col, rt.row);
    const sheet = this.assets.images.npcs;
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'npc' && this.nearestInteractable.data.id === rt.data.id;
    if (isNear) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.88)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 16, 8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (!sheet || !rt.def) return;
    const ns = this.assets.spritesCatalog.npcSheet;
    const fw = ns.frameW, fh = ns.frameH, sc = ns.renderScale || 0.5;
    const back = rt.dir === 'NE' || rt.dir === 'NW';
    const flip = rt.dir === 'SW' || rt.dir === 'NW';
    const frameCol = rt.def.static ? 0 : (rt.moving ? (back ? (6 + (Math.floor(rt.animTime * 5) % 2)) : (2 + (Math.floor(rt.animTime * 6) % 4))) : (Math.floor(rt.animTime * 1.4 + rt.def.rowIndex) % 2));
    ctx.save();
    if (rt.data.shadowCameo) ctx.globalAlpha = 0.78;
    ctx.translate(iso.x, iso.y + 16);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(sheet, frameCol * fw, rt.def.rowIndex * fh, fw, fh, -(ns.anchorX * sc), -(ns.anchorY * sc), fw * sc, fh * sc);
    ctx.restore();
  }

  _drawEnemy(ctx, e) {
    const iso = this.gridToIso(e.col, e.row);
    const sheet = this.assets.images.npcs;
    if (!sheet || !e.def) return;
    const ns = this.assets.spritesCatalog.npcSheet;
    const fw = ns.frameW, fh = ns.frameH, sc = ns.renderScale || 0.5;
    const back = e.dir === 'NE' || e.dir === 'NW';
    const flip = e.dir === 'SW' || e.dir === 'NW';
    const frameCol = e.state === 'stunned' ? 0 : (back ? (6 + (Math.floor(e.animTime * 6) % 2)) : (2 + (Math.floor(e.animTime * 7) % 4)));
    ctx.save();
    ctx.translate(iso.x, iso.y + 16);
    if (flip) ctx.scale(-1, 1);
    if (e.state === 'stunned') ctx.globalAlpha = 0.75;
    ctx.drawImage(sheet, frameCol * fw, e.def.rowIndex * fh, fw, fh, -(ns.anchorX * sc), -(ns.anchorY * sc), fw * sc, fh * sc);
    ctx.restore();

    // Circling stun stars when blinded by Armand's Lantern Flare
    if (e.state === 'stunned') {
      ctx.fillStyle = '#fde047';
      for (let i = 0; i < 3; i++) {
        const a = this.time * 6 + i * 2.09;
        ctx.beginPath(); ctx.arc(iso.x + Math.cos(a) * 11, iso.y - 42 + Math.sin(a) * 4, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  _drawPlayer(ctx) {
    const iso = this.gridToIso(this.player.col, this.player.row);
    const sheet = this.assets.images.armand;
    const f = this.player.getDrawFrame();
    if (!sheet) return;
    ctx.save();
    if (this.player.invulnTimer > 0 && Math.floor(this.time * 16) % 2 === 0) ctx.globalAlpha = 0.5;
    const sc = f.renderScale;
    ctx.drawImage(sheet, f.colIdx * f.frameW, f.rowIdx * f.frameH, f.frameW, f.frameH, iso.x - f.anchorX * sc, iso.y - f.anchorY * sc + 16, f.frameW * sc, f.frameH * sc);
    ctx.restore();
  }

  _renderLighting(ctx, sources) {
    const lw = this.lightCanvas.width, lh = this.lightCanvas.height;
    const lctx = this.lightCtx;
    const sx = lw / this.viewW, sy = lh / this.viewH;
    lctx.clearRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = this.activeInterior
      ? (this.activeInterior.ambient || 'rgba(18, 12, 10, 0.44)')
      : ((this.currentCase.weather && this.currentCase.weather.ambient) || 'rgba(8, 10, 18, 0.74)');
    lctx.fillRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'destination-out';
    for (const s of sources) {
      const x = ((s.x - this.camX) * this.zoom + this.viewW / 2) * sx;
      const y = ((s.y - this.camY) * this.zoom + this.viewH / 2) * sy;
      const r = s.radius * this.zoom * (1 + Math.sin(this.time * 6.5 + s.x * 0.08) * s.flicker) * sx;
      const g = lctx.createRadialGradient(x, y, r * 0.08, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,0.98)'); g.addColorStop(0.55, 'rgba(0,0,0,0.58)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, y, r, 0, Math.PI * 2); lctx.fill();
    }
    ctx.drawImage(this.lightCanvas, 0, 0, this.viewW, this.viewH);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of sources) {
      const x = (s.x - this.camX) * this.zoom + this.viewW / 2;
      const y = (s.y - this.camY) * this.zoom + this.viewH / 2;
      const r = s.radius * this.zoom * 0.68;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, 'rgba(255, 200, 96, 0.24)'); g.addColorStop(0.5, 'rgba(245, 158, 11, 0.08)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      if (s.rotating) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(this.time * 0.8);
        const cone = ctx.createLinearGradient(0, 0, 200, 0);
        cone.addColorStop(0, 'rgba(254, 240, 138, 0.3)'); cone.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = cone; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(200, -38); ctx.lineTo(200, 38); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _renderWeather(ctx) {
    const fogStrength = (this.currentCase.weather && this.currentCase.weather.fog) || 0.14;
    for (const f of this.fogPuffs) {
      const g = ctx.createRadialGradient(f.x, f.y, 10, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(180, 198, 220, ${f.alpha * fogStrength * 1.9})`); g.addColorStop(1, 'rgba(180, 198, 220, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    const rainPower = (this.currentCase.weather && this.currentCase.weather.rain) || 0.8;
    ctx.strokeStyle = 'rgba(191, 219, 254, 0.3)'; ctx.lineWidth = 1; ctx.beginPath();
    const limit = Math.floor(this.rainDrops.length * Math.max(0.25, rainPower));
    for (let i = 0; i < limit; i++) {
      const d = this.rainDrops[i];
      ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.len * 0.24, d.y + d.len);
    }
    ctx.stroke();
  }
}
