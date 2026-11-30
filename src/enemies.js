// Enemy models: detailed, organic-mechanical bodies with procedural animation.
//
// Each enemy is a rigid-skinned SkinnedMesh: many smooth parts merged into one
// geometry, each part bound to a bone. That keeps an enemy to about two draw
// calls (lit body + glowing bits) however detailed it is, which matters on a
// Quest 2. Templates are built once per type and cloned for each spawn.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const C = {
  metal: 0x6a5446, dark: 0x2c2422, flesh: 0x7a2c26, sinew: 0x9a4030, bone: 0xb8a684,
  wire: 0x1c1a1a, pale: 0x8a7a6c, eye: 0xff3a10, ember: 0xff7a20, gold: 0xffc040,
  plate: 0x8a7e72, cyan: 0x5ad8ff,
};
const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
const _c = new THREE.Color(), _v = new THREE.Vector3();
const ATTRS = ['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'];

const geo = {
  sph: (rx, ry = rx, rz = rx, w = 12, h = 9) => new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz),
  cap: (r, len, seg = 8) => new THREE.CapsuleGeometry(r, len, 3, seg),          // along Y
  cyl: (rt, rb, len, seg = 8) => new THREE.CylinderGeometry(rt, rb, len, seg),  // along Y
  cone: (r, len, seg = 6) => new THREE.ConeGeometry(r, len, seg),               // tip +Y
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  tor: (r, t, arc = Math.PI * 2, rs = 5, ts = 14) => new THREE.TorusGeometry(r, t, rs, ts, arc),
};

// ---------------------------------------------------------------- rig builder
class Rig {
  constructor() { this.bones = []; this.parts = []; this.root = this.bone('root', null, 0, 0, 0); }
  bone(name, parent, x, y, z, rx = 0, ry = 0, rz = 0) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    b.rotation.set(rx, ry, rz);
    if (parent) parent.add(b);
    this.bones.push(b);
    return b;
  }
  // g is in the bone's local space; glow parts are unlit and bright
  add(bone, g, color, { at = [0, 0, 0], rot = [0, 0, 0], glow = false } = {}) {
    g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(at[0], at[1], at[2]);
    this.parts.push({ bone, g, color, glow });
  }
  build() {
    this.root.updateMatrixWorld(true);
    const lists = { lit: [], glow: [] };
    for (const p of this.parts) {
      const g = p.g;
      g.applyMatrix4(p.bone.matrixWorld);
      const n = g.attributes.position.count, bi = this.bones.indexOf(p.bone);
      const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      _c.setHex(p.color);
      for (let i = 0; i < n; i++) {
        col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
        si[i * 4] = bi; sw[i * 4] = 1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      for (const k of Object.keys(g.attributes)) if (!ATTRS.includes(k)) g.deleteAttribute(k);
      lists[p.glow ? 'glow' : 'lit'].push(g);
    }
    const skeleton = new THREE.Skeleton(this.bones);
    const group = new THREE.Group();
    const body = new THREE.SkinnedMesh(mergeGeometries(lists.lit), new THREE.MeshLambertMaterial({ vertexColors: true }));
    body.name = 'body';
    body.add(this.root);
    body.bind(skeleton);
    body.frustumCulled = false;
    group.add(body);
    if (lists.glow.length) {
      const glow = new THREE.SkinnedMesh(mergeGeometries(lists.glow), new THREE.MeshBasicMaterial({ vertexColors: true }));
      glow.name = 'glow';
      glow.bind(skeleton, body.matrixWorld);
      glow.frustumCulled = false;
      group.add(glow);
    }
    return group;
  }
}

// ---------------------------------------------------------------- shared limb helpers
// A two-segment leg sticking out sideways (side = +1 right, -1 left), knee bent down
function spiderLeg(r, parent, name, side, x, y, z, splay, { up = 0.5, bend = 1.65, l1 = 0.26, l2 = 0.36, r1 = 0.028, r2 = 0.022, c1 = C.metal, c2 = C.dark } = {}) {
  const hip = r.bone(name + 'H', parent, x, y, z, 0, -side * splay, side * up);
  r.add(hip, geo.cap(r1, l1), c1, { rot: [0, 0, -side * Math.PI / 2], at: [side * (l1 / 2 + r1), 0, 0] });
  r.add(hip, geo.sph(r1 * 1.3), c2, { at: [side * (l1 + r1 * 2), 0, 0] });
  const knee = r.bone(name + 'K', hip, side * (l1 + r1 * 2), 0, 0, 0, 0, -side * bend);
  r.add(knee, geo.cap(r2, l2), c2, { rot: [0, 0, -side * Math.PI / 2], at: [side * (l2 / 2 + r2), 0, 0] });
  r.add(knee, geo.cone(r2 * 1.1, 0.08), C.bone, { rot: [0, 0, -side * Math.PI / 2], at: [side * (l2 + r2 * 2 + 0.03), 0, 0] });
  return { hip, knee, side, up, bend, splay };
}

