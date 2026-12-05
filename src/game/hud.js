import { CFG, FACTION, MODE } from './constants.js';
import { formatCountdown } from './mechanics.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

export class HUD {
  constructor() {
    this.root = $('#hud');
    this.markersRoot = $('#markers');
    this.playerCount = $('#playerCount');
    this.enemyCount = $('#enemyCount');
    this.fleetNodes = $('#fleetNodes');
    this.missionProgressLabel = $('#missionProgressLabel');
    this.missionProgressBar = $('#missionProgressBar');

    this.selectionPanel = $('#selectionPanel');
    this.selectionName = $('#selectionName');
    this.selectionState = $('#selectionState');
    this.selectionOrbit = $('#selectionOrbit');
    this.selectionStatus = $('#selectionStatus');
    this.selectionAction = $('#selectionAction');

    this.threatNotice = $('#threatNotice');
    this.threatText = $('#threatText');

    this.overviewUi = $('#overviewUi');
    this.fpvUi = $('#fpvUi');
    this.fpvShipName = $('#fpvShipName');
    this.fpvShipStatus = $('#fpvShipStatus');
    this.weaponStateMini = $('#weaponStateMini');
    this.defenseStateMini = $('#defenseStateMini');

    this.reticle = $('#reticle');
    this.lockBracket = $('#lockBracket');
    this.chargeHud = $('#chargeHud');
    this.chargeRing = $('#chargeRing');
    this.chargeText = $('#chargeText');
    this.captureRing = $('#captureRing');
    this.defenseRing = $('#defenseRing');
    this.capturePrompt = $('#capturePrompt');
    this.defensePrompt = $('#defensePrompt');
    this.defenseWarning = $('#defenseWarning');
    this.targetPanel = $('#targetPanel');
    this.targetName = $('#targetName');
    this.targetState = $('#targetState');
    this.targetDistance = $('#targetDistance');
    this.targetCountdown = $('#targetCountdown');
    this.targetBar = $('#targetBar');

    this.weaponPanel = $('.weapon-panel');
    this.weaponState = $('#weaponState');
    this.weaponBar = $('#weaponBar');
    this.weaponHint = $('#weaponHint');
    this.weaponTimer = $('#weaponTimer');
    this.defensePanel = $('.defense-panel');
    this.defenseOrb = $('#defenseOrb');
    this.defenseProgress = $('#defenseProgress');
    this.defenseLabel = $('#defenseLabel');
    this.defenseTimer = $('#defenseTimer');

    this.holdRing = $('#holdRing');
    this.holdProgress = $('#holdProgress');
    this.holdKey = $('.hold-key');
    this.mouseLockHint = $('#mouseLockHint');

    this.toast = $('#toast');
    this.toastKicker = $('#toastKicker');
    this.toastText = $('#toastText');
    this.targetBanner = $('#targetBanner');
    this.targetBannerKicker = $('#targetBannerKicker');
    this.targetBannerText = $('#targetBannerText');

    this.whiteFlash = $('#whiteFlash');
    this.redFlash = $('#redFlash');
    this.successFlash = $('#successFlash');

    this.intro = $('#intro');
    this.victory = $('#victory');
    this.victoryText = $('#victoryText');
    this.victoryCaptured = $('#victoryCaptured');
    this.victoryCounters = $('#victoryCounters');
    this.victoryTime = $('#victoryTime');

    this.markerMap = new Map();
    this.toastTimer = null;
    this.bannerTimer = null;
    this.flashTimers = new WeakMap();
    this.lastTargetVisible = false;
  }

  buildMarkers(entities) {
    this.markersRoot.innerHTML = '';
    this.markerMap.clear();
    for (const entity of entities) {
      const el = document.createElement('div');
      el.className = `sat-marker ${entity.faction === FACTION.PLAYER ? 'is-player' : 'is-enemy'}`;
      el.innerHTML = `
        <span class="marker-diamond"></span>
        <span class="marker-copy">
          <span class="marker-name"></span>
          <span class="marker-state"></span>
        </span>
      `;
      el.querySelector('.marker-name').textContent = entity.name;
      this.markersRoot.appendChild(el);
      this.markerMap.set(entity.id, {
        el,
        name: el.querySelector('.marker-name'),
        state: el.querySelector('.marker-state'),
      });
    }
  }

