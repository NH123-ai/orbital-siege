import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FACTION, COLORS, CFG } from './constants.js';
import { orbitalPosition, orbitalNormal, sampleOrbitPoints } from './orbit.js';

const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function makeGlowTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.09, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.07)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSoftTexture(size = 128, colorStops = [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [stop, color] of colorStops) g.addColorStop(stop, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class World {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010207);
    this.scene.fog = new THREE.FogExp2(0x01030a, 0.0016);

    this.camera = new THREE.PerspectiveCamera(
      CFG.overviewFov,
      window.innerWidth / window.innerHeight,
      0.1,
      1600,
    );
    this.camera.position.set(78, 84, 98);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.domElement.id = 'scene';
    this.renderer.domElement.tabIndex = 0;
    this.container.appendChild(this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.72,
      0.5,
      0.7,
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.clock = 0;
    this.glowTexture = makeGlowTexture();
    this.softTexture = makeSoftTexture();

    this.entities = [];
    this.pickables = [];
    this.effects = [];
    this.tmpVec = new THREE.Vector3();
    this.tmpVec2 = new THREE.Vector3();
    this.tmpVec3 = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.orbitNormals = new Map();
    this._markerProjection = new THREE.Vector3();
    this.selected = null;

    this.buildLights();
    this.buildStar();
    this.buildBackground();
    this.buildSelectionRing();
  }

  buildLights() {
    this.ambient = new THREE.AmbientLight(0x294664, 1.35);
    this.scene.add(this.ambient);

    this.hemi = new THREE.HemisphereLight(0x7bb8ff, 0x140518, 0.55);
    this.scene.add(this.hemi);

    this.starLight = new THREE.PointLight(0xffb36b, 9000, 0, 2);
    this.starLight.position.set(0, 0, 0);
    this.scene.add(this.starLight);

    this.rimLight = new THREE.DirectionalLight(0x5cbcff, 1.45);
    this.rimLight.position.set(-80, 110, 70);
    this.scene.add(this.rimLight);

    this.rimLight2 = new THREE.DirectionalLight(0x6a4bff, 0.45);
    this.rimLight2.position.set(110, -60, -80);
    this.scene.add(this.rimLight2);
  }

  buildStar() {
    this.starGroup = new THREE.Group();
    this.scene.add(this.starGroup);

    const coreGeo = new THREE.IcosahedronGeometry(6.1, 3);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x2a0d03,
      emissive: 0xff8a3a,
      emissiveIntensity: 1.45,
      metalness: 0.1,
      roughness: 0.4,
      flatShading: true,
    });
    this.starCore = new THREE.Mesh(coreGeo, coreMat);
    this.starGroup.add(this.starCore);

    const lattice = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(6.65, 2)),
      new THREE.LineBasicMaterial({
        color: 0xffd28f,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.starLattice = lattice;
    this.starGroup.add(lattice);

    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0xffb15d,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starGlow = new THREE.Sprite(glowMat);
    this.starGlow.scale.setScalar(30);
    this.starGroup.add(this.starGlow);

    const haloMat = new THREE.SpriteMaterial({
      map: this.softTexture,
      color: 0xff7b3d,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starHalo = new THREE.Sprite(haloMat);
    this.starHalo.scale.setScalar(66);
    this.starGroup.add(this.starHalo);

    this.coronaRings = [];
    for (let i = 0; i < 3; i += 1) {
      const geo = new THREE.TorusGeometry(9 + i * 2.7, 0.022, 4, 128);
      const mat = new THREE.MeshBasicMaterial({
        color: i === 1 ? 0xff7b3d : 0xffd08a,
        transparent: true,
        opacity: 0.2 - i * 0.04,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = Math.PI / 2 + i * 0.32;
      ring.rotation.z = i * 0.5;
      this.coronaRings.push(ring);
      this.starGroup.add(ring);
    }

    const flareMat = new THREE.SpriteMaterial({
      map: this.softTexture,
      color: 0xffe1b0,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starFlare = new THREE.Sprite(flareMat);
    this.starFlare.scale.set(104, 2.4, 1);
    this.starGroup.add(this.starFlare);

    const flareMat2 = flareMat.clone();
    this.starFlare2 = new THREE.Sprite(flareMat2);
    this.starFlare2.scale.set(2.4, 76, 1);
    this.starFlare2.material.opacity = 0.1;
    this.starGroup.add(this.starFlare2);

    this.starDebris = this.makeStarDebris();
    this.starGroup.add(this.starDebris);
  }

  makeStarDebris() {
    const rng = seededRandom(771);
    const count = 280;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const colorA = new THREE.Color(0xffb467);
    const colorB = new THREE.Color(0xff6b35);
    for (let i = 0; i < count; i += 1) {
      const r = 8 + rng() * 24;
      const theta = rng() * TAU;
      const y = (rng() - 0.5) * 9;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      const c = colorA.clone().lerp(colorB, rng());
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      map: this.glowTexture,
      alphaTest: 0.01,
      size: 0.48,
      vertexColors: true,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    return new THREE.Points(geo, mat);
  }

  buildBackground() {
    const rng = seededRandom(2088);
    const count = 1900;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const white = new THREE.Color(0xcfe9ff);
    const blue = new THREE.Color(0x5b9eff);
    const amber = new THREE.Color(0xffa86b);
    for (let i = 0; i < count; i += 1) {
      const radius = 190 + rng() * 620;
      const theta = rng() * TAU;
      const phi = Math.acos(2 * rng() - 1);
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
      const pick = rng();
      const color = pick > 0.93 ? amber : pick > 0.48 ? white : blue;
      const intensity = 0.42 + rng() * 0.58;
      colors[i * 3] = color.r * intensity;
      colors[i * 3 + 1] = color.g * intensity;
      colors[i * 3 + 2] = color.b * intensity;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      map: this.glowTexture,
      alphaTest: 0.01,
      size: 1.5,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      sizeAttenuation: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.starfield = new THREE.Points(geo, mat);
    this.scene.add(this.starfield);

    const dustGeo = new THREE.BufferGeometry();
    const dustPositions = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i += 1) {
      const radius = 60 + rng() * 190;
      const theta = rng() * TAU;
      dustPositions[i * 3] = Math.cos(theta) * radius;
      dustPositions[i * 3 + 1] = (rng() - 0.5) * 80;
      dustPositions[i * 3 + 2] = Math.sin(theta) * radius;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    this.dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        map: this.glowTexture,
        alphaTest: 0.01,
        color: 0x5a84b0,
        size: 0.38,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.scene.add(this.dust);

    const nebulaColors = [0x1a3dff, 0x5e2dff, 0x0b5d78];
    this.nebulaSprites = [];
    for (let i = 0; i < 3; i += 1) {
      const mat = new THREE.SpriteMaterial({
        map: this.softTexture,
        color: nebulaColors[i],
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      const angle = i * 2.1 + 0.8;
      sprite.position.set(Math.cos(angle) * 420, (i - 1) * 160, Math.sin(angle) * 420);
      sprite.scale.setScalar(420 + i * 80);
      this.nebulaSprites.push(sprite);
      this.scene.add(sprite);
    }

    const farRing = new THREE.Mesh(
      new THREE.TorusGeometry(330, 0.6, 4, 220),
      new THREE.MeshBasicMaterial({
        color: 0x2a4d8f,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    farRing.rotation.set(1.12, 0.3, 0.7);
    this.scene.add(farRing);
  }

  buildSelectionRing() {
    this.selectionGroup = new THREE.Group();
    this.selectionGroup.visible = false;
    const mat1 = new THREE.MeshBasicMaterial({
      color: COLORS.player,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mat2 = mat1.clone();
    mat2.opacity = 0.34;
    this.selectionRingInner = new THREE.Mesh(new THREE.RingGeometry(2.9, 2.97, 72), mat1);
    this.selectionRingOuter = new THREE.Mesh(new THREE.RingGeometry(3.45, 3.49, 72), mat2);
    this.selectionGroup.add(this.selectionRingInner, this.selectionRingOuter);

    const tickGeo = new THREE.BoxGeometry(0.06, 0.06, 0.56);
    const tickMat = new THREE.MeshBasicMaterial({
      color: COLORS.playerHot,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.selectionTicks = [];
    for (let i = 0; i < 4; i += 1) {
      const tick = new THREE.Mesh(tickGeo, tickMat);
      const angle = (i / 4) * TAU;
      tick.position.set(Math.cos(angle) * 3.22, Math.sin(angle) * 3.22, 0);
      tick.rotation.z = angle;
      this.selectionTicks.push(tick);
      this.selectionGroup.add(tick);
    }
    this.scene.add(this.selectionGroup);
  }

  createSatellite(def) {
    const factionColor = def.faction === FACTION.PLAYER ? COLORS.player : COLORS.enemy;
    const group = new THREE.Group();
    group.userData.entityId = def.id;

    const coreGeo = new THREE.IcosahedronGeometry(1.82, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x07121c,
      emissive: factionColor,
      emissiveIntensity: 0.55,
      metalness: 0.5,
      roughness: 0.34,
      flatShading: true,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    group.add(core);

    const wireMat = new THREE.LineBasicMaterial({
      color: factionColor,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(coreGeo), wireMat);
    wire.scale.setScalar(1.012);
    group.add(wire);

    const innerMat = new THREE.MeshBasicMaterial({
      color: factionColor,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), innerMat);
    group.add(inner);

    const ringMat = new THREE.MeshBasicMaterial({
      color: factionColor,
      transparent: true,
      opacity: 0.54,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(2.52, 0.024, 4, 80), ringMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.rotation.z = 0.35;
    group.add(ring1);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.17, 0.016, 4, 80),
      ringMat.clone(),
    );
    ring2.rotation.set(Math.PI / 2.7, 0.4, 0.8);
    ring2.material.opacity = 0.28;
    group.add(ring2);

    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: factionColor,
      transparent: true,
      opacity: 0.63,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(12.5);
    group.add(glow);

    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 10, 8),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      }),
    );
    hit.userData.entityId = def.id;
    group.add(hit);

    const orbit = {
      a: def.a,
      e: def.e,
      inc: def.inc,
      node: def.node,
      arg: def.arg,
      phase: def.phase,
      period: def.period,
    };

    const points = sampleOrbitPoints(orbit, 256);
    const orbitGeo = new THREE.BufferGeometry().setFromPoints(points);
    const orbitMat = new THREE.LineDashedMaterial({
      color: factionColor,
      transparent: true,
      opacity: 0.22,
      dashSize: 1.5,
      gapSize: 2.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const orbitLine = new THREE.LineLoop(orbitGeo, orbitMat);
    orbitLine.computeLineDistances();
    this.scene.add(orbitLine);

    const normal = orbitalNormal(orbit);
    this.orbitNormals.set(def.id, normal);

    const entity = {
      id: def.id,
      name: def.name,
      callsign: def.callsign,
      faction: def.faction,
      originFaction: def.faction,
      orbit,
      group,
      core,
      coreMat,
      wire,
      wireMat,
      inner,
      innerMat,
      ring1,
      ring2,
      ringMat,
      glow,
      glowMat,
      hit,
      orbitLine,
      orbitMat,
      normal,
      spin: def.spin,
      floatPhase: def.floatPhase,
      floatAmp: def.floatAmp,
      radius: 1.82,
      position: new THREE.Vector3(),
      prevPosition: new THREE.Vector3(),
      paralyzed: false,
      paralyzedUntil: 0,
      alive: true,
    };

    for (const mesh of [core, wire, inner, ring1, ring2, glow, hit]) {
      mesh.userData.entityId = def.id;
    }
    this.scene.add(group);
    this.pickables.push(hit);
    this.entities.push(entity);
    return entity;
  }

  createAllSatellites(defs) {
    for (const def of defs) this.createSatellite(def);
    this.updateEntityPositions(0, 0);
    return this.entities;
  }

  disposeEntity(entity) {
    this.scene.remove(entity.group);
    this.scene.remove(entity.orbitLine);
    entity.group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    entity.orbitLine.geometry.dispose();
    entity.orbitLine.material.dispose();
  }

  resetSatellites(defs) {
    for (const entity of this.entities) this.disposeEntity(entity);
    this.entities = [];
    this.pickables = [];
    this.orbitNormals.clear();
    this.selected = null;
    this.selectionGroup.visible = false;

    for (const effect of this.effects) {
      this.scene.remove(effect.group ?? effect.points ?? effect.ring);
      if (effect.core) {
        effect.core.geometry.dispose();
        effect.core.material.dispose();
      }
      if (effect.glow) {
        effect.glow.geometry.dispose();
        effect.glow.material.dispose();
      }
      if (effect.impact) effect.impact.material.dispose();
      if (effect.points) {
        effect.points.geometry.dispose();
        effect.points.material.dispose();
      }
      if (effect.ring) {
        effect.ring.geometry.dispose();
        effect.ring.material.dispose();
      }
    }
    this.effects = [];

    const entities = this.createAllSatellites(defs);
    this.updateEntityPositions(this.clock, 0);
    return entities;
  }

  applyFactionVisual(entity) {
    const color = entity.faction === FACTION.PLAYER ? COLORS.player : COLORS.enemy;
    entity.coreMat.emissive.setHex(color);
    entity.coreMat.emissiveIntensity = 0.55;
    entity.wireMat.color.setHex(color);
    entity.wireMat.opacity = 0.94;
    entity.innerMat.color.setHex(color);
    entity.innerMat.opacity = 0.8;
    entity.ring1.material.color.setHex(color);
    entity.ring2.material.color.setHex(color);
    entity.ring1.material.opacity = 0.54;
    entity.ring2.material.opacity = 0.28;
    entity.glowMat.color.setHex(color);
    entity.glowMat.opacity = 0.63;
    entity.orbitMat.color.setHex(color);
    entity.orbitMat.opacity = 0.22;
    entity.group.scale.setScalar(1);
    if (entity.id === this.selected?.id) {
      entity.orbitMat.opacity = 0.48;
    }
  }

  setParalyzed(entity, paralyzed, until = 0) {
    entity.paralyzed = Boolean(paralyzed);
    entity.paralyzedUntil = until;
    if (!paralyzed) {
      entity.group.scale.setScalar(1);
      this.applyFactionVisual(entity);
    } else {
      entity.orbitMat.opacity = 0.32;
      entity.coreMat.emissive.setHex(COLORS.enemy);
      entity.wireMat.color.setHex(COLORS.enemy);
      entity.innerMat.color.setHex(COLORS.enemyHot);
      entity.ring1.material.color.setHex(COLORS.enemy);
      entity.ring2.material.color.setHex(COLORS.enemy);
      entity.glowMat.color.setHex(COLORS.enemy);
    }
  }

  setFaction(entity, faction) {
    entity.faction = faction;
    this.applyFactionVisual(entity);
  }

  setSelected(entity) {
    this.selected = entity ?? null;
    if (this.selected) {
      this.selectionGroup.visible = true;
      const color = this.selected.paralyzed ? COLORS.enemy : COLORS.player;
      this.selectionRingInner.material.color.setHex(color);
      this.selectionRingOuter.material.color.setHex(color);
      this.selectionTicks.forEach((tick) => tick.material.color.setHex(color));
    } else {
      this.selectionGroup.visible = false;
    }
    for (const e of this.entities) {
      e.orbitMat.opacity = e === this.selected ? 0.48 : 0.22;
      if (e.paralyzed) e.orbitMat.opacity = Math.min(e.orbitMat.opacity, 0.32);
    }
  }

  updateSelectionRing(time) {
    if (!this.selectionGroup.visible || !this.selected) return;
    const entity = this.selected;
    this.selectionGroup.position.copy(entity.position);
    this.selectionGroup.quaternion.copy(this.camera.quaternion);
    const pulse = 1 + Math.sin(time * 2.8) * 0.03;
    this.selectionRingInner.scale.setScalar(pulse);
    this.selectionRingOuter.scale.setScalar(1 + Math.sin(time * 2.8 + 1.2) * 0.045);
    this.selectionRingInner.material.opacity = 0.72 + Math.sin(time * 3.6) * 0.16;
    this.selectionTicks.forEach((tick, i) => {
      tick.rotation.z = (i / 4) * TAU + time * 0.22;
    });
  }

  updateEntityPositions(time, dt) {
    for (const entity of this.entities) {
      entity.prevPosition.copy(entity.position);
      orbitalPosition(entity.orbit, time, entity.position);
      const drift = Math.sin(time * 0.52 + entity.floatPhase) * entity.floatAmp;
      entity.position.addScaledVector(entity.normal, drift);
      entity.group.position.copy(entity.position);

      entity.core.rotation.y += entity.spin * dt;
      entity.core.rotation.x += entity.spin * 0.61 * dt;
      entity.wire.rotation.copy(entity.core.rotation);
      entity.inner.rotation.y -= entity.spin * 1.8 * dt;
      entity.inner.rotation.z += entity.spin * 1.1 * dt;
      entity.ring1.rotation.z += entity.spin * 0.55 * dt;
      entity.ring2.rotation.y -= entity.spin * 0.38 * dt;

      if (entity.paralyzed) {
        const flicker = 0.5 + Math.abs(Math.sin(time * 24 + entity.floatPhase * 3)) * 0.9;
        entity.coreMat.emissiveIntensity = flicker * 1.55;
        entity.wireMat.opacity = 0.3 + flicker * 0.6;
        entity.innerMat.opacity = 0.35 + flicker * 0.55;
        entity.glowMat.opacity = 0.28 + flicker * 0.34;
        entity.group.scale.setScalar(1 + Math.sin(time * 34 + entity.floatPhase) * 0.035);
        entity.ring1.material.opacity = 0.22 + flicker * 0.26;
        entity.ring2.material.opacity = 0.16 + flicker * 0.2;
      } else {
        entity.coreMat.emissiveIntensity = 0.55 + Math.sin(time * 1.6 + entity.floatPhase) * 0.08;
        entity.innerMat.opacity = 0.72 + Math.sin(time * 2.2 + entity.floatPhase) * 0.12;
        entity.glowMat.opacity = 0.56 + Math.sin(time * 1.7 + entity.floatPhase) * 0.08;
      }
    }
  }

  updateStar(time) {
    this.starCore.rotation.y = time * 0.025;
    this.starCore.rotation.x = Math.sin(time * 0.04) * 0.06;
    this.starLattice.rotation.y = -time * 0.014;
    const pulse = 1 + Math.sin(time * 0.72) * 0.022;
    this.starGlow.scale.setScalar(30 * pulse);
    this.starHalo.scale.setScalar(66 * (1 + Math.sin(time * 0.41 + 1.2) * 0.03));
    this.starGlow.material.opacity = 0.64 + Math.sin(time * 0.9) * 0.06;
    this.coronaRings.forEach((ring, i) => {
      ring.rotation.z += 0.0007 * (i + 1);
      ring.rotation.x += 0.00028 * (i % 2 === 0 ? 1 : -1);
      ring.material.opacity = 0.16 + Math.sin(time * 0.6 + i) * 0.04;
    });
    this.starDebris.rotation.y = time * 0.028;
    this.starDebris.material.opacity = 0.55 + Math.sin(time * 0.9) * 0.12;
    this.starfield.rotation.y = time * 0.0018;
    this.dust.rotation.y = -time * 0.006;
    this.nebulaSprites.forEach((sprite, i) => {
      sprite.material.opacity = 0.08 + Math.sin(time * 0.12 + i) * 0.03;
    });
  }

  update(time, dt) {
    this.clock = time;
    this.updateEntityPositions(time, dt);
    this.updateStar(time);
    this.updateSelectionRing(time);
    this.updateEffects(dt);
  }

  screenPosition(position) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this._markerProjection.copy(position).project(this.camera);
    const visible =
      this._markerProjection.z > -1 &&
      this._markerProjection.z < 1 &&
      Math.abs(this._markerProjection.x) < 1.15 &&
      Math.abs(this._markerProjection.y) < 1.15;
    return {
      x: (this._markerProjection.x * 0.5 + 0.5) * w,
      y: (-this._markerProjection.y * 0.5 + 0.5) * h,
      visible,
      depth: this._markerProjection.z,
    };
  }

  pickAt(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (!hits.length) return null;
    const id = hits[0].object.userData.entityId;
    return this.entities.find((e) => e.id === id) ?? null;
  }

  makeBeam(from, to, color, { radius = 0.045, life = 0.38, glow = true } = {}) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = dir.length();
    if (length < 0.001) return null;
    const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.clone().normalize());

    const group = new THREE.Group();
    group.position.copy(mid);
    group.quaternion.copy(quat);

    const coreGeo = new THREE.CylinderGeometry(radius, radius * 0.55, length, 6, 1, true);
    const coreMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    group.add(core);

    let glowMesh = null;
    if (glow) {
      const glowMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      glowMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 4.5, radius * 2.2, length, 8, 1, true), glowMat);
      group.add(glowMesh);
    }

    const impactMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impact = new THREE.Sprite(impactMat);
    impact.scale.setScalar(4.5);
    impact.position.copy(to);
    group.add(impact);

    this.scene.add(group);
    const effect = {
      type: 'beam',
      group,
      core,
      glow: glowMesh,
      impact,
      age: 0,
      life,
    };
    this.effects.push(effect);
    return effect;
  }

  spawnPlayerLaser(from, to) {
    return this.makeBeam(from, to, COLORS.playerHot, { radius: 0.075, life: 0.42 });
  }

  spawnEnemyLaser(from, to) {
    return this.makeBeam(from, to, 0xff3d18, { radius: 0.065, life: 0.46 });
  }

  spawnBurst(position, color, count = 34, speed = 10) {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = position.y;
      positions[i * 3 + 2] = position.z;
      const theta = Math.random() * TAU;
      const phi = Math.acos(2 * Math.random() - 1);
      const v = speed * (0.3 + Math.random());
      velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * v;
      velocities[i * 3 + 1] = Math.cos(phi) * v;
      velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * v;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.glowTexture,
      alphaTest: 0.01,
      color,
      size: 0.48,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.effects.push({
      type: 'burst',
      points,
      velocities,
      age: 0,
      life: 0.9,
      positions,
    });
  }

  spawnShockwave(position, color = COLORS.white, size = 7) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), mat);
    ring.position.copy(position);
    ring.quaternion.copy(this.camera.quaternion);
    ring.scale.setScalar(0.2);
    this.scene.add(ring);
    this.effects.push({ type: 'shockwave', ring, age: 0, life: 0.55, size });
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const effect = this.effects[i];
      effect.age += dt;
      const t = effect.age / effect.life;
      if (t >= 1) {
        this.scene.remove(effect.group ?? effect.points ?? effect.ring);
        if (effect.core) {
          effect.core.geometry.dispose();
          effect.core.material.dispose();
        }
        if (effect.glow) {
          effect.glow.geometry.dispose();
          effect.glow.material.dispose();
        }
        if (effect.impact) effect.impact.material.dispose();
        if (effect.points) {
          effect.points.geometry.dispose();
          effect.points.material.dispose();
        }
        if (effect.ring) {
          effect.ring.geometry.dispose();
          effect.ring.material.dispose();
        }
        this.effects.splice(i, 1);
        continue;
      }
      if (effect.type === 'beam') {
        effect.core.material.opacity = 0.95 * (1 - t);
        if (effect.glow) effect.glow.material.opacity = 0.2 * (1 - t);
        effect.impact.material.opacity = 0.9 * (1 - t * t);
        effect.impact.scale.setScalar(4.5 * (1 + t * 1.8));
      } else if (effect.type === 'burst') {
        const pos = effect.points.geometry.attributes.position.array;
        for (let j = 0; j < pos.length / 3; j += 1) {
          pos[j * 3] += effect.velocities[j * 3] * dt;
          pos[j * 3 + 1] += effect.velocities[j * 3 + 1] * dt;
          pos[j * 3 + 2] += effect.velocities[j * 3 + 2] * dt;
          effect.velocities[j * 3] *= 0.965;
          effect.velocities[j * 3 + 1] *= 0.965;
          effect.velocities[j * 3 + 2] *= 0.965;
        }
        effect.points.geometry.attributes.position.needsUpdate = true;
        effect.points.material.opacity = 0.95 * (1 - t);
      } else if (effect.type === 'shockwave') {
        const scale = 0.2 + t * effect.size;
        effect.ring.scale.setScalar(scale);
        effect.ring.material.opacity = 0.9 * (1 - t);
      }
    }
  }

  createAttackVisuals(attack) {
    const from = attack.attacker.position;
    const to = attack.target.position;
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineDashedMaterial({
      color: 0xff3d18,
      transparent: true,
      opacity: 0.2,
      dashSize: 0.85,
      gapSize: 1.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    line.frustumCulled = false;
    this.scene.add(line);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3d18,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.48, 48), ringMat);
    ring.position.copy(to);
    ring.frustumCulled = false;
    this.scene.add(ring);

    attack.chargeVisual = { line, ring, from: from.clone(), to: to.clone() };
    return attack.chargeVisual;
  }

  updateAttackVisuals(attack, time) {
    if (!attack?.chargeVisual) return;
    const { line, ring, from, to } = attack.chargeVisual;
    const targetPos = attack.target.position;
    const attackerPos = attack.attacker.position;
    from.copy(attackerPos);
    to.copy(targetPos);
    const positions = line.geometry.attributes.position.array;
    positions[0] = from.x;
    positions[1] = from.y;
    positions[2] = from.z;
    positions[3] = to.x;
    positions[4] = to.y;
    positions[5] = to.z;
    line.geometry.attributes.position.needsUpdate = true;
    line.computeLineDistances();
    const progress = Math.min(1, Math.max(0, (time - attack.startTime) / 3));
    line.material.opacity = 0.12 + progress * 0.55;
    line.material.dashSize = 1.2 - progress * 0.5;
    ring.position.copy(targetPos);
    ring.quaternion.copy(this.camera.quaternion);
    ring.scale.setScalar(0.88 + Math.sin(time * 6) * 0.06);
    ring.material.opacity = 0.32 + progress * 0.45;
  }

  removeAttackVisuals(attack) {
    if (!attack?.chargeVisual) return;
    const { line, ring } = attack.chargeVisual;
    this.scene.remove(line);
    this.scene.remove(ring);
    line.geometry.dispose();
    line.material.dispose();
    ring.geometry.dispose();
    ring.material.dispose();
    attack.chargeVisual = null;
  }

  setShipVisible(entity, visible) {
    if (entity) entity.group.visible = visible;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.renderer.dispose();
    this.composer.dispose?.();
    this.container.innerHTML = '';
  }
}