// ---------------------------------------------------------------- CRAWLER
function crawlerTemplate() {
  const r = new Rig();
  const thorax = r.bone('thorax', r.root, 0, 0.25, 0.05);
  r.add(thorax, geo.sph(0.17, 0.11, 0.2), C.metal);
  r.add(thorax, geo.sph(0.15, 0.05, 0.17), C.dark, { at: [0, 0.075, 0] });
  for (const z of [0.1, 0.0, -0.1]) r.add(thorax, geo.box(0.26, 0.02, 0.03), C.wire, { at: [0, 0.1, z] });
  r.add(thorax, geo.sph(0.03), C.ember, { at: [0, 0.125, 0.06], glow: true });
  r.add(thorax, geo.sph(0.026), C.ember, { at: [0, 0.125, -0.04], glow: true });
  const abd = r.bone('abdomen', thorax, 0, 0.02, -0.2);
  r.add(abd, geo.sph(0.19, 0.14, 0.26), C.flesh, { at: [0, 0.02, -0.1] });
  for (const z of [-0.02, -0.1, -0.18]) r.add(abd, geo.tor(0.15, 0.018, Math.PI, 4, 10), C.dark, { rot: [0, Math.PI / 2, 0], at: [0, 0.03, z] });
  r.add(abd, geo.sph(0.03), C.ember, { at: [0, 0.16, -0.08], glow: true });
  r.add(abd, geo.sph(0.024), C.ember, { at: [0, 0.15, -0.19], glow: true });
  for (const s of [-1, 1]) r.add(abd, geo.sph(0.028), C.ember, { at: [s * 0.13, 0.05, -0.12], glow: true });
  const head = r.bone('head', thorax, 0, 0.0, 0.24);
  r.add(head, geo.sph(0.1, 0.08, 0.1), C.metal, { at: [0, 0, 0.04] });
  r.add(head, geo.sph(0.06, 0.04, 0.05), C.flesh, { at: [0, -0.04, 0.1] });
  for (const s of [-1, 1]) {
    r.add(head, geo.sph(0.027), C.eye, { at: [s * 0.04, 0.05, 0.1], glow: true });
    r.add(head, geo.sph(0.018), C.eye, { at: [s * 0.08, 0.035, 0.07], glow: true });
    const mand = r.bone(s > 0 ? 'mandL' : 'mandR', head, s * 0.045, -0.03, 0.11);
    r.add(mand, geo.cone(0.022, 0.13), C.bone, { rot: [Math.PI / 2, 0, 0], at: [0, 0, 0.06] });
  }
  // segmented whip tail with a glowing stinger
  let tp = abd;
  [[0, 0.05, -0.34, 0.032], [0, 0, -0.12, 0.026], [0, 0, -0.11, 0.02]].forEach(([x, y, z, rad], i) => {
    tp = r.bone('tail' + i, tp, x, y, z, i === 0 ? -0.35 : -0.25, 0, 0);
    r.add(tp, geo.cap(rad, 0.08), i % 2 ? C.flesh : C.metal, { rot: [Math.PI / 2, 0, 0], at: [0, 0, -0.06] });
  });
  r.add(tp, geo.cone(0.022, 0.1), C.bone, { rot: [-Math.PI / 2, 0, 0], at: [0, 0, -0.15] });
  r.add(tp, geo.sph(0.022), C.ember, { at: [0, 0, -0.12], glow: true });
  for (const side of [1, -1]) for (let k = 0; k < 3; k++) {
    spiderLeg(r, thorax, `leg${side > 0 ? 'R' : 'L'}${k}`, side, side * 0.13, 0, 0.14 - k * 0.12, 0.5 - k * 0.5, { l2: 0.4 });
  }
  return r.build();
}
function crawlerAnimate(e, dt, b, cam) {
  const st = e.climb?.state;
  const frantic = st === 'face' || st === 'stunned' || e.attacking;
  const moving = frantic || e.moveSpeed > 0.05 || st === 'wall' || st === 'ceiling' || st === 'leap';
  e.gait = (e.gait ?? 0) + dt * (frantic ? 20 : 4 + e.moveSpeed * 7);
  for (const L of b.legs) {
    const ph = e.gait + (((L.k + (L.side > 0 ? 0 : 1)) % 2) ? Math.PI : 0); // alternating tripods
    const sw = moving ? Math.sin(ph) : 0, lift = moving ? Math.max(0, Math.cos(ph)) : 0;
    L.hip.rotation.y = -L.side * L.splay + sw * 0.35;
    L.hip.rotation.z = L.side * (L.up + lift * 0.35);
    L.knee.rotation.z = -L.side * (L.bend - lift * 0.25);
  }
  b.thorax.position.y = 0.25 + (moving ? Math.abs(Math.sin(e.gait)) * 0.015 : 0);
  const br = Math.sin(e.t * 3);
  b.abdomen.scale.set(1 + br * 0.05, 1 + br * 0.08, 1 + br * 0.04);
  b.abdomen.rotation.y = Math.sin(e.t * 1.3) * 0.12;
  b.head.rotation.y = Math.sin(e.t * 1.9) * 0.15 + Math.sin(e.t * 13) * 0.03;
  const m = frantic ? 0.35 + Math.sin(e.t * 25) * 0.25 : 0.12 + Math.sin(e.t * 6) * 0.08;
  b.mandL.rotation.y = m; b.mandR.rotation.y = -m;
  // the tail sways and curls (whips faster when it's agitated)
  const ts = frantic ? 6 : 2;
  b.tail0.rotation.y = Math.sin(e.t * ts) * 0.35;
  b.tail0.rotation.x = -0.35 + Math.sin(e.t * ts * 0.7) * 0.15;
  b.tail1.rotation.y = Math.sin(e.t * ts + 0.8) * 0.4;
  b.tail1.rotation.x = -0.25 + Math.sin(e.t * ts * 0.7 + 0.6) * 0.2;
  b.tail2.rotation.y = Math.sin(e.t * ts + 1.6) * 0.45;
  b.tail2.rotation.x = -0.3 + Math.sin(e.t * ts * 0.7 + 1.2) * 0.25;
}