  buildFleetNodes(entities) {
    this.fleetNodes.innerHTML = '';
    for (const entity of entities) {
      const node = document.createElement('i');
      node.dataset.entityId = entity.id;
      this.fleetNodes.appendChild(node);
    }
    this.updateFleet(entities);
  }

  updateFleet(entities) {
    const player = entities.filter((e) => e.faction === FACTION.PLAYER).length;
    const enemy = entities.filter((e) => e.faction === FACTION.ENEMY).length;
    this.playerCount.textContent = String(player).padStart(2, '0');
    this.enemyCount.textContent = String(enemy).padStart(2, '0');
    for (const node of this.fleetNodes.children) {
      const entity = entities.find((e) => e.id === node.dataset.entityId);
      if (!entity) continue;
      node.classList.toggle('is-player', entity.faction === FACTION.PLAYER);
      node.classList.toggle('is-enemy', entity.faction === FACTION.ENEMY);
    }
    const captured = entities.filter(
      (e) => e.faction === FACTION.PLAYER && e.originFaction === FACTION.ENEMY,
    ).length;
    const totalEnemy = entities.filter((e) => e.originFaction === FACTION.ENEMY).length;
    this.missionProgressLabel.textContent = `${captured} / ${totalEnemy} CAPTURED`;
    this.missionProgressBar.style.width = `${totalEnemy ? (captured / totalEnemy) * 100 : 0}%`;
  }

  updateMarkers(items) {
    for (const item of items) {
      const marker = this.markerMap.get(item.entity.id);
      if (!marker) continue;
      const { entity } = item;
      if (!item.visible) {
        marker.el.classList.remove('is-visible');
        continue;
      }
      marker.el.classList.add('is-visible');
      marker.el.style.left = `${item.x}px`;
      marker.el.style.top = `${item.y}px`;
      marker.el.classList.toggle('is-player', entity.faction === FACTION.PLAYER);
      marker.el.classList.toggle('is-enemy', entity.faction === FACTION.ENEMY);
      marker.el.classList.toggle('is-selected', item.selected);
      marker.el.classList.toggle('is-paralyzed', entity.paralyzed);
      marker.el.classList.toggle('is-locked', item.locked);
      marker.el.classList.toggle('is-piloted', item.piloted);

      let state = entity.faction === FACTION.PLAYER ? 'ONLINE' : 'HOSTILE';
      if (entity.paralyzed) {
        state = `PARALYZED ${formatCountdown(entity.paralyzedUntil - item.now)}s`;
      } else if (item.piloted) {
        state = 'PILOTED';
      } else if (item.locked) {
        state = 'LOCKED';
      } else if (entity.faction === FACTION.PLAYER && entity.originFaction === FACTION.ENEMY) {
        state = 'CAPTURED';
      }
      marker.state.textContent = state;
      marker.name.textContent = entity.name;
    }
  }

  updateSelection(entity) {
    if (!entity) {
      this.selectionPanel.classList.add('is-empty');
      this.selectionName.textContent = '未选择卫星';
      this.selectionState.textContent = 'NO SIGNAL';
      this.selectionState.className = 'state-chip';
      this.selectionOrbit.textContent = '左键点击己方卫星';
      this.selectionStatus.textContent = '等待指令';
      this.selectionAction.innerHTML =
        '<span class="mouse-key right-key">RMB</span><span>长按 <b>2.0s</b> 接入驾驶舱</span>';
      return;
    }
    this.selectionPanel.classList.remove('is-empty');
    this.selectionName.textContent = entity.name;
    this.selectionState.textContent = entity.paralyzed ? 'DISABLED' : 'LINK READY';
    this.selectionState.className = `state-chip ${entity.paralyzed ? 'is-hot' : 'is-ready'}`;
    this.selectionOrbit.textContent = `ORBIT ${entity.orbit.a.toFixed(1)} AU · E ${entity.orbit.e.toFixed(2)}`;
    this.selectionStatus.textContent = entity.paralyzed
      ? '瘫痪中 · 无法接入'
      : entity.originFaction === FACTION.ENEMY
        ? '已夺控 / CAPTURED'
        : '轨道正常 / NOMINAL';
    this.selectionAction.innerHTML = entity.paralyzed
      ? '<span class="mouse-key right-key">RMB</span><span>等待系统重启 · 无法接入</span>'
      : '<span class="mouse-key right-key">RMB</span><span>长按 <b>2.0s</b> 接入驾驶舱</span>';
  }

