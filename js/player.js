// js/player.js — Kawalan 8-penjuru, HP detektif, Elak (Dodge), & Silau Lentera (Lantern Flare)

const DIR_FROM_SCREEN = (sx, sy) => {
  if (sx === 0 && sy < 0) return 'N';
  if (sx > 0 && sy < 0) return 'NE';
  if (sx > 0 && sy === 0) return 'E';
  if (sx > 0 && sy > 0) return 'SE';
  if (sx === 0 && sy > 0) return 'S';
  if (sx < 0 && sy > 0) return 'SW';
  if (sx < 0 && sy === 0) return 'W';
  if (sx < 0 && sy < 0) return 'NW';
  return null;
};

const SCREEN_VEC_FROM_DIR = {
  N: { x: 0, y: -1 },
  NE: { x: 0.707, y: -0.707 },
  E: { x: 1, y: 0 },
  SE: { x: 0.707, y: 0.707 },
  S: { x: 0, y: 1 },
  SW: { x: -0.707, y: 0.707 },
  W: { x: -1, y: 0 },
  NW: { x: -0.707, y: -0.707 }
};

export class PlayerController {
  constructor(assets) {
    this.assets = assets;
    this.col = 12.5;
    this.row = 16.5;
    this.dir = 'N';
    this.state = 'idle'; // idle | walk | inspect | accuse
    this.frameIdx = 0;
    this.animTimer = 0;
    this.stateHoldTimer = 0;
    this.baseSpeed = 3.55;
    this.radius = 0.24;
    this.target = null;
    this.keys = new Set();
    this.virtualDir = { x: 0, y: 0 };
    this.lastStepFrame = -1;
    this.footprints = [];
    this.footprintTimer = 0;

    // Combat & survival state (v3.0)
    this.maxHp = 5;
    this.hp = 5;
    this.invulnTimer = 0;
    this.dodgeTimer = 0;
    this.dodgeCooldown = 0;
    this.dodgeDir = { dc: 0, dr: -1 };
    this.flareTimer = 0;
    this.flareCooldown = 0;
    this.hurtTimer = 0;
  }

  reset(spawn, resetHp = false) {
    this.col = spawn.col;
    this.row = spawn.row;
    this.dir = spawn.dir || 'N';
    this.state = 'idle';
    this.frameIdx = 0;
    this.animTimer = 0;
    this.stateHoldTimer = 0;
    this.target = null;
    this.footprints = [];
    this.lastStepFrame = -1;
    this.dodgeTimer = 0;
    this.flareTimer = 0;
    this.hurtTimer = 0;
    if (resetHp) {
      this.hp = this.maxHp;
      this.invulnTimer = 0;
      this.dodgeCooldown = 0;
      this.flareCooldown = 0;
    }
  }

  getLanternVector() {
    return SCREEN_VEC_FROM_DIR[this.dir] || SCREEN_VEC_FROM_DIR.S;
  }

  triggerDodge() {
    if (this.dodgeCooldown > 0 || this.dodgeTimer > 0) return false;
    const { sx, sy } = this.getInputScreenVector();
    if (sx !== 0 || sy !== 0) {
      this.dodgeDir = this.screenToGridDelta(sx, sy);
    } else {
      const lv = this.getLanternVector();
      this.dodgeDir = this.screenToGridDelta(lv.x, lv.y);
    }
    this.dodgeTimer = 0.28;
    this.dodgeCooldown = 1.05;
    this.invulnTimer = Math.max(this.invulnTimer, 0.36);
    this.target = null;
    this.assets.playSfx('step');
    return true;
  }

  triggerFlare(engine) {
    if (this.flareCooldown > 0) return false;
    this.flareTimer = 0.42;
    this.flareCooldown = 2.1;
    this.triggerState('accuse', 0.38);
    this.assets.playSfx('clue');
    if (engine) engine.triggerLanternFlare(this.col, this.row);
    return true;
  }

  takeDamage(amount = 1) {
    if (this.invulnTimer > 0 || this.dodgeTimer > 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 1.25;
    this.hurtTimer = 0.38;
    this.assets.playSfx('penalty');
    return true;
  }

  setVirtualDir(x, y) {
    this.virtualDir.x = x;
    this.virtualDir.y = y;
    if (x !== 0 || y !== 0) this.target = null;
  }

  setWalkTarget(col, row, onArrive = null) {
    this.target = { col, row, onArrive };
  }

  clearWalkTarget() {
    this.target = null;
  }

  triggerState(stateName, durationSec = 0.55) {
    this.state = stateName;
    this.frameIdx = 0;
    this.animTimer = 0;
    this.stateHoldTimer = durationSec;
    this.target = null;
  }

  getInputScreenVector() {
    let sx = 0;
    let sy = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sy += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += 1;

    if (sx === 0 && sy === 0) {
      sx = this.virtualDir.x;
      sy = this.virtualDir.y;
    }
    return { sx, sy };
  }

  screenToGridDelta(sx, sy) {
    const dc = sx + sy;
    const dr = sy - sx;
    const len = Math.hypot(dc, dr) || 1;
    return { dc: dc / len, dr: dr / len };
  }

  update(dt, engine, locked = false) {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.dodgeCooldown > 0) this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.flareCooldown > 0) this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    if (this.flareTimer > 0) this.flareTimer = Math.max(0, this.flareTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);