// ---------------------------------------------------------------- HUMANOIDS (husk, brute, the auditor)
function humanoidTemplate(kind) {
  const brute = kind === 'brute', boss = kind === 'boss';
  const t = brute || boss ? 1.7 : 1;               // limb thickness
  const r = new Rig();
  const pelvis = r.bone('pelvis', r.root, 0, 0.95, 0);
  r.add(pelvis, geo.sph(0.15 * (brute || boss ? 1.3 : 1), 0.09, 0.1 * t), C.flesh);
  r.add(pelvis, geo.box(0.28 * (brute || boss ? 1.4 : 1), 0.06, 0.15 * t), C.dark, { at: [0, 0.02, 0] });
  for (const x of [-0.08, 0.02, 0.1]) r.add(pelvis, geo.box(0.05, 0.22, 0.01), C.pale, { at: [x, -0.1, 0.09 * t], rot: [0.1, 0, (x - 0.02) * 1.5] }); // rags
  const spine = r.bone('spine', pelvis, 0, 0.12, 0, brute ? 0.35 : 0.25, 0, 0);
  r.add(spine, geo.cyl(0.06 * t, 0.07 * t, 0.26), C.sinew, { at: [0, 0.12, 0] });
  for (let i = 0; i < 3; i++) r.add(spine, geo.box(0.05, 0.035, 0.05), C.bone, { at: [0, 0.05 + i * 0.08, -0.065 * t] });
  const chest = r.bone('chest', spine, 0, 0.27, 0);
  const cw = brute || boss ? 1.55 : 1;
  r.add(chest, geo.sph(0.18 * cw, 0.19 * (brute ? 1.2 : 1), 0.12 * t), C.flesh, { at: [0, 0.12, 0] });
  for (let i = 0; i < 4; i++) r.add(chest, geo.tor(0.165 * cw, 0.012 * t, Math.PI, 4, 10).scale(1, 1, 0.75), C.bone, { rot: [Math.PI / 2, 0, 0], at: [0, 0.04 + i * 0.055, 0.005] });
  r.add(chest, geo.box(0.02, 0.14, 0.012), C.ember, { at: [0.06, 0.12, 0.118 * t], glow: true });
  if (brute || boss) {
    r.add(chest, geo.box(0.42, 0.3, 0.06), C.metal, { at: [0, 0.15, 0.17] });
    for (const x of [-0.12, 0.12]) r.add(chest, geo.box(0.1, 0.035, 0.02), C.ember, { at: [x, 0.06, 0.205], glow: true });
    for (const s of [-1, 1]) {
      r.add(chest, geo.sph(0.14, 0.11, 0.14), C.metal, { at: [s * 0.3, 0.3, 0] });
      for (let k = 0; k < 3; k++) r.add(chest, geo.cone(0.03, 0.15), C.bone, { at: [s * (0.27 + k * 0.05), 0.42, -0.04 + k * 0.04], rot: [0, 0, -s * 0.4] });
    }
    if (boss) {
      // barcode panel on the chest plate around the weak core
      for (let i = 0; i < 9; i++) r.add(chest, geo.box(0.008 + (i % 3) * 0.006, 0.07, 0.01), C.ember, { at: [-0.16 + i * 0.04, 0.27, 0.205], glow: true });
    }
  } else {
    r.add(chest, geo.box(0.16, 0.05, 0.16), C.metal, { at: [0.21, 0.28, 0], rot: [0, 0, -0.35] });
    for (const z of [-0.05, 0.05]) r.add(chest, geo.sph(0.016), C.dark, { at: [0.23, 0.31, z] });
  }
  const neck = r.bone('neck', chest, 0, 0.31 * (brute ? 1.15 : 1), 0.03, -0.2, 0, 0);
  r.add(neck, geo.cyl(0.04 * t, 0.05 * t, 0.12), C.sinew, { at: [0, 0.05, 0] });
  for (const x of [-0.03, 0.03]) r.add(neck, geo.cyl(0.007, 0.007, 0.13), C.wire, { at: [x, 0.05, -0.03] });
  const head = r.bone('head', neck, 0, 0.09, 0);
  r.add(head, geo.sph(0.1 * (brute || boss ? 1.2 : 1), 0.12, 0.11), C.pale, { at: [0, 0.08, 0] });
  if (boss) {
    r.add(head, geo.box(0.26, 0.12, 0.14), C.metal, { at: [0, 0.1, 0.03] });
    for (let i = 0; i < 5; i++) r.add(head, geo.sph(0.022), C.eye, { at: [-0.09 + i * 0.045, 0.11, 0.105], glow: true });
    for (let i = 0; i < 6; i++) r.add(head, geo.cone(0.02, 0.12), C.bone, { at: [-0.11 + i * 0.044, 0.21, -0.02] });
  } else if (brute) {
    r.add(head, geo.box(0.2, 0.04, 0.06), C.metal, { at: [0, 0.14, 0.09] });
    for (const s of [-1, 1]) r.add(head, geo.cone(0.035, 0.18), C.bone, { at: [s * 0.1, 0.22, 0], rot: [0, 0, -s * 0.55] });
    for (const s of [-1, 1]) r.add(head, geo.sph(0.024), C.eye, { at: [s * 0.045, 0.1, 0.115], glow: true });
  } else {
    r.add(head, geo.box(0.1, 0.13, 0.03), C.metal, { at: [-0.045, 0.08, 0.095] });                 // half-face plate
    r.add(head, geo.sph(0.023), C.eye, { at: [0.04, 0.1, 0.1], glow: true });
    r.add(head, geo.sph(0.016), C.ember, { at: [-0.045, 0.1, 0.112], glow: true });               // implant eye
  }
  const jaw = r.bone('jaw', head, 0, -0.03, 0.04);
  r.add(jaw, geo.box(0.12 * (brute || boss ? 1.3 : 1), 0.035, 0.09), C.bone, { at: [0, -0.01, 0.03] });
  for (let i = 0; i < 4; i++) r.add(jaw, geo.cone(0.009, 0.03), C.bone, { at: [-0.035 + i * 0.023, 0.015, 0.07] });
  // arms
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    const metalArm = !brute && !boss && s > 0;
    const sh = r.bone('sh' + n, chest, s * 0.2 * cw, 0.22, 0, 0, 0, s * 0.12);
    r.add(sh, geo.cap(0.045 * t, 0.24), metalArm ? C.metal : C.flesh, { at: [0, -0.15, 0] });
    r.add(sh, geo.sph(0.048 * t), C.dark, { at: [0, -0.3, 0] });
    const el = r.bone('el' + n, sh, 0, -0.3, 0, -0.35, 0, 0);
    r.add(el, geo.cap(0.04 * t, 0.24), metalArm ? C.metal : C.sinew, { at: [0, -0.15, 0] });
    if (metalArm) for (const x of [-0.025, 0.025]) r.add(el, geo.cyl(0.006, 0.006, 0.26), C.wire, { at: [x, -0.15, -0.035] });
    if (brute || boss) r.add(el, geo.box(0.15, 0.15, 0.15), C.metal, { at: [0, -0.34, 0] });            // hammer fists
    else {
      r.add(el, geo.box(0.07, 0.06, 0.04), C.pale, { at: [0, -0.32, 0] });
      for (const dx of [-0.025, 0, 0.025]) r.add(el, geo.cone(0.01, 0.09), C.bone, { at: [dx, -0.39, 0.01], rot: [Math.PI, 0, 0] });
    }
  }
  // legs
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    const hip = r.bone('hip' + n, pelvis, s * 0.1 * (brute || boss ? 1.3 : 1), -0.04, 0);
    r.add(hip, geo.cap(0.06 * t, 0.34), C.flesh, { at: [0, -0.22, 0] });
    r.add(hip, geo.sph(0.056 * t), C.metal, { at: [0, -0.44, 0.02] });
    const knee = r.bone('knee' + n, hip, 0, -0.44, 0, 0.05, 0, 0);
    r.add(knee, geo.cap(0.05 * t, 0.34), C.sinew, { at: [0, -0.21, 0] });
    r.add(knee, geo.box(0.09 * t, 0.05, 0.2 * t), C.dark, { at: [0, -0.43, 0.05] });
  }
  return r.build();
}
function humanoidAnimate(e, dt, b, cam) {
  const sp = e.moveSpeed, walk = Math.min(1, sp / 0.6);
  e.gait = (e.gait ?? 0) + dt * (1.5 + sp * 4.5);
  const g = e.gait, sw = Math.sin(g) * 0.55 * walk;
  b.hipL.rotation.x = sw; b.hipR.rotation.x = -sw;
  b.kneeL.rotation.x = 0.05 + Math.max(0, Math.sin(g + Math.PI / 2)) * 0.7 * walk;
  b.kneeR.rotation.x = 0.05 + Math.max(0, Math.sin(g - Math.PI / 2)) * 0.7 * walk;
  b.pelvis.position.y = 0.95 - Math.abs(Math.cos(g)) * 0.03 * walk;
  b.chest.rotation.z = Math.sin(g) * 0.08 * walk + Math.sin(e.t * 0.9) * 0.04;
  const br = Math.sin(e.t * (e.attacking || e.armPose !== undefined ? 6 : 2.2));
  b.chest.scale.set(1 + br * 0.03, 1 + br * 0.02, 1 + br * 0.045);
  const k = Math.min(1, dt * 12);
  if (e.armPose !== undefined || e.attacking) {
    const pose = e.armPose ?? (-1.4 + Math.sin(e.t * 12) * 0.4);
    b.shL.rotation.x += (pose - b.shL.rotation.x) * k;
    b.shR.rotation.x += (pose - b.shR.rotation.x) * k;
    b.elL.rotation.x = b.elR.rotation.x = -0.4;
  } else {
    const a = -Math.sin(g) * 0.45 * walk + Math.sin(e.t * 1.7) * 0.06;
    b.shL.rotation.x += (a - 0.15 - b.shL.rotation.x) * k;
    b.shR.rotation.x += (-a - 0.15 - b.shR.rotation.x) * k;
    b.elL.rotation.x = -0.35 - Math.sin(e.t * 2.1) * 0.1;
    b.elR.rotation.x = -0.35 - Math.sin(e.t * 1.6 + 1) * 0.1;
  }
  // the head turns to watch you and lolls a little
  _v.copy(cam); e.group.worldToLocal(_v);
  const yaw = THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -0.9, 0.9);
  b.head.rotation.y += (yaw - b.head.rotation.y) * Math.min(1, dt * 5);
  b.head.rotation.z = Math.sin(e.t * 1.3) * 0.15;
  const jawOpen = e.attacking || e.armPose !== undefined ? 0.45 : 0.06 + Math.max(0, Math.sin(e.t * 0.8)) * 0.14;
  b.jaw.rotation.x += (jawOpen - b.jaw.rotation.x) * Math.min(1, dt * 10);
}