  setThreat(text, visible) {
    this.threatNotice.classList.toggle('is-visible', Boolean(visible));
    if (text) this.threatText.textContent = text;
  }

  setMode(mode) {
    document.body.classList.toggle('mode-fpv', mode === MODE.FPV);
    document.body.classList.toggle('mode-entering', mode === MODE.ENTERING);
    document.body.classList.toggle('mode-leaving', mode === MODE.LEAVING);
    if (mode !== MODE.FPV) {
      this.mouseLockHint.classList.remove('is-visible');
    }
  }

  setFPVShip(entity) {
    this.fpvShipName.textContent = entity?.name ?? 'SATELLITE';
    this.fpvShipStatus.textContent = entity?.paralyzed ? 'SYSTEM DISABLED' : 'HULL NOMINAL / LINK STABLE';
  }

  updateCharge({ charging, chargeProgress, cooldownRemaining, cooldownProgress, locked }) {
    const cooling = cooldownRemaining > 0;
    const active = charging || cooling;
    this.chargeHud.classList.toggle('is-visible', active);
    this.chargeHud.classList.toggle('is-cooldown', cooling && !charging);
    this.chargeHud.style.setProperty('--charge', String((charging ? chargeProgress : cooldownProgress) * 100));
    if (charging) {
      this.chargeText.textContent = `CHARGING ${Math.max(0, CFG.laserCharge * (1 - chargeProgress)).toFixed(1)}s`;
    } else if (cooling) {
      this.chargeText.textContent = `COOLDOWN ${cooldownRemaining.toFixed(1)}s`;
    } else {
      this.chargeText.textContent = 'LASER READY';
    }

    if (charging) {
      this.weaponState.textContent = 'CHARGING';
      this.weaponState.className = 'state-chip is-ready';
      this.weaponBar.style.width = `${chargeProgress * 100}%`;
      this.weaponHint.textContent = locked ? '目标锁定 · 视角已锁定' : '视角已锁定 · 搜索目标';
      this.weaponTimer.textContent = `LOCK ${Math.max(0, CFG.laserCharge * (1 - chargeProgress)).toFixed(1)}s`;
      this.weaponStateMini.textContent = 'CHARGING';
    } else if (cooling) {
      this.weaponState.textContent = 'COOLDOWN';
      this.weaponState.className = 'state-chip is-hot';
      this.weaponBar.style.width = `${Math.max(0, (1 - cooldownProgress) * 100)}%`;
      this.weaponHint.textContent = '冷却中 · 无法蓄力';
      this.weaponTimer.textContent = `${cooldownRemaining.toFixed(1)}s`;
      this.weaponStateMini.textContent = `CD ${cooldownRemaining.toFixed(1)}s`;
    } else {
      this.weaponState.textContent = 'READY';
      this.weaponState.className = 'state-chip is-ready';
      this.weaponBar.style.width = '100%';
      this.weaponHint.textContent = '长按左键开始蓄力';
      this.weaponTimer.textContent = `${CFG.laserCharge.toFixed(1)}s`;
      this.weaponStateMini.textContent = 'READY';
    }
  }

