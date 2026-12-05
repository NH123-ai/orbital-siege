import * as THREE from 'three';
import { CFG, COLORS, FACTION, MODE, createFleetDefinitions } from './constants.js';
import { World } from './world.js';
import { HUD } from './hud.js';
import { InputController } from './input.js';
import { AudioEngine } from './audio.js';
import {
  FleetConfigUI,
  loadFleetConfig,
  normalizeFleetConfig,
  saveFleetConfig,
} from './fleet-config.js';
import {
  canTriggerDefense,
  captureRingDiameter,
  captureTiming,
  chooseTargetEntity,
  defenseRingDiameter,
  defenseTiming,
  nextAttackDelay,
} from './mechanics.js';

const clamp = THREE.MathUtils.clamp;

function recommendedOverviewDistance(total) {
  if (total <= 2) return 98;
  if (total <= 4) return 108;
  if (total <= 6) return 114;
  if (total <= 8) return CFG.overviewDistance;
  if (total <= 10) return 130;
  return 144;
}

function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export class Game {
  constructor() {
    document.body.classList.add('prelaunch');
    this.hud = new HUD();
    this.audio = new AudioEngine();
    this.world = new World(document.querySelector('#viewport'));
    this.fleetConfig = loadFleetConfig();
    this.configOpen = false;
    this.entities = this.world.createAllSatellites(
      createFleetDefinitions(this.fleetConfig.playerCount, this.fleetConfig.enemyCount),
    );
    this.hud.buildMarkers(this.entities);
    this.hud.buildFleetNodes(this.entities);
    this.input = new InputController(this, this.world.renderer.domElement, this.hud);
    this.camera = this.world.camera;

    this.mode = MODE.INTRO;
    this.time = 0;
    this.ambientTime = 0;
    this.lastFrame = performance.now();
    this.timeFrozen = false;
    this.autoPaused = false;

    this.overview = {
      target: new THREE.Vector3(0, 0, 0),
      targetGoal: new THREE.Vector3(0, 0, 0),
      yaw: CFG.overviewYaw,
      yawGoal: CFG.overviewYaw,
      pitch: CFG.overviewPitch,
      pitchGoal: CFG.overviewPitch,
      distance: CFG.overviewDistance,
      distanceGoal: CFG.overviewDistance,
    };

    const initialFleetDistance = recommendedOverviewDistance(
      this.fleetConfig.playerCount + this.fleetConfig.enemyCount,
    );
    this.overview.distance = initialFleetDistance;
    this.overview.distanceGoal = initialFleetDistance;

    this.selected = null;
    this.piloted = null;
    this.pendingPointerLock = false;
    this.fpvYaw = 0;
    this.fpvPitch = 0;
    this.entering = null;
    this.leaving = null;
    this.victoryStart = 0;
    this.victoryAt = null;
    this.shake = 0;
    this.shakeTime = 0;

    this.laser = {
      charging: false,
      chargeStart: 0,
      cooldownUntil: 0,
      lock: null,
      shots: 0,
    };

    this.defense = {
      readyAt: 0,
      active: false,
      start: 0,
      fireAt: 0,
      attack: null,
      counters: 0,
    };

    this.attack = null;
    this.nextAttackAt = CFG.aiFirstAttack;
    this.stats = {
      captured: 0,
      counters: 0,
      enemyAttacks: 0,
      playerHits: 0,
      startedAt: 0,
    };

    this.capture = {
      target: null,
      cycleStart: 0,
      phase: 'early',
    };

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._temp = new THREE.Vector3();
    this._tempo = new THREE.Vector3();
    this._overviewProbe = new THREE.PerspectiveCamera();
    this._openTarget = null;
    this.hudDirty = true;

    this.bindUi();
    this.configUi = new FleetConfigUI(this, this.fleetConfig);
    this.applyOverviewCamera(0, true);
    this.input.enabled = false;
    this.loop = this.loop.bind(this);
    this.exposeDebug();
    requestAnimationFrame(this.loop);
  }

  bindUi() {
    document.querySelector('#startBtn')?.addEventListener('click', () => this.start());
    document.querySelector('#restartBtn')?.addEventListener('click', () => {
      const url = new URL(window.location.href);
      url.search = '?autostart=1';
      window.location.href = url.href;
    });
    document.querySelector('#reconfigureBtn')?.addEventListener('click', () => {
      const url = new URL(window.location.href);
      url.search = '';
      window.location.href = url.href;
    });
    document.querySelector('#muteBtn')?.addEventListener('click', () => this.toggleMute());
    document.querySelector('#fullscreenBtn')?.addEventListener('click', () => this.toggleFullscreen());
    window.addEventListener('resize', () => this.world.resize());
    window.addEventListener('blur', () => {
      this.autoPaused = true;
      this.input.cancelAll();
      this.audio.stopCharge();
    });
    window.addEventListener('focus', () => {
      this.autoPaused = false;
      this.lastFrame = performance.now();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.input.cancelAll();
        this.audio.stopCharge();
      } else {
        this.lastFrame = performance.now();
      }
    });
  }

  applyFleetConfig(playerCount, enemyCount) {
    if (this.mode !== MODE.INTRO) return false;
    const next = normalizeFleetConfig({ playerCount, enemyCount });
    const changed =
      next.playerCount !== this.fleetConfig.playerCount ||
      next.enemyCount !== this.fleetConfig.enemyCount;
    this.fleetConfig = next;
    saveFleetConfig(next);
    if (changed) this.rebuildFleet();
    this.configUi?.setApplied(next);
    this.overview.distanceGoal = recommendedOverviewDistance(
      next.playerCount + next.enemyCount,
    );
    this.hud.updateFleet(this.entities);
    this.hud.showToast(
      `舰队配置已更新 // ${next.playerCount} V ${next.enemyCount}`,
      { kicker: 'FLEET', duration: 2200 },
    );
    return true;
  }

  rebuildFleet() {
    const definitions = createFleetDefinitions(
      this.fleetConfig.playerCount,
      this.fleetConfig.enemyCount,
    );
    this.entities = this.world.resetSatellites(definitions);
    this.selected = null;
    this.piloted = null;
    this.attack = null;
    this.nextAttackAt = CFG.aiFirstAttack;
    this.victoryAt = null;
    this.stats = { captured: 0, counters: 0, enemyAttacks: 0, playerHits: 0, startedAt: 0 };
    this.defense.readyAt = 0;
    this.defense.active = false;
    this.defense.attack = null;
    this.defense.counters = 0;
    this.laser.charging = false;
    this.laser.chargeStart = 0;
    this.laser.cooldownUntil = 0;
    this.laser.lock = null;
    this.laser.shots = 0;
    this.capture.target = null;
    this.capture.cycleStart = 0;
    this.capture.phase = 'early';
    this.entering = null;
    this.leaving = null;
    this.world.setSelected(null);
    this.world.selectionGroup.visible = false;
    this.hud.buildMarkers(this.entities);
    this.hud.buildFleetNodes(this.entities);
    this.hud.updateSelection(null);
    this.hud.updateFleet(this.entities);
    this.hud.setThreat(null, false);
    this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.updateLockBracket({ visible: false });
    this.hud.setMode(MODE.INTRO);
  }

  start() {
    if (this.mode !== MODE.INTRO || this.configOpen) return;
    this.configUi?.close();
    this.audio.ensure();
    this.audio.click();
    this.time = 0;
    this.mode = MODE.OVERVIEW;
    this.selected = null;
    this.piloted = null;
    this.attack = null;
    this.nextAttackAt = CFG.aiFirstAttack;
    this.victoryAt = null;
    this.stats = { captured: 0, counters: 0, enemyAttacks: 0, playerHits: 0, startedAt: 0 };
    this.defense.readyAt = 0;
    this.defense.active = false;
    this.defense.attack = null;
    this.defense.counters = 0;
    this.laser.charging = false;
    this.laser.cooldownUntil = 0;
    this.laser.lock = null;
    this.laser.shots = 0;
    this.capture.target = null;
    this.overview.target.set(0, 0, 0);
    this.overview.targetGoal.set(0, 0, 0);
    this.overview.yaw = CFG.overviewYaw;
    this.overview.yawGoal = CFG.overviewYaw;
    this.overview.pitch = CFG.overviewPitch;
    this.overview.pitchGoal = CFG.overviewPitch;
    const recommendedDistance = recommendedOverviewDistance(
      this.fleetConfig.playerCount + this.fleetConfig.enemyCount,
    );
    this.overview.distance = recommendedDistance;
    this.overview.distanceGoal = recommendedDistance;
    this.world.setSelected(null);
    for (const entity of this.entities) {
      entity.group.visible = true;
      this.world.applyFactionVisual(entity);
    }
    this.hud.hideIntro();
    this.hud.setMode(MODE.OVERVIEW);
    this.hud.updateFleet(this.entities);
    this.hud.updateSelection(null);
    this.hud.showBanner(
      `MISSION START // ${this.fleetConfig.playerCount} V ${this.fleetConfig.enemyCount}`,
      { kicker: 'BRIEF', duration: 3200 },
    );
    this.hud.showToast('轨道链路建立 // 左键选择己方卫星', {
      kicker: 'SYSTEM',
      duration: 3200,
    });
    this.input.enabled = true;
    this.applyOverviewCamera(0, false);
  }

  toggleMute() {
    const muted = !this.audio.muted;
    this.audio.setMuted(muted);
    document.body.classList.toggle('muted', muted);
    this.hud.showToast(muted ? '音频已静音' : '音频已启用', {
      kicker: 'AUDIO',
      duration: 1300,
    });
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    if (!this.autoPaused) this.ambientTime += dt;
    if (
      this.mode !== MODE.INTRO &&
      this.mode !== MODE.VICTORY &&
      !this.timeFrozen &&
      !this.autoPaused
    ) {
      this.time += dt;
    }

    this.input.update();
    this.update(dt);

    this.world.update(this.ambientTime, dt);
    this.updateCamera(dt);
    this.updateMarkers();
    this.updateHud();
    this.world.render();
    requestAnimationFrame(this.loop);
  }

  update(dt) {
    if (this.mode === MODE.INTRO) {
      this.laser.charging = false;
      return;
    }
    if (this.mode === MODE.VICTORY) {
      return;
    }

    this.updateParalysis();
    this.updateAttack();
    this.updateAI();
    this.updateLaserCharge();
    this.updateCapture();
    this.updateVictoryPending();
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  /* ------------------------------------------------------------------ */
  /* Camera                                                             */
  /* ------------------------------------------------------------------ */

  applyOverviewCamera(dt, intro = false) {
    if (!intro) {
      let forwardInput = 0;
      let rightInput = 0;
      if (this.mode === MODE.OVERVIEW) {
        if (this.input.keys.has('KeyW')) forwardInput += 1;
        if (this.input.keys.has('KeyS')) forwardInput -= 1;
        if (this.input.keys.has('KeyD')) rightInput += 1;
        if (this.input.keys.has('KeyA')) rightInput -= 1;
      }

      if (forwardInput !== 0 || rightInput !== 0) {
        this._forward.set(-Math.sin(this.overview.yawGoal), 0, -Math.cos(this.overview.yawGoal));
        this._right.set(Math.cos(this.overview.yawGoal), 0, -Math.sin(this.overview.yawGoal));
        this.overview.targetGoal
          .addScaledVector(this._forward, forwardInput * CFG.overviewPanSpeed * dt)
          .addScaledVector(this._right, rightInput * CFG.overviewPanSpeed * dt);
        this.overview.targetGoal.y = 0;
        if (this.overview.targetGoal.length() > CFG.overviewPanBounds) {
          this.overview.targetGoal.setLength(CFG.overviewPanBounds);
        }
      }

      this.overview.target.lerp(this.overview.targetGoal, 1 - Math.exp(-7 * dt));
      this.overview.yaw = THREE.MathUtils.damp(this.overview.yaw, this.overview.yawGoal, 10, dt);
      this.overview.pitch = THREE.MathUtils.damp(
        this.overview.pitch,
        this.overview.pitchGoal,
        10,
        dt,
      );
      this.overview.distance = THREE.MathUtils.damp(
        this.overview.distance,
        this.overview.distanceGoal,
        8,
        dt,
      );
    } else {
      this.overview.target.lerp(this.overview.targetGoal, 1 - Math.exp(-4 * dt));
      this.overview.yaw = CFG.overviewYaw + Math.sin(this.ambientTime * 0.035) * 0.055;
      this.overview.pitch = CFG.overviewPitch + Math.sin(this.ambientTime * 0.024) * 0.015;
      this.overview.distance = THREE.MathUtils.damp(
        this.overview.distance,
        this.overview.distanceGoal,
        3,
        dt,
      );
    }

    const distance = this.overview.distance;
    const cp = Math.cos(this.overview.pitch);
    const position = this._temp.set(
      this.overview.target.x + Math.sin(this.overview.yaw) * cp * distance,
      this.overview.target.y + Math.sin(this.overview.pitch) * distance,
      this.overview.target.z + Math.cos(this.overview.yaw) * cp * distance,
    );
    this.camera.position.copy(position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.overview.target);
    if (Math.abs(this.camera.fov - CFG.overviewFov) > 0.001) {
      this.camera.fov = CFG.overviewFov;
      this.camera.updateProjectionMatrix();
    }
    this.applyShake();
  }

  getOverviewPose() {
    const distance = this.overview.distance;
    const cp = Math.cos(this.overview.pitch);
    const pos = new THREE.Vector3(
      this.overview.target.x + Math.sin(this.overview.yaw) * cp * distance,
      this.overview.target.y + Math.sin(this.overview.pitch) * distance,
      this.overview.target.z + Math.cos(this.overview.yaw) * cp * distance,
    );
    const probe = this._overviewProbe;
    probe.position.copy(pos);
    probe.up.set(0, 1, 0);
    probe.lookAt(this.overview.target);
    return { pos, quat: probe.quaternion.clone(), fov: CFG.overviewFov };
  }

  getFpvAnchor(entity) {
    const anchor = entity.position.clone();
    const outward = anchor.clone().normalize();
    if (outward.lengthSq() < 0.0001) outward.set(0, 1, 0);
    return anchor.addScaledVector(outward, 3.5);
  }

  getFpvPose(entity) {
    const pos = this.getFpvAnchor(entity);
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.fpvPitch, this.fpvYaw, 0, 'YXZ'),
    );
    return { pos, quat, fov: CFG.fpvFov };
  }

  rotateOverview(dx, dy) {
    if (this.mode !== MODE.OVERVIEW) return;
    this.overview.yawGoal -= dx * 0.0052;
    this.overview.pitchGoal = clamp(
      this.overview.pitchGoal + dy * 0.0044,
      CFG.overviewMinPitch,
      CFG.overviewMaxPitch,
    );
  }

  zoom(deltaY) {
    if (this.mode !== MODE.OVERVIEW) return;
    this.overview.distanceGoal = clamp(
      this.overview.distanceGoal * (1 + deltaY * 0.0011),
      CFG.overviewMinDistance,
      CFG.overviewMaxDistance,
    );
  }

  look(dx, dy) {
    if (this.mode !== MODE.FPV || this.laser.charging) return;
    this.fpvYaw -= dx * CFG.fpvMouseSensitivity;
    this.fpvPitch = clamp(
      this.fpvPitch - dy * CFG.fpvMouseSensitivity,
      -CFG.fpvPitchLimit,
      CFG.fpvPitchLimit,
    );
  }

  applyShake() {
    if (this.shake <= 0.001) return;
    const amount = this.shake * 0.32;
    this.camera.position.x += (Math.random() - 0.5) * amount;
    this.camera.position.y += (Math.random() - 0.5) * amount;
    this.camera.position.z += (Math.random() - 0.5) * amount;
  }

  updateCamera(dt) {
    if (this.mode === MODE.INTRO) {
      this.applyOverviewCamera(dt, true);
      return;
    }
    if (this.mode === MODE.OVERVIEW) {
      this.applyOverviewCamera(dt, false);
      return;
    }
    if (this.mode === MODE.ENTERING) {
      this.updateEnteringCamera();
      return;
    }
    if (this.mode === MODE.FPV) {
      this.updateFpvCamera();
      return;
    }
    if (this.mode === MODE.LEAVING) {
      this.updateLeavingCamera();
      return;
    }
    if (this.mode === MODE.VICTORY) {
      this.updateVictoryCamera();
    }
  }

  updateEnteringCamera() {
    const e = this.entering;
    if (!e) return;
    const pose = this.getFpvPose(e.sat);
    const t = clamp((this.time - e.start) / e.duration, 0, 1);
    const k = smoothstep(t);
    this.camera.position.lerpVectors(e.fromPos, pose.pos, k);
    this.camera.quaternion.slerpQuaternions(e.fromQuat, pose.quat, k);
    this.camera.fov = THREE.MathUtils.lerp(e.fromFov, pose.fov, k);
    this.camera.updateProjectionMatrix();
    this.applyShake();
    if (t >= 1) this.completeEntering();
  }

  updateFpvCamera() {
    if (!this.piloted) return;
    const pose = this.getFpvPose(this.piloted);
    this.camera.position.copy(pose.pos);
    this.camera.quaternion.copy(pose.quat);
    if (Math.abs(this.camera.fov - pose.fov) > 0.001) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }
    this.applyShake();
  }

  updateLeavingCamera() {
    const e = this.leaving;
    if (!e) return;
    const target = this.getOverviewPose();
    const t = clamp((this.time - e.start) / e.duration, 0, 1);
    const k = smoothstep(t);
    this.camera.position.lerpVectors(e.fromPos, target.pos, k);
    this.camera.quaternion.slerpQuaternions(e.fromQuat, target.quat, k);
    this.camera.fov = THREE.MathUtils.lerp(e.fromFov, target.fov, k);
    this.camera.updateProjectionMatrix();
    this.applyShake();
    if (t >= 1) this.completeLeaving();
  }

  updateVictoryCamera() {
    const t = this.ambientTime - this.victoryStart;
    const angle = 0.5 + t * 0.035;
    const radius = 112 + Math.sin(t * 0.13) * 10;
    const height = 52 + Math.sin(t * 0.09) * 12;
    this.camera.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
    if (Math.abs(this.camera.fov - 51) > 0.001) {
      this.camera.fov = 51;
      this.camera.updateProjectionMatrix();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Selection / FPV transitions                                        */
  /* ------------------------------------------------------------------ */

  selectAt(clientX, clientY) {
    if (this.mode !== MODE.OVERVIEW) return;
    const entity = this.world.pickAt(clientX, clientY);
    if (!entity) {
      this.selectEntity(null);
      return;
    }
    if (entity.faction !== FACTION.PLAYER) {
      this.hud.showToast('敌方卫星 // 需先瘫痪并完成夺控', {
        kicker: 'DENIED',
        type: 'warning',
        duration: 1900,
      });
      return;
    }
    if (entity.paralyzed) {
      this.hud.showToast(`${entity.name} 系统瘫痪 // 无法接入`, {
        kicker: 'DENIED',
        type: 'warning',
        duration: 1900,
      });
      return;
    }
    this.selectEntity(entity);
    this.audio.select();
  }

  selectEntity(entity) {
    if (entity && (entity.faction !== FACTION.PLAYER || entity.paralyzed)) entity = null;
    this.selected = entity ?? null;
    this.world.setSelected(this.selected);
    this.hud.updateSelection(this.selected);
    if (this.selected) {
      this.hud.showToast(`已选中 ${this.selected.name} // 长按右键接入`, {
        kicker: 'SELECT',
        duration: 1700,
      });
    }
  }

  cancelHold() {
    this.hud.updateHold(false, 0, 0, 0);
  }

  beginEnterFPV() {
    if (this.mode !== MODE.OVERVIEW) return;
    const entity = this.selected;
    if (!entity || entity.faction !== FACTION.PLAYER || entity.paralyzed) {
      this.hud.updateHold(false, 0, 0, 0);
      return;
    }
    this.hud.updateHold(false, 0, 0, 0);
    this.mode = MODE.ENTERING;
    this.piloted = entity;
    this.pendingPointerLock = true;
    this.laser.charging = false;
    this.laser.lock = null;
    this.capture.target = null;
    this.world.setSelected(null);
    const fromPos = this.camera.position.clone();
    const fromQuat = this.camera.quaternion.clone();
    const anchor = this.getFpvAnchor(entity);
    const inward = new THREE.Vector3(0, 0, 0).sub(anchor).normalize();
    this.fpvYaw = Math.atan2(-inward.x, -inward.z);
    this.fpvPitch = clamp(Math.asin(clamp(inward.y, -1, 1)), -CFG.fpvPitchLimit, CFG.fpvPitchLimit);
    this.entering = {
      sat: entity,
      start: this.time,
      duration: CFG.enterTransition,
      fromPos,
      fromQuat,
      fromFov: this.camera.fov,
    };
    this.hud.setMode(MODE.ENTERING);
    this.hud.setFPVShip(entity);
    this.hud.showBanner(`LINKING // ${entity.name}`, { kicker: 'FPV', duration: 1900 });
    this.hud.showToast('正在接入驾驶舱 // 链路同步中', { kicker: 'LINK', duration: 1900 });
    this.audio.lock();
  }

  completeEntering() {
    if (!this.entering) return;
    const entity = this.entering.sat;
    this.entering = null;
    this.mode = MODE.FPV;
    this.hud.setMode(MODE.FPV);
    this.hud.setFPVShip(entity);
    this.hud.updateSelection(null);
    this.hud.updateHold(false, 0, 0, 0);
    this.world.setShipVisible(entity, false);
    this.hud.showToast('驾驶舱在线 // 长按左键蓄力', {
      kicker: 'FPV LINK',
      duration: 2300,
    });
    this.audio.select();
    this.hud.showMouseLockHint(!this.input.pointerLocked);
  }

  exitFPV(reason = 'manual') {
    if (this.mode !== MODE.FPV) return;
    const ship = this.piloted;
    const fromPos = this.camera.position.clone();
    const fromQuat = this.camera.quaternion.clone();
    const fromFov = this.camera.fov;
    this.laser.charging = false;
    this.laser.lock = null;
    this.audio.stopCharge();
    this.capture.target = null;
    this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    if (this.attack?.defenseActive) {
      this.attack.defenseActive = false;
    }
    this.defense.active = false;
    this.defense.attack = null;
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.updateDefenseStatus({ now: this.time, readyAt: this.defense.readyAt, active: false });
    this.piloted = null;
    this.pendingPointerLock = false;
    this.input.releasePointerLock();
    this.mode = MODE.LEAVING;
    this.hud.setMode(MODE.LEAVING);
    this.hud.setReticleState({});
    this.hud.updateLockBracket({ visible: false });
    this.leaving = {
      ship,
      start: this.time,
      duration: reason === 'hit' ? CFG.forcedExitTransition : CFG.exitTransition,
      fromPos,
      fromQuat,
      fromFov,
      selectAfter: reason !== 'hit' && Boolean(ship && !ship.paralyzed),
      reason,
    };
    if (reason === 'hit') {
      this.hud.flash('red');
      this.hud.showToast('本机被敌方激光命中 // 强制脱离驾驶舱', {
        kicker: 'CRITICAL',
        type: 'warning',
        duration: 3000,
      });
    }
  }

  completeLeaving() {
    const e = this.leaving;
    this.leaving = null;
    this.mode = MODE.OVERVIEW;
    this.hud.setMode(MODE.OVERVIEW);
    if (e?.ship) this.world.setShipVisible(e.ship, true);
    if (e?.selectAfter && e.ship?.faction === FACTION.PLAYER && !e.ship.paralyzed) {
      this.selectEntity(e.ship);
    } else {
      this.selectEntity(null);
    }
    this.hud.updateHold(false, 0, 0, 0);
    this.hud.setThreat(null, false);
  }

  forceExitFromHit(ship) {
    if (this.mode === MODE.FPV) {
      this.exitFPV('hit');
    } else if (this.mode === MODE.ENTERING) {
      const fromPos = this.camera.position.clone();
      const fromQuat = this.camera.quaternion.clone();
      const fromFov = this.camera.fov;
      this.entering = null;
      this.piloted = null;
      this.pendingPointerLock = false;
      this.laser.charging = false;
      this.laser.lock = null;
      this.audio.stopCharge();
      this.capture.target = null;
      this.hud.updateCaptureRing({ visible: false, promptVisible: false });
      this.defense.active = false;
      this.defense.attack = null;
      this.hud.updateDefenseRing({ visible: false, promptVisible: false });
      this.input.releasePointerLock();
      this.mode = MODE.LEAVING;
      this.hud.setMode(MODE.LEAVING);
      this.leaving = {
        ship,
        start: this.time,
        duration: CFG.forcedExitTransition,
        fromPos,
        fromQuat,
        fromFov,
        selectAfter: false,
        reason: 'hit',
      };
      this.hud.flash('red');
      this.hud.showToast('本机被敌方激光命中 // 强制脱离驾驶舱', {
        kicker: 'CRITICAL',
        type: 'warning',
        duration: 3000,
      });
    }
  }

  requestPointerLock() {
    this.pendingPointerLock = false;
    this.input.requestPointerLock();
  }

  /* ------------------------------------------------------------------ */
  /* Player weapon                                                      */
  /* ------------------------------------------------------------------ */

  beginCharge() {
    if (this.mode !== MODE.FPV || this.laser.charging) return;
    if (this.time < this.laser.cooldownUntil) {
      this.hud.showToast(`激光冷却 ${(this.laser.cooldownUntil - this.time).toFixed(1)}s`, {
        kicker: 'WEAPON',
        type: 'warning',
        duration: 1200,
      });
      return;
    }
    this.laser.charging = true;
    this.laser.chargeStart = this.time;
    this.laser.lock = this.acquireEnemy(CFG.laserLockCone);
    this.audio.beginCharge();
    if (this.laser.lock) this.audio.lock();
  }

  releaseCharge() {
    if (!this.laser.charging) return;
    this.laser.charging = false;
    this.laser.lock = null;
    this.audio.stopCharge();
  }

  updateLaserCharge() {
    if (!this.laser.charging) return;
    if (this.mode !== MODE.FPV || !this.piloted) {
      this.laser.charging = false;
      this.laser.lock = null;
      this.audio.stopCharge();
      return;
    }
    const elapsed = this.time - this.laser.chargeStart;
    if (this.laser.lock) {
      const angle = this.angleToEntity(this.laser.lock);
      if (
        this.laser.lock.faction !== FACTION.ENEMY ||
        !this.laser.lock.group.visible ||
        angle > CFG.laserLockKeepCone
      ) {
        this.laser.lock = null;
      }
    }
    if (!this.laser.lock) {
      this.laser.lock = this.acquireEnemy(CFG.laserLockCone);
      if (this.laser.lock) this.audio.lock();
    }
    if (elapsed >= CFG.laserCharge) {
      this.fireLaser();
    }
  }

  acquireEnemy(cone) {
    if (!this.piloted) return null;
    const forward = this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let best = null;
    let bestAngle = cone;
    let bestDistance = Infinity;
    for (const entity of this.entities) {
      if (entity.faction !== FACTION.ENEMY) continue;
      const to = this._temp.subVectors(entity.position, this.camera.position);
      const distance = to.length();
      if (distance > CFG.laserRange || distance < 0.001) continue;
      const angle = forward.angleTo(to.divideScalar(distance));
      if (angle < bestAngle || (Math.abs(angle - bestAngle) < 0.0001 && distance < bestDistance)) {
        best = entity;
        bestAngle = angle;
        bestDistance = distance;
      }
    }
    return best;
  }

  angleToEntity(entity) {
    const forward = this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const to = this._temp.subVectors(entity.position, this.camera.position);
    if (to.lengthSq() < 0.0001) return Math.PI;
    return forward.angleTo(to.normalize());
  }

  fireLaser() {
    if (!this.laser.charging) return;
    this.laser.charging = false;
    this.laser.chargeStart = 0;
    this.laser.cooldownUntil = this.time + CFG.laserCooldown;
    this.laser.shots += 1;
    this.audio.stopCharge();
    this.audio.laser();

    const forward = this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).clone();
    const from = this.camera.position.clone().addScaledVector(forward, 1.7);
    let target = this.laser.lock;
    if (
      target &&
      (target.faction !== FACTION.ENEMY ||
        this.angleToEntity(target) > CFG.laserLockKeepCone)
    ) {
      target = null;
    }
    if (!target) target = this.acquireEnemy(CFG.laserHitCone);
    this.laser.lock = null;

    const to = target
      ? target.position.clone()
      : this.camera.position.clone().addScaledVector(forward, CFG.laserRange);
    this.world.spawnPlayerLaser(from, to);
    this.shake = Math.max(this.shake, 0.55);

    if (!target) {
      this.hud.showToast('激光未命中 // 目标脱离火控', {
        kicker: 'WEAPON',
        type: 'warning',
        duration: 1600,
      });
      return;
    }

    this.world.spawnBurst(target.position, COLORS.enemy, 46, 15);
    this.world.spawnShockwave(target.position, COLORS.enemyHot, 11);
    this.paralyzeEntity(target, { source: 'player' });
    this.hud.flash('success');
    this.hud.showToast(`${target.name} 已瘫痪 // 10.0s 夺控窗口`, {
      kicker: 'WEAPON HIT',
      type: 'success',
      duration: 2600,
    });
    this.audio.impact();
  }

  /* ------------------------------------------------------------------ */
  /* Capture                                                            */
  /* ------------------------------------------------------------------ */

  findCaptureTarget() {
    if (!this.piloted) return null;
    const forward = this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let best = null;
    let bestAngle = CFG.captureCone;
    let bestDistance = Infinity;
    for (const entity of this.entities) {
      if (entity.faction !== FACTION.ENEMY || !entity.paralyzed) continue;
      const to = this._temp.subVectors(entity.position, this.camera.position);
      const distance = to.length();
      if (distance > CFG.laserRange || distance < 0.001) continue;
      const angle = forward.angleTo(to.divideScalar(distance));
      if (angle < bestAngle || (Math.abs(angle - bestAngle) < 0.0001 && distance < bestDistance)) {
        best = entity;
        bestAngle = angle;
        bestDistance = distance;
      }
    }
    return best;
  }

  updateCapture() {
    if (this.mode !== MODE.FPV) {
      if (this.capture.target) {
        this.capture.target = null;
      }
      return;
    }
    if (this.defense.active) {
      if (this.capture.target) {
        this.capture.target = null;
        this.hud.updateCaptureRing({ visible: false, promptVisible: false });
      }
      return;
    }
    const target = this.findCaptureTarget();
    if (!target) {
      if (this.capture.target) {
        this.capture.target = null;
      }
      this.hud.updateCaptureRing({ visible: false, promptVisible: false });
      return;
    }
    if (this.capture.target !== target) {
      this.capture.target = target;
      this.capture.cycleStart = this.time;
      this.capture.phase = 'early';
    }
    let elapsed = this.time - this.capture.cycleStart;
    let timing = captureTiming(elapsed);
    if (timing.phase === 'reset') {
      this.capture.cycleStart = this.time;
      elapsed = 0;
      timing = captureTiming(0);
    }
    this.capture.phase = timing.phase;
    const progress = clamp(elapsed / CFG.capturePerfectStart, 0, 1);
    const diameter = captureRingDiameter(progress);
    this.hud.updateCaptureRing({
      visible: true,
      progress,
      diameter,
      perfect: timing.phase === 'perfect',
      promptVisible: true,
    });
    this.hud.setReticleState({
      target: true,
      capture: true,
      locked: Boolean(this.laser.charging && this.laser.lock),
    });
  }

  attemptCapture() {
    if (this.mode !== MODE.FPV || !this.capture.target) return;
    const target = this.capture.target;
    const elapsed = this.time - this.capture.cycleStart;
    const timing = captureTiming(elapsed);
    if (timing.phase === 'perfect') {
      this.captureSuccess(target);
    } else if (timing.phase === 'early' || timing.phase === 'late') {
      this.capture.cycleStart = this.time;
      this.capture.phase = 'early';
      this.audio.error();
      this.shake = Math.max(this.shake, 0.3);
      this.hud.showToast(
        timing.phase === 'early' ? '夺控时机过早 // 光圈已重置' : '夺控时机过晚 // 光圈已重置',
        { kicker: 'CAPTURE FAIL', type: 'warning', duration: 1700 },
      );
    }
  }

  captureSuccess(target) {
    if (!target || target.faction !== FACTION.ENEMY || !target.paralyzed) return;
    const position = target.position.clone();
    this.world.setFaction(target, FACTION.PLAYER);
    this.world.setParalyzed(target, false, 0);
    this.world.spawnBurst(position, COLORS.player, 56, 16);
    this.world.spawnShockwave(position, COLORS.white, 14);
    this.hud.flash('success');
    this.audio.capture();
    this.stats.captured += 1;
    this.capture.target = null;
    this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    if (this.attack && this.attack.attacker === target) {
      this.cancelAttack('captured');
    }
    this.hud.updateFleet(this.entities);
    this.hud.showToast(`${target.name} 夺控成功 // 已纳入己方控制`, {
      kicker: 'CAPTURED',
      type: 'success',
      duration: 2800,
    });
    this.hud.showBanner('ASSET CAPTURED // ' + target.name, {
      kicker: 'ORBITAL DOMINION',
      duration: 2200,
    });
    const remaining = this.enemyCount();
    if (remaining === 0 && this.victoryAt == null) {
      this.victoryAt = this.time + 1.0;
      this.nextAttackAt = Number.POSITIVE_INFINITY;
      if (this.attack) this.cancelAttack('victory');
      this.hud.showBanner('ALL HOSTILE ASSETS CAPTURED', {
        kicker: 'ORBITAL DOMINION',
        duration: 3000,
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Paralysis                                                          */
  /* ------------------------------------------------------------------ */

  paralyzeEntity(entity, { source = 'player', cancelAttack = true } = {}) {
    if (!entity) return;
    const wasParalyzed = entity.paralyzed;
    entity.paralyzed = true;
    entity.paralyzedUntil = this.time + CFG.paralyzeDuration;
    this.world.setParalyzed(entity, true, entity.paralyzedUntil);
    if (this.capture.target === entity) {
      this.capture.target = null;
      this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    }
    if (this.selected === entity && this.mode === MODE.OVERVIEW) {
      this.selectEntity(null);
    }
    if (cancelAttack && this.attack && (this.attack.attacker === entity || this.attack.target === entity)) {
      this.cancelAttack('disabled');
    }
    if (source === 'enemy') {
      this.stats.playerHits += wasParalyzed ? 0 : 1;
    }
  }

  updateParalysis() {
    for (const entity of this.entities) {
      if (!entity.paralyzed) continue;
      if (this.time < entity.paralyzedUntil) continue;
      entity.paralyzed = false;
      entity.paralyzedUntil = 0;
      this.world.setParalyzed(entity, false, 0);
      if (this.capture.target === entity) {
        this.capture.target = null;
        this.hud.updateCaptureRing({ visible: false, promptVisible: false });
      }
      if (entity.faction === FACTION.PLAYER && this.selected === entity) {
        this.hud.updateSelection(entity);
      }
      this.hud.showToast(`${entity.name} 系统恢复 // 已重新上线`, {
        kicker: 'RECOVERY',
        duration: 1900,
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Enemy AI & defense                                                 */
  /* ------------------------------------------------------------------ */

  updateAI() {
    if (this.attack) return;
    if (this.victoryAt != null) return;
    if (this.mode !== MODE.OVERVIEW && this.mode !== MODE.FPV) return;
    if (this.time < this.nextAttackAt) return;
    this.startEnemyAttack();
  }

  startEnemyAttack(forcedTarget = null) {
    const attackers = this.entities.filter(
      (e) => e.faction === FACTION.ENEMY && !e.paralyzed,
    );
    const targets = this.entities.filter(
      (e) => e.faction === FACTION.PLAYER && !e.paralyzed,
    );
    if (!attackers.length || !targets.length) {
      this.nextAttackAt = this.time + 5;
      return null;
    }

    let target = forcedTarget;
    if (!target || target.faction !== FACTION.PLAYER || target.paralyzed) {
      if (this.stats.enemyAttacks === 0 && this.mode === MODE.FPV && this.piloted) {
        target = this.piloted;
      } else {
        target = chooseTargetEntity(this.entities, {
          piloted: this.piloted,
          mode: this.mode,
          rng: Math.random,
        });
      }
    }
    if (!target) return null;

    let attacker = attackers[0];
    let bestDistance = Infinity;
    for (const candidate of attackers) {
      const distance = candidate.position.distanceToSquared(target.position);
      if (distance < bestDistance) {
        bestDistance = distance;
        attacker = candidate;
      }
    }

    const defenseReady = this.time >= this.defense.readyAt;
    const defenseTriggered = canTriggerDefense({
      mode: this.mode,
      piloted: this.piloted,
      target,
      now: this.time,
      readyAt: this.defense.readyAt,
    });

    const attack = {
      attacker,
      target,
      startTime: this.time,
      fireAt: this.time + CFG.defenseCharge,
      impactAt: this.time + CFG.defenseCharge + CFG.defenseImpactDelay,
      defenseActive: defenseTriggered,
      defenseFailed: false,
      fired: false,
      resolved: false,
    };
    this.attack = attack;
    this.stats.enemyAttacks += 1;
    this.world.createAttackVisuals(attack);

    if (defenseTriggered) {
      this.defense.active = true;
      this.defense.attack = attack;
      this.defense.start = attack.startTime;
      this.defense.fireAt = attack.fireAt;
      this.hud.flash('white');
      this.hud.showMouseLockHint(false);
      this.hud.showToast('敌方锁定本机 // 白光收缩至准星时按空格完美反制', {
        kicker: 'DEFENSE',
        type: 'warning',
        duration: 3000,
      });
      this.audio.alarm();
      return attack;
    }

    this.defense.active = false;
    this.defense.attack = null;
    if (this.mode === MODE.FPV && target === this.piloted) {
      if (!defenseReady) {
        this.hud.showBanner('DEFENSE COOLDOWN // 无法格挡', {
          kicker: 'THREAT LOCK',
          duration: 2500,
        });
        this.hud.showToast(
          `敌方锁定本机 // 防御冷却 ${(this.defense.readyAt - this.time).toFixed(1)}s，无法格挡`,
          { kicker: 'THREAT', type: 'warning', duration: 2800 },
        );
      }
    } else if (target === this.piloted && this.mode === MODE.ENTERING) {
      this.hud.showBanner('THREAT LOCK // 链路未建立', {
        kicker: 'INCOMING',
        duration: 2200,
      });
    } else {
      this.hud.showBanner(`THREAT LOCK // ${target.name}`, {
        kicker: 'INCOMING',
        duration: 2500,
      });
      this.hud.showToast(`敌方锁定 ${target.name} // 本机防御不触发`, {
        kicker: 'THREAT',
        type: 'warning',
        duration: 2400,
      });
      this.audio.alarm();
    }
    return attack;
  }

  updateAttack() {
    const attack = this.attack;
    if (!attack) return;
    if (!attack.fired && this.time >= attack.fireAt) {
      attack.fired = true;
      this.world.spawnEnemyLaser(attack.attacker.position, attack.target.position);
      this.world.spawnBurst(attack.attacker.position, COLORS.enemy, 16, 7);
      this.audio.tone({ freq: 980, endFreq: 90, duration: 0.38, type: 'sawtooth', gain: 0.05 });
      this.audio.noise({ duration: 0.3, gain: 0.07, filterFreq: 800 });
    }
    if (this.time >= attack.impactAt) {
      this.resolveEnemyAttack(attack);
    }
  }

  resolveEnemyAttack(attack) {
    if (!attack || this.attack !== attack) return;
    this.attack = null;
    this.world.removeAttackVisuals(attack);
    if (this.defense.attack === attack) {
      this.defense.active = false;
      this.defense.attack = null;
    }
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.setThreat(null, false);
    this.scheduleNextAttack();

    const target = attack.target;
    const attackerPos = attack.attacker.position.clone();
    this.world.spawnBurst(target.position, COLORS.enemy, 34, 10);
    this.world.spawnShockwave(target.position, COLORS.enemyDeep, 10);
    this.audio.impact();

    const pilotedNow = this.piloted === target && (this.mode === MODE.FPV || this.mode === MODE.ENTERING);
    this.paralyzeEntity(target, { source: 'enemy', cancelAttack: false });
    if (pilotedNow) {
      this.audio.hitPlayer();
      this.forceExitFromHit(target);
      this.hud.showBanner('HULL BREACH // 强制脱离', {
        kicker: 'CRITICAL DAMAGE',
        duration: 2500,
      });
    } else {
      this.hud.showBanner(`${target.name} 被瘫痪 // 10.0s 修复窗口`, {
        kicker: 'ASSET DAMAGED',
        duration: 2200,
      });
      this.hud.showToast(`${target.name} 遭到敌方激光命中 // 卫星瘫痪`, {
        kicker: 'DAMAGE',
        type: 'warning',
        duration: 2600,
      });
      if (this.mode === MODE.OVERVIEW) {
        this.hud.setThreat(null, false);
      }
    }
    if (this.mode === MODE.FPV && this.piloted && this.piloted !== target) {
      this.hud.showToast(`友军 ${target.name} 受损 // 本机防御未触发`, {
        kicker: 'DAMAGE',
        type: 'warning',
        duration: 2600,
      });
    }
    // The enemy's charge was still wasted even if it hit something else.
    if (attackerPos) {
      // Keep a small visual tail at the attacker.
      this.world.spawnBurst(attackerPos, COLORS.enemyHot, 8, 4);
    }
  }

  attemptDefense() {
    if (!this.defense.active || !this.attack) return;
    const attack = this.attack;
    const timing = defenseTiming(this.time, attack.fireAt);
    if (timing === 'early') {
      attack.defenseFailed = true;
      attack.defenseActive = false;
      this.defense.active = false;
      this.defense.attack = null;
      this.defense.start = 0;
      this.hud.updateDefenseRing({ visible: false, promptVisible: false });
      this.hud.setThreat(null, false);
      this.audio.error();
      this.shake = Math.max(this.shake, 0.5);
      this.hud.showToast('反制过早 // 防御失败，蓄力作废', {
        kicker: 'COUNTER FAIL',
        type: 'warning',
        duration: 2100,
      });
      return;
    }
    if (timing === 'perfect') {
      this.perfectCounter(attack);
      return;
    }
    attack.defenseFailed = true;
    attack.defenseActive = false;
    this.defense.active = false;
    this.defense.attack = null;
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.showToast('反制过晚 // 防御失败', {
      kicker: 'COUNTER FAIL',
      type: 'warning',
      duration: 2100,
    });
  }

  perfectCounter(attack) {
    if (this.attack !== attack) return;
    const target = attack.target;
    this.attack = null;
    this.world.removeAttackVisuals(attack);
    this.defense.active = false;
    this.defense.attack = null;
    this.defense.readyAt = this.time + CFG.defenseCooldown;
    this.defense.counters += 1;
    this.stats.counters += 1;
    this.capture.target = null;
    this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.setThreat(null, false);
    this.hud.flash('success');
    this.hud.showBanner('PERFECT COUNTER // 完美反制', {
      kicker: 'DEFENSE SUCCESS',
      duration: 2800,
    });
    this.hud.showToast('完美反制 // 敌方蓄力作废，本机无损', {
      kicker: 'COUNTER',
      type: 'success',
      duration: 2800,
    });
    this.audio.counter();
    this.world.spawnBurst(target.position, COLORS.white, 40, 12);
    this.world.spawnShockwave(target.position, COLORS.white, 14);
    this.shake = Math.max(this.shake, 0.3);
    this.scheduleNextAttack();
  }

  cancelAttack(reason = 'cancelled') {
    if (!this.attack) return;
    const attack = this.attack;
    this.attack = null;
    this.world.removeAttackVisuals(attack);
    if (this.defense.attack === attack) {
      this.defense.active = false;
      this.defense.attack = null;
    }
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.setThreat(null, false);
    if (reason === 'disabled') {
      this.hud.showToast('敌方蓄力链路中断 // 攻击作废', {
        kicker: 'INTERRUPT',
        type: 'success',
        duration: 1900,
      });
    }
    if (reason !== 'victory') this.scheduleNextAttack();
  }

  scheduleNextAttack() {
    this.nextAttackAt = this.time + nextAttackDelay();
  }

  onSpace() {
    if (this.mode !== MODE.FPV) return;
    if (this.defense.active && this.attack) {
      this.attemptDefense();
      return;
    }
    if (this.capture.target) {
      this.attemptCapture();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Victory                                                            */
  /* ------------------------------------------------------------------ */

  enemyCount() {
    return this.entities.filter((e) => e.faction === FACTION.ENEMY).length;
  }

  updateVictoryPending() {
    if (this.victoryAt != null && this.time >= this.victoryAt) {
      this.triggerVictory();
    }
  }

  triggerVictory() {
    if (this.mode === MODE.VICTORY) return;
    this.mode = MODE.VICTORY;
    this.victoryAt = null;
    this.nextAttackAt = Number.POSITIVE_INFINITY;
    this.laser.charging = false;
    this.audio.stopCharge();
    this.capture.target = null;
    this.defense.active = false;
    if (this.attack) {
      this.world.removeAttackVisuals(this.attack);
      this.attack = null;
    }
    if (this.piloted) this.world.setShipVisible(this.piloted, true);
    this.piloted = null;
    this.selected = null;
    this.world.setSelected(null);
    this.hud.updateCaptureRing({ visible: false, promptVisible: false });
    this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    this.hud.updateLockBracket({ visible: false });
    this.hud.setMode(MODE.VICTORY);
    this.hud.setThreat(null, false);
    this.pendingPointerLock = false;
    this.input.releasePointerLock();
    this.input.enabled = false;
    this.victoryStart = this.ambientTime;
    document.body.classList.add('mode-victory');
    const totalHostiles = this.entities.filter(
      (entity) => entity.originFaction === FACTION.ENEMY,
    ).length;
    this.hud.updateVictory({
      captured: this.stats.captured,
      total: totalHostiles,
      counters: this.stats.counters,
      elapsed: this.time,
    });
    this.hud.flash('success');
    this.audio.victory();
  }

  /* ------------------------------------------------------------------ */
  /* HUD & markers                                                      */
  /* ------------------------------------------------------------------ */

  updateMarkers() {
    if (this.mode === MODE.INTRO || this.mode === MODE.VICTORY) {
      this.hud.updateMarkers(
        this.entities.map((entity) => ({ entity, visible: false, now: this.time })),
      );
      return;
    }
    const items = [];
    for (const entity of this.entities) {
      if (entity === this.piloted && this.mode === MODE.FPV) {
        items.push({ entity, visible: false, now: this.time });
        continue;
      }
      if (this.mode === MODE.FPV && entity.faction === FACTION.PLAYER) {
        items.push({ entity, visible: false, now: this.time });
        continue;
      }
      const screen = this.world.screenPosition(entity.position);
      items.push({
        entity,
        visible: screen.visible,
        x: screen.x,
        y: screen.y - 22,
        selected: entity === this.selected,
        locked:
          (this.attack?.target === entity && this.mode === MODE.OVERVIEW) ||
          (this.laser.charging && this.laser.lock === entity),
        piloted: entity === this.piloted,
        now: this.time,
      });
    }
    this.hud.updateMarkers(items);
  }

  updateHud() {
    if (this.mode === MODE.INTRO || this.mode === MODE.VICTORY) return;

    if (this.mode === MODE.OVERVIEW) {
      if (this.attack) {
        const target = this.attack.target;
        const remaining = Math.max(0, this.attack.fireAt - this.time);
        this.hud.setThreat(
          `${this.attack.attacker.name} → ${target.name} · ${remaining.toFixed(1)}s`,
          true,
        );
      } else {
        this.hud.setThreat(null, false);
      }
    } else {
      this.hud.setThreat(null, false);
    }

    if (this.mode === MODE.FPV) {
      this.updateFpvHud();
    }
  }

  updateFpvHud() {
    const chargeProgress = this.laser.charging
      ? clamp((this.time - this.laser.chargeStart) / CFG.laserCharge, 0, 1)
      : 0;
    const cooldownRemaining = Math.max(0, this.laser.cooldownUntil - this.time);
    const cooldownProgress = clamp(1 - cooldownRemaining / CFG.laserCooldown, 0, 1);
    this.hud.updateCharge({
      charging: this.laser.charging,
      chargeProgress,
      cooldownRemaining,
      cooldownProgress,
      locked: Boolean(this.laser.lock),
    });
    this.hud.updateDefenseStatus({
      now: this.time,
      readyAt: this.defense.readyAt,
      active: this.defense.active,
    });

    const attack = this.attack;
    if (attack && this.defense.active) {
      const progress = clamp((this.time - attack.startTime) / CFG.defenseCharge, 0, 1);
      const diameter = defenseRingDiameter(progress);
      const perfect = Math.abs(this.time - attack.fireAt) <= CFG.defensePerfectWindow;
      this.hud.updateDefenseRing({
        visible: true,
        progress,
        diameter,
        perfect,
        promptVisible: true,
      });
    } else {
      this.hud.updateDefenseRing({ visible: false, promptVisible: false });
    }

    let panelTarget = this.capture.target;
    if (!panelTarget) {
      panelTarget = this.acquireEnemyForHud(0.2);
    }
    if (panelTarget) {
      const distance = this.camera.position.distanceTo(panelTarget.position) * 2.1;
      this.hud.updateTargetPanel({
        target: panelTarget,
        now: this.time,
        distance,
        captureTarget: this.capture.target === panelTarget,
      });
    } else {
      this.hud.updateTargetPanel({ target: null });
    }

    const reticleTarget = Boolean(panelTarget);
    this.hud.setReticleState({
      target: reticleTarget,
      capture: Boolean(this.capture.target),
      locked: Boolean(this.laser.charging && this.laser.lock),
    });

    if (this.laser.charging && this.laser.lock) {
      const screen = this.world.screenPosition(this.laser.lock.position);
      if (screen.visible) {
        const dist = this.camera.position.distanceTo(this.laser.lock.position);
        const size = clamp(820 / Math.max(10, dist), 54, 128);
        this.hud.updateLockBracket({ visible: true, x: screen.x, y: screen.y, size });
      } else {
        this.hud.updateLockBracket({ visible: false });
      }
    } else {
      this.hud.updateLockBracket({ visible: false });
    }

    this.hud.setFPVShip(this.piloted);
  }

  acquireEnemyForHud(cone) {
    if (!this.piloted) return null;
    const forward = this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let best = null;
    let bestAngle = cone;
    for (const entity of this.entities) {
      if (entity.faction !== FACTION.ENEMY) continue;
      const to = this._tempo.subVectors(entity.position, this.camera.position);
      const distance = to.length();
      if (distance < 0.001) continue;
      const angle = forward.angleTo(to.divideScalar(distance));
      if (angle < bestAngle) {
        best = entity;
        bestAngle = angle;
      }
    }
    return best;
  }

  /* ------------------------------------------------------------------ */
  /* Debug bridge                                                       */
  /* ------------------------------------------------------------------ */

  exposeDebug() {
    const game = this;
    const api = {
      getState() {
        return game.getState();
      },
      start() {
        game.start();
      },
      enterFpv(id) {
        const entity = game.entities.find((e) => e.id === id);
        if (!entity) return false;
        game.selectEntity(entity);
        game.beginEnterFPV();
        if (game.entering) game.entering.start = game.time - 10;
        return true;
      },
      exitFpv() {
        game.exitFPV('manual');
      },
      setTime(seconds) {
        game.time = seconds;
      },
      freezeTime(seconds = null) {
        if (typeof seconds === 'number') game.time = seconds;
        game.timeFrozen = true;
      },
      unfreezeTime() {
        game.timeFrozen = false;
      },
      addTime(seconds) {
        game.time += seconds;
        game.ambientTime += seconds;
      },
      paralyze(id, duration = CFG.paralyzeDuration) {
        const entity = game.entities.find((e) => e.id === id);
        if (!entity) return false;
        game.paralyzeEntity(entity, { cancelAttack: false });
        entity.paralyzedUntil = game.time + duration;
        return true;
      },
      startAttack(targetId = null) {
        const entity = targetId ? game.entities.find((e) => e.id === targetId) : null;
        game.attack = null;
        return Boolean(game.startEnemyAttack(entity));
      },
      setDefenseReady(ready = true) {
        game.defense.readyAt = ready ? 0 : game.time + CFG.defenseCooldown;
      },
      setFleet(playerCount, enemyCount) {
        return game.applyFleetConfig(playerCount, enemyCount);
      },
      setDefenseCooldown(seconds) {
        game.defense.readyAt = game.time + seconds;
      },
      setLaserReady() {
        game.laser.cooldownUntil = 0;
      },
      aimAt(id) {
        if (game.mode !== MODE.FPV || !game.piloted) return false;
        const entity = game.entities.find((e) => e.id === id);
        if (!entity) return false;
        const dir = entity.position.clone().sub(game.camera.position).normalize();
        game.fpvYaw = Math.atan2(-dir.x, -dir.z);
        game.fpvPitch = clamp(Math.asin(clamp(dir.y, -1, 1)), -CFG.fpvPitchLimit, CFG.fpvPitchLimit);
        return true;
      },
      screenOf(id) {
        const entity = game.entities.find((e) => e.id === id);
        if (!entity) return null;
        return game.world.screenPosition(entity.position.clone());
      },
      getCamera() {
        return {
          position: game.camera.position.toArray(),
          forward: game.camera.getWorldDirection(new THREE.Vector3()).toArray(),
          fov: game.camera.fov,
        };
      },
      select(id) {
        const entity = game.entities.find((e) => e.id === id);
        if (entity) game.selectEntity(entity);
      },
      getEntities() {
        return game.entities.map((e) => ({
          id: e.id,
          name: e.name,
          faction: e.faction,
          paralyzed: e.paralyzed,
          until: e.paralyzedUntil,
        }));
      },
    };
    window.__ORBITAL_SIEGE__ = api;
    window.__ORBITAL_GAME__ = this;
  }

  getState() {
    return {
      mode: this.mode,
      time: this.time,
      fleetConfig: { ...this.fleetConfig },
      selected: this.selected?.id ?? null,
      piloted: this.piloted?.id ?? null,
      playerCount: this.entities.filter((e) => e.faction === FACTION.PLAYER).length,
      enemyCount: this.enemyCount(),
      laser: {
        charging: this.laser.charging,
        cooldownUntil: this.laser.cooldownUntil,
        cooldownRemaining: Math.max(0, this.laser.cooldownUntil - this.time),
        lock: this.laser.lock?.id ?? null,
      },
      defense: {
        readyAt: this.defense.readyAt,
        cooldownRemaining: Math.max(0, this.defense.readyAt - this.time),
        active: this.defense.active,
        counters: this.defense.counters,
      },
      attack: this.attack
        ? {
            attacker: this.attack.attacker.id,
            target: this.attack.target.id,
            fireAt: this.attack.fireAt,
            impactAt: this.attack.impactAt,
            defenseActive: this.attack.defenseActive,
            fired: this.attack.fired,
          }
        : null,
      capture: {
        target: this.capture.target?.id ?? null,
        cycleStart: this.capture.cycleStart,
        elapsed: this.capture.cycleStart ? this.time - this.capture.cycleStart : 0,
        phase: this.capture.phase,
      },
      victoryAt: this.victoryAt,
      stats: { ...this.stats },
      entities: this.entities.map((e) => ({
        id: e.id,
        faction: e.faction,
        paralyzed: e.paralyzed,
        until: e.paralyzedUntil,
        position: e.position.toArray(),
      })),
    };
  }
}