// ---------------------------------------------------------------- DRONE
function droneTemplate() {
  const r = new Rig();
  const core = r.bone('core', r.root, 0, 0, 0);
  r.add(core, geo.sph(0.2), C.metal);
  r.add(core, geo.tor(0.2, 0.008, Math.PI * 2, 4, 20), C.dark, { rot: [Math.PI / 2, 0, 0] });
  r.add(core, geo.tor(0.2, 0.008, Math.PI * 2, 4, 20), C.dark);
  r.add(core, geo.sph(0.17, 0.11, 0.17), C.flesh, { at: [0, -0.08, 0] });
  r.add(core, geo.cyl(0.006, 0.006, 0.2), C.wire, { at: [0.08, 0.24, -0.05], rot: [0, 0, -0.3] });
  r.add(core, geo.sph(0.018), C.ember, { at: [0.11, 0.34, -0.05], glow: true });
  const ring = r.bone('ring', core, 0, 0, 0);
  r.add(ring, geo.tor(0.34, 0.028, Math.PI * 2, 5, 22), C.dark, { rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2, x = Math.cos(a) * 0.34, z = Math.sin(a) * 0.34;
    r.add(ring, geo.cyl(0.035, 0.025, 0.07), C.metal, { at: [x, 0, z] });
    r.add(ring, geo.sph(0.024), C.ember, { at: [x, -0.045, z], glow: true });
  }
  const eye = r.bone('eye', core, 0, 0.01, 0.15);
  r.add(eye, geo.sph(0.085), C.bone);
  r.add(eye, geo.sph(0.042, 0.042, 0.02), C.eye, { at: [0, 0, 0.075], glow: true });
  r.add(eye, geo.tor(0.088, 0.012, Math.PI * 2, 4, 14), C.metal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    let parent = r.bone(`t${i}a`, core, Math.cos(a) * 0.1, -0.15, Math.sin(a) * 0.1);
    r.add(parent, geo.cap(0.016, 0.1), C.flesh, { at: [0, -0.065, 0] });
    for (const seg of ['b', 'c']) {
      const nb = r.bone(`t${i}${seg}`, parent, 0, -0.13, 0);
      r.add(nb, geo.cap(seg === 'b' ? 0.013 : 0.01, 0.1), C.sinew, { at: [0, -0.065, 0] });
      parent = nb;
    }
    r.add(parent, geo.sph(0.017), C.ember, { at: [0, -0.14, 0], glow: true });
  }
  return r.build();
}
function droneAnimate(e, dt, b, cam) {
  b.ring.rotation.y += dt * 5;
  _v.copy(cam); b.core.worldToLocal(_v);
  b.eye.rotation.y = THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -0.8, 0.8);
  b.eye.rotation.x = THREE.MathUtils.clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.6, 0.6);
  const lean = Math.min(0.6, e.moveSpeed * 0.25);
  for (let i = 0; i < 3; i++) {
    const ph = e.t * 2.3 + i * 2;
    b[`t${i}a`].rotation.x = Math.sin(ph) * 0.35 - lean;
    b[`t${i}a`].rotation.z = Math.cos(e.t * 1.7 + i) * 0.25;
    b[`t${i}b`].rotation.x = Math.sin(ph + 0.8) * 0.4 - lean * 0.5;
    b[`t${i}c`].rotation.x = Math.sin(ph + 1.6) * 0.5;
  }
}