  updateDefenseStatus({ now, readyAt, active }) {
    const remaining = Math.max(0, readyAt - now);
    const ready = remaining <= 0;
    const progress = ready ? 100 : Math.max(0, Math.min(100, (1 - remaining / CFG.defenseCooldown) * 100));
    this.defenseProgress.style.setProperty('--def', String(progress));
    this.defenseOrb.classList.toggle('is-ready', ready && !active);
    this.defenseOrb.classList.toggle('is-cooling', !ready);
    this.defenseOrb.classList.toggle('is-active', Boolean(active));
    this.defensePanel.classList.toggle('is-cooling', !ready);
    this.defenseStateMini.textContent = active ? 'COUNTER' : ready ? 'READY' : `CD ${remaining.toFixed(1)}s`;
    if (active) {
      this.defenseLabel.textContent = 'COUNTER WINDOW';
      this.defenseTimer.textContent = '空格 · 在重合瞬间反制';
    } else if (ready) {
      this.defenseLabel.textContent = 'DEFENSE READY';
      this.defenseTimer.textContent = '完美反制就绪 · 微光待命';
    } else {
      this.defenseLabel.textContent = `DEFENSE COOLDOWN`;
      this.defenseTimer.textContent = `冷却 ${remaining.toFixed(1)}s · 无法格挡`;
    }
  }

  updateCaptureRing({ visible, progress, diameter, perfect, promptVisible }) {
    this.captureRing.classList.toggle('is-visible', Boolean(visible));
    this.captureRing.classList.toggle('is-perfect', Boolean(perfect));
    if (visible) {
      this.captureRing.style.width = `${diameter}px`;
      this.captureRing.style.height = `${diameter}px`;
      this.captureRing.style.opacity = String(Math.max(0.35, progress));
    }
    this.capturePrompt.classList.toggle('is-visible', Boolean(promptVisible));
  }

  updateDefenseRing({ visible, progress, diameter, perfect, promptVisible }) {
    this.defenseRing.classList.toggle('is-visible', Boolean(visible));
    this.defenseRing.classList.toggle('is-perfect', Boolean(perfect));
    if (visible) {
      this.defenseRing.style.width = `${diameter}px`;
      this.defenseRing.style.height = `${diameter}px`;
      this.defenseRing.style.opacity = String(0.5 + Math.min(1, progress) * 0.5);
    }
    this.defenseWarning.classList.toggle('is-visible', Boolean(promptVisible));
    this.defensePrompt.classList.toggle('is-visible', Boolean(visible));
  }

  setReticleState({ target = false, capture = false, locked = false }) {
    this.reticle.classList.toggle('is-target', Boolean(target));
    this.reticle.classList.toggle('is-capture', Boolean(capture));
    this.reticle.classList.toggle('is-locked', Boolean(locked));
  }

  updateLockBracket({ visible, x, y, size = 76 }) {
    this.lockBracket.classList.toggle('is-visible', Boolean(visible));
    if (!visible) return;
    this.lockBracket.style.left = `${x}px`;
    this.lockBracket.style.top = `${y}px`;
    this.lockBracket.style.width = `${size}px`;
    this.lockBracket.style.height = `${size}px`;
  }

  updateTargetPanel({ target, now, distance, captureTarget }) {
    if (!target) {
      this.targetPanel.classList.remove('is-visible');
      this.lastTargetVisible = false;
      return;
    }
    this.targetPanel.classList.add('is-visible');
    this.lastTargetVisible = true;
    this.targetName.textContent = target.name;
    const remaining = target.paralyzed ? target.paralyzedUntil - now : 0;
    this.targetDistance.textContent = `${distance.toFixed(1)} km`;
    if (target.paralyzed) {
      this.targetState.textContent = 'PARALYZED';
      this.targetState.className = 'state-chip is-hot';
      this.targetCountdown.textContent = `WINDOW ${Math.max(0, remaining).toFixed(1)}s`;
      this.targetBar.style.width = `${Math.max(0, Math.min(100, (remaining / CFG.paralyzeDuration) * 100))}%`;
    } else {
      this.targetState.textContent = captureTarget ? 'CAPTURE TARGET' : 'HOSTILE';
      this.targetState.className = 'state-chip';
      this.targetCountdown.textContent = 'ARMOR ACTIVE';
      this.targetBar.style.width = '100%';
    }
  }

