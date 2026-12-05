import { CFG, MODE } from './constants.js';

export class InputController {
  constructor(game, dom, hud) {
    this.game = game;
    this.dom = dom;
    this.hud = hud;
    this.keys = new Set();
    this.pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.left = {
      down: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
      mode: null,
    };
    this.right = {
      down: false,
      startX: 0,
      startY: 0,
      startAt: 0,
      mode: null,
      triggered: false,
    };
    this.pointerLocked = false;
    this.enabled = true;
    this.bind();
  }

  bind() {
    this.dom.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp, { passive: false });
    window.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp, { passive: false });
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
  }

  onContextMenu = (event) => {
    event.preventDefault();
  };

  onPointerDown = (event) => {
    if (!this.enabled || this.game.configOpen) return;
    if (event.target !== this.dom && event.target !== document.body) return;
    const mode = this.game.mode;
    if (mode === MODE.INTRO || mode === MODE.VICTORY || mode === MODE.ENTERING || mode === MODE.LEAVING) {
      return;
    }

    if (event.pointerType === 'touch') return;
    this.pointer.x = event.clientX;
    this.pointer.y = event.clientY;

    if (event.button === 0) {
      event.preventDefault();
      this.left.down = true;
      this.left.startX = event.clientX;
      this.left.startY = event.clientY;
      this.left.lastX = event.clientX;
      this.left.lastY = event.clientY;
      this.left.moved = false;
      this.left.mode = mode;

      if (mode === MODE.FPV) {
        this.requestPointerLock();
        this.game.beginCharge();
      }
      return;
    }

    if (event.button === 2) {
      event.preventDefault();
      if (this.right.down) return;
      this.right.down = true;
      this.right.startX = event.clientX;
      this.right.startY = event.clientY;
      this.right.startAt = this.game.time;
      this.right.triggered = false;
      this.right.mode = mode;

      if (mode === MODE.OVERVIEW) {
        const selected = this.game.selected;
        if (selected && !selected.paralyzed) {
          this.hud.updateHold(true, 0, event.clientX, event.clientY);
        } else {
          this.right.mode = null;
          this.right.down = false;
          if (!selected) this.game.hud.showToast('先选择一颗己方卫星', { kicker: 'SELECT', duration: 1600 });
        }
      } else if (mode === MODE.FPV) {
        this.game.requestPointerLock();
      }
    }
  };

  onPointerMove = (event) => {
    if (!this.enabled) return;
    this.pointer.x = event.clientX;
    this.pointer.y = event.clientY;

    if (this.game.mode === MODE.OVERVIEW && this.left.down && this.left.mode === MODE.OVERVIEW) {
      const dx = event.clientX - this.left.lastX;
      const dy = event.clientY - this.left.lastY;
      this.left.lastX = event.clientX;
      this.left.lastY = event.clientY;
      if (
        !this.left.moved &&
        Math.hypot(event.clientX - this.left.startX, event.clientY - this.left.startY) > 4
      ) {
        this.left.moved = true;
        this.dom.style.cursor = 'grabbing';
      }
      if (this.left.moved) {
        this.game.rotateOverview(dx, dy);
      }
      return;
    }

    if (this.game.mode === MODE.FPV && !this.game.laser.charging) {
      const dx = this.pointerLocked ? event.movementX || 0 : event.movementX || 0;
      const dy = this.pointerLocked ? event.movementY || 0 : event.movementY || 0;
      if (dx !== 0 || dy !== 0) this.game.look(dx, dy);
    }

    if (this.right.down && this.right.mode === MODE.OVERVIEW) {
      this.hud.updateHold(true, (this.game.time - this.right.startAt) / CFG.enterHold, event.clientX, event.clientY);
    }
  };

  onPointerUp = (event) => {
    if (!this.enabled) return;
    if (event.pointerType === 'touch') return;

    if (event.button === 0 && this.left.down) {
      const wasMode = this.left.mode;
      const moved = this.left.moved;
      this.left.down = false;
      this.left.mode = null;
      this.dom.style.cursor = '';
      if (wasMode === MODE.OVERVIEW && !moved) {
        this.game.selectAt(event.clientX, event.clientY);
      } else if (wasMode === MODE.FPV) {
        this.game.releaseCharge();
      }
      return;
    }

    if (event.button === 2 && this.right.down) {
      const wasMode = this.right.mode;
      const held = this.game.time - this.right.startAt;
      this.right.down = false;
      this.right.mode = null;
      this.hud.updateHold(false, 0, event.clientX, event.clientY);

      if (wasMode === MODE.OVERVIEW) {
        if (!this.right.triggered) this.game.cancelHold();
      } else if (wasMode === MODE.FPV) {
        if (held <= 0.45) this.game.exitFPV('manual');
      }
      if (this.game.pendingPointerLock) this.game.requestPointerLock();
      this.right.triggered = false;
    }
  };

  onPointerCancel = () => {
    this.cancelAll();
  };

  onWheel = (event) => {
    if (!this.enabled) return;
    if (this.game.mode !== MODE.OVERVIEW) return;
    event.preventDefault();
    this.game.zoom(event.deltaY);
  };

  onKeyDown = (event) => {
    if (this.game.configOpen) return;
    const code = event.code;
    const interactive =
      event.target instanceof Element &&
      Boolean(event.target.closest('button, a, input, textarea, select'));
    if (code === 'Enter' && this.game.mode === MODE.INTRO) {
      if (interactive) return;
      event.preventDefault();
      this.game.start();
      return;
    }
    if (!this.enabled) return;
    if (code === 'Space') {
      if (interactive && this.game.mode !== MODE.FPV) return;
      event.preventDefault();
      if (!event.repeat && this.game.mode === MODE.FPV) this.game.onSpace();
      return;
    }
    if (code === 'KeyM') {
      this.game.toggleMute();
      return;
    }
    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD') {
      this.keys.add(code);
      if (this.game.mode === MODE.OVERVIEW) event.preventDefault();
    }
  };

  onKeyUp = (event) => {
    this.keys.delete(event.code);
  };

  onBlur = () => {
    this.cancelAll();
  };

  cancelAll() {
    this.keys.clear();
    if (this.left.down && this.left.mode === MODE.FPV) {
      this.game.releaseCharge();
    }
    this.left.down = false;
    this.left.mode = null;
    this.left.moved = false;
    if (this.right.down) {
      this.right.down = false;
      this.right.mode = null;
      this.right.triggered = false;
      this.hud.updateHold(false, 0, 0, 0);
      this.game.cancelHold();
    }
    this.dom.style.cursor = '';
  }

  update() {
    if (this.right.down && this.right.mode === MODE.OVERVIEW) {
      if (this.game.mode !== MODE.OVERVIEW || !this.game.selected || this.game.selected.paralyzed) {
        this.right.down = false;
        this.right.mode = null;
        this.hud.updateHold(false, 0, 0, 0);
        return;
      }
      const elapsed = Math.max(0, this.game.time - this.right.startAt);
      if (elapsed >= CFG.enterHold && !this.right.triggered) {
        this.right.triggered = true;
        this.hud.updateHold(false, 0, 0, 0);
        this.game.beginEnterFPV();
      } else {
        this.hud.updateHold(true, elapsed / CFG.enterHold, this.right.startX, this.right.startY);
      }
    }
  }

  requestPointerLock() {
    if (document.pointerLockElement) return;
    if (!this.dom.requestPointerLock) return;
    try {
      const result = this.dom.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      /* pointer lock is an enhancement; mouse movement still works */
    }
  }

  releasePointerLock() {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        /* noop */
      }
    }
  }

  onPointerLockChange = () => {
    this.pointerLocked = Boolean(document.pointerLockElement);
    document.body.classList.toggle('pointer-locked', this.pointerLocked);
    if (this.game.mode === MODE.FPV) {
      this.game.hud.showMouseLockHint(!this.pointerLocked);
    }
  };

  onPointerLockError = () => {
    this.pointerLocked = false;
    document.body.classList.remove('pointer-locked');
    if (this.game.mode === MODE.FPV) {
      this.game.hud.showMouseLockHint(true);
    }
  };
}