    for (let i = this.footprints.length - 1; i >= 0; i--) {
      this.footprints[i].life -= dt;
      if (this.footprints[i].life <= 0) this.footprints.splice(i, 1);
    }

    // Dodge roll dash
    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
      const dash = this.baseSpeed * 2.45 * dt;
      const nc = this.col + this.dodgeDir.dc * dash;
      const nr = this.row + this.dodgeDir.dr * dash;
      if (engine.isWalkable(nc, this.row, this.radius)) this.col = nc;
      if (engine.isWalkable(this.col, nr, this.radius)) this.row = nr;
      this.state = 'walk';
      this._stepAnimation(dt, engine, engine.getTileAt(this.col, this.row));
      return;
    }

    if (this.stateHoldTimer > 0) {
      this.stateHoldTimer -= dt;
      this._stepAnimation(dt, engine, null);
      if (this.stateHoldTimer <= 0) {
        this.state = 'idle';
        this.frameIdx = 0;
        this.animTimer = 0;
      }
      return;
    }

    let moving = false;
    let dc = 0;
    let dr = 0;

    if (!locked) {
      const { sx, sy } = this.getInputScreenVector();
      if (sx !== 0 || sy !== 0) {
        this.target = null;
        const delta = this.screenToGridDelta(sx, sy);
        dc = delta.dc;
        dr = delta.dr;
        const newDir = DIR_FROM_SCREEN(Math.sign(sx), Math.sign(sy));
        if (newDir) this.dir = newDir;
        moving = true;
      } else if (this.target) {
        const dx = this.target.col - this.col;
        const dy = this.target.row - this.row;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.25) {
          const cb = this.target.onArrive;
          this.target = null;
          if (cb) cb();
        } else {
          dc = dx / dist;
          dr = dy / dist;
          const isoX = dc - dr;
          const isoY = dc + dr;
          const rx = Math.abs(isoX) > 0.35 ? Math.sign(isoX) : 0;
          const ry = Math.abs(isoY) > 0.35 ? Math.sign(isoY) : 0;
          const newDir = DIR_FROM_SCREEN(rx, ry);
          if (newDir) this.dir = newDir;
          moving = true;
        }
      }
    }

    const currentTile = engine.getTileAt(this.col, this.row);
    const speedMult = currentTile && currentTile.speed ? currentTile.speed : 1.0;

    if (moving) {
      this.state = 'walk';
      const stepDist = this.baseSpeed * speedMult * dt;
      const nextCol = this.col + dc * stepDist;
      const nextRow = this.row + dr * stepDist;

      let moved = false;
      if (engine.isWalkable(nextCol, this.row, this.radius)) {
        this.col = nextCol;
        moved = true;
      }
      if (engine.isWalkable(this.col, nextRow, this.radius)) {
        this.row = nextRow;
        moved = true;
      }
      if (!moved && this.target) {
        const dist = Math.hypot(this.target.col - this.col, this.target.row - this.row);
        if (dist < 1.85 && this.target.onArrive) {
          const cb = this.target.onArrive;
          this.target = null;
          cb();
        } else {
          this.target = null;
        }
      }

      if (moved && currentTile) {
        if (currentTile.effect === 'ripple' || currentTile.effect === 'blood_ripple') {
          engine.spawnRipple(this.col, this.row, currentTile.effect === 'blood_ripple');
        } else if (currentTile.effect === 'mud_print') {
          this.footprintTimer -= dt;
          if (this.footprintTimer <= 0) {
            this.footprintTimer = 0.2;
            this.footprints.push({ col: this.col, row: this.row, life: 4.0, maxLife: 4.0 });
          }
        }
      }
    } else if (this.state !== 'idle') {
      this.state = 'idle';
      this.frameIdx = 0;
      this.animTimer = 0;
      this.lastStepFrame = -1;
    }

    this._stepAnimation(dt, engine, currentTile);
  }

  _stepAnimation(dt, engine, currentTile) {
    const pSpec = this.assets.spritesCatalog.player;
    const anim = pSpec.animations[this.state] || pSpec.animations.idle;
    this.animTimer += dt * 1000;

    if (this.animTimer >= anim.frameMs) {
      this.animTimer -= anim.frameMs;
      if (anim.loop) this.frameIdx = (this.frameIdx + 1) % anim.cols.length;
      else this.frameIdx = Math.min(this.frameIdx + 1, anim.cols.length - 1);
    }

    if (this.state === 'walk' && anim.stepFrames && anim.stepFrames.includes(this.frameIdx)) {
      if (this.lastStepFrame !== this.frameIdx) {
        this.lastStepFrame = this.frameIdx;
        if (currentTile && currentTile.effect === 'metal_step') this.assets.playSfx('metal_step');
        else this.assets.playSfx('step');
      }
    } else if (this.state === 'walk') {
      this.lastStepFrame = -1;
    }
  }

  getDrawFrame() {
    const pSpec = this.assets.spritesCatalog.player;
    const dirInfo = pSpec.directions[this.dir] || pSpec.directions.S;
    const anim = pSpec.animations[this.state] || pSpec.animations.idle;
    const colIdx = anim.cols[Math.min(this.frameIdx, anim.cols.length - 1)];
    return {
      rowIdx: dirInfo.row, colIdx,
      frameW: pSpec.frameW, frameH: pSpec.frameH,
      anchorX: pSpec.anchorX, anchorY: pSpec.anchorY,
      renderScale: pSpec.renderScale || 1.0
    };
  }
}