  updateHold(visible, progress, x, y) {
    this.holdRing.classList.toggle('is-visible', Boolean(visible));
    if (!visible) {
      this.holdRing.classList.remove('is-complete');
      return;
    }
    this.holdRing.style.left = `${x}px`;
    this.holdRing.style.top = `${y}px`;
    const circumference = 219.91;
    this.holdProgress.style.strokeDashoffset = String(circumference * (1 - Math.max(0, Math.min(1, progress))));
    this.holdRing.classList.toggle('is-complete', progress >= 1);
    this.holdKey.textContent = progress >= 1 ? 'LINK' : 'RMB';
  }

  setSelectionFromTarget(target) {
    this.selectionName.textContent = target?.name ?? '未选择卫星';
  }

  showToast(text, { kicker = 'SYSTEM', type = '', duration = 2300 } = {}) {
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastKicker.textContent = kicker;
    this.toastText.textContent = text;
    this.toast.className = `toast is-visible ${type ? `is-${type}` : ''}`.trim();
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('is-visible');
    }, duration);
  }

  showBanner(text, { kicker = 'THREAT', duration = 2400 } = {}) {
    if (this.bannerTimer) window.clearTimeout(this.bannerTimer);
    this.targetBannerKicker.textContent = kicker;
    this.targetBannerText.textContent = text;
    this.targetBanner.classList.add('is-visible');
    this.bannerTimer = window.setTimeout(() => {
      this.targetBanner.classList.remove('is-visible');
    }, duration);
  }

  hideBanner() {
    this.targetBanner.classList.remove('is-visible');
  }

  flash(kind = 'white') {
    const el = kind === 'red' ? this.redFlash : kind === 'success' ? this.successFlash : this.whiteFlash;
    el.classList.remove('is-active');
    // Force a reflow so a repeated flash restarts the animation.
    void el.offsetWidth;
    el.classList.add('is-active');
    if (this.flashTimers.has(el)) window.clearTimeout(this.flashTimers.get(el));
    const timer = window.setTimeout(() => el.classList.remove('is-active'), 620);
    this.flashTimers.set(el, timer);
  }

  showMouseLockHint(visible) {
    if (!document.body.classList.contains('mode-fpv')) return;
    if (this.lockHintTimer) window.clearTimeout(this.lockHintTimer);
    this.mouseLockHint.classList.toggle('is-visible', Boolean(visible));
    if (visible) {
      this.lockHintTimer = window.setTimeout(() => {
        this.mouseLockHint.classList.remove('is-visible');
      }, 3200);
    }
  }

  hideIntro() {
    this.intro.classList.add('is-hidden');
    document.body.classList.remove('prelaunch');
  }

  showIntro() {
    this.intro.classList.remove('is-hidden');
    document.body.classList.add('prelaunch');
  }

  updateVictory({ captured, total, counters, elapsed }) {
    this.victoryText.textContent = `敌方全部卫星已纳入己方控制。${total} 颗敌星归零，星域接管完成。`;
    this.victoryCaptured.textContent = `${captured} / ${total}`;
    this.victoryCounters.textContent = String(counters);
    const s = Math.floor(elapsed);
    this.victoryTime.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    this.victory.classList.add('is-visible');
  }

  hideVictory() {
    this.victory.classList.remove('is-visible');
  }

  reset() {
    this.toast.classList.remove('is-visible');
    this.targetBanner.classList.remove('is-visible');
    this.defenseWarning.classList.remove('is-visible');
    this.captureRing.classList.remove('is-visible');
    this.defenseRing.classList.remove('is-visible');
    this.capturePrompt.classList.remove('is-visible');
    this.defensePrompt.classList.remove('is-visible');
    this.chargeHud.classList.remove('is-visible');
    this.targetPanel.classList.remove('is-visible');
    this.lockBracket.classList.remove('is-visible');
    this.holdRing.classList.remove('is-visible');
    this.threatNotice.classList.remove('is-visible');
    this.defenseWarning.classList.remove('is-visible');
    this.mouseLockHint.classList.remove('is-visible');
    this.victory.classList.remove('is-visible');
    this.reticle.className = 'reticle';
    this.setMode(MODE.OVERVIEW);
  }
}
