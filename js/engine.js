// js/engine.js — Enjin 2:1 Isometrik HTML5 Canvas, Y-sorting, pencahayaan lampu gas & hujan 1870

export const TILE_W = 64;
export const TILE_H = 32;
export const CELL_H = 40;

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
    this.solidBoxes = [];
    this.camX = 0;
    this.camY = 0;
    this.zoom = 1.65;
    this.time = 0;
    this.rafId = null;
    this.lastTs = 0;
    this.locked = false;

    this.rainDrops = [];
    this.ripples = [];
    this.fogPuffs = [];
    this.shadowState = { visible: true, timer: 4, col: 13.8, row: 13.2 };
    this.transitNpcProgress = 0;
    this.hoverTarget = null;
    this.nearestInteractable = null;

    this._initWeather();
    this._bindEvents();
    this.resize();
  }

  _initWeather() {
    this.rainDrops = [];
    for (let i = 0; i < 160; i++) {
      this.rainDrops.push({
        x: Math.random() * 1400,
        y: Math.random() * 900,
        len: 10 + Math.random() * 14,
        speed: 480 + Math.random() * 240,
        alpha: 0.16 + Math.random() * 0.28
      });
    }
    this.fogPuffs = [];
    for (let i = 0; i < 14; i++) {
      this.fogPuffs.push({
        x: Math.random() * 1600,
        y: Math.random() * 900,
        r: 90 + Math.random() * 120,
        vx: 14 + Math.random() * 18,
        alpha: 0.08 + Math.random() * 0.1
      });
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.locked) return;
      this.assets.unlockAudio();
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this._handleCanvasTap(sx, sy);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.hoverTarget = this.screenToGrid(e.clientX - rect.left, e.clientY - rect.top);
    });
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

    // Responsive crisp pixel zoom
    if (w < 640) {
      this.zoom = 1.1;
    } else if (w < 1024) {
      this.zoom = 1.32;
    } else {
      this.zoom = 1.55;
    }

    this.lightCanvas.width = Math.max(1, Math.floor(w * 0.5));
    this.lightCanvas.height = Math.max(1, Math.floor(h * 0.5));
  }

  loadCase(caseData) {
    this.currentCase = caseData;
    this.ripples = [];
    this.solidBoxes = [];
    for (const p of caseData.props) {
      const def = this.assets.propsById[p.id];
      if (def && def.solid) {
        this.solidBoxes.push({
          id: p.id,
          minC: p.col + 0.08,
          maxC: p.col + def.gridW - 0.08,
          minR: p.row + 0.08,
          maxR: p.row + def.gridH - 0.08
        });
      }
    }
    this.player.reset(caseData.spawn);
    const iso = this.gridToIso(this.player.col, this.player.row);
    this.camX = iso.x;
    this.camY = iso.y - 24;
  }

  gridToIso(col, row) {
    return {
      x: (col - row) * (TILE_W / 2),
      y: (col + row) * (TILE_H / 2)
    };
  }

  screenToGrid(sx, sy) {
    const wx = (sx - this.viewW / 2) / this.zoom + this.camX;
    const wy = (sy - this.viewH / 2) / this.zoom + this.camY;
    const col = wx / TILE_W + wy / TILE_H;
    const row = wy / TILE_H - wx / TILE_W;
    return { col, row };
  }

  getTileAt(col, row) {
    if (!this.currentCase) return null;
    const c = Math.floor(col);
    const r = Math.floor(row);
    if (r < 0 || r >= this.currentCase.mapHeight || c < 0 || c >= this.currentCase.mapWidth) {
      return null;
    }
    const id = this.currentCase.tiles[r][c];
    return this.assets.tilesById[id] || null;
  }

  isWalkable(col, row, radius = 0.22) {
    if (!this.currentCase) return false;
    const checkPoints = [
      [col - radius, row - radius],
      [col + radius, row - radius],
      [col - radius, row + radius],
      [col + radius, row + radius]
    ];
    for (const [cx, cy] of checkPoints) {
      const t = this.getTileAt(cx, cy);
      if (!t || !t.walkable) return false;
    }
    for (const b of this.solidBoxes) {
      if (col + radius > b.minC && col - radius < b.maxC && row + radius > b.minR && row - radius < b.maxR) {
        return false;
      }
    }
    return true;
  }

  spawnRipple(col, row, isBlood = false) {
    if (this.ripples.length > 26 || Math.random() > 0.25) return;
    this.ripples.push({ col, row, r: 2, maxR: 15, alpha: 0.75, isBlood });
  }

  getInteractables() {
    if (!this.currentCase) return [];
    const cs = this.storage.getCaseState(this.currentCase.id);
    const list = [];

    for (const ev of this.currentCase.evidence) {
      if (!cs.evidence.includes(ev.id)) {
        list.push({ type: 'evidence', col: ev.col + 0.5, row: ev.row + 0.5, data: ev, radius: 1.55 });
      }
    }
    for (const coin of this.currentCase.coins || []) {
      if (!cs.collectedCoins.includes(coin.id)) {
        list.push({ type: 'coin', col: coin.col + 0.5, row: coin.row + 0.5, data: coin, radius: 1.4 });
      }
    }
    for (const npc of this.currentCase.npcs) {
      if (npc.shadowCameo && !this.shadowState.visible) continue;
      list.push({ type: 'npc', col: npc.col, row: npc.row, data: npc, radius: 1.75 });
    }
    if (cs.solved && this.currentCase.exitGate) {
      list.push({
        type: 'exit',
        col: this.currentCase.exitGate.col + 0.5,
        row: this.currentCase.exitGate.row + 0.5,
        data: this.currentCase.exitGate,
        radius: 1.75
      });
    }
    return list;
  }

  findNearestInteractable() {
    let best = null;
    let bestDist = Infinity;
    for (const item of this.getInteractables()) {
      const d = Math.hypot(item.col - this.player.col, item.row - this.player.row);
      if (d <= item.radius && d < bestDist) {
        best = item;
        bestDist = d;
      }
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
    // Prioritize direct tap on an evidence item, coin, NPC, or active exit gate
    let clicked = null;
    let bestDist = 1.15;
    for (const item of this.getInteractables()) {
      const d = Math.hypot(item.col - g.col, item.row - g.row);
      if (d < bestDist) {
        clicked = item;
        bestDist = d;
      }
    }
    if (clicked) {
      const playerDist = Math.hypot(clicked.col - this.player.col, clicked.row - this.player.row);
      if (playerDist <= clicked.radius + 0.25) {
        this._triggerInteraction(clicked);
      } else {
        this.player.setWalkTarget(clicked.col, clicked.row, () => this._triggerInteraction(clicked));
      }
      return;
    }

    // Clamp destination inside map bounds
    if (g.col >= 1 && g.col <= this.currentCase.mapWidth - 1 && g.row >= 1 && g.row <= this.currentCase.mapHeight - 1) {
      this.player.setWalkTarget(g.col, g.row);
    }
  }

  _triggerInteraction(item) {
    if (item.type === 'evidence') {
      this.player.triggerState('inspect', 0.55);
      if (this.callbacks.onEvidencePickup) this.callbacks.onEvidencePickup(item.data);
    } else if (item.type === 'coin') {
      this.player.triggerState('inspect', 0.35);
      if (this.callbacks.onCoinPickup) this.callbacks.onCoinPickup(item.data);
    } else if (item.type === 'npc') {
      if (this.callbacks.onNpcInteract) this.callbacks.onNpcInteract(item.data);
    } else if (item.type === 'exit') {
      if (this.callbacks.onExitGate) this.callbacks.onExitGate();
    }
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

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  update(dt) {
    this.time += dt;
    if (!this.currentCase) return;

    this.player.update(dt, this, this.locked);

    // Smooth camera follow
    const targetIso = this.gridToIso(this.player.col, this.player.row);
    const lerp = 1 - Math.exp(-dt * 6.5);
    this.camX += (targetIso.x - this.camX) * lerp;
    this.camY += ((targetIso.y - 24) - this.camY) * lerp;

    this.nearestInteractable = this.findNearestInteractable();
    if (this.callbacks.onNearestChange) {
      this.callbacks.onNearestChange(this.nearestInteractable);
    }

    // Update ambient ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.r += dt * 20;
      r.alpha -= dt * 0.9;
      if (r.alpha <= 0 || r.r >= r.maxR) this.ripples.splice(i, 1);
    }

    // Update NPC-30 cameo flicker
    this.shadowState.timer -= dt;
    if (this.shadowState.timer <= 0) {
      this.shadowState.visible = !this.shadowState.visible;
      this.shadowState.timer = this.shadowState.visible ? 3.5 : 8.5;
    }

    // Update transit NPC (NPC-27 Wanita Berpayung Hitam every 20s)
    this.transitNpcProgress = (this.transitNpcProgress + dt / 20) % 1;

    // Update rain streaks
    const rainPower = this.currentCase.weather ? this.currentCase.weather.rain : 0.8;
    for (const d of this.rainDrops) {
      d.x -= d.speed * 0.24 * dt;
      d.y += d.speed * dt;
      if (d.y > this.viewH + 30 || d.x < -40) {
        d.x = Math.random() * (this.viewW + 220);
        d.y = -20 - Math.random() * 140;
      }
      d.active = Math.random() < Math.max(0.25, rainPower);
    }

    // Update fog drifts
    for (const f of this.fogPuffs) {
      f.x += f.vx * dt;
      if (f.x - f.r > this.viewW) {
        f.x = -f.r;
        f.y = Math.random() * this.viewH;
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    if (!this.currentCase) return;

    const cs = this.storage.getCaseState(this.currentCase.id);
    const tileSheet = this.assets.images.tileset;

    ctx.save();
    ctx.translate(Math.round(this.viewW / 2), Math.round(this.viewH / 2));
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(this.camX), -Math.round(this.camY));

    // 1. Isometric floor tile layer
    for (let r = 0; r < this.currentCase.mapHeight; r++) {
      for (let c = 0; c < this.currentCase.mapWidth; c++) {
        const tid = this.currentCase.tiles[r][c];
        const tDef = this.assets.tilesById[tid];
        const iso = this.gridToIso(c, r);

        if (tileSheet && tDef) {
          const sx = (tDef.index % 6) * TILE_W;
          const sy = Math.floor(tDef.index / 6) * CELL_H;
          ctx.drawImage(tileSheet, sx, sy, TILE_W, CELL_H, iso.x - TILE_W / 2, iso.y - (tDef.elevation || 0), TILE_W, CELL_H);
        } else {
          ctx.fillStyle = (tDef && tDef.colors.top) || '#2b3544';
          ctx.beginPath();
          ctx.moveTo(iso.x, iso.y);
          ctx.lineTo(iso.x + 32, iso.y + 16);
          ctx.lineTo(iso.x, iso.y + 32);
          ctx.lineTo(iso.x - 32, iso.y + 16);
          ctx.closePath();
          ctx.fill();
        }

        // Subtle pulse on active TL-24 Exit Gate
        if (tid === 'TL-24') {
          const pulse = 0.45 + 0.35 * Math.sin(this.time * 4.5);
          ctx.strokeStyle = cs.solved ? `rgba(251, 191, 36, ${pulse})` : 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = cs.solved ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(iso.x, iso.y + 2);
          ctx.lineTo(iso.x + 28, iso.y + 16);
          ctx.lineTo(iso.x, iso.y + 30);
          ctx.lineTo(iso.x - 28, iso.y + 16);
          ctx.closePath();
          ctx.stroke();
        }

        // Animated water shimmer on TL-21
        if (tid === 'TL-21' && ((c + r) % 2 === 0)) {
          const wave = Math.sin(this.time * 2 + c + r) * 3;
          ctx.fillStyle = 'rgba(147, 197, 253, 0.16)';
          ctx.fillRect(iso.x - 10 + wave, iso.y + 14, 16, 1.5);
        }
      }
    }

    // 2. Mud footprints on TL-12
    for (const fp of this.player.footprints) {
      const iso = this.gridToIso(fp.col, fp.row);
      ctx.fillStyle = `rgba(18, 12, 8, ${(fp.life / fp.maxLife) * 0.5})`;
      ctx.fillRect(iso.x - 3, iso.y + 15, 2.5, 2.5);
      ctx.fillRect(iso.x + 1, iso.y + 17, 2.5, 2.5);
    }

    // 3. Puddle ripples on TL-03 / TL-04
    for (const rp of this.ripples) {
      const iso = this.gridToIso(rp.col, rp.row);
      ctx.strokeStyle = rp.isBlood
        ? `rgba(185, 28, 28, ${rp.alpha})`
        : `rgba(147, 197, 253, ${rp.alpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(iso.x, iso.y + 16, rp.r, rp.r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Proximity hover highlight
    if (this.player.target) {
      const tIso = this.gridToIso(this.player.target.col, this.player.target.row);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(tIso.x, tIso.y + 14, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 5. Build Y-sorted render list (props, evidence, coins, NPCs, player)
    const renderList = [];
    const lightSources = [];

    for (const p of this.currentCase.props) {
      const def = this.assets.propsById[p.id];
      if (!def) continue;
      const frontCol = p.col + def.gridW;
      const frontRow = p.row + def.gridH;
      const depth = frontCol + frontRow;
      renderList.push({ kind: 'prop', depth, p, def });

      if (def.light) {
        const lIso = this.gridToIso(p.col + def.gridW * 0.5, p.row + def.gridH * 0.5);
        lightSources.push({
          x: lIso.x,
          y: lIso.y + 12 + (def.light.offsetY || 0) * 0.55,
          radius: def.light.radius,
          color: def.light.color,
          flicker: def.light.flicker || 0,
          rotating: def.light.rotating
        });
      }
    }

    // Primary evidence items
    for (const ev of this.currentCase.evidence) {
      if (cs.evidence.includes(ev.id)) continue;
      renderList.push({
        kind: 'evidence',
        depth: ev.col + 0.5 + ev.row + 0.5,
        ev,
        def: this.assets.propsById[ev.id]
      });
    }

    // Collectible gold coins (P-94)
    for (const coin of this.currentCase.coins || []) {
      if (cs.collectedCoins.includes(coin.id)) continue;
      renderList.push({
        kind: 'coin',
        depth: coin.col + 0.5 + coin.row + 0.5,
        coin,
        def: this.assets.propsById['P-94']
      });
    }

    // NPCs
    for (const npc of this.currentCase.npcs) {
      const nDef = this.assets.npcsById[npc.id];
      if (!nDef) continue;
      let nc = npc.col;
      let nr = npc.row;
      if (npc.shadowCameo && !this.shadowState.visible) continue;
      if (npc.transit) {
        nc = 2 + this.transitNpcProgress * 11;
      } else if (nDef.patrol) {
        nc = npc.col + Math.sin(this.time * 0.7) * 0.85;
      }
      renderList.push({ kind: 'npc', depth: nc + nr, npc, nDef, col: nc, row: nr });
    }

    // Detektif Armand
    renderList.push({
      kind: 'player',
      depth: this.player.col + this.player.row
    });
    const pIso = this.gridToIso(this.player.col, this.player.row);
    lightSources.push({
      x: pIso.x + 6,
      y: pIso.y - 12,
      radius: 62,
      color: '#ffd27f',
      flicker: 0.06
    });

    // Sort back-to-front using exact isometric depth
    renderList.sort((a, b) => {
      if (Math.abs(a.depth - b.depth) > 0.001) return a.depth - b.depth;
      return a.kind === 'prop' ? -1 : 1;
    });

    const overlays = [];

    for (const item of renderList) {
      if (item.kind === 'prop') {
        this._drawProp(ctx, item.p, item.def);
      } else if (item.kind === 'evidence') {
        this._drawEvidence(ctx, item.ev, item.def, overlays);
      } else if (item.kind === 'coin') {
        this._drawCoin(ctx, item.coin, item.def);
      } else if (item.kind === 'npc') {
        this._drawNpc(ctx, item.npc, item.nDef, item.col, item.row, overlays);
      } else if (item.kind === 'player') {
        this._drawPlayer(ctx);
      }
    }

    ctx.restore();

    // 6. Gaslamp & night lighting pass (offscreen buffer)
    this._renderLighting(ctx, lightSources);

    // 7. Animated slanted rain & drifting fog
    this._renderWeather(ctx);

    // 8. World labels ([1], [2], [5] Suspek...) crisp above darkness layer
    this._renderWorldLabels(ctx, overlays, cs);
  }

  _drawProp(ctx, p, def) {
    const sheet = this.assets.images[def.sheet];
    if (!sheet) return;
    const r = def.spriteRect;
    const frontIso = this.gridToIso(p.col + def.gridW - 0.0, p.row + def.gridH - 0.0);
    const ax = def.anchorX !== undefined ? def.anchorX : r.w / 2;
    const ay = def.anchorY !== undefined ? def.anchorY : r.h - 4;
    ctx.drawImage(sheet, r.x, r.y, r.w, r.h, Math.round(frontIso.x - ax), Math.round(frontIso.y - ay), r.w, r.h);
  }

  _drawEvidence(ctx, ev, def, overlays) {
    if (!def) return;
    const iso = this.gridToIso(ev.col + 0.5, ev.row + 0.5);
    const bob = Math.sin(this.time * 3.8 + ev.tag) * 2.5;
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'evidence' && this.nearestInteractable.data.id === ev.id;

    // Ground glow ring
    ctx.fillStyle = isNear ? 'rgba(251, 191, 36, 0.48)' : 'rgba(251, 191, 36, 0.25)';
    ctx.beginPath();
    ctx.ellipse(iso.x, iso.y + 16, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    const sheet = this.assets.images.evidence;
    if (sheet) {
      const r = def.spriteRect;
      ctx.drawImage(sheet, r.x, r.y, r.w, r.h, Math.round(iso.x - 13), Math.round(iso.y - 10 + bob), 26, 26);
    }

    overlays.push({
      wx: iso.x,
      wy: iso.y - 16 + bob,
      text: `[${ev.tag}] ${def.name}`,
      kind: 'evidence',
      near: isNear
    });
  }

  _drawCoin(ctx, coin, def) {
    const iso = this.gridToIso(coin.col + 0.5, coin.row + 0.5);
    const bob = Math.sin(this.time * 4.5 + coin.col) * 2;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
    ctx.beginPath();
    ctx.ellipse(iso.x, iso.y + 16, 8, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    const sheet = this.assets.images.evidence;
    if (sheet && def) {
      const r = def.spriteRect;
      ctx.drawImage(sheet, r.x, r.y, r.w, r.h, Math.round(iso.x - 9), Math.round(iso.y - 2 + bob), 18, 18);
    }
  }

  _drawNpc(ctx, npc, nDef, col, row, overlays) {
    const iso = this.gridToIso(col, row);
    const sheet = this.assets.images.npcs;
    const isNear = this.nearestInteractable && this.nearestInteractable.type === 'npc' && this.nearestInteractable.data.id === npc.id;

    if (isNear) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(iso.x, iso.y + 16, 15, 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    let frameCol = 0;
    if (nDef.static) {
      frameCol = 0;
    } else if (nDef.patrol || npc.transit) {
      frameCol = 2 + (Math.floor(this.time * 5) % 2);
    } else {
      frameCol = Math.floor(this.time * 1.6 + nDef.rowIndex) % 2;
    }

    if (sheet) {
      if (npc.shadowCameo) ctx.globalAlpha = 0.72;
      ctx.drawImage(sheet, frameCol * 48, nDef.rowIndex * 64, 48, 64, Math.round(iso.x - 24), Math.round(iso.y - 44), 48, 64);
      if (npc.shadowCameo) ctx.globalAlpha = 1.0;
    }

    if (npc.isSuspect || npc.tag || isNear || npc.cost) {
      const label = npc.tag ? `[${npc.tag}] ${npc.label || nDef.name}` : (npc.label || nDef.name);
      overlays.push({
        wx: iso.x,
        wy: iso.y - 46,
        text: label,
        kind: npc.isSuspect ? 'suspect' : (npc.cost ? 'informant' : 'npc'),
        near: isNear
      });
    }
  }

  _drawPlayer(ctx) {
    const iso = this.gridToIso(this.player.col, this.player.row);
    const sheet = this.assets.images.armand;
    const f = this.player.getDrawFrame();
    if (sheet) {
      ctx.drawImage(
        sheet,
        f.colIdx * f.frameW,
        f.rowIdx * f.frameH,
        f.frameW,
        f.frameH,
        Math.round(iso.x - f.anchorX),
        Math.round(iso.y - f.anchorY + 16),
        f.frameW,
        f.frameH
      );
    }
  }

  _renderLighting(ctx, sources) {
    const lw = this.lightCanvas.width;
    const lh = this.lightCanvas.height;
    const lctx = this.lightCtx;
    const sxScale = lw / this.viewW;
    const syScale = lh / this.viewH;

    lctx.clearRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = (this.currentCase.weather && this.currentCase.weather.ambient) || 'rgba(10, 18, 34, 0.56)';
    lctx.fillRect(0, 0, lw, lh);

    // Punch warm gaslamp light pools
    lctx.globalCompositeOperation = 'destination-out';
    for (const s of sources) {
      const screenX = (s.x - this.camX) * this.zoom + this.viewW / 2;
      const screenY = (s.y - this.camY) * this.zoom + this.viewH / 2;
      const flick = 1 + Math.sin(this.time * 7 + s.x * 0.1) * s.flicker;
      const r = s.radius * this.zoom * flick * sxScale;
      const lx = screenX * sxScale;
      const ly = screenY * syScale;
      const g = lctx.createRadialGradient(lx, ly, r * 0.08, lx, ly, r);
      g.addColorStop(0, 'rgba(0,0,0,0.95)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.52)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(lx, ly, r, 0, Math.PI * 2);
      lctx.fill();
    }

    ctx.drawImage(this.lightCanvas, 0, 0, this.viewW, this.viewH);

    // Soft additive amber glow halos
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of sources) {
      const screenX = (s.x - this.camX) * this.zoom + this.viewW / 2;
      const screenY = (s.y - this.camY) * this.zoom + this.viewH / 2;
      const r = s.radius * this.zoom * 0.72;
      const g = ctx.createRadialGradient(screenX, screenY, 2, screenX, screenY, r);
      g.addColorStop(0, 'rgba(255, 198, 92, 0.22)');
      g.addColorStop(0.5, 'rgba(245, 158, 11, 0.07)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(screenX, screenY, r, 0, Math.PI * 2);
      ctx.fill();

      // Rotating lighthouse cone for P-07
      if (s.rotating) {
        ctx.save();
        ctx.translate(screenX, screenY);
        ctx.rotate(this.time * 0.85);
        const cone = ctx.createLinearGradient(0, 0, 140, 0);
        cone.addColorStop(0, 'rgba(254, 240, 138, 0.28)');
        cone.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(140, -28);
        ctx.lineTo(140, 28);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _renderWeather(ctx) {
    const fogStrength = (this.currentCase.weather && this.currentCase.weather.fog) || 0.14;
    // Drifting fog wisps
    for (const f of this.fogPuffs) {
      const g = ctx.createRadialGradient(f.x, f.y, 10, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(180, 198, 220, ${f.alpha * fogStrength * 1.8})`);
      g.addColorStop(1, 'rgba(180, 198, 220, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Slanted 1870 rain streaks
    const rainPower = (this.currentCase.weather && this.currentCase.weather.rain) || 0.8;
    ctx.strokeStyle = 'rgba(191, 219, 254, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const limit = Math.floor(this.rainDrops.length * Math.max(0.25, rainPower));
    for (let i = 0; i < limit; i++) {
      const d = this.rainDrops[i];
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.len * 0.24, d.y + d.len);
    }
    ctx.stroke();
  }

  _renderWorldLabels(ctx, overlays, cs) {
    ctx.save();
    ctx.font = 'bold 11px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const bagEl = document.getElementById('bag-panel');
    const bagOpen = bagEl && !bagEl.classList.contains('collapsed');
    const safeTop = 58;
    const safeLeft = 10;
    const safeRight = this.viewW - (bagOpen ? 196 : 14);
    const placed = [];

    // Place nearer/highlighted labels first for cleaner stacking
    const sorted = [...overlays].sort((a, b) => (b.near ? 1 : 0) - (a.near ? 1 : 0) || a.wy - b.wy);

    for (const o of sorted) {
      const rawX = (o.wx - this.camX) * this.zoom + this.viewW / 2;
      const rawY = (o.wy - this.camY) * this.zoom + this.viewH / 2;
      if (rawX < -80 || rawX > this.viewW + 80 || rawY < -40 || rawY > this.viewH + 40) continue;

      const padX = 7;
      const w = ctx.measureText(o.text).width + padX * 2;
      const h = 18;
      let sx = Math.max(safeLeft + w / 2, Math.min(safeRight - w / 2, rawX));
      let sy = Math.max(safeTop + h / 2, rawY);

      // Push vertically if overlapping any previously placed label
      for (let attempt = 0; attempt < 4; attempt++) {
        const hit = placed.find((r) =>
          Math.abs(sx - r.x) < (w + r.w) / 2 + 4 && Math.abs(sy - r.y) < (h + r.h) / 2 + 3
        );
        if (!hit) break;
        sy = hit.y - h - 4;
        if (sy < safeTop + h / 2) {
          sy = hit.y + h + 4;
        }
      }
      placed.push({ x: sx, y: sy, w, h });

      ctx.fillStyle = o.near ? 'rgba(15, 23, 42, 0.96)' : 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(sx - w / 2, sy - h / 2, w, h);

      ctx.strokeStyle = o.kind === 'evidence'
        ? '#fbbf24'
        : o.kind === 'suspect'
          ? '#f87171'
          : o.kind === 'informant'
            ? '#38bdf8'
            : '#94a3b8';
      ctx.lineWidth = o.near ? 1.6 : 1;
      ctx.strokeRect(sx - w / 2, sy - h / 2, w, h);

      ctx.fillStyle = o.kind === 'evidence' ? '#fef3c7' : '#f1f5f9';
      ctx.fillText(o.text, sx, sy + 0.5);
    }

    // Active Exit Gate tag when solved
    if (cs.solved && this.currentCase.exitGate) {
      const eg = this.gridToIso(this.currentCase.exitGate.col + 0.5, this.currentCase.exitGate.row + 0.5);
      const sx = (eg.x - this.camX) * this.zoom + this.viewW / 2;
      const sy = (eg.y - 26 - this.camY) * this.zoom + this.viewH / 2;
      const text = this.currentCase.isFinalCase ? '★ TAMATKAN KISAH 1870' : '➜ BABAK SETERUSNYA';
      const w = ctx.measureText(text).width + 16;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.fillRect(sx - w / 2, sy - 10, w, 20);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(sx - w / 2, sy - 10, w, 20);
      ctx.fillStyle = '#fde047';
      ctx.fillText(text, sx, sy + 0.5);
    }
    ctx.restore();
  }
}