// ---------------------------------------------------------------- SPITTER: knuckle-walking beast with a huge glowing sac
function spitterTemplate() {
  const r = new Rig();
  const body = r.bone('body', r.root, 0, 0.64, 0, 0.35, 0, 0);        // leans forward
  r.add(body, geo.sph(0.27, 0.24, 0.32), C.flesh);
  r.add(body, geo.sph(0.22, 0.12, 0.26), C.sinew, { at: [0, -0.1, 0.05] });
  for (let i = 0; i < 3; i++) r.add(body, geo.box(0.38, 0.03, 0.06), C.metal, { at: [0, 0.2 - i * 0.03, 0.14 - i * 0.1], rot: [0.25, 0, 0] });
  const sac = r.bone('sac', body, 0, 0.27, -0.12);
  r.add(sac, geo.sph(0.3, 0.33, 0.3), C.ember, { glow: true });
  for (let i = 0; i < 4; i++) r.add(sac, geo.tor(0.29, 0.013, Math.PI * 1.3, 3, 12), C.flesh, { rot: [i * 0.8, i * 1.1, 0.4] });
  r.add(sac, geo.cyl(0.06, 0.09, 0.14), C.sinew, { at: [0, -0.29, 0.04] });
  const neck = r.bone('neck', body, 0, 0.12, 0.3, -0.5, 0, 0);
  r.add(neck, geo.cap(0.075, 0.16), C.sinew, { rot: [Math.PI / 2, 0, 0], at: [0, 0, 0.11] });
  const head = r.bone('head', neck, 0, 0, 0.25);
  r.add(head, geo.sph(0.13, 0.1, 0.15), C.flesh, { at: [0, 0, 0.05] });
  r.add(head, geo.sph(0.11, 0.05, 0.11), C.metal, { at: [0, 0.07, 0.02] });
  for (const [x, y, z] of [[-0.06, 0.05, 0.14], [0.06, 0.05, 0.14], [-0.1, 0.03, 0.08], [0.1, 0.03, 0.08]]) r.add(head, geo.sph(0.018), C.eye, { at: [x, y, z], glow: true });
  r.add(head, geo.cyl(0.035, 0.05, 0.08), C.sinew, { rot: [Math.PI / 2, 0, 0], at: [0, -0.02, 0.19] });
  r.add(head, geo.sph(0.03), C.ember, { at: [0, -0.02, 0.22], glow: true });   // glow in its throat
  const jaw = r.bone('jaw', head, 0, -0.06, 0.08);
  r.add(jaw, geo.box(0.14, 0.035, 0.13), C.bone, { at: [0, -0.01, 0.04] });
  for (const x of [-0.05, 0.05]) r.add(jaw, geo.cone(0.014, 0.055), C.bone, { at: [x, 0.02, 0.1] });
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    // thick front arms it walks on
    const sh = r.bone('sh' + n, body, s * 0.25, -0.02, 0.18, -0.35, 0, s * 0.1);
    r.add(sh, geo.sph(0.1, 0.08, 0.1), C.metal, { at: [0, 0.02, 0] });
    r.add(sh, geo.cap(0.065, 0.22), C.flesh, { at: [0, -0.16, 0] });
    const el = r.bone('el' + n, sh, 0, -0.3, 0, 0.8, 0, 0);
    r.add(el, geo.cap(0.058, 0.22), C.sinew, { at: [0, -0.15, 0] });
    r.add(el, geo.sph(0.09, 0.075, 0.1), C.metal, { at: [0, -0.3, 0.02] });
    for (const dx of [-0.04, 0, 0.04]) r.add(el, geo.cone(0.014, 0.06), C.bone, { at: [dx, -0.32, 0.1], rot: [Math.PI / 2, 0, 0] });
    // short hind legs
    const hip = r.bone('hip' + n, body, s * 0.17, -0.16, -0.2, -0.35, 0, 0);
    r.add(hip, geo.cap(0.06, 0.2), C.flesh, { at: [0, -0.15, 0] });
    const knee = r.bone('knee' + n, hip, 0, -0.32, 0, 0.7, 0, 0);
    r.add(knee, geo.cap(0.045, 0.2), C.sinew, { at: [0, -0.15, 0] });
    r.add(knee, geo.box(0.08, 0.04, 0.14), C.dark, { at: [0, -0.3, 0.04] });
  }
  return r.build();
}
function spitterAnimate(e, dt, b, cam) {
  const walk = Math.min(1, e.moveSpeed / 0.5);
  e.gait = (e.gait ?? 0) + dt * (2 + e.moveSpeed * 5);
  const g = e.gait, sw = Math.sin(g) * walk;
  b.shL.rotation.x = -0.35 + sw * 0.45; b.shR.rotation.x = -0.35 - sw * 0.45;   // knuckle-walk
  b.hipL.rotation.x = -0.35 - sw * 0.4; b.hipR.rotation.x = -0.35 + sw * 0.4;
  b.body.rotation.z = Math.sin(g) * 0.07 * walk;
  b.body.position.y = 0.64 + Math.abs(Math.cos(g)) * 0.03 * walk;
  const br = Math.sin(e.t * 2.4);
  b.body.scale.set(1 + br * 0.03, 1 + br * 0.05, 1 + br * 0.03);
  _v.copy(cam); e.group.worldToLocal(_v);
  b.neck.rotation.y += (THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -0.6, 0.6) - b.neck.rotation.y) * Math.min(1, dt * 5);
  const open = e.fireT !== undefined && e.fireT < 0.45 ? 0.7 : 0.08 + Math.sin(e.t * 3) * 0.05;
  b.jaw.rotation.x += (open - b.jaw.rotation.x) * Math.min(1, dt * 12);
}

// ---------------------------------------------------------------- SCAVENGER: tall bird-like two-legged scuttler with a basket
function thiefTemplate() {
  const r = new Rig();
  const pelvis = r.bone('pelvis', r.root, 0, 0.6, 0);
  r.add(pelvis, geo.sph(0.1, 0.08, 0.12), C.metal);
  r.add(pelvis, geo.cone(0.035, 0.32), C.dark, { rot: [-2.0, 0, 0], at: [0, 0.03, -0.18] });   // tail spike
  const chest = r.bone('chest', pelvis, 0, 0.05, 0.04, 0.9, 0, 0);                              // hunched forward
  r.add(chest, geo.cap(0.08, 0.2), C.pale, { at: [0, 0.16, 0] });
  for (let i = 0; i < 3; i++) r.add(chest, geo.tor(0.085, 0.01, Math.PI * 2, 3, 12), C.metal, { rot: [Math.PI / 2, 0, 0], at: [0, 0.08 + i * 0.08, 0] });
  r.bone('carry', chest, 0, 0.2, -0.17);
  r.add(chest, geo.tor(0.14, 0.016, Math.PI * 2, 4, 16), C.gold, { rot: [0, 0, 0], at: [0, 0.2, -0.17], glow: true }); // basket rim
  r.add(chest, geo.sph(0.12, 0.1, 0.06), C.dark, { at: [0, 0.16, -0.19] });                                      // sack
  const neck = r.bone('neck', chest, 0, 0.3, 0.02, -1.1, 0, 0);
  r.add(neck, geo.cap(0.03, 0.2), C.sinew, { at: [0, 0.13, 0] });
  const head = r.bone('head', neck, 0, 0.27, 0, 0.3, 0, 0);
  r.add(head, geo.sph(0.07, 0.06, 0.08), C.metal);
  r.add(head, geo.cone(0.05, 0.2), C.metal, { rot: [Math.PI / 2, 0, 0], at: [0, -0.01, 0.13] });             // long snout
  r.add(head, geo.sph(0.038), C.gold, { at: [0, 0.035, 0.05], glow: true });                                 // lantern eye
  for (const s of [-1, 1]) {
    r.add(head, geo.cyl(0.004, 0.004, 0.18), C.wire, { at: [s * 0.04, 0.1, -0.03], rot: [-0.6, 0, -s * 0.35] });
    r.add(head, geo.sph(0.012), C.gold, { at: [s * 0.07, 0.18, -0.08], glow: true });
  }
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    // long spindly grabber arms
    const sh = r.bone('sh' + n, chest, s * 0.1, 0.24, 0.03, -0.9, 0, s * 0.2);
    r.add(sh, geo.cap(0.02, 0.2), C.pale, { at: [0, -0.13, 0] });
    const el = r.bone('el' + n, sh, 0, -0.26, 0, -0.8, 0, 0);
    r.add(el, geo.cap(0.017, 0.2), C.dark, { at: [0, -0.13, 0] });
    for (const dx of [-0.02, 0, 0.02]) r.add(el, geo.cone(0.008, 0.07), C.bone, { at: [dx, -0.29, 0], rot: [Math.PI, 0, 0] });
    // backward-bending bird legs
    const hip = r.bone('hip' + n, pelvis, s * 0.08, -0.03, 0, -0.6, 0, 0);
    r.add(hip, geo.cap(0.036, 0.22), C.pale, { at: [0, -0.15, 0] });
    const knee = r.bone('knee' + n, hip, 0, -0.3, 0, 1.5, 0, 0);
    r.add(knee, geo.sph(0.03), C.metal);
    r.add(knee, geo.cap(0.025, 0.32), C.dark, { at: [0, -0.2, 0] });
    const ankle = r.bone('ankle' + n, knee, 0, -0.4, 0, -0.9, 0, 0);
    for (const dx of [-0.03, 0, 0.03]) r.add(ankle, geo.cone(0.012, 0.09), C.bone, { at: [dx, -0.03, 0.05], rot: [Math.PI / 2 + 0.3, 0, dx * 4] });
    r.add(ankle, geo.cone(0.01, 0.05), C.bone, { at: [0, -0.02, -0.03], rot: [-Math.PI / 2, 0, 0] });
  }
  return r.build();
}
function thiefAnimate(e, dt, b) {
  const walk = Math.min(1, e.moveSpeed / 0.8);
  e.gait = (e.gait ?? 0) + dt * (3 + e.moveSpeed * 6);
  const g = e.gait, sw = Math.sin(g) * walk;
  b.hipL.rotation.x = -0.6 + sw * 0.5; b.hipR.rotation.x = -0.6 - sw * 0.5;
  b.kneeL.rotation.x = 1.5 + Math.max(0, Math.sin(g + Math.PI / 2)) * 0.45 * walk;
  b.kneeR.rotation.x = 1.5 + Math.max(0, Math.sin(g - Math.PI / 2)) * 0.45 * walk;
  b.pelvis.position.y = 0.6 + Math.abs(Math.cos(g)) * 0.03 * walk;
  b.neck.rotation.x = -1.1 + Math.sin(g * 2) * 0.15 * walk;           // pecking head bob
  b.head.rotation.y = Math.sin(e.t * 3.1) * 0.5;                      // always looking for scrap
  if (e.carrying) {                                                    // clutching its loot
    b.shL.rotation.x = b.shR.rotation.x = -2.3;
    b.elL.rotation.x = b.elR.rotation.x = -1.2;
  } else {
    b.shL.rotation.x = -0.9 + Math.sin(e.t * 4) * 0.25;
    b.shR.rotation.x = -0.9 + Math.sin(e.t * 4 + 2) * 0.25;
    b.elL.rotation.x = -0.8 + Math.sin(e.t * 5) * 0.3;
    b.elR.rotation.x = -0.8 + Math.sin(e.t * 5 + 1.5) * 0.3;
  }
}

