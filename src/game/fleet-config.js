import {
  DEFAULT_ENEMY_COUNT,
  DEFAULT_PLAYER_COUNT,
  MAX_FLEET_PER_SIDE,
  MIN_FLEET_PER_SIDE,
  MODE,
} from './constants.js';

const STORAGE_KEY = 'orbital-siege:fleet-config:v1';

export function normalizeFleetConfig(input = {}) {
  const clamp = (value, fallback) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.max(MIN_FLEET_PER_SIDE, Math.min(MAX_FLEET_PER_SIDE, Math.round(numeric)));
  };
  return {
    playerCount: clamp(input.playerCount, DEFAULT_PLAYER_COUNT),
    enemyCount: clamp(input.enemyCount, DEFAULT_ENEMY_COUNT),
  };
}

export function loadFleetConfig() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeFleetConfig();
    return normalizeFleetConfig(JSON.parse(raw));
  } catch {
    return normalizeFleetConfig();
  }
}

export function saveFleetConfig(config) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeFleetConfig(config)));
  } catch {
    /* storage can be unavailable in private mode; the in-memory config still works */
  }
}

export class FleetConfigUI {
  constructor(game, appliedConfig) {
    this.game = game;
    this.applied = normalizeFleetConfig(appliedConfig);
    this.draft = { ...this.applied };
    this.isOpen = false;
    this.lastFocus = null;

    this.modal = document.querySelector('#fleetModal');
    this.summary = document.querySelector('#fleetConfigSummary');
    this.playerValue = document.querySelector('#playerFleetValue');
    this.enemyValue = document.querySelector('#enemyFleetValue');
    this.totalValue = document.querySelector('#fleetTotalValue');
    this.totalBar = document.querySelector('#fleetTotalBar');
    this.playerSlots = document.querySelector('#playerFleetSlots');
    this.enemySlots = document.querySelector('#enemyFleetSlots');
    this.playerHint = document.querySelector('#playerFleetHint');
    this.playerMinus = document.querySelector('#playerMinusBtn');
    this.playerPlus = document.querySelector('#playerPlusBtn');
    this.enemyMinus = document.querySelector('#enemyMinusBtn');
    this.enemyPlus = document.querySelector('#enemyPlusBtn');
    this.applyBtn = document.querySelector('#fleetApplyBtn');
    this.closeBtn = document.querySelector('#fleetCloseBtn');
    this.cancelBtn = document.querySelector('#fleetCancelBtn');
    this.configButton = document.querySelector('#fleetConfigBtn');
    this.intro = document.querySelector('#intro');

    this.buildSlotBars(this.playerSlots);
    this.buildSlotBars(this.enemySlots);
    this.bind();
    this.setApplied(this.applied);
  }

  buildSlotBars(container) {
    if (!container) return;
    container.innerHTML = '';
    for (let i = 0; i < MAX_FLEET_PER_SIDE; i += 1) {
      const bar = document.createElement('i');
      bar.title = `${i + 1} 颗`;
      container.appendChild(bar);
    }
  }

  bind() {
    this.configButton?.addEventListener('click', () => this.open());
    this.closeBtn?.addEventListener('click', () => this.close());
    this.cancelBtn?.addEventListener('click', () => this.close());
    this.applyBtn?.addEventListener('click', () => this.apply());
    this.playerMinus?.addEventListener('click', () => this.step('player', -1));
    this.playerPlus?.addEventListener('click', () => this.step('player', 1));
    this.enemyMinus?.addEventListener('click', () => this.step('enemy', -1));
    this.enemyPlus?.addEventListener('click', () => this.step('enemy', 1));
    this.modal?.addEventListener('pointerdown', (event) => {
      if (event.target === this.modal) this.close();
    });
    this.modal?.querySelectorAll('[data-fleet-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        const [player, enemy] = button.dataset.fleetPreset.split(':').map(Number);
        this.draft = normalizeFleetConfig({ playerCount: player, enemyCount: enemy });
        this.game.audio.click();
        this.render();
      });
    });
    document.addEventListener('keydown', (event) => {
      if (!this.isOpen) return;
      event.stopPropagation();
      if (event.code === 'Escape') {
        event.preventDefault();
        this.close();
      } else if (event.code === 'Enter') {
        event.preventDefault();
        this.apply();
      }
    });
  }

  setApplied(config) {
    this.applied = normalizeFleetConfig(config);
    this.draft = { ...this.applied };
    this.renderSummary();
    if (!this.isOpen) this.render();
  }

  renderSummary() {
    if (!this.summary) return;
    this.summary.textContent = `${String(this.applied.playerCount).padStart(2, '0')} V ${String(
      this.applied.enemyCount,
    ).padStart(2, '0')}`;
  }

  open() {
    if (this.game.mode !== MODE.INTRO) return;
    this.draft = { ...this.applied };
    this.isOpen = true;
    this.lastFocus = document.activeElement;
    this.modal?.classList.add('is-open');
    this.modal?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('config-open');
    if (this.intro) this.intro.inert = true;
    this.game.configOpen = true;
    this.game.audio.click();
    this.render();
    this.applyBtn?.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.modal?.classList.remove('is-open');
    this.modal?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('config-open');
    if (this.intro) this.intro.inert = false;
    this.game.configOpen = false;
    if (this.lastFocus && typeof this.lastFocus.focus === 'function') {
      this.lastFocus.focus({ preventScroll: true });
    }
  }

  step(side, delta) {
    if (!this.isOpen) return;
    const key = side === 'player' ? 'playerCount' : 'enemyCount';
    const next = Math.max(
      MIN_FLEET_PER_SIDE,
      Math.min(MAX_FLEET_PER_SIDE, this.draft[key] + delta),
    );
    if (next === this.draft[key]) return;
    this.draft = { ...this.draft, [key]: next };
    this.game.audio.click();
    this.render();
  }

  apply() {
    if (!this.isOpen) return;
    const applied = normalizeFleetConfig(this.draft);
    const ok = this.game.applyFleetConfig(applied.playerCount, applied.enemyCount);
    if (ok) {
      this.applied = { ...applied };
      this.renderSummary();
      this.close();
    }
  }

  render() {
    const player = this.draft.playerCount;
    const enemy = this.draft.enemyCount;
    const total = player + enemy;
    if (this.playerValue) this.playerValue.textContent = String(player).padStart(2, '0');
    if (this.enemyValue) this.enemyValue.textContent = String(enemy).padStart(2, '0');
    if (this.totalValue) this.totalValue.textContent = String(total).padStart(2, '0');
    if (this.totalBar) this.totalBar.style.width = `${(total / (MAX_FLEET_PER_SIDE * 2)) * 100}%`;
    if (this.playerMinus) this.playerMinus.disabled = player <= MIN_FLEET_PER_SIDE;
    if (this.playerPlus) this.playerPlus.disabled = player >= MAX_FLEET_PER_SIDE;
    if (this.enemyMinus) this.enemyMinus.disabled = enemy <= MIN_FLEET_PER_SIDE;
    if (this.enemyPlus) this.enemyPlus.disabled = enemy >= MAX_FLEET_PER_SIDE;
    if (this.playerHint) this.playerHint.textContent = `${player} 颗`;
    this.renderSlots(this.playerSlots, player);
    this.renderSlots(this.enemySlots, enemy);
    if (this.applyBtn) this.applyBtn.textContent = `应用配置 · ${player} V ${enemy}`;
    this.renderSummary();
  }

  renderSlots(container, count) {
    if (!container) return;
    Array.from(container.children).forEach((bar, index) => {
      bar.classList.toggle('is-filled', index < count);
    });
  }
}
