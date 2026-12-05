// The pit and the zones around it: geometry, collision, enemy navigation,
// hazards, and the Ledger's habit of rebuilding the place every wave.
//
// Layout (top view, -z is north):
//
//                 FOUNDRY  ===back corridor===+
//                    ||                       ||
//                  north                      ||
//                 corridor                    ||
//                    ||                       ||
//                  (PIT)  ===east corridor=== SCRAPYARD
//
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as art from './art.js';
import { buildStory } from './story.js';

const HUB_R = 12;                // wall radius of the pit
const HUB_WALK = 11.95;          // how far from the centre you can stand (walls at 12)
const WALL_H = 12;
const CORR_H = 3.6;

const ROOMS = {
  foundry: { x0: -10, x1: 10, z0: -40, z1: -22 },
  yard: { x0: 22, x1: 38, z0: -10, z1: 10 },
};
// Corridor rectangles overlap the rooms they join so the walkable area is continuous
const CORRIDORS = {
  north: { x0: -1.6, x1: 1.6, z0: -25, z1: -9.5 },
  east: { x0: 9.5, x1: 25, z0: -1.6, z1: 1.6 },
  backA: { x0: 7.5, x1: 30.1, z0: -32.1, z1: -28.9 },
  backB: { x0: 26.9, x1: 30.1, z0: -32.1, z1: -7.5 },
};

// Navigation waypoints and the corridors between them (door = can be sealed)
const WAYPOINTS = {
  H: [0, 0], N1: [0, -10.5], N2: [0, -23.5], F: [0, -28], FE: [8.5, -30.5],
  BC: [28.5, -30.5], BY: [28.5, -8.5], Y: [30, -3], E2: [23.5, 0], E1: [10.5, 0],
};
const EDGES = [
  ['H', 'N1'], ['N1', 'N2', 'north'], ['N2', 'F'], ['F', 'FE'], ['FE', 'BC', 'back'],
  ['BC', 'BY'], ['BY', 'Y'], ['Y', 'E2'], ['E2', 'E1', 'east'], ['E1', 'H'],
];

// Hub lava channels (ring sections, angle measured as atan2(-z, x))
const HUB_LAVA = { r0: 8.2, r1: 9.2, arcs: [[0.35, 0.85], [1.95, 0.85], [3.5, 0.9], [5.0, 0.9]] };
const LAVA_DPS = 25;

const inRect = (R, x, z, m) => x > R.x0 + m && x < R.x1 - m && z > R.z0 + m && z < R.z1 - m;