// ---------------------------------------------------------------- templates, cloning, hitboxes

// ---------------------------------------------------------------- WARDEN
// A tall armoured construct inside an energy shield. Bullets spark off the bubble; it only drops
// the shield to fire its arc cannon, and that's your window. The chest core takes double damage.
function wardenTemplate() {
  const r = new Rig();
  const pelvis = r.bone('pelvis', r.root, 0, 1.02, 0);
  r.add(pelvis, geo.box(0.34, 0.12, 0.2), C.dark);
  r.add(pelvis, geo.sph(0.16, 0.08, 0.12), C.flesh, { at: [0, -0.04, 0] });
  for (const s of [-1, 1]) r.add(pelvis, geo.box(0.12, 0.2, 0.025), C.plate, { at: [s * 0.13, -0.12, 0.11], rot: [0.15, 0, s * 0.12] });  // tassets
  r.add(pelvis, geo.box(0.14, 0.22, 0.025), C.plate, { at: [0, -0.13, 0.115], rot: [0.12, 0, 0] });
  const spine = r.bone('spine', pelvis, 0, 0.1, 0, 0.08, 0, 0);
  r.add(spine, geo.cyl(0.08, 0.1, 0.24), C.sinew, { at: [0, 0.11, 0] });
  for (let i = 0; i < 4; i++) r.add(spine, geo.box(0.06, 0.04, 0.06), C.bone, { at: [0, 0.03 + i * 0.065, -0.085] });
  for (const s of [-1, 1]) r.add(spine, geo.cyl(0.012, 0.012, 0.26), C.wire, { at: [s * 0.07, 0.12, 0.05], rot: [0, 0, s * 0.1] });
  const chest = r.bone('chest', spine, 0, 0.25, 0);
  // carapace: layered chest plates around a glowing core
  r.add(chest, geo.sph(0.24, 0.22, 0.16), C.flesh, { at: [0, 0.14, 0] });
  r.add(chest, geo.box(0.46, 0.3, 0.1), C.metal, { at: [0, 0.2, 0.1] });
  for (const s of [-1, 1]) {
    r.add(chest, geo.box(0.2, 0.26, 0.04), C.plate, { at: [s * 0.13, 0.2, 0.165], rot: [0, s * 0.35, 0] });
    for (let i = 0; i < 3; i++) r.add(chest, geo.box(0.16, 0.025, 0.02), C.dark, { at: [s * 0.14, 0.11 + i * 0.07, 0.19], rot: [0, s * 0.35, 0] });
  }
  r.add(chest, geo.tor(0.07, 0.016, Math.PI * 2, 5, 16), C.dark, { at: [0, 0.2, 0.17] });            // core housing
  r.add(chest, geo.sph(0.055), C.cyan, { at: [0, 0.2, 0.17], glow: true });                            // the core
  for (let i = 0; i < 4; i++) r.add(chest, geo.box(0.012, 0.05, 0.01), C.cyan, { at: [-0.12 + i * 0.08, 0.04, 0.16], glow: true });
  // shield generator on its back: three cells, fins and conduits
  r.add(chest, geo.box(0.36, 0.38, 0.16), C.dark, { at: [0, 0.2, -0.19] });
  for (let i = 0; i < 3; i++) {
    r.add(chest, geo.cyl(0.045, 0.045, 0.26), C.metal, { at: [-0.11 + i * 0.11, 0.22, -0.29] });
    r.add(chest, geo.cyl(0.03, 0.03, 0.2), C.cyan, { at: [-0.11 + i * 0.11, 0.22, -0.32], glow: true });
  }
  for (let i = 0; i < 4; i++) r.add(chest, geo.box(0.015, 0.16, 0.14), C.plate, { at: [-0.12 + i * 0.08, 0.47, -0.2], rot: [-0.3, 0, 0] });
  r.add(chest, geo.cyl(0.006, 0.006, 0.38), C.wire, { at: [0.16, 0.5, -0.22], rot: [0.2, 0, -0.2] });  // antenna
  r.add(chest, geo.sph(0.016), C.ember, { at: [0.2, 0.69, -0.18], glow: true });
  // pauldrons
  for (const s of [-1, 1]) {
    r.add(chest, geo.sph(0.16, 0.1, 0.15), C.plate, { at: [s * 0.3, 0.36, 0] });
    for (let k = 0; k < 3; k++) r.add(chest, geo.box(0.2, 0.02, 0.17), C.dark, { at: [s * 0.32, 0.3 - k * 0.045, 0], rot: [0, 0, s * (0.35 + k * 0.12)] });
  }
  const neck = r.bone('neck', chest, 0, 0.37, 0.02);
  r.add(neck, geo.cyl(0.05, 0.065, 0.1), C.sinew, { at: [0, 0.04, 0] });
  for (const x of [-0.035, 0.035]) r.add(neck, geo.cyl(0.008, 0.008, 0.12), C.wire, { at: [x, 0.05, 0.04] });
  const head = r.bone('head', neck, 0, 0.09, 0);
  // helmet with a single visor slit
  r.add(head, geo.sph(0.12, 0.13, 0.13), C.plate, { at: [0, 0.08, 0] });
  r.add(head, geo.box(0.22, 0.06, 0.16), C.metal, { at: [0, 0.07, 0.04] });
  r.add(head, geo.box(0.17, 0.016, 0.02), C.cyan, { at: [0, 0.085, 0.125], glow: true });
  r.add(head, geo.box(0.04, 0.16, 0.2), C.dark, { at: [0, 0.18, -0.01] });                            // crest
  for (const s of [-1, 1]) r.add(head, geo.cyl(0.02, 0.025, 0.05), C.dark, { at: [s * 0.12, 0.06, 0.02], rot: [0, 0, Math.PI / 2] });
  r.add(head, geo.box(0.12, 0.05, 0.06), C.bone, { at: [0, -0.01, 0.09] });                           // jaw guard
  // left arm: the shield emitter on the forearm
  {
    const sh = r.bone('shL', chest, 0.3, 0.3, 0, 0, 0, 0.1);
    r.add(sh, geo.cap(0.055, 0.24), C.flesh, { at: [0, -0.16, 0] });
    r.add(sh, geo.box(0.1, 0.18, 0.1), C.plate, { at: [0, -0.15, 0] });
    r.add(sh, geo.sph(0.06), C.dark, { at: [0, -0.31, 0] });
    const el = r.bone('elL', sh, 0, -0.31, 0, -0.3, 0, 0);
    r.add(el, geo.cap(0.05, 0.22), C.sinew, { at: [0, -0.14, 0] });
    r.add(el, geo.box(0.11, 0.2, 0.11), C.metal, { at: [0, -0.15, 0] });
    r.add(el, geo.cyl(0.11, 0.11, 0.035, 14), C.dark, { at: [0, -0.2, 0.08], rot: [Math.PI / 2, 0, 0] }); // emitter disc
    r.add(el, geo.tor(0.1, 0.012, Math.PI * 2, 4, 16), C.metal, { at: [0, -0.2, 0.1] });
    r.add(el, geo.cyl(0.045, 0.045, 0.02, 12), C.cyan, { at: [0, -0.2, 0.105], rot: [Math.PI / 2, 0, 0], glow: true });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; r.add(el, geo.sph(0.012), C.cyan, { at: [Math.cos(a) * 0.08, -0.2 + Math.sin(a) * 0.08, 0.1], glow: true }); }
    r.add(el, geo.box(0.07, 0.06, 0.05), C.pale, { at: [0, -0.33, 0] });
  }
  // right arm: the arc cannon
  {
    const sh = r.bone('shR', chest, -0.3, 0.3, 0, 0, 0, -0.1);
    r.add(sh, geo.cap(0.055, 0.24), C.flesh, { at: [0, -0.16, 0] });
    r.add(sh, geo.box(0.1, 0.18, 0.1), C.plate, { at: [0, -0.15, 0] });
    r.add(sh, geo.sph(0.06), C.dark, { at: [0, -0.31, 0] });
    const el = r.bone('elR', sh, 0, -0.31, 0, -0.3, 0, 0);
    r.add(el, geo.cyl(0.07, 0.08, 0.32), C.metal, { at: [0, -0.17, 0] });                              // cannon body
    r.add(el, geo.cyl(0.04, 0.04, 0.12), C.dark, { at: [0, -0.37, 0] });                               // barrel
    r.add(el, geo.cyl(0.055, 0.045, 0.04), C.dark, { at: [0, -0.44, 0] });                             // muzzle
    for (const s of [-1, 1]) r.add(el, geo.box(0.02, 0.22, 0.06), C.plate, { at: [s * 0.085, -0.18, 0] });
    for (let i = 0; i < 3; i++) r.add(el, geo.cyl(0.006, 0.006, 0.28), C.wire, { at: [0.05 * Math.cos(i * 2.1), -0.15, 0.05 * Math.sin(i * 2.1) + 0.04] });
    const coil = r.bone('coil', el, 0, -0.17, 0);
    for (let i = 0; i < 4; i++) r.add(coil, geo.tor(0.082, 0.01, Math.PI * 2, 4, 14), C.ember, { at: [0, -0.1 + i * 0.065, 0], rot: [Math.PI / 2, 0, 0], glow: true });
    r.add(coil, geo.sph(0.03), C.ember, { at: [0, -0.29, 0], glow: true });
  }
  // digitigrade armoured legs
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    const hip = r.bone('hip' + n, pelvis, s * 0.13, -0.05, 0, -0.25, 0, 0);
    r.add(hip, geo.cap(0.075, 0.32), C.flesh, { at: [0, -0.22, 0] });
    r.add(hip, geo.box(0.13, 0.3, 0.06), C.plate, { at: [0, -0.2, 0.06] });
    r.add(hip, geo.sph(0.07), C.metal, { at: [0, -0.43, 0] });
    const knee = r.bone('knee' + n, hip, 0, -0.43, 0, 0.75, 0, 0);
    r.add(knee, geo.cap(0.055, 0.3), C.sinew, { at: [0, -0.2, 0] });
    r.add(knee, geo.box(0.09, 0.3, 0.05), C.metal, { at: [0, -0.2, -0.05] });
    for (let k = 0; k < 2; k++) r.add(knee, geo.cyl(0.01, 0.01, 0.3), C.wire, { at: [s * 0.04, -0.2, 0.05 - k * 0.02] });
    const ankle = r.bone('ankle' + n, knee, 0, -0.4, 0, -0.5, 0, 0);
    r.add(ankle, geo.cap(0.04, 0.16), C.dark, { at: [0, -0.1, 0] });
    r.add(ankle, geo.box(0.14, 0.05, 0.24), C.metal, { at: [0, -0.2, 0.05] });                       // armoured foot
    for (const dx of [-0.045, 0, 0.045]) r.add(ankle, geo.cone(0.018, 0.07), C.bone, { at: [dx, -0.2, 0.2], rot: [Math.PI / 2, 0, 0] });
    r.add(ankle, geo.cone(0.02, 0.08), C.bone, { at: [0, -0.18, -0.09], rot: [-Math.PI / 2, 0, 0] });  // heel spur
  }
  return r.build();
}
function wardenAnimate(e, dt, b, cam) {
  const sp = e.moveSpeed, walk = Math.min(1, sp / 0.5);
  e.gait = (e.gait ?? 0) + dt * (1.5 + sp * 4);
  const g = e.gait, sw = Math.sin(g) * 0.45 * walk;
  b.hipL.rotation.x = -0.25 + sw; b.hipR.rotation.x = -0.25 - sw;
  b.kneeL.rotation.x = 0.75 + Math.max(0, Math.sin(g + Math.PI / 2)) * 0.5 * walk;
  b.kneeR.rotation.x = 0.75 + Math.max(0, Math.sin(g - Math.PI / 2)) * 0.5 * walk;
  b.ankleL.rotation.x = -0.5 - (b.kneeL.rotation.x - 0.75) * 0.6;
  b.ankleR.rotation.x = -0.5 - (b.kneeR.rotation.x - 0.75) * 0.6;
  b.pelvis.position.y = 1.02 - Math.abs(Math.cos(g)) * 0.03 * walk;
  const br = Math.sin(e.t * 1.8);
  b.chest.scale.set(1 + br * 0.015, 1 + br * 0.01, 1 + br * 0.025);
  b.chest.rotation.z = Math.sin(g) * 0.05 * walk;
  const k = Math.min(1, dt * 8);
  // emitter arm held out while shielded; cannon raised to fire
  const shieldArm = e.shieldUp ? -1.25 : -0.25;
  b.shL.rotation.x += (shieldArm - b.shL.rotation.x) * k;
  b.elL.rotation.x += ((e.shieldUp ? -0.35 : -0.15) - b.elL.rotation.x) * k;
  const aiming = e.shieldCharge || !e.shieldUp;
  b.shR.rotation.x += ((aiming ? -1.45 : -0.2 + Math.sin(g) * 0.2 * walk) - b.shR.rotation.x) * k;
  b.elR.rotation.x += ((aiming ? -0.1 : -0.35) - b.elR.rotation.x) * k;
  b.coil.rotation.y += dt * (aiming ? 18 : 2);
  b.coil.scale.setScalar(e.shieldCharge ? 1 + Math.random() * 0.15 : aiming ? 1.08 : 1);
  _v.copy(cam); e.group.worldToLocal(_v);
  b.head.rotation.y += (THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -0.7, 0.7) - b.head.rotation.y) * Math.min(1, dt * 4);
  // the shield bubble: steady while up, flickering while it charges, gone while it fires
  const sh = b.shield;
  e.shieldLevel = (e.shieldLevel ?? 1) + ((e.shieldUp ? 1 : 0) - (e.shieldLevel ?? 1)) * Math.min(1, dt * (e.shieldUp ? 6 : 14));
  e.shieldHit = Math.max(0, (e.shieldHit ?? 0) - dt);
  const flick = e.shieldCharge ? (Math.random() < 0.35 ? 0.15 : 1) : 1;
  const lv = e.shieldLevel * flick;
  sh.group.visible = lv > 0.03;
  sh.fill.opacity = (0.1 + e.shieldHit * 2.2) * lv;
  sh.grid.opacity = (0.35 + e.shieldHit * 3) * lv;
  sh.group.scale.set(1, 1.15, 1).multiplyScalar(0.92 + 0.08 * e.shieldLevel + e.shieldHit * 0.25);
  sh.gridMesh.rotation.y += dt * 0.4;
  sh.hitbox.layers.set(e.shieldUp ? 0 : 31);   // only blocks shots while it's up
}

