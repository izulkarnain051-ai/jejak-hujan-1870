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
    this.rainSplashes = [];
    this.droplets = [];
    this.ripples = [];
    this.fogPuffs = [];
    this.lightningAlpha = 0;
    this.lightningTimer = 9 + Math.random() * 14;
    this.blackoutTimer = 11;
    this.blackoutActive = 0;
    this.rainStopped = false;
    this.gearsLocked = false;
    this.companion = null;
    this.shadowState = { visible: true, timer: 4.5 };
    this.nearestInteractable = null;

    this._initWeather();
    this._bindEvents();
    this.resize();
  }

  _initWeather() {
    this.rainDrops = [];
    for (let i = 0; i < 240; i++) {
      const layer = i < 110 ? 0 : (i < 195 ? 1 : 2); // 0: far mist, 1: mid, 2: close fast streak
      this.rainDrops.push({
        x: Math.random() * 1800,
        y: Math.random() * 1000,
        layer,
        len: layer === 0 ? (8 + Math.random() * 8) : (layer === 1 ? (14 + Math.random() * 12) : (22 + Math.random() * 16)),
        speed: layer === 0 ? (390 + Math.random() * 90) : (layer === 1 ? (560 + Math.random() * 140) : (780 + Math.random() * 180)),
        alpha: layer === 0 ? 0.14 : (layer === 1 ? 0.25 : 0.36)
      });
    }
    this.rainSplashes = [];
    this.droplets = [];
    this.fogPuffs = [];
    for (let i = 0; i < 14; i++) {
      this.fogPuffs.push({ x: Math.random() * 1600, y: Math.random() * 900, r: 95 + Math.random() * 130, vx: 12 + Math.random() * 15, alpha: 0.08 + Math.random() * 0.09 });
    }
  }

  onSenseTriggered() {
    this.flareWaves.push({ col: this.player.col, row: this.player.row, r: 10, maxR: 260, alpha: 0.85 });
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
    this.rainStopped = false;
    this.gearsLocked = false;
    this.blackoutTimer = 11 + Math.random() * 4;
    this.blackoutActive = 0;
    this._mountScene(caseData, caseData.spawn, true);
  }

  refreshCompanionSprite() {
    if (!this.currentCase || !this.currentCase.companionEnabled) { this.companion = null; return; }
    const compId = this.storage.data.companionId || 'COMP-HARITH';
    const def = this.assets.npcsById[compId];
    if (!def) return;
    if (this.companion) {
      this.companion.id = compId;
      this.companion.def = def;
    }
  }

  triggerCompanionState(stateName, durationSec = 0.75) {
    if (!this.companion || this.companion.captive) return;
    this.companion.state = stateName;
    this.companion.frameIdx = 0;
    this.companion.animTimer = 0;
    this.companion.holdTimer = durationSec;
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
    this.droplets = [];
    this.flareWaves = [];
    this.whistleWaves = [];
    this.policeBackup = [];
    this.solidBoxes = [];
    for (const p of scene.props || []) {
      if (p.elevY) continue; // Tabletop & wall-mounted props never block walking!
      const def = this.assets.propsById[p.id];
      if (def && def.solid) {
        this.solidBoxes.push({
          id: p.id,
          minC: p.col - 0.02, maxC: p.col + def.gridW + 0.02,
          minR: p.row - 0.02, maxR: p.row + def.gridH + 0.02
        });
      }
    }

    this.npcRuntime = (scene.npcs || []).map((npc) => ({
      data: npc,
      def: this.assets.npcsById[npc.id],
      col: npc.col, row: npc.row, dir: 'SE', wpIdx: 0,
      pauseTimer: 1.2 + Math.random() * 2.5,
      moving: false, animTime: Math.random() * 4,
      speed: npc.transit ? 1.15 : 0.88
    }));

    this.enemyRuntime = (scene.enemies || []).map((e) => ({
      data: e,
      def: this.assets.npcsById[e.type],
      col: e.col, row: e.row, dir: 'SE', wpIdx: 0,
      state: 'patrol', // patrol | alert | windup | stunned
      speed: e.speed || 1.12,
      windupTimer: 0, stunTimer: 0, cooldown: 0, animTime: Math.random() * 4
    }));

    this.player.reset(spawn, resetHp);

    // Spawn Companion Follow AI (or captive inside Babak 10 pelantar_gear)
    this.companion = null;
    if (this.currentCase && this.currentCase.companionEnabled) {
      const compId = this.storage.data.companionId || 'COMP-HARITH';
      const cDef = this.assets.npcsById[compId];
      if (cDef) {
        const cs = this.storage.getCaseState(this.currentCase.id);
        const kidnappedHere = this.currentCase.companionKidnapped && !cs.solved;
        if (!kidnappedHere) {
          const sx = Math.max(1.5, Math.min(scene.mapWidth - 1.5, this.player.col - 1.1));
          const sy = Math.max(1.5, Math.min(scene.mapHeight - 1.5, this.player.row + 1.0));
          this.companion = {
            id: compId, def: cDef, col: sx, row: sy, vx: 0, vy: 0, dir: 'NE',
            state: 'idle', frameIdx: 0, animTimer: 0, walkCycle: 0,
            holdTimer: 0, splashTimer: 0, moving: false, animTime: 0, captive: false, dangerAlert: false
          };
        } else if (this.activeInterior && this.activeInterior.id === 'pelantar_gear') {
          this.companion = {
            id: compId, def: cDef, col: 6.5, row: 3.2, vx: 0, vy: 0, dir: 'SW',
            state: 'captive', frameIdx: 0, animTimer: 0, walkCycle: 0,
            holdTimer: 0, splashTimer: 0, moving: false, animTime: 0, captive: true, dangerAlert: false
          };
        }
      }
    }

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

  spawnRipple(col, row, isBlood = false, maxR = 16) {
    if (this.ripples.length > 42) this.ripples.shift();
    this.ripples.push({ col, row, r: 1.5, maxR, alpha: 0.82, isBlood });
  }

  spawnPuddleSplash(col, row, isBlood = false) {
    this.spawnRipple(col, row, isBlood, 18);
    this.spawnRipple(col + (Math.random() - 0.5) * 0.12, row + (Math.random() - 0.5) * 0.12, isBlood, 12);
    for (let i = 0; i < 6; i++) {
      if (this.droplets.length > 60) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = 22 + Math.random() * 28;
      this.droplets.push({
        col, row, z: 2,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.5,
        vz: 42 + Math.random() * 30,
        ox: 0, oy: 0, life: 0.42, isBlood
      });
    }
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
    if (this.companion) {
      list.push({
        type: 'companion',
        col: this.companion.col,
        row: this.companion.row,
        data: this.companion,
        radius: this.companion.captive ? 1.85 : 1.35
      });
    }
    return list;
  }

  findNearestInteractable() {
    let bestPrimary = null, bestPrimaryDist = Infinity;
    let bestComp = null, bestCompDist = Infinity;
    for (const item of this.getInteractables()) {
      const d = Math.hypot(item.col - this.player.col, item.row - this.player.row);
      if (d <= item.radius) {
        if (item.type === 'companion' && !item.data.captive) {
          if (d < bestCompDist) { bestComp = item; bestCompDist = d; }
        } else if (d < bestPrimaryDist) {
          bestPrimary = item; bestPrimaryDist = d;
        }
      }
    }
    return bestPrimary || bestComp;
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
      const eff = (item.type === 'companion' && !item.data.captive) ? d + 0.12 : d;
      if (eff < bestDist) { clicked = item; bestDist = eff; }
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
    if (item.type === 'evidence') { this.player.triggerState('inspect', 0.55); this.triggerCompanionState('inspect', 0.65); if (this.callbacks.onEvidencePickup) this.callbacks.onEvidencePickup(item.data); }
    else if (item.type === 'coin') { this.player.triggerState('inspect', 0.35); if (this.callbacks.onCoinPickup) this.callbacks.onCoinPickup(item.data); }
    else if (item.type === 'npc') { if (this.callbacks.onNpcInteract) this.callbacks.onNpcInteract(item.data); }
    else if (item.type === 'companion') { if (this.callbacks.onCompanionInteract) this.callbacks.onCompanionInteract(item.data); }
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
      const wps = rt.data.waypoints || rt.data.patrol;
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

      if (e.data.suspicious) {
        if (e.state === 'windup') {
          e.windupTimer -= dt;
          e.dir = (pdx + pdy) < 0 ? ((pdx - pdy) < 0 ? 'NW' : 'NE') : ((pdx - pdy) < 0 ? 'SW' : 'SE');
          if (e.windupTimer <= 0) {
            if (pdist <= 1.45) {
              if (this.player.takeDamage(1)) {
                this.triggerScreenShake(0.28);
                if (this.callbacks.onPlayerHurt) this.callbacks.onPlayerHurt(this.player.hp, e.data.name);
              }
            }
            e.cooldown = 2.6;
            e.state = 'patrol';
          }
          continue;
        }
        if (pdist <= 2.3 && e.cooldown <= 0) {
          e.state = 'alert';
          if (pdist <= 1.32) {
            e.state = 'windup';
            e.windupTimer = 1.05;
          } else {
            const step = e.speed * 0.92 * dt;
            const nc = e.col + (pdx / (pdist || 1)) * step;
            const nr = e.row + (pdy / (pdist || 1)) * step;
            if (this.isWalkable(nc, e.row, 0.22)) e.col = nc;
            if (this.isWalkable(e.col, nr, 0.22)) e.row = nr;
            e.dir = (pdx + pdy) < 0 ? ((pdx - pdy) < 0 ? 'NW' : 'NE') : ((pdx - pdy) < 0 ? 'SW' : 'SE');
          }
          continue;
        }
        // Calm visible patrol outside 2.3 tiles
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

      if (e.data.passive) {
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

  triggerClocktowerVictory(caseData) {
    this.gearsLocked = true;
    this.rainStopped = true;
    this.assets.playSfx('gear_lock');
    setTimeout(() => this.assets.playSfx('chime_midnight'), 260);
    this.triggerScreenShake(0.45);
    if (this.companion) {
      this.companion.captive = false;
      this.companion.state = 'alert';
      this.companion.holdTimer = 1.8;
    }
    this.exposeKiller(caseData);
    if (this.exposedKiller) {
      this.exposedKiller.state = 'arrested';
      this.arrestHoldTimer = 2.4;
    }
  }

  _dir8FromDelta(dc, dr) {
    const isoX = dc - dr;
    const isoY = dc + dr;
    const len = Math.hypot(isoX, isoY) || 1;
    const nx = isoX / len, ny = isoY / len;
    const rx = Math.abs(nx) > 0.38 ? Math.sign(nx) : 0;
    const ry = Math.abs(ny) > 0.38 ? Math.sign(ny) : 0;
    if (rx === 0 && ry < 0) return 'N';
    if (rx > 0 && ry < 0) return 'NE';
    if (rx > 0 && ry === 0) return 'E';
    if (rx > 0 && ry > 0) return 'SE';
    if (rx === 0 && ry > 0) return 'S';
    if (rx < 0 && ry > 0) return 'SW';
    if (rx < 0 && ry === 0) return 'W';
    if (rx < 0 && ry < 0) return 'NW';
    return null;
  }

  _updateCompanion(dt) {
    const c = this.companion;
    if (!c) return;
    c.animTime += dt;
    if (c.splashTimer > 0) c.splashTimer = Math.max(0, c.splashTimer - dt);
    if (c.holdTimer > 0) c.holdTimer = Math.max(0, c.holdTimer - dt);

    const csSpec = this.assets.spritesCatalog && this.assets.spritesCatalog.companionSheet;
    const stepAnim = (stateName) => {
      if (c.state !== stateName) {
        c.state = stateName;
        c.frameIdx = 0;
        c.animTimer = 0;
      }
      if (!csSpec) return;
      const anim = csSpec.animations[c.state] || csSpec.animations.idle;
      c.animTimer += dt * 1000;
      if (c.animTimer >= anim.frameMs) {
        c.animTimer -= anim.frameMs;
        if (anim.loop) c.frameIdx = (c.frameIdx + 1) % anim.cols.length;
        else c.frameIdx = Math.min(c.frameIdx + 1, anim.cols.length - 1);
      }
    };

    if (c.captive) {
      c.moving = false;
      c.vx = 0;
      c.vy = 0;
      const dx = this.player.col - c.col, dy = this.player.row - c.row;
      const faceDir = this._dir8FromDelta(dx, dy);
      if (faceDir) c.dir = faceDir;
      stepAnim('captive');
      return;
    }

    // Check nearby hostile threat so companion turns & raises alert pose
    let threatTarget = null;
    if (this.exposedKiller && this.exposedKiller.state !== 'arrested') {
      threatTarget = this.exposedKiller;
    } else {
      let bestTd = 4.9;
      for (const e of this.enemyRuntime) {
        if (e.state === 'chase' || e.state === 'windup' || e.state === 'alert') {
          const td = Math.hypot(e.col - c.col, e.row - c.row);
          if (td < bestTd) { bestTd = td; threatTarget = e; }
        }
      }
    }
    c.dangerAlert = Boolean(threatTarget);

    if (this.locked || this.fadeDir !== 0) {
      c.moving = false;
      c.vx = 0;
      c.vy = 0;
      if (this.talkingNpcId) {
        const talkNpc = this.npcRuntime.find((n) => n.data.id === this.talkingNpcId);
        if (talkNpc) {
          const fd = this._dir8FromDelta(talkNpc.col - c.col, talkNpc.row - c.row);
          if (fd) c.dir = fd;
        }
      }
      stepAnim(c.holdTimer > 0 ? c.state : 'idle');
      return;
    }

    const dx = this.player.col - c.col;
    const dy = this.player.row - c.row;
    const dist = Math.hypot(dx, dy);
    const wantFollow = dist > 1.55 && this.player.state !== 'inspect';

    let targetVx = 0, targetVy = 0;
    if (wantFollow) {
      const sp = Math.min(2.55, 1.35 + (dist - 1.5) * 1.15);
      const ux = dx / (dist || 1), uy = dy / (dist || 1);
      targetVx = ux * sp;
      targetVy = uy * sp;
      if (dist > 6.8) {
        c.col = this.player.col - ux * 1.5;
        c.row = this.player.row - uy * 1.5;
      }
    }

    const blend = 1 - Math.exp(-dt * (wantFollow ? 10.5 : 13.0));
    c.vx += (targetVx - c.vx) * blend;
    c.vy += (targetVy - c.vy) * blend;
    if (!wantFollow && Math.hypot(c.vx, c.vy) < 0.04) {
      c.vx = 0;
      c.vy = 0;
    }

    const curSpd = Math.hypot(c.vx, c.vy);
    if (curSpd > 0.07) {
      c.moving = true;
      c.walkCycle += dt * (4.2 + curSpd * 1.45);
      const nc = c.col + c.vx * dt;
      const nr = c.row + c.vy * dt;
      let moved = false;
      if (this.isWalkable(nc, c.row, 0.16)) { c.col = nc; moved = true; } else c.vx = 0;
      if (this.isWalkable(c.col, nr, 0.16)) { c.row = nr; moved = true; } else c.vy = 0;

      const moveDir = this._dir8FromDelta(c.vx || dx, c.vy || dy);
      if (moveDir) c.dir = moveDir;

      if (moved) {
        const tile = this.getTileAt(c.col, c.row);
        if (tile && (tile.effect === 'ripple' || tile.effect === 'blood_ripple') && c.splashTimer <= 0) {
          c.splashTimer = 0.28;
          this.spawnPuddleSplash(c.col, c.row, tile.effect === 'blood_ripple');
        }
      }
      stepAnim('walk');
    } else {
      c.moving = false;
      if (threatTarget) {
        const td = this._dir8FromDelta(threatTarget.col - c.col, threatTarget.row - c.row);
        if (td) c.dir = td;
        stepAnim('alert');
      } else if (c.holdTimer > 0) {
        stepAnim(c.state);
      } else if (this.player.state === 'inspect') {
        const fd = this._dir8FromDelta(dx, dy);
        if (fd) c.dir = fd;
        stepAnim('inspect');
      } else if (this.player.state === 'accuse') {
        c.dir = this.player.dir || c.dir;
        stepAnim('alert');
      } else {
        stepAnim('idle');
      }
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
    this._updateCompanion(dt);
    this._updateNpcs(dt);
    this._updateEnemies(dt);
    if (!this.locked && this.fadeDir === 0) {
      this._updateExposedKiller(dt);
      this._updatePoliceBackup(dt);
    }

    const targetIso = this.gridToIso(this.player.col, this.player.row);
    const lerp = 1 - Math.exp(-dt * 6.5);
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
      r.r += dt * 22; r.alpha -= dt * 0.92;
      if (r.alpha <= 0 || r.r >= r.maxR) this.ripples.splice(i, 1);
    }

    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life -= dt;
      d.ox += d.vx * dt;
      d.oy += d.vy * dt;
      d.z += d.vz * dt;
      d.vz -= 210 * dt;
      if (d.z < 0) { d.z = 0; d.life = 0; }
      if (d.life <= 0) this.droplets.splice(i, 1);
    }

    // Subtle ambient rain ripples on visible puddles (stops when Babak 10 clears at midnight)
    if (!this.activeInterior && !this.rainStopped && Math.random() < dt * 8.0) {
      const rc = Math.floor(this.player.col + (Math.random() - 0.5) * 14);
      const rr = Math.floor(this.player.row + (Math.random() - 0.5) * 14);
      const t = this.getTileAt(rc, rr);
      if (t && (t.effect === 'ripple' || t.effect === 'blood_ripple')) {
        this.spawnRipple(rc + 0.25 + Math.random() * 0.5, rr + 0.25 + Math.random() * 0.5, t.effect === 'blood_ripple', 10);
      }
    }

    // Babak 9 thunderstorm gaslamp blackout pulses
    if (this.currentCase && this.currentCase.powerBlackout) {
      if (this.blackoutActive > 0) {
        this.blackoutActive = Math.max(0, this.blackoutActive - dt);
      } else {
        this.blackoutTimer -= dt;
        if (this.blackoutTimer <= 0) {
          this.blackoutActive = 2.1;
          this.blackoutTimer = 12 + Math.random() * 6;
          this.lightningAlpha = 0.26;
        }
      }
    } else {
      this.blackoutActive = 0;
    }

    this.shadowState.timer -= dt;
    if (this.shadowState.timer <= 0) {
      this.shadowState.visible = !this.shadowState.visible;
      this.shadowState.timer = this.shadowState.visible ? 4.0 : 8.5;
    }

    if (!this.activeInterior && !this.rainStopped) {
      for (const d of this.rainDrops) {
        d.x -= d.speed * 0.24 * dt; d.y += d.speed * dt;
        if (d.y > this.viewH + 30 || d.x < -40) {
          if (d.layer === 1 && Math.random() < 0.22 && this.rainSplashes.length < 32) {
            this.rainSplashes.push({ x: Math.max(0, Math.min(this.viewW, d.x)), y: Math.random() * this.viewH, life: 0.22 });
          }
          d.x = Math.random() * (this.viewW + 240);
          d.y = -20 - Math.random() * 140;
        }
      }
      for (let i = this.rainSplashes.length - 1; i >= 0; i--) {
        this.rainSplashes[i].life -= dt;
        if (this.rainSplashes[i].life <= 0) this.rainSplashes.splice(i, 1);
      }
      for (const f of this.fogPuffs) {
        f.x += f.vx * dt;
        if (f.x - f.r > this.viewW) { f.x = -f.r; f.y = Math.random() * this.viewH; }
      }
      // Subtle occasional Victorian distant thunderbolt flash
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningAlpha = 0.22;
        this.lightningTimer = 14 + Math.random() * 18;
      }
    }
    if (this.lightningAlpha > 0) this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 1.4);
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
    ctx.translate(this.viewW / 2 + shX, this.viewH / 2 + shY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    // Viewport-culled seamless tiles (no Math.round jitter, +0.8px overlap kills hairline seams!)
    const padX = (this.viewW / (2 * this.zoom)) + TILE_W * 2;
    const padY = (this.viewH / (2 * this.zoom)) + TILE_H * 4;
    for (let r = 0; r < this.activeScene.mapHeight; r++) {
      for (let c = 0; c < this.activeScene.mapWidth; c++) {
        const iso = this.gridToIso(c, r);
        if (Math.abs(iso.x - this.camX) > padX || Math.abs(iso.y - this.camY) > padY) continue;
        const tid = this.activeScene.tiles[r][c];
        const tDef = this.assets.tilesById[tid];
        if (tileSheet && tDef) {
          ctx.drawImage(
            tileSheet,
            (tDef.index % 6) * SRC_TILE_W,
            Math.floor(tDef.index / 6) * SRC_TILE_H,
            SRC_TILE_W, SRC_TILE_H,
            iso.x - TILE_W / 2 - 0.4,
            iso.y - (tDef.elevation || 0) * 0.5 - 0.4,
            TILE_W + 0.8, 40.8
          );
        }
        // Subtle live shimmer on wet puddles
        if (tid === 'TL-03' || tid === 'TL-04') {
          const shim = 0.08 + 0.08 * Math.sin(this.time * 3.1 + c * 1.7 + r * 2.3);
          ctx.fillStyle = tid === 'TL-03' ? `rgba(186, 230, 253, ${shim})` : `rgba(248, 113, 113, ${shim})`;
          ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 17, 8, 0, 0, Math.PI * 2); ctx.fill();
        }
        if (tid === 'TL-24') {
          const pulse = 0.45 + 0.4 * Math.sin(this.time * 4.5);
          ctx.strokeStyle = cs.solved ? `rgba(251, 191, 36, ${pulse})` : 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = cs.solved ? 2.2 : 1;
          ctx.beginPath(); ctx.moveTo(iso.x, iso.y+2); ctx.lineTo(iso.x+28, iso.y+16); ctx.lineTo(iso.x, iso.y+30); ctx.lineTo(iso.x-28, iso.y+16); ctx.closePath(); ctx.stroke();
        }
      }
    }

    // Footprints, water ripples & splashing droplets
    for (const fp of this.player.footprints) {
      const iso = this.gridToIso(fp.col, fp.row);
      ctx.fillStyle = `rgba(18, 12, 8, ${(fp.life / fp.maxLife) * 0.52})`;
      ctx.fillRect(iso.x - 3, iso.y + 15, 2.5, 2.5); ctx.fillRect(iso.x + 1, iso.y + 17, 2.5, 2.5);
    }
    for (const rp of this.ripples) {
      const iso = this.gridToIso(rp.col, rp.row);
      ctx.strokeStyle = rp.isBlood ? `rgba(220, 38, 38, ${rp.alpha})` : `rgba(186, 230, 253, ${rp.alpha})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, rp.r, rp.r * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (const d of this.droplets) {
      const iso = this.gridToIso(d.col, d.row);
      ctx.fillStyle = d.isBlood ? `rgba(248, 113, 113, ${Math.min(1, d.life * 2.5)})` : `rgba(219, 234, 254, ${Math.min(1, d.life * 2.5)})`;
      ctx.beginPath(); ctx.arc(iso.x + d.ox, iso.y + 15 + d.oy - d.z * 0.4, 1.5, 0, Math.PI * 2); ctx.fill();
    }

    // Lantern flare & Detective Sense shockwave rings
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

    // Visible Syndicate lurkers & active danger rings
    for (const e of this.enemyRuntime) {
      if (e.data.passive) continue;
      const iso = this.gridToIso(e.col, e.row);
      if (e.state === 'windup') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.34)';
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.96)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 36, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (e.state === 'alert' || e.state === 'chase') {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 20, 10, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (e.data.suspicious) {
        const p = 0.45 + 0.3 * Math.sin(this.time * 3.8 + e.col);
        ctx.strokeStyle = this.player.senseTimer > 0 ? `rgba(248, 113, 113, ${0.88})` : `rgba(217, 119, 6, ${0.42 * p})`;
        ctx.lineWidth = this.player.senseTimer > 0 ? 2 : 1.3;
        ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 17, 8.5, 0, 0, Math.PI * 2); ctx.stroke();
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

    // Detective Sense (DERIA [Q]) glowing golden trails to clues, doors & threats!
    const pIso = this.gridToIso(this.player.col, this.player.row);
    if (this.player.senseTimer > 0) {
      const sPulse = 0.55 + 0.35 * Math.sin(this.time * 5.2);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = -this.time * 28;
      for (const ev of this.activeScene.evidence || []) {
        if (cs.evidence.includes(ev.id)) continue;
        const tIso = this.gridToIso(ev.col + 0.5, ev.row + 0.5);
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.72 * sPulse})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(pIso.x, pIso.y + 12); ctx.lineTo(tIso.x, tIso.y + 12); ctx.stroke();
      }
      for (const d of (!this.activeInterior ? (this.activeScene.doors || []) : [])) {
        const tIso = this.gridToIso(d.col + 0.5, d.row + 0.5);
        ctx.strokeStyle = `rgba(147, 197, 253, ${0.52 * sPulse})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(pIso.x, pIso.y + 12); ctx.lineTo(tIso.x, tIso.y + 12); ctx.stroke();
      }
      for (const e of this.enemyRuntime) {
        if (!e.data.suspicious) continue;
        const tIso = this.gridToIso(e.col, e.row);
        ctx.strokeStyle = `rgba(248, 113, 113, ${0.65 * sPulse})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(pIso.x, pIso.y + 12); ctx.lineTo(tIso.x, tIso.y + 12); ctx.stroke();
      }
      ctx.restore();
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
      const isTop = Boolean(p.elevY);
      renderList.push({
        kind: 'prop',
        minC: isTop ? p.col + 0.1 : p.col,
        maxC: isTop ? p.col + 0.9 : p.col + def.gridW,
        minR: isTop ? p.row + 0.1 : p.row,
        maxR: isTop ? p.row + 0.9 : p.row + def.gridH,
        layer: isTop ? 1 : 0,
        sortKey: (p.col + def.gridW + p.row + def.gridH) + (isTop ? 0.5 : 0),
        p, def
      });
      if (def.light) {
        const lIso = this.gridToIso(p.col + def.gridW * 0.5, p.row + def.gridH * 0.5);
        lightSources.push({ x: lIso.x, y: lIso.y + 12 + (def.light.offsetY || 0) * 0.5 - (p.elevY || 0), radius: def.light.radius * 1.15, color: def.light.color, flicker: def.light.flicker || 0, rotating: def.light.rotating });
      }
      if (['P-01','P-02','P-03','P-09','P-10'].includes(p.id)) {
        const wIso = this.gridToIso(p.col + def.gridW * 0.5, p.row + def.gridH + 0.35);
        lightSources.push({ x: wIso.x, y: wIso.y, radius: 72, color: '#ffbe55', flicker: 0.04 });
      }
    }
    for (const ev of this.activeScene.evidence || []) {
      if (cs.evidence.includes(ev.id)) continue;
      renderList.push({ kind: 'evidence', minC: ev.col + 0.3, maxC: ev.col + 0.7, minR: ev.row + 0.3, maxR: ev.row + 0.7, layer: 0, sortKey: ev.col + ev.row + 1.0, ev, def: this.assets.propsById[ev.id] });
    }
    for (const coin of this.activeScene.coins || []) {
      if (cs.collectedCoins.includes(coin.id)) continue;
      renderList.push({ kind: 'coin', minC: coin.col + 0.3, maxC: coin.col + 0.7, minR: coin.row + 0.3, maxR: coin.row + 0.7, layer: 0, sortKey: coin.col + coin.row + 1.0, coin, def: this.assets.propsById['P-94'] });
    }
    for (const rt of this.npcRuntime) {
      if (rt.data.shadowCameo && !this.shadowState.visible) continue;
      renderList.push({ kind: 'npc', minC: rt.col - 0.18, maxC: rt.col + 0.18, minR: rt.row - 0.18, maxR: rt.row + 0.18, layer: 0, sortKey: rt.col + rt.row, rt });
    }
    for (const e of this.enemyRuntime) {
      renderList.push({ kind: 'enemy', minC: e.col - 0.18, maxC: e.col + 0.18, minR: e.row - 0.18, maxR: e.row + 0.18, layer: 0, sortKey: e.col + e.row, e });
    }
    if (this.exposedKiller) {
      const k = this.exposedKiller;
      renderList.push({ kind: 'enemy', minC: k.col - 0.18, maxC: k.col + 0.18, minR: k.row - 0.18, maxR: k.row + 0.18, layer: 0, sortKey: k.col + k.row, e: k });
      const kIso = this.gridToIso(k.col, k.row);
      lightSources.push({ x: kIso.x, y: kIso.y - 6, radius: 72, color: '#f87171', flicker: 0.09 });
    }
    for (const off of this.policeBackup) {
      renderList.push({ kind: 'enemy', minC: off.col - 0.18, maxC: off.col + 0.18, minR: off.row - 0.18, maxR: off.row + 0.18, layer: 0, sortKey: off.col + off.row, e: { ...off, state: 'chase' } });
      const oIso = this.gridToIso(off.col, off.row);
      lightSources.push({ x: oIso.x, y: oIso.y - 6, radius: 78, color: '#93c5fd', flicker: 0.04 });
    }
    if (this.companion) {
      const cp = this.companion;
      renderList.push({ kind: 'companion', minC: cp.col - 0.18, maxC: cp.col + 0.18, minR: cp.row - 0.18, maxR: cp.row + 0.18, layer: 0, sortKey: cp.col + cp.row, cp });
      const cIso = this.gridToIso(cp.col, cp.row);
      const csSpec = this.assets.spritesCatalog && this.assets.spritesCatalog.companionSheet;
      const cMeta = csSpec && csSpec.companions && csSpec.companions[cp.id];
      const hasLantern = cMeta ? cMeta.hasLantern : (cp.id === 'COMP-HARITH');
      if (cp.captive) {
        const dp = 0.55 + 0.35 * Math.sin(this.time * 6.5);
        ctx.strokeStyle = `rgba(248, 113, 113, ${dp})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.ellipse(cIso.x, cIso.y + 16, 22, 11, 0, 0, Math.PI * 2); ctx.stroke();
        lightSources.push({ x: cIso.x, y: cIso.y - 6, radius: 85, color: '#fca5a5', flicker: 0.08, isPlayer: true });
      } else {
        ctx.strokeStyle = cp.dangerAlert ? 'rgba(251, 191, 36, 0.65)' : 'rgba(110, 231, 183, 0.38)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(cIso.x, cIso.y + 16, 14, 7, 0, 0, Math.PI * 2); ctx.stroke();
        lightSources.push({
          x: cIso.x, y: cIso.y - 6,
          radius: hasLantern ? 66 : 56,
          color: hasLantern ? '#ffd584' : '#a7f3d0',
          flicker: hasLantern ? 0.05 : 0.03,
          isPlayer: true
        });
      }
    }
    renderList.push({ kind: 'player', minC: this.player.col - 0.18, maxC: this.player.col + 0.18, minR: this.player.row - 0.18, maxR: this.player.row + 0.18, layer: 0, sortKey: this.player.col + this.player.row });

    const lVec = this.player.getLanternVector();
    const flareBoost = this.player.flareTimer > 0 ? 185 : 0;
    const senseBoost = this.player.senseTimer > 0 ? 60 : 0;
    lightSources.push({ x: pIso.x, y: pIso.y - 6, radius: 68 + flareBoost + senseBoost, color: '#ffcf70', flicker: 0.06, isPlayer: true });
    lightSources.push({ x: pIso.x + lVec.x * 42, y: pIso.y - 4 + lVec.y * 28, radius: 96, color: '#ffe08a', flicker: 0.05, isPlayer: true });

    const sorted = this._sortRenderList(renderList);
    for (const item of sorted) {
      if (item.kind === 'prop') this._drawProp(ctx, item.p, item.def);
      else if (item.kind === 'evidence') this._drawEvidence(ctx, item.ev, item.def);
      else if (item.kind === 'coin') this._drawCoin(ctx, item.coin, item.def);
      else if (item.kind === 'npc') this._drawNpc(ctx, item.rt);
      else if (item.kind === 'companion') this._drawCompanion(ctx, item.cp);
      else if (item.kind === 'enemy') this._drawEnemy(ctx, item.e);
      else if (item.kind === 'player') this._drawPlayer(ctx);
    }
    ctx.restore();

    if (this.currentCase && this.currentCase.clocktowerGears) {
      this._renderClocktowerGears(ctx);
    }
    this._renderLighting(ctx, lightSources);
    if (!this.activeInterior && !this.rainStopped) this._renderWeather(ctx);
    if (this.lightningAlpha > 0.01) {
      ctx.fillStyle = `rgba(219, 234, 254, ${this.lightningAlpha})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    if (this.fadeAlpha > 0.01) { ctx.fillStyle = `rgba(6, 9, 16, ${this.fadeAlpha})`; ctx.fillRect(0, 0, this.viewW, this.viewH); }
  }

  _sortRenderList(list) {
    // True 2D isometric painter order: base sort by (layer, sortKey), then pairwise resolve
    // overlapping footprints so characters ALWAYS draw cleanly in front of buildings/tables behind them
    // and tabletop props (layer=1) ALWAYS draw cleanly on top of their tables!
    const arr = list.slice().sort((a, b) => (a.layer - b.layer) || (a.sortKey - b.sortKey));
    const n = arr.length;
    for (let pass = 0; pass < 3; pass++) {
      let swapped = false;
      for (let i = 0; i < n; i++) {
        const a = arr[i];
        if (a.layer > 0) continue;
        for (let j = i + 1; j < n; j++) {
          const b = arr[j];
          if (b.layer > 0) continue;
          // Is B strictly behind A on the isometric grid?
          const bBehindA = (b.maxC <= a.minC + 0.08 || b.maxR <= a.minR + 0.08);
          const aBehindB = (a.maxC <= b.minC + 0.08 || a.maxR <= b.minR + 0.08);
          if (bBehindA && !aBehindB && Math.abs(b.sortKey - a.sortKey) < 6.0) {
            arr[i] = b;
            arr[j] = a;
            swapped = true;
            break;
          }
        }
      }
      if (!swapped) break;
    }
    return arr;
  }

  _drawProp(ctx, p, def) {
    const sheet = this.assets.images[def.sheet];
    if (!sheet) return;
    const r = def.spriteRect;
    const sc = (def.renderScale || 1.0) * (p.scale || 1.0);
    const fi = this.gridToIso(p.col + def.gridW, p.row + def.gridH);
    const ax = (def.anchorX !== undefined ? def.anchorX : r.w / 2) * sc;
    const ay = (def.anchorY !== undefined ? def.anchorY : r.h - 4) * sc;
    const elev = p.elevY || 0;
    ctx.drawImage(sheet, r.x, r.y, r.w, r.h, fi.x - ax, fi.y - ay - elev, r.w * sc, r.h * sc);
  }

  _drawEvidence(ctx, ev, def) {
    if (!def) return;
    const iso = this.gridToIso(ev.col + 0.5, ev.row + 0.5);
    const bob = Math.sin(this.time * 3.8 + ev.col) * 2.4;
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'evidence' && this.nearestInteractable.data.id === ev.id;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5 + ev.row);
    const boost = this.player.senseTimer > 0 ? 0.35 : 0;
    ctx.fillStyle = isNear ? 'rgba(253, 224, 71, 0.6)' : `rgba(251, 191, 36, ${0.18 + 0.2 * pulse + boost})`;
    ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, isNear ? 16 : 11 + boost * 10, isNear ? 8 : 5.5 + boost * 5, 0, 0, Math.PI * 2); ctx.fill();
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
    const frameCol = rt.def.static ? 0 : (rt.moving ? (back ? (6 + (Math.floor(rt.animTime * 4.2) % 2)) : (2 + (Math.floor(rt.animTime * 5.0) % 4))) : (Math.floor(rt.animTime * 1.3 + rt.def.rowIndex) % 2));
    const bob = (!rt.def.static && rt.moving) ? Math.abs(Math.sin(rt.animTime * 6.5)) * 1.6 : Math.sin(rt.animTime * 2.1 + rt.def.rowIndex) * 0.4;
    const sway = (!rt.def.static && rt.moving) ? Math.sin(rt.animTime * 6.5) * 0.02 : 0;
    ctx.save();
    if (rt.data.shadowCameo) ctx.globalAlpha = 0.78;
    ctx.translate(iso.x, iso.y + 16 - bob);
    if (sway) ctx.rotate(sway);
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
    const frameCol = e.state === 'stunned' ? 0 : (back ? (6 + (Math.floor(e.animTime * 5.0) % 2)) : (2 + (Math.floor(e.animTime * 5.6) % 4)));
    const bob = e.state === 'stunned' ? 0 : Math.abs(Math.sin(e.animTime * 7.0)) * 1.7;
    const sway = e.state === 'stunned' ? 0 : Math.sin(e.animTime * 7.0) * 0.024;
    ctx.save();
    ctx.translate(iso.x, iso.y + 16 - bob);
    if (sway) ctx.rotate(sway);
    if (flip) ctx.scale(-1, 1);
    if (e.state === 'stunned') ctx.globalAlpha = 0.75;
    ctx.drawImage(sheet, frameCol * fw, e.def.rowIndex * fh, fw, fh, -(ns.anchorX * sc), -(ns.anchorY * sc), fw * sc, fh * sc);
    ctx.restore();

    // Clean alert '!' badge when suspicious lurker notices Armand nearby
    if (e.state === 'alert' || e.state === 'windup') {
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(iso.x, iso.y - 46, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', iso.x, iso.y - 45.5);
    }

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
    const isWalk = this.player.state === 'walk';
    const bob = isWalk ? Math.abs(Math.sin(this.player.walkCycle)) * 1.65 : Math.sin(this.time * 2.2) * 0.4;
    const sway = isWalk ? Math.sin(this.player.walkCycle) * 0.022 : 0;
    ctx.save();
    ctx.translate(iso.x, iso.y + 16 - bob);
    if (sway) ctx.rotate(sway);
    if (this.player.invulnTimer > 0 && Math.floor(this.time * 16) % 2 === 0) ctx.globalAlpha = 0.5;
    const sc = f.renderScale;
    ctx.drawImage(sheet, f.colIdx * f.frameW, f.rowIdx * f.frameH, f.frameW, f.frameH, -f.anchorX * sc, -f.anchorY * sc, f.frameW * sc, f.frameH * sc);
    ctx.restore();
  }

  _drawCompanion(ctx, cp) {
    const iso = this.gridToIso(cp.col, cp.row);
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'companion';
    if (isNear) {
      ctx.strokeStyle = cp.captive ? 'rgba(248, 113, 113, 0.95)' : 'rgba(110, 231, 183, 0.92)';
      ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.ellipse(iso.x, iso.y + 16, 17, 8.5, 0, 0, Math.PI * 2); ctx.stroke();
    }

    const compSheet = this.assets.images.companions;
    const csSpec = this.assets.spritesCatalog && this.assets.spritesCatalog.companionSheet;
    if (compSheet && csSpec && csSpec.companions[cp.id]) {
      const fw = csSpec.frameW, fh = csSpec.frameH, sc = csSpec.renderScale || 0.5;
      const baseRow = csSpec.companions[cp.id].baseRow;
      const dirOff = csSpec.directions[cp.dir] !== undefined ? csSpec.directions[cp.dir] : 4;
      const rowIdx = baseRow + dirOff;
      const anim = csSpec.animations[cp.state] || csSpec.animations.idle;
      const colIdx = anim.cols[Math.min(cp.frameIdx || 0, anim.cols.length - 1)];

      const isWalk = cp.state === 'walk' && cp.moving;
      const bob = cp.captive
        ? Math.sin(cp.animTime * 4.2) * 0.65
        : (isWalk ? Math.abs(Math.sin(cp.walkCycle)) * 1.65 : Math.sin(cp.animTime * 2.2) * 0.4);
      const sway = cp.captive
        ? Math.sin(cp.animTime * 5.0) * 0.014
        : (isWalk ? Math.sin(cp.walkCycle) * 0.022 : 0);

      ctx.save();
      ctx.translate(iso.x, iso.y + 16 - bob);
      if (sway) ctx.rotate(sway);
      ctx.drawImage(compSheet, colIdx * fw, rowIdx * fh, fw, fh, -(csSpec.anchorX * sc), -(csSpec.anchorY * sc), fw * sc, fh * sc);
      ctx.restore();
      return;
    }

    // Fallback to npcs.png if companions.png not loaded
    const sheet = this.assets.images.npcs;
    if (!sheet || !cp.def) return;
    const ns = this.assets.spritesCatalog.npcSheet;
    const fw = ns.frameW, fh = ns.frameH, sc = ns.renderScale || 0.5;
    const back = cp.dir === 'NE' || cp.dir === 'NW' || cp.dir === 'N';
    const flip = cp.dir === 'SW' || cp.dir === 'NW' || cp.dir === 'W';
    const frameCol = cp.moving ? (back ? (6 + (Math.floor(cp.animTime * 4.6) % 2)) : (2 + (Math.floor(cp.animTime * 5.2) % 4))) : (Math.floor(cp.animTime * 1.4) % 2);
    ctx.save();
    ctx.translate(iso.x, iso.y + 16);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(sheet, frameCol * fw, cp.def.rowIndex * fh, fw, fh, -(ns.anchorX * sc), -(ns.anchorY * sc), fw * sc, fh * sc);
    ctx.restore();
  }

  _renderClocktowerGears(ctx) {
    const drawGear = (gx, gy, outerR, teeth, speed, alpha) => {
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(this.gearsLocked ? 0.35 : this.time * speed);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = this.gearsLocked ? '#eab308' : '#c99b49';
      ctx.fillStyle = 'rgba(201, 155, 73, 0.08)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? outerR : outerR - 12;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, outerR * 0.62, 0, Math.PI * 2); ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18); ctx.lineTo(Math.cos(a) * outerR * 0.62, Math.sin(a) * outerR * 0.62); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    };
    drawGear(this.viewW * 0.14, this.viewH * 0.24, 96, 14, 0.18, this.activeInterior ? 0.28 : 0.16);
    drawGear(this.viewW * 0.87, this.viewH * 0.28, 118, 16, -0.14, this.activeInterior ? 0.28 : 0.15);
    drawGear(this.viewW * 0.78, this.viewH * 0.14, 62, 10, 0.26, this.activeInterior ? 0.22 : 0.12);
  }

  _renderLighting(ctx, sources) {
    const lw = this.lightCanvas.width, lh = this.lightCanvas.height;
    const lctx = this.lightCtx;
    const sx = lw / this.viewW, sy = lh / this.viewH;
    const isBlackout = this.blackoutActive > 0;
    lctx.clearRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = isBlackout
      ? 'rgba(4, 6, 12, 0.90)'
      : (this.activeInterior
        ? (this.activeInterior.ambient || 'rgba(18, 12, 10, 0.44)')
        : ((this.currentCase.weather && this.currentCase.weather.ambient) || 'rgba(8, 10, 18, 0.74)'));
    lctx.fillRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'destination-out';
    for (const s of sources) {
      const dim = (isBlackout && !s.isPlayer) ? 0.24 : 1.0;
      const x = ((s.x - this.camX) * this.zoom + this.viewW / 2) * sx;
      const y = ((s.y - this.camY) * this.zoom + this.viewH / 2) * sy;
      const r = s.radius * dim * this.zoom * (1 + Math.sin(this.time * 6.5 + s.x * 0.08) * s.flicker) * sx;
      if (r <= 1) continue;
      const g = lctx.createRadialGradient(x, y, r * 0.08, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,0.98)'); g.addColorStop(0.55, 'rgba(0,0,0,0.58)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, y, r, 0, Math.PI * 2); lctx.fill();
    }
    ctx.drawImage(this.lightCanvas, 0, 0, this.viewW, this.viewH);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of sources) {
      const dim = (isBlackout && !s.isPlayer) ? 0.2 : 1.0;
      const x = (s.x - this.camX) * this.zoom + this.viewW / 2;
      const y = (s.y - this.camY) * this.zoom + this.viewH / 2;
      const r = s.radius * dim * this.zoom * 0.68;
      if (r <= 1) continue;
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
    const rainPower = (this.currentCase.weather && this.currentCase.weather.rain) || 0.85;
    const limit = Math.floor(this.rainDrops.length * Math.max(0.3, rainPower));
    for (let layer = 0; layer < 3; layer++) {
      ctx.strokeStyle = layer === 0 ? 'rgba(186, 214, 245, 0.14)' : (layer === 1 ? 'rgba(205, 228, 255, 0.25)' : 'rgba(226, 240, 255, 0.36)');
      ctx.lineWidth = layer === 2 ? 1.45 : 1.0;
      ctx.beginPath();
      for (let i = 0; i < limit; i++) {
        const d = this.rainDrops[i];
        if (d.layer !== layer) continue;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * 0.24, d.y + d.len);
      }
      ctx.stroke();
    }
    // Screen-space micro splash pops
    for (const sp of this.rainSplashes) {
      const r = (1 - sp.life / 0.22) * 5.5 + 1.5;
      ctx.strokeStyle = `rgba(219, 234, 254, ${(sp.life / 0.22) * 0.4})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.ellipse(sp.x, sp.y, r, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
}