export function buildMap(scene) {
  // ------------------------------------------------------------------ textures & materials
  const wallTex = art.wallTexture();
  const floorTex = art.gratingTexture(); floorTex.repeat.set(10, 10);
  const corrFloorTex = art.gratingTexture(); corrFloorTex.repeat.set(2, 8);
  const plateTex = art.canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#2a201c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { g.fillStyle = ['#33261f', '#1c1411', '#4a2414'][i % 3]; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = '#120c0a'; g.lineWidth = 6;
    g.strokeRect(3, 3, 122, 122); g.strokeRect(131, 3, 122, 122); g.strokeRect(3, 131, 122, 122); g.strokeRect(131, 131, 122, 122);
  });
  plateTex.wrapS = plateTex.wrapT = THREE.RepeatWrapping; plateTex.repeat.set(8, 7);
  const rustTex = art.canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#3a2618'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = ['#4a2e1a', '#2a1a10', '#5a3a20', '#1a120c'][i % 4]; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    for (let i = 0; i < 20; i++) {
      g.fillStyle = 'rgba(20,12,8,0.5)';
      g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 8 + Math.random() * 25, 0, Math.PI * 2); g.fill();
    }
  });
  rustTex.wrapS = rustTex.wrapT = THREE.RepeatWrapping; rustTex.repeat.set(6, 8);
  const hazardTex = art.canvasTexture(128, 128, (g) => {
    g.fillStyle = '#1a1210'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#d8a020';
    for (let i = -128; i < 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - 128, 128); g.lineTo(i - 128, 128); g.fill(); }
  });
  const fenceTex = art.canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#1e1714'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#4a4038'; g.lineWidth = 3;
    for (let i = -h; i < w + h; i += 20) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke();
    }
    g.fillStyle = '#2e2420'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
  });
  const lavaTex = art.canvasTexture(128, 128, (g) => {
    g.fillStyle = '#a02000'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) {
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      const x = Math.random() * 128, y = Math.random() * 128, r = 6 + Math.random() * 18;
      g.save(); g.translate(x, y); g.scale(r, r);
      grad.addColorStop(0, i % 3 ? 'rgba(255,150,30,0.9)' : 'rgba(255,230,120,0.95)');
      grad.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = grad; g.fillRect(-1, -1, 2, 2); g.restore();
    }
    for (let i = 0; i < 25; i++) { g.fillStyle = 'rgba(20,4,0,0.6)'; g.fillRect(Math.random() * 128, Math.random() * 128, 10 + Math.random() * 20, 3); }
  });
  lavaTex.wrapS = lavaTex.wrapT = THREE.RepeatWrapping;

  const M = {
    wall: art.lit({ map: wallTex, roughness: 0.9, metalness: 0.3 }),
    fence: art.lit({ map: fenceTex, roughness: 0.9, metalness: 0.4 }),
    metal: art.lit({ color: 0x2a2220, roughness: 0.55, metalness: 0.75 }),
    rust: art.lit({ color: 0x5a3420, roughness: 0.85, metalness: 0.4 }),
    steel: art.lit({ color: 0x5a524c, roughness: 0.4, metalness: 0.8 }),
    hazard: art.lit({ map: hazardTex, roughness: 0.7, metalness: 0.3 }),
    hubFloor: art.lit({ map: floorTex, roughness: 0.8, metalness: 0.5 }),
    corrFloor: art.lit({ map: corrFloorTex, roughness: 0.8, metalness: 0.5 }),
    plate: art.lit({ map: plateTex, roughness: 0.85, metalness: 0.4 }),
    dirt: art.lit({ map: rustTex, roughness: 0.95, metalness: 0.2 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xff6a1a }),
    furnace: new THREE.MeshBasicMaterial({ color: 0xff4a10 }),
    warn: new THREE.MeshBasicMaterial({ color: 0x5a0a02 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffd080 }),
    lava: new THREE.MeshBasicMaterial({ map: lavaTex }),
    molten: new THREE.MeshBasicMaterial({ color: 0xffb040 }),
    // Corridors are softly self-lit so they never go pitch black (no extra lights needed)
    corrWall: art.lit({ map: wallTex, emissive: 0xa8684a, emissiveMap: wallTex, roughness: 0.9, metalness: 0.3 }),
    corrFloorLit: art.lit({ map: corrFloorTex, emissive: 0x7a5434, emissiveMap: corrFloorTex, roughness: 0.8, metalness: 0.5 }),
    ceilLight: new THREE.MeshBasicMaterial({ color: 0xffd6a0 }),
    gateOff: null,
  };

  // ------------------------------------------------------------------ static geometry, merged per material
  const solidGeo = new Map(), decoGeo = new Map();
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _m = new THREE.Matrix4(), _p = new THREE.Vector3();
  function put(geo, mat, x, y, z, ry = 0, rx = 0, rz = 0, solid = false) {
    _q.setFromEuler(_e.set(rx, ry, rz));
    _m.compose(_p.set(x, y, z), _q, _s);
    geo.applyMatrix4(_m);
    const bucket = solid ? solidGeo : decoGeo;
    if (!bucket.has(mat)) bucket.set(mat, []);
    bucket.get(mat).push(geo);
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cylY = (r, h, seg = 10) => new THREE.CylinderGeometry(r, r, h, seg);
  const cylX = (r, len, seg = 8) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
  const cylZ = (r, len, seg = 8) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);

  // Wall from (x0,z0) to (x1,z1), split into ~3 m panels so the texture isn't stretched
  function wallBetween(x0, z0, x1, z1, h, t, mat, y0 = 0) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    const ry = -Math.atan2(z1 - z0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n;
      const cx = x0 + (x1 - x0) * (a + b) / 2, cz = z0 + (z1 - z0) * (a + b) / 2;
      put(box(len / n + 0.02, h, t), mat, cx, y0 + h / 2, cz, ry, 0, 0, true);
    }
  }

  // ------------------------------------------------------------------ collision
  const obstacles = [];   // { kind: 'circle'|'box', x, z, r | hw, hd, rot, top, active() }
  function addCircle(x, z, r, top = 9) { obstacles.push({ kind: 'circle', x, z, r, top, active: () => true }); }
  function addBox(x0, x1, z0, z1, top = 9) {
    obstacles.push({ kind: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, rot: 0, top, active: () => true });
  }

  // ------------------------------------------------------------------ THE PIT (hub)
  put(new THREE.CircleGeometry(HUB_R, 48).rotateX(-Math.PI / 2), M.hubFloor, 0, 0, 0);
  const GAPS = [Math.PI, Math.PI / 2]; // north and east openings (angle a: position = (sin a, cos a) * r)
  const STEP = (Math.PI * 2) / 64;
  const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (let i = 0; i < 64; i++) {
    const a = (i + 0.5) * STEP;
    const nearGap = GAPS.some(g => angDiff(a, g) < 0.13 + STEP / 2);
    const R = HUB_R + 0.3;
    const x0 = Math.sin(a - STEP / 2) * R, z0 = Math.cos(a - STEP / 2) * R;
    const x1 = Math.sin(a + STEP / 2) * R, z1 = Math.cos(a + STEP / 2) * R;
    if (nearGap) wallBetween(x0, z0, x1, z1, WALL_H - CORR_H, 0.6, M.wall, CORR_H); // lintel over the opening
    else wallBetween(x0, z0, x1, z1, WALL_H, 0.6, M.wall);
  }
  // Frames around the two openings
  for (const s of [-1, 1]) {
    put(box(1.0, WALL_H, 1.0), M.metal, s * 2.15, WALL_H / 2, -11.95, 0, 0, 0, true);
    put(box(1.0, WALL_H, 1.0), M.metal, 11.95, WALL_H / 2, s * 2.15, 0, 0, 0, true);
    addCircle(s * 2.15, -11.95, 0.65); addCircle(11.95, s * 2.15, 0.65);
    put(box(0.3, CORR_H, 0.1), M.hazard, s * 1.7, CORR_H / 2, -11.4, 0, 0, 0);
    put(box(0.1, CORR_H, 0.3), M.hazard, 11.4, CORR_H / 2, s * 1.7, 0, 0, 0);
  }
  put(box(3.6, 0.3, 0.12), M.hazard, 0, CORR_H + 0.15, -11.4);
  put(box(0.12, 0.3, 3.6), M.hazard, 11.4, CORR_H + 0.15, 0);
  // Support pillars
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    if (GAPS.some(g => angDiff(a, g) < 0.35)) continue;
    put(box(0.9, WALL_H, 0.9), M.metal, Math.sin(a) * 11.6, WALL_H / 2, Math.cos(a) * 11.6, a, 0, 0, true);
    addCircle(Math.sin(a) * 11.6, Math.cos(a) * 11.6, 0.6);
  }
  // Catwalk ring overhead, with railing posts
  put(new THREE.RingGeometry(10.3, 11.8, 48).rotateX(-Math.PI / 2), M.metal, 0, 4.6, 0);
  put(new THREE.RingGeometry(10.3, 11.8, 48).rotateX(Math.PI / 2), M.metal, 0, 4.55, 0);
  put(new THREE.TorusGeometry(10.35, 0.04, 4, 64).rotateX(Math.PI / 2), M.steel, 0, 5.6, 0);
  put(new THREE.TorusGeometry(10.35, 0.03, 4, 64).rotateX(Math.PI / 2), M.steel, 0, 5.1, 0);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    put(cylY(0.03, 1.0, 5), M.steel, Math.sin(a) * 10.35, 5.1, Math.cos(a) * 10.35);
    if (i % 3 === 0) put(box(0.12, 0.4, 0.5), M.metal, Math.sin(a) * 10.4, 4.3, Math.cos(a) * 10.4, a); // brackets
  }
  // Pipes running round the wall above the catwalk
  // (they stop either side of the Ledger's screen housing on the north wall)
  const PIPE_GAP = 0.4, PIPE_START = (3 * Math.PI) / 2 + PIPE_GAP;
  for (const [y, r] of [[7.2, 0.2], [7.7, 0.12], [9.5, 0.28]]) {
    put(new THREE.TorusGeometry(HUB_R - 0.25, r, 6, 60, Math.PI * 2 - PIPE_GAP * 2).rotateX(Math.PI / 2).rotateY(-PIPE_START), M.rust, 0, y, 0);
  }
  // Hanging chains with hooks
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 6.5, len = 3 + Math.random() * 5;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 5 && z < -4) continue; // keep the Ledger's screen clear
    put(cylY(0.025, len, 5), M.steel, x, WALL_H + 2 - len / 2, z); // chain (one rod: far cheaper than links)
    put(new THREE.TorusGeometry(0.1, 0.02, 4, 10, Math.PI * 1.4), M.steel, x, WALL_H + 2 - len - 0.1, z, 0, 0, Math.PI * 0.8);
  }
  // Fixed cover: crate stacks round the outside of the lava ring
  for (const a of [0.78, 2.36, 3.93, 5.5]) {
    const x = Math.cos(a) * 10, z = -Math.sin(a) * 10;
    put(box(1.2, 1.2, 1.2), M.rust, x, 0.6, z, a, 0, 0, true);
    put(box(0.9, 0.8, 0.9), M.metal, x + 0.1, 1.6, z - 0.05, a + 0.4, 0, 0, true);
    addCircle(x, z, 0.85, 2.0);
  }
  // Lava channels in the floor (only dangerous when flooded)
  const lavaPlanes = [];
  const hubLavaGroup = new THREE.Group();
  for (const [start, len] of HUB_LAVA.arcs) {
    const m = new THREE.Mesh(new THREE.RingGeometry(HUB_LAVA.r0, HUB_LAVA.r1, 20, 1, start, len).rotateX(-Math.PI / 2), M.lava);
    hubLavaGroup.add(m);
  }
  hubLavaGroup.position.y = -0.3;
  scene.add(hubLavaGroup);
  lavaPlanes.push({ group: hubLavaGroup, flood: true });
  // Channel edges (grates) so the ring reads as a trench
  for (const [start, len] of HUB_LAVA.arcs) {
    put(new THREE.RingGeometry(HUB_LAVA.r0 - 0.08, HUB_LAVA.r0, 20, 1, start, len).rotateX(-Math.PI / 2), M.hazard, 0, 0.015, 0);
    put(new THREE.RingGeometry(HUB_LAVA.r1, HUB_LAVA.r1 + 0.08, 20, 1, start, len).rotateX(-Math.PI / 2), M.hazard, 0, 0.015, 0);
  }
  const hubFloodCover = new THREE.Group(); // grates over the channels while drained
  for (const [start, len] of HUB_LAVA.arcs) {
    hubFloodCover.add(new THREE.Mesh(new THREE.RingGeometry(HUB_LAVA.r0, HUB_LAVA.r1, 20, 1, start, len).rotateX(-Math.PI / 2), M.corrFloor));
  }
  hubFloodCover.position.y = 0.01;
  scene.add(hubFloodCover);

  // Hydraulic barriers that rise from the floor
  const barriers = [];
  for (let k = 0; k < 8; k++) {
    const th = (k * Math.PI) / 4 + Math.PI / 8;
    const x = Math.cos(th) * 6.2, z = -Math.sin(th) * 6.2;
    const tx = -Math.sin(th), tz = -Math.cos(th);
    const rot = -Math.atan2(tz, tx);
    const g = new THREE.Group();
    g.position.set(x, -1.4, z);
    g.rotation.y = rot;
    // slab and ribs merged into one mesh, hazard-striped top as a second
    const slab = new THREE.Mesh(mergeGeometries([
      box(1.8, 1.3, 0.35).translate(0, 0.65, 0), box(0.1, 1.2, 0.4).translate(-0.7, 0.62, 0), box(0.1, 1.2, 0.4).translate(0.7, 0.62, 0),
    ]), M.metal);
    g.add(slab);
    const top = new THREE.Mesh(box(1.82, 0.12, 0.37), M.hazard); top.position.y = 1.3; g.add(top);
    scene.add(g);
    put(box(1.9, 0.02, 0.45), M.hazard, x, 0.012, z, rot); // floor slot outline
    const b = { group: g, level: 0, target: 0, x, z, rot, slab };
    obstacles.push({ kind: 'box', x, z, hw: 0.9, hd: 0.18, rot, top: 1.3, active: () => b.level > 0.5 });
    barriers.push(b);
  }

  // Pistons and gears on the walls
  const pistons = [];
  for (const a of [Math.PI / 3, (2 * Math.PI) / 3 + 0.3, (4 * Math.PI) / 3, (5 * Math.PI) / 3]) {
    const x = Math.sin(a) * 11.55, z = Math.cos(a) * 11.55;
    put(box(0.7, 2.2, 0.7), M.metal, x, 9.2, z, a);
    put(cylY(0.32, 0.4, 12), M.steel, x, 8.0, z);
    const rod = new THREE.Mesh(cylY(0.12, 3, 10), M.steel);
    rod.position.set(x, 7.3, z);
    scene.add(rod);
    const head = new THREE.Mesh(box(0.6, 0.3, 0.6), M.rust);
    rod.add(head); head.position.y = -1.5;
    pistons.push({ rod, phase: Math.random() * 6 });
  }
  const gears = [];
  function gearGeometry(r) {
    const parts = [new THREE.TorusGeometry(r, r * 0.16, 6, 24), new THREE.CylinderGeometry(r * 0.25, r * 0.25, 0.25, 12).rotateX(Math.PI / 2)];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      parts.push(box(r * 0.3, r * 0.3, 0.2).translate(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, 0));
    }
    for (let i = 0; i < 4; i++) parts.push(box(r * 2, r * 0.12, 0.12).rotateZ((i * Math.PI) / 4));
    return mergeGeometries(parts);
  }
  for (const [a, r, y, spd] of [[Math.PI / 4, 1.3, 6.4, 0.3], [(3 * Math.PI) / 2 + 0.4, 1.8, 7.0, -0.2], [(5 * Math.PI) / 4 - 0.2, 1.0, 6.0, 0.45]]) {
    const gear = new THREE.Mesh(gearGeometry(r), M.rust);
    gear.position.set(Math.sin(a) * 11.7, y, Math.cos(a) * 11.7);
    gear.lookAt(0, y, 0);
    scene.add(gear);
    gears.push({ mesh: gear, spd });
  }

  // ------------------------------------------------------------------ THE FOUNDRY (north)
  const F = ROOMS.foundry;
  put(new THREE.PlaneGeometry(F.x1 - F.x0, F.z1 - F.z0).rotateX(-Math.PI / 2), M.plate, 0, 0, (F.z0 + F.z1) / 2);
  wallBetween(F.x0, F.z1, -1.6, F.z1, WALL_H, 0.6, M.wall);
  wallBetween(1.6, F.z1, F.x1, F.z1, WALL_H, 0.6, M.wall);
  wallBetween(-1.6, F.z1, 1.6, F.z1, WALL_H - CORR_H, 0.6, M.wall, CORR_H);
  wallBetween(F.x1, F.z0, F.x1, -32.1, WALL_H, 0.6, M.wall);
  wallBetween(F.x1, -28.9, F.x1, F.z1, WALL_H, 0.6, M.wall);
  wallBetween(F.x1, -32.1, F.x1, -28.9, WALL_H - CORR_H, 0.6, M.wall, CORR_H);
  wallBetween(F.x0, F.z0, F.x0, F.z1, WALL_H, 0.6, M.wall);
  wallBetween(F.x0, F.z0, F.x1, F.z0, WALL_H, 0.6, M.wall);
  // Furnaces along the north wall, with glowing mouths and chimneys
  const furnaceMouths = [];
  for (const x of [-6, 0, 6]) {
    put(box(3.2, 4, 2), M.metal, x, 2, -39, 0, 0, 0, true);
    put(box(3.4, 0.4, 2.2), M.rust, x, 4.2, -39, 0, 0, 0, true);
    put(cylY(0.6, 6, 12), M.rust, x, 7.4, -39.2);
    put(box(1.9, 1.5, 0.15), M.metal, x, 1.6, -37.95);
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.2), M.furnace);
    mouth.position.set(x, 1.6, -37.86);
    scene.add(mouth);
    furnaceMouths.push(mouth);
    addBox(x - 1.6, x + 1.6, -40, -38, 4.4);
  }
  // Permanent lava channel across the room, with two bridges
  const fLava = new THREE.Mesh(new THREE.PlaneGeometry(F.x1 - F.x0, 1.2).rotateX(-Math.PI / 2), M.lava);
  fLava.position.set(0, 0.02, -35);
  scene.add(fLava);
  lavaPlanes.push({ mesh: fLava, flood: false });
  for (const x of [-5.2, 5.2]) {
    put(box(2.0, 0.12, 1.8), M.steel, x, 0.06, -35);
    for (const s of [-1, 1]) {
      put(box(0.06, 0.9, 1.8), M.steel, x + s * 0.97, 0.5, -35);
      put(cylZ(0.03, 1.8, 6), M.hazard, x + s * 0.97, 0.95, -35);
    }
  }
  put(box(F.x1 - F.x0, 0.05, 0.1), M.hazard, 0, 0.03, -34.35);
  put(box(F.x1 - F.x0, 0.05, 0.1), M.hazard, 0, 0.03, -35.65);
  // Flood pool in the middle of the room
  const fPool = new THREE.Mesh(new THREE.PlaneGeometry(8, 4).rotateX(-Math.PI / 2), M.lava);
  fPool.position.set(0, -0.3, -28);
  scene.add(fPool);
  lavaPlanes.push({ mesh: fPool, flood: true });
  const fPoolCover = new THREE.Mesh(new THREE.PlaneGeometry(8, 4).rotateX(-Math.PI / 2), M.corrFloor);
  fPoolCover.position.set(0, 0.01, -28);
  scene.add(fPoolCover);
  put(box(8.2, 0.03, 0.1), M.hazard, 0, 0.02, -26);
  put(box(8.2, 0.03, 0.1), M.hazard, 0, 0.02, -30);
  // Hanging crucible pouring a molten stream
  put(cylY(0.05, 3.2, 6), M.steel, 0.3, 8.2, -31);
  put(box(3, 0.3, 0.3), M.metal, 0.3, 9.8, -31);
  const crucible = new THREE.Group();
  crucible.position.set(0.3, 5.9, -31);
  crucible.rotation.z = 0.5;
  crucible.add(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.55, 1.1, 14, 1, true), M.rust));
  const melt = new THREE.Mesh(new THREE.CircleGeometry(0.72, 14).rotateX(-Math.PI / 2), M.molten);
  melt.position.y = 0.45;
  crucible.add(melt);
  scene.add(crucible);
  const stream = new THREE.Mesh(cylY(0.09, 5.6, 8), M.molten);
  stream.position.set(0.85, 2.8, -31);
  scene.add(stream);
  const splash = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16).rotateX(-Math.PI / 2), M.lava);
  splash.position.set(0.85, 0.025, -31);
  scene.add(splash);
  // Conveyor belt along the west wall carrying scrap
  put(box(1.4, 0.9, 10), M.metal, -8.7, 0.45, -28.5, 0, 0, 0, true);
  for (let i = 0; i < 10; i++) put(cylX(0.08, 1.45), M.steel, -8.7, 0.92, -33 + i);
  addBox(-9.4, -8.0, -33.5, -23.5, 1.0);
  const beltItems = [];
  for (let i = 0; i < 6; i++) {
    const it = new THREE.Mesh(box(0.5 + Math.random() * 0.3, 0.3 + Math.random() * 0.3, 0.5), i % 2 ? M.rust : M.steel);
    it.position.set(-8.7, 1.15, -33 + i * 1.7);
    it.rotation.y = Math.random();
    scene.add(it);
    beltItems.push(it);
  }
  // Pillars and anvils (cover)
  for (const [x, z] of [[-6.5, -26], [6.5, -26], [-6.5, -31.5], [6.5, -31.5]]) {
    put(cylY(0.55, WALL_H, 12), M.metal, x, WALL_H / 2, z, 0, 0, 0, true);
    put(cylY(0.7, 0.4, 12), M.rust, x, 0.2, z);
    addCircle(x, z, 0.6);
  }
  for (const x of [-1.2, 1.2]) {
    put(box(0.9, 0.8, 0.7), M.steel, x, 0.4, -36.9, 0, 0, 0, true);
    put(box(1.1, 0.25, 0.5), M.metal, x, 0.92, -36.9, 0, 0, 0, true);
    addBox(x - 0.55, x + 0.55, -37.25, -36.55, 1.05);
  }

  // ------------------------------------------------------------------ THE SCRAPYARD (east)
  const Y = ROOMS.yard;
  put(new THREE.PlaneGeometry(Y.x1 - Y.x0, Y.z1 - Y.z0).rotateX(-Math.PI / 2), M.dirt, (Y.x0 + Y.x1) / 2, 0, 0);
  wallBetween(Y.x0, Y.z0, Y.x0, -1.6, WALL_H, 0.6, M.fence);
  wallBetween(Y.x0, 1.6, Y.x0, Y.z1, WALL_H, 0.6, M.fence);
  wallBetween(Y.x0, -1.6, Y.x0, 1.6, WALL_H - CORR_H, 0.6, M.fence, CORR_H);
  wallBetween(Y.x0, Y.z0, 26.9, Y.z0, WALL_H, 0.6, M.fence);
  wallBetween(30.1, Y.z0, Y.x1, Y.z0, WALL_H, 0.6, M.fence);
  wallBetween(26.9, Y.z0, 30.1, Y.z0, WALL_H - CORR_H, 0.6, M.fence, CORR_H);
  wallBetween(Y.x1, Y.z0, Y.x1, Y.z1, WALL_H, 0.6, M.fence);
  wallBetween(Y.x0, Y.z1, Y.x1, Y.z1, WALL_H, 0.6, M.fence);
  // Scrap piles (cover)
  for (const [x, z] of [[26, 6], [34.5, 6.5], [34.5, -3.5], [31.5, 4.2], [26.2, -3.8]]) {
    for (let i = 0; i < 11; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * 0.9;
      const w = 0.4 + Math.random() * 0.8, h = 0.2 + Math.random() * 0.7;
      put(box(w, h, 0.3 + Math.random() * 0.6), [M.rust, M.metal, M.steel][i % 3],
        x + Math.cos(a) * d, h / 2 + (1 - d) * 0.8 * Math.random(), z + Math.sin(a) * d,
        Math.random() * 3, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, true);
    }
    put(new THREE.ConeGeometry(1.2, 1.1, 7), M.rust, x, 0.55, z, Math.random(), 0, 0, true);
    addCircle(x, z, 1.3, 1.6);
  }
  // Crushed blocks stacked up
  for (const [x, z, n] of [[36.5, -8, 3], [23.7, 7.6, 2]]) {
    for (let i = 0; i < n; i++) put(box(1.6, 0.6, 1.1), i % 2 ? M.rust : M.metal, x + (Math.random() - 0.5) * 0.2, 0.3 + i * 0.6, z, (Math.random() - 0.5) * 0.3, 0, 0, true);
    addBox(x - 0.85, x + 0.85, z - 0.6, z + 0.6, n * 0.6);
  }
  // Crane: tower plus a slowly turning arm with a magnet
  put(box(1, 11, 1), M.metal, 36.6, 5.5, 8.6, 0, 0, 0, true);
  for (let i = 0; i < 10; i++) put(box(1.05, 0.06, 0.06), M.steel, 36.6, 0.8 + i, 8.6, 0, 0, 0.7);
  addBox(36.0, 37.2, 8.0, 9.2);
  const crane = new THREE.Group();
  crane.position.set(36.6, 11, 8.6);
  scene.add(crane);
  const arm = new THREE.Mesh(box(11, 0.5, 0.6), M.rust); arm.position.x = -4.5; crane.add(arm);
  const cable = new THREE.Mesh(cylY(0.03, 6, 5), M.steel); cable.position.set(-8.5, -3, 0); crane.add(cable);
  const magnet = new THREE.Mesh(cylY(0.7, 0.35, 16), M.metal); magnet.position.set(-8.5, -6.1, 0); crane.add(magnet);
  const counter = new THREE.Mesh(box(1.4, 1.2, 1.2), M.metal); counter.position.x = 1.6; crane.add(counter);
  // Lamp posts
  const lamps = [];
  for (const [x, z] of [[23, -9], [37, -9], [37, 9], [23, 9]]) {
    put(cylY(0.08, 5, 6), M.metal, x, 2.5, z);
    put(box(0.5, 0.1, 0.3), M.metal, x, 5, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), M.lamp);
    bulb.position.set(x, 4.88, z);
    scene.add(bulb);
    lamps.push(bulb);
  }
  // Flood pit
  const yPit = new THREE.Mesh(new THREE.PlaneGeometry(4, 3.5).rotateX(-Math.PI / 2), M.lava);
  yPit.position.set(30.5, -0.3, -0.25);
  scene.add(yPit);
  lavaPlanes.push({ mesh: yPit, flood: true });
  const yPitCover = new THREE.Mesh(new THREE.PlaneGeometry(4, 3.5).rotateX(-Math.PI / 2), M.corrFloor);
  yPitCover.position.set(30.5, 0.01, -0.25);
  scene.add(yPitCover);
  put(box(4.2, 0.03, 0.1), M.hazard, 30.5, 0.02, 1.5);
  put(box(4.2, 0.03, 0.1), M.hazard, 30.5, 0.02, -2);

  // ------------------------------------------------------------------ CORRIDORS
  // Floor guide strips per door: dim amber normally, pulsing red when that door is sealed
  const stripMats = { north: new THREE.MeshBasicMaterial({ color: 0x8a4a10 }), east: new THREE.MeshBasicMaterial({ color: 0x8a4a10 }), back: new THREE.MeshBasicMaterial({ color: 0x8a4a10 }) };
  function corridor(x0, x1, z0, z1, alongZ, doorName) {
    put(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), M.corrFloorLit, (x0 + x1) / 2, 0.005, (z0 + z1) / 2);
    // ceiling light panels every 3 m, and guide strips along both walls
    const len = alongZ ? z1 - z0 : x1 - x0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    for (let d = 1.5; d < len; d += 3) {
      if (alongZ) put(box(0.9, 0.05, 0.35), M.ceilLight, cx, CORR_H - 0.03, z0 + d);
      else put(box(0.35, 0.05, 0.9), M.ceilLight, x0 + d, CORR_H - 0.03, cz);
    }
    for (const s of [-1, 1]) {
      if (alongZ) put(box(0.06, 0.04, len), stripMats[doorName], cx + s * 1.36, 0.03, cz);
      else put(box(len, 0.04, 0.06), stripMats[doorName], cx, 0.03, cz + s * 1.36);
    }
    put(box(x1 - x0 + 0.8, 0.3, z1 - z0 + 0.8), M.metal, (x0 + x1) / 2, CORR_H + 0.15, (z0 + z1) / 2, 0, 0, 0, true);
    // ceiling pipes
    if (alongZ) { for (const dx of [-0.9, 0.9]) put(cylZ(0.1, z1 - z0), M.rust, (x0 + x1) / 2 + dx, CORR_H - 0.2, (z0 + z1) / 2); }
    else { for (const dz of [-0.9, 0.9]) put(cylX(0.1, x1 - x0), M.rust, (x0 + x1) / 2, CORR_H - 0.2, (z0 + z1) / 2 + dz); }
  }
  corridor(-1.6, 1.6, -22, -11.8, true, 'north');
  wallBetween(-1.6, -22, -1.6, -11.85, CORR_H, 0.4, M.corrWall);
  wallBetween(1.6, -22, 1.6, -11.85, CORR_H, 0.4, M.corrWall);
  corridor(11.8, 22, -1.6, 1.6, false, 'east');
  wallBetween(11.85, -1.6, 22, -1.6, CORR_H, 0.4, M.corrWall);
  wallBetween(11.85, 1.6, 22, 1.6, CORR_H, 0.4, M.corrWall);
  corridor(10, 30.1, -32.1, -28.9, false, 'back');
  wallBetween(10, -32.1, 30.1, -32.1, CORR_H, 0.4, M.corrWall);
  wallBetween(10, -28.9, 26.9, -28.9, CORR_H, 0.4, M.corrWall);
  corridor(26.9, 30.1, -28.9, -10, true, 'back');
  wallBetween(26.9, -28.9, 26.9, -10, CORR_H, 0.4, M.corrWall);
  wallBetween(30.1, -32.1, 30.1, -10, CORR_H, 0.4, M.corrWall);

  // Blast doors (the Ledger can seal one per wave)
  const doors = [];
  function door(name, label, cx, cz, alongZ) {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    if (!alongZ) g.rotation.y = Math.PI / 2;
    scene.add(g);
    const halves = [];
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(box(1.62, CORR_H, 0.25), M.hazard);
      h.position.set(s * 0.81, CORR_H / 2, 0);
      g.add(h);
      halves.push({ mesh: h, s });
    }
    // frame and warning lights
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(box(0.3, CORR_H, 0.5), M.metal); post.position.set(s * 1.55, CORR_H / 2, 0); g.add(post);
      const light = new THREE.Mesh(box(0.12, 0.12, 0.55), M.warn); light.position.set(s * 1.4, CORR_H - 0.3, 0); g.add(light);
    }
    const region = alongZ
      ? { x0: cx - 1.6, x1: cx + 1.6, z0: cz - 0.35, z1: cz + 0.35 }
      : { x0: cx - 0.35, x1: cx + 0.35, z0: cz - 1.6, z1: cz + 1.6 };
    const d = { name, label, group: g, halves, sealed: false, open: 1, region };
    doors.push(d);
    return d;
  }
  door('north', 'north passage', 0, -17, true);
  door('east', 'east passage', 17, 0, false);
  door('back', 'back corridor', 20, -30.5, false);

  // ------------------------------------------------------------------ spawn gates
  const gates = [];
  function gate(x, z, nx, nz, zone) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x3a0805 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.8), mat);
    m.position.set(x, 1.4, z);
    m.lookAt(x + nx, 1.4, z + nz);
    scene.add(m);
    gates.push({ pos: new THREE.Vector3(x + nx * 1.0, 0, z + nz * 1.0), mat, glow: 0, zone });
  }
  for (const a of [Math.PI / 6, (5 * Math.PI) / 6 + 0.15, (7 * Math.PI) / 6 - 0.15, (3 * Math.PI) / 2, (11 * Math.PI) / 6]) {
    const x = Math.sin(a) * (HUB_R - 0.05), z = Math.cos(a) * (HUB_R - 0.05);
    gate(x, z, -Math.sin(a), -Math.cos(a), 'pit');
  }
  gate(F.x0 + 0.32, -37, 1, 0, 'foundry');
  gate(-3, F.z0 + 0.32, 0, 1, 'foundry');
  gate(3, F.z0 + 0.32, 0, 1, 'foundry');
  gate(Y.x1 - 0.32, -4, -1, 0, 'yard');
  gate(Y.x1 - 0.32, 4, -1, 0, 'yard');
  gate(30, Y.z1 - 0.32, 0, -1, 'yard');

  // ------------------------------------------------------------------ lights (kept few for the Quest 2)
  const foundryLight = new THREE.PointLight(0xff6a20, 26, 22, 1);
  foundryLight.position.set(0, 5, -33);
  scene.add(foundryLight);
  const yardLight = new THREE.PointLight(0xffc070, 16, 22, 1);
  yardLight.position.set(30, 6.5, 0);
  scene.add(yardLight);

  // ------------------------------------------------------------------ lore: props, signs and readable logs (story.js)
  const story = buildStory({ put, box, cylY, cylZ, addBox, addCircle, M, scene });

  // ------------------------------------------------------------------ merge the static geometry
  const solids = [];
  for (const [bucket, solid] of [[solidGeo, true], [decoGeo, false]]) {
    for (const [mat, list] of bucket) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      scene.add(mesh);
      if (solid) solids.push(mesh);
    }
  }
  for (const b of barriers) solids.push(b.slab);
  for (const d of doors) for (const h of d.halves) solids.push(h.mesh);

  // ------------------------------------------------------------------ queries
  function sealedAt(x, z, m) {
    for (const d of doors) {
      if (d.open > 0.5) continue;
      const R = d.region;
      if (x > R.x0 - m && x < R.x1 + m && z > R.z0 - m && z < R.z1 + m) return true;
    }
    return false;
  }
  // Inside the playable space (ignores cover), with a margin r for the body's radius
  function isWalkable(x, z, r = 0.3) {
    let ok = Math.hypot(x, z) < HUB_WALK - r;
    if (!ok) for (const k in ROOMS) if (inRect(ROOMS[k], x, z, r + 0.1)) { ok = true; break; }
    if (!ok) for (const k in CORRIDORS) if (inRect(CORRIDORS[k], x, z, r + 0.05)) { ok = true; break; }
    return ok && !sealedAt(x, z, r);
  }
  function obstacleLocal(o, x, z) {
    const dx = x - o.x, dz = z - o.z, c = Math.cos(o.rot), s = Math.sin(o.rot);
    return [dx * c - dz * s, dx * s + dz * c];
  }
  function hitsObstacle(x, z, r) {
    for (const o of obstacles) {
      if (!o.active()) continue;
      if (o.kind === 'circle') { if (Math.hypot(x - o.x, z - o.z) < o.r + r) return true; continue; }
      const [lx, lz] = obstacleLocal(o, x, z);
      const cx = Math.max(-o.hw, Math.min(o.hw, lx)), cz = Math.max(-o.hd, Math.min(o.hd, lz));
      if (Math.hypot(lx - cx, lz - cz) < r) return true;
    }
    return false;
  }
  // Push a position out of any cover it overlaps
  function pushOut(p, r) {
    for (const o of obstacles) {
      if (!o.active()) continue;
      if (o.kind === 'circle') {
        const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = o.r + r;
        if (d < min) {
          const k = d > 1e-4 ? (min - d) / d : 0;
          if (d > 1e-4) { p.x += dx * k; p.z += dz * k; } else p.x += min;
        }
        continue;
      }
      const [lx, lz] = obstacleLocal(o, p.x, p.z);
      const cx = Math.max(-o.hw, Math.min(o.hw, lx)), cz = Math.max(-o.hd, Math.min(o.hd, lz));
      let ox = lx - cx, oz = lz - cz;
      const d = Math.hypot(ox, oz);
      let mx = 0, mz = 0;
      if (d > 1e-4 && d < r) { mx = (ox / d) * (r - d); mz = (oz / d) * (r - d); }
      else if (d <= 1e-4) {
        const px = o.hw + r - Math.abs(lx), pz = o.hd + r - Math.abs(lz);
        if (px < pz) mx = Math.sign(lx || 1) * px; else mz = Math.sign(lz || 1) * pz;
      }
      if (mx || mz) {
        const c = Math.cos(o.rot), s = Math.sin(o.rot);
        p.x += mx * c + mz * s;
        p.z += -mx * s + mz * c;
      }
    }
  }
  function canStand(x, z, r = 0.25) { return isWalkable(x, z, r) && !hitsObstacle(x, z, r); }
  // Move-and-slide for enemies: keep out of cover and inside the walls
  function resolve(p, r, prevX, prevZ) {
    pushOut(p, r);
    if (isWalkable(p.x, p.z, r)) return;
    if (isWalkable(prevX, p.z, r)) { p.x = prevX; return; }
    if (isWalkable(p.x, prevZ, r)) { p.z = prevZ; return; }
    p.x = prevX; p.z = prevZ;
  }
  // Clear walking line between two points (walls and sealed doors block; cover doesn't)
  function lineClear(ax, az, bx, bz, r = 0.25) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.5);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!isWalkable(ax + (bx - ax) * t, az + (bz - az) * t, r)) return false;
    }
    return true;
  }
  // Does a point (a projectile or a thrown object) hit a wall or a piece of cover?
  // Open air inside the real wall surfaces (a little wider than where you can stand)
  function inSpace(x, z) {
    let ok = Math.hypot(x, z) < HUB_R;
    if (!ok) for (const k in ROOMS) if (inRect(ROOMS[k], x, z, 0.3)) { ok = true; break; }
    if (!ok) for (const k in CORRIDORS) if (inRect(CORRIDORS[k], x, z, 0.2)) { ok = true; break; }
    return ok && !sealedAt(x, z, 0);
  }
  function blocksPoint(p) {
    if (!inSpace(p.x, p.z)) return true;
    for (const o of obstacles) {
      if (!o.active() || p.y > o.top) continue;
      if (o.kind === 'circle') { if (Math.hypot(p.x - o.x, p.z - o.z) < o.r) return true; continue; }
      const [lx, lz] = obstacleLocal(o, p.x, p.z);
      if (Math.abs(lx) < o.hw && Math.abs(lz) < o.hd) return true;
    }
    return false;
  }
  // Climbable wall surfaces for crawlers: [x0, z0, x1, z1, inward normal x, z]
  const FACES = [
    // foundry (north wall only between the furnaces)
    [-9.7, -22.3, -1.6, -22.3, 0, -1], [1.6, -22.3, 9.7, -22.3, 0, -1],
    [9.7, -39.7, 9.7, -32.1, -1, 0], [9.7, -28.9, 9.7, -22.3, -1, 0], [-9.7, -39.7, -9.7, -22.3, 1, 0],
    [-9.7, -39.7, -7.6, -39.7, 0, 1], [-4.4, -39.7, -1.6, -39.7, 0, 1], [1.6, -39.7, 4.4, -39.7, 0, 1], [7.6, -39.7, 9.7, -39.7, 0, 1],
    // scrapyard
    [22.3, -9.7, 22.3, -1.6, 1, 0], [22.3, 1.6, 22.3, 9.7, 1, 0], [22.3, -9.7, 26.9, -9.7, 0, 1], [30.1, -9.7, 37.7, -9.7, 0, 1],
    [37.7, -9.7, 37.7, 9.7, -1, 0], [22.3, 9.7, 37.7, 9.7, 0, -1],
    // corridors
    [-1.4, -22, -1.4, -11.85, 1, 0], [1.4, -22, 1.4, -11.85, -1, 0],
    [11.85, -1.4, 22, -1.4, 0, 1], [11.85, 1.4, 22, 1.4, 0, -1],
    [10, -31.9, 30.1, -31.9, 0, 1], [10, -29.1, 26.9, -29.1, 0, -1],
    [27.1, -28.9, 27.1, -10, 1, 0], [29.9, -32.1, 29.9, -10, -1, 0],
  ];
  // Nearest climbable wall: distance in front of it, inward normal, and the closest point on it
  function wallFace(x, z) {
    let best = null;
    const r = Math.hypot(x, z);
    if (r > 6 && r < HUB_R + 0.3) {
      const inGap = (Math.abs(x) < 1.7 && z < 0) || (Math.abs(z) < 1.7 && x > 0); // corridor mouths
      if (!inGap) { const nx = -x / r, nz = -z / r; best = { d: Math.max(0, HUB_R - r), nx, nz, px: -nx * HUB_R, pz: -nz * HUB_R }; }
    }
    for (const [x0, z0, x1, z1, nx, nz] of FACES) {
      const vx = x1 - x0, vz = z1 - z0, t = ((x - x0) * vx + (z - z0) * vz) / (vx * vx + vz * vz);
      if (t < 0 || t > 1) continue;
      const fx = x0 + vx * t, fz = z0 + vz * t, d = (x - fx) * nx + (z - fz) * nz;
      if (d < -0.3 || d > 3.5) continue;
      if (!best || d < best.d) best = { d: Math.max(0, d), nx, nz, px: fx, pz: fz };
    }
    return best;
  }

  // Corridor ceilings crawlers can run along (interior of each corridor)
  const CEILINGS = [
    { x0: -1.4, x1: 1.4, z0: -22, z1: -11.85 }, { x0: 11.85, x1: 22, z0: -1.4, z1: 1.4 },
    { x0: 10, x1: 30.1, z0: -31.9, z1: -29.1 }, { x0: 27.1, x1: 29.9, z0: -31.9, z1: -10 },
  ];
  function ceilingAt(x, z) {
    for (const R of CEILINGS) if (x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1) return CORR_H;
    return null;
  }

  // How far a bullet travels before a wall, cover or the floor stops it (cheap ray march)
  const _rp = new THREE.Vector3();
  function rayDistance(origin, dir, max) {
    for (let d = 0.15; d < max; d += 0.15) {
      _rp.copy(origin).addScaledVector(dir, d);
      if (_rp.y < 0 || blocksPoint(_rp)) return d;
    }
    return max;
  }

  // Pathfinding: the next point to head for on the way from A to B
  const wpNames = Object.keys(WAYPOINTS);
  function nextWaypoint(ax, az, bx, bz) {
    if (lineClear(ax, az, bx, bz)) return { x: bx, z: bz, direct: true };
    const open = (e) => !e[2] || doors.find(d => d.name === e[2]).open > 0.5;
    const dist = { S: 0 }, prev = {}, done = new Set();
    const pos = (n) => n === 'S' ? [ax, az] : WAYPOINTS[n];
    const neighbours = (n) => {
      if (n === 'S') return wpNames.filter(w => lineClear(ax, az, ...WAYPOINTS[w])).map(w => [w, Math.hypot(ax - WAYPOINTS[w][0], az - WAYPOINTS[w][1])]);
      const out = [];
      for (const e of EDGES) {
        if (!open(e)) continue;
        if (e[0] === n) out.push([e[1]]); else if (e[1] === n) out.push([e[0]]);
      }
      if (lineClear(...WAYPOINTS[n], bx, bz)) out.push(['G']);
      return out.map(([m, c]) => [m, c ?? Math.hypot(pos(n)[0] - (m === 'G' ? bx : WAYPOINTS[m][0]), pos(n)[1] - (m === 'G' ? bz : WAYPOINTS[m][1]))]);
    };
    // Dijkstra over at most a dozen nodes
    while (true) {
      let cur = null, best = Infinity;
      for (const k in dist) if (!done.has(k) && dist[k] < best) { best = dist[k]; cur = k; }
      if (cur === null || cur === 'G') break;
      done.add(cur);
      for (const [m, c] of neighbours(cur)) {
        if (dist[m] === undefined || dist[cur] + c < dist[m]) { dist[m] = dist[cur] + c; prev[m] = cur; }
      }
    }
    if (dist.G === undefined) return { x: bx, z: bz, direct: true }; // no route: just push toward them
    let step = 'G';
    while (prev[step] && prev[step] !== 'S') step = prev[step];
    if (step === 'G') return { x: bx, z: bz, direct: true };
    return { x: WAYPOINTS[step][0], z: WAYPOINTS[step][1], direct: false };
  }

  // Lava: damage per second at a spot
  let flood = 0, flooded = false;
  function hazardAt(x, z) {
    // permanent foundry channel, except on the bridges
    if (x > F.x0 && x < F.x1 && z > -35.6 && z < -34.4 && !(Math.abs(Math.abs(x) - 5.2) < 1.0)) return LAVA_DPS;
    if (Math.hypot(x - 0.85, z + 31) < 0.6) return LAVA_DPS; // where the crucible pours
    if (flood > 0.6) {
      const r = Math.hypot(x, z);
      if (r > HUB_LAVA.r0 && r < HUB_LAVA.r1) {
        let th = Math.atan2(-z, x); if (th < 0) th += Math.PI * 2;
        if (HUB_LAVA.arcs.some(([s, l]) => th > s && th < s + l)) return LAVA_DPS;
      }
      if (Math.abs(x) < 4 && z > -30 && z < -26) return LAVA_DPS;
      if (x > 28.5 && x < 32.5 && z > -2 && z < 1.5) return LAVA_DPS;
    }
    return 0;
  }

  // ------------------------------------------------------------------ the Ledger rebuilds the pit
  function reshape(mood, playerPos) {
    const notes = [];
    for (const d of doors) d.sealed = false;
    if (Math.random() < 0.3 + mood.curiosity * 0.5) {
      const d = doors[Math.floor(Math.random() * doors.length)];
      d.sealed = true;
      notes.push(['reshape_door', { where: d.label }]);
    }
    const n = Math.max(0, Math.min(8, Math.round(2 + mood.amusement * 6 - mood.anger * 2 + (Math.random() * 2 - 1))));
    const order = barriers.map((b, i) => i).sort(() => Math.random() - 0.5);
    barriers.forEach(b => { b.target = 0; });
    for (let i = 0; i < n; i++) barriers[order[i]].target = 1;
    if (n >= 5) notes.push(['reshape_cover_many', {}]);
    else if (n <= 1) notes.push(['reshape_cover_few', {}]);
    flooded = mood.anger > 0.4 || Math.random() < 0.15;
    if (flooded) notes.push(['reshape_flood', {}]);
    return notes;
  }
  function calm() {
    for (const d of doors) d.sealed = false;
    flooded = false;
  }

  // ------------------------------------------------------------------ animation
  function update(dt, t, mood, playerPos) {
    for (const d of doors) {
      d.open = THREE.MathUtils.clamp(d.open + (d.sealed ? -1.5 : 1.5) * dt, 0, 1);
      for (const h of d.halves) h.mesh.position.x = h.s * (0.81 + d.open * 1.62);
    }
    M.warn.color.setRGB(doors.some(d => d.sealed) ? 0.5 + 0.5 * Math.sin(t * 8) : 0.2, 0.02, 0.01);
    for (const d of doors) {
      const pulse = 0.6 + 0.4 * Math.sin(t * 6);
      if (d.sealed) stripMats[d.name].color.setRGB(pulse, 0.05, 0.02);
      else stripMats[d.name].color.setRGB(0.55, 0.28, 0.06);
    }
    for (const b of barriers) {
      // never raise a barrier through the player
      const blocked = b.target > b.level && playerPos && Math.hypot(playerPos.x - b.x, playerPos.z - b.z) < 1.2;
      if (!blocked) b.level = THREE.MathUtils.clamp(b.level + (b.target > b.level ? 1 : -1) * dt * 0.8, 0, 1);
      b.group.position.y = -1.4 + b.level * 1.4;
    }
    flood = THREE.MathUtils.clamp(flood + (flooded ? 0.4 : -0.6) * dt, 0, 1);
    for (const l of lavaPlanes) {
      if (!l.flood) continue;
      (l.group ?? l.mesh).position.y = -0.3 + flood * 0.33;
    }
    hubFloodCover.visible = fPoolCover.visible = yPitCover.visible = flood < 0.5;
    lavaTex.offset.set(t * 0.02, t * 0.035);
    M.lava.color.setRGB(0.85 + 0.15 * Math.sin(t * 2), 0.85, 0.85);
    M.molten.color.setRGB(1, 0.6 + 0.1 * Math.sin(t * 13), 0.25);
    stream.scale.x = stream.scale.z = 0.85 + 0.15 * Math.sin(t * 17);
    for (const m of furnaceMouths) m.material.color.setRGB(0.9 + 0.1 * Math.sin(t * 3 + m.position.x), 0.25 + 0.05 * Math.sin(t * 5), 0.05);
    for (const p of pistons) p.rod.position.y = 7.3 + Math.sin(t * 1.4 + p.phase) * 0.6;
    for (const g of gears) g.mesh.rotateZ(g.spd * dt);
    crane.rotation.y = Math.sin(t * 0.08) * 0.9;
    for (const it of beltItems) { it.position.z += dt * 0.6; if (it.position.z > -24) it.position.z -= 10; }
    const flicker = Math.random() < 0.04 ? 0.25 : 1;
    M.lamp.color.setRGB(flicker, 0.82 * flicker, 0.5 * flicker);
    foundryLight.intensity = 22 + Math.sin(t * 3) * 4 + flood * 10;
    story.update(t);
  }

  return {
    gates, solids, doors, barriers, logs: story.logs,
    isWalkable, canStand, resolve, pushOut, lineClear, blocksPoint, hitsObstacle, wallFace, inSpace, ceilingAt,
    nextWaypoint, hazardAt, reshape, calm, update, rayDistance,
    addCircle: (x, z, r) => addCircle(x, z, r, 1.5),
    // co-op: the host shares door, barrier and lava state with guests
    getNet: () => ({ d: doors.map(d => (d.sealed ? 1 : 0)), b: barriers.map(b => b.target), f: flooded ? 1 : 0 }),
    setNet(n) {
      if (!n) return;
      doors.forEach((d, i) => { d.sealed = !!n.d[i]; });
      barriers.forEach((b, i) => { b.target = n.b[i]; });
      flooded = !!n.f;
    },
    get flooded() { return flooded; },
    openDoor(name) { for (const d of doors) if (d.name === name) d.sealed = false; },
    flood() { flooded = true; },          // a failed work order: the Works floods until the wave ends
  };
}