const TEMPLATES = {};
const BUILD = {
  crawler: crawlerTemplate, husk: () => humanoidTemplate('husk'), brute: () => humanoidTemplate('brute'),
  boss: () => humanoidTemplate('boss'), drone: droneTemplate, spitter: spitterTemplate, thief: thiefTemplate,
  warden: wardenTemplate,
};
const ANIMATE = {
  crawler: crawlerAnimate, thief: thiefAnimate, spitter: spitterAnimate, drone: droneAnimate,
  husk: humanoidAnimate, brute: humanoidAnimate, boss: humanoidAnimate, warden: wardenAnimate,
};

export function buildEnemyModel(type) {
  TEMPLATES[type] ??= BUILD[type]();
  const group = cloneSkinned(TEMPLATES[type]);
  const bones = {};
  group.traverse(o => { if (o.isBone) bones[o.name] = o; });
  // Every enemy gets its own materials so hits can flash it
  const bodyMesh = group.getObjectByName('body'), glowMesh = group.getObjectByName('glow');
  bodyMesh.material = bodyMesh.material.clone();
  if (glowMesh) glowMesh.material = glowMesh.material.clone();
  // Legs, for the gait animators
  bones.legs = Object.keys(bones).filter(n => /^leg[LR]\d+H$/.test(n)).map(n => {
    const side = n[3] === 'R' ? 1 : -1, k = +n[4];
    const hip = bones[n], knee = bones[n.slice(0, -1) + 'K'];
    return { hip, knee, side, k, up: Math.abs(hip.rotation.z), splay: -hip.rotation.y * side, bend: Math.abs(knee.rotation.z) };
  });
  const add = (g, parent, x, y, z) => { const m = new THREE.Mesh(g, hitboxMat); m.position.set(x, y, z); parent.add(m); return m; };
  const parts = {};
  let hitbox, extra = [];
  if (type === 'crawler') hitbox = add(new THREE.BoxGeometry(0.8, 0.5, 0.9), group, 0, 0.25, 0);
  else if (type === 'thief') { hitbox = add(new THREE.BoxGeometry(0.5, 1.15, 0.6), group, 0, 0.58, 0); parts.carry = bones.carry; }
  else if (type === 'spitter') { hitbox = add(new THREE.BoxGeometry(0.8, 1.15, 1.0), group, 0, 0.58, 0.05); parts.sac = bones.sac; }
  else if (type === 'drone') hitbox = add(new THREE.SphereGeometry(0.4, 8, 6), group, 0, 0, 0);
  else if (type === 'warden') {
    hitbox = add(new THREE.BoxGeometry(0.75, 2.1, 0.6), group, 0, 1.05, 0);
    const weak = add(new THREE.SphereGeometry(0.11, 8, 6), bones.chest, 0, 0.2, 0.2);    // the chest core
    weak.userData.weak = true;
    // the energy bubble: a faint shell plus a turning hex grid, and a hitbox that eats bullets while it's up
    const sg = new THREE.Group();
    sg.position.y = 1.08;
    group.add(sg);
    const fill = new THREE.MeshBasicMaterial({ color: C.cyan, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const grid = new THREE.MeshBasicMaterial({ color: C.cyan, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true });
    sg.add(new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), fill));
    const gridMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.01, 2), grid);
    sg.add(gridMesh);
    const shieldBox = add(new THREE.SphereGeometry(1.0, 10, 8), sg, 0, 0, 0);
    shieldBox.userData.shield = true;
    bones.shield = { group: sg, fill, grid, gridMesh, hitbox: shieldBox };
    extra = [shieldBox, weak];
  }
  else {
    hitbox = add(new THREE.BoxGeometry(0.7, 1.9, 0.5), group, 0, 0.95, 0);
    if (type === 'brute') group.scale.setScalar(1.6);
    if (type === 'boss') {
      group.scale.setScalar(1.9);
      // the glowing core in its chest is the weak point
      parts.coreMat = new THREE.MeshBasicMaterial({ color: 0xffb020 });
      parts.core = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), parts.coreMat);
      parts.core.position.set(0, 0.16, 0.2);
      bones.chest.add(parts.core);
      const weak = add(new THREE.SphereGeometry(0.15, 8, 6), bones.chest, 0, 0.16, 0.22);
      weak.userData.weak = true;
      extra = [weak];
    }
  }
  const animate = ANIMATE[type];
  return {
    group, hitbox, hitboxes: [hitbox, ...extra], body: bodyMesh.material, glowMat: glowMesh?.material, parts,
    animate: (e, dt, cam) => animate(e, dt, bones, cam),
  };
}
