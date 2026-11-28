import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { Ledger, EMOTIONS, INTERESTS } from './ledger.js';
import * as art from './art.js';

// =====================================================================
// Settings
// =====================================================================
const ARENA_R = 12;          // wall radius
const PLAY_R = 10;           // how far you can teleport
const GRAVITY = 9.8;
const SNAP_ANGLE = Math.PI / 6;
const ARC_POINTS = 40;
const MAX_ALIVE = 10;
const GRAB_REACH = 0.2;      // metres between your hand and the scrap
const HOVER_Y = 1.0;         // height loose scrap floats at
const THROW_BOOST = 1.2;     // throws feel weak in VR without a small boost

const WEAPONS = {
  pistol:  { name: 'PISTOL',  price: 0,   cooldown: 0.28, damage: 1,    pellets: 1, spread: 0.004, auto: false, pitch: 900 },
  shotgun: { name: 'SHOTGUN', price: 70,  cooldown: 0.85, damage: 1,    pellets: 7, spread: 0.07,  auto: false, pitch: 260 },
  rifle:   { name: 'RIFLE',   price: 160, cooldown: 0.1,  damage: 0.75, pellets: 1, spread: 0.015, auto: true,  pitch: 1500 },
};
const REPAIR = { price: 40, amount: 50 };

const ENEMY_TYPES = {
  crawler: { hp: 2,  speed: 2.3,  dps: 8,  value: 8,  reach: 0.9 },
  husk:    { hp: 5,  speed: 1.25, dps: 14, value: 14, reach: 1.0 },
  drone:   { hp: 3,  speed: 1.8,  dps: 10, value: 12, reach: 1.0, fly: 1.7 },
  brute:   { hp: 16, speed: 0.9,  dps: 28, value: 45, reach: 1.4 },
};

// =====================================================================
// Game state
// =====================================================================
const G = {
  state: 'intermission', // 'intermission' | 'wave' | 'gameover'
  wave: 0, credits: 0, health: 100, maxHealth: 100,
  owned: { pistol: true, shotgun: false, rifle: false }, weapon: 'pistol',
  enemies: [], scraps: [], spawnQueue: [], spawnTimer: 0, speedMul: 1, waveTime: 0,
  entry: '', killTimes: [], damageFlash: 0, idleTime: 0,
};

// =====================================================================
// Renderer, scene, player
// =====================================================================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0303);
scene.fog = new THREE.FogExp2(0x1a0505, 0.04);

const player = new THREE.Group();
scene.add(player);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 80);
camera.position.set(0, 1.6, 0);
player.add(camera);

scene.add(new THREE.HemisphereLight(0x7a2a1e, 0x0a0202, 0.55));
const coreLight = new THREE.PointLight(0xff2a10, 40, 30, 1);
coreLight.position.set(0, 7, -8);
scene.add(coreLight);
const deskLight = new THREE.PointLight(0xffa070, 4, 6, 1);
deskLight.position.set(0, 2.6, -0.6);
scene.add(deskLight);

// =====================================================================
// Sound: tiny synth, no audio files
// =====================================================================
let ac = null, noiseBuf = null;
function audio() {
  if (!ac) {
    ac = new AudioContext();
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.6, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startDrone();
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function noise(freq, dur, vol) {
  try {
    const a = audio(), src = a.createBufferSource(), f = a.createBiquadFilter(), gn = a.createGain();
    src.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
    gn.gain.setValueAtTime(vol, a.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
    src.connect(f).connect(gn).connect(a.destination);
    src.start(); src.stop(a.currentTime + dur);
  } catch { /* optional */ }
}
function tone(freq, dur, vol, type = 'square', slideTo = null) {
  try {
    const a = audio(), o = a.createOscillator(), gn = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
    gn.gain.setValueAtTime(vol, a.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
    o.connect(gn).connect(a.destination);
    o.start(); o.stop(a.currentTime + dur);
  } catch { /* optional */ }
}
function startDrone() {
  try {
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), gn = ac.createGain(), f = ac.createBiquadFilter();
    o1.type = 'sawtooth'; o1.frequency.value = 41;
    o2.type = 'sawtooth'; o2.frequency.value = 41.7;
    f.type = 'lowpass'; f.frequency.value = 180;
    gn.gain.value = 0.05;
    o1.connect(f); o2.connect(f); f.connect(gn).connect(ac.destination);
    o1.start(); o2.start();
  } catch { /* optional */ }
}

// =====================================================================
// Arena
// =====================================================================
const floorTex = art.gratingTexture();
floorTex.repeat.set(10, 10);
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(ARENA_R, 48),
  new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8, metalness: 0.5 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const ring = new THREE.Mesh(
  new THREE.RingGeometry(2.8, 2.88, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xff5a1a })
);
ring.position.y = 0.01;
scene.add(ring);

const wallTex = art.wallTexture();
wallTex.repeat.set(8, 3);
const wall = new THREE.Mesh(
  new THREE.CylinderGeometry(ARENA_R, ARENA_R, 16, 48, 1, true),
  new THREE.MeshStandardMaterial({ map: wallTex, side: THREE.BackSide, roughness: 0.9, metalness: 0.3 })
);
wall.position.y = 8;
scene.add(wall);

const darkMetal = new THREE.MeshStandardMaterial({ color: 0x241c1a, roughness: 0.6, metalness: 0.7 });
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2;
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 16, 0.9), darkMetal);
  pillar.position.set(Math.sin(a) * (ARENA_R - 0.6), 8, Math.cos(a) * (ARENA_R - 0.6));
  pillar.rotation.y = a;
  scene.add(pillar);
}
for (const y of [3.2, 9]) {
  const pipe = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R - 0.3, 0.18, 6, 64), darkMetal);
  pipe.rotation.x = Math.PI / 2; pipe.position.y = y;
  scene.add(pipe);
}

// Spawn gates in the wall
const gates = [];
for (let i = 0; i < 6; i++) {
  const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
  const mat = new THREE.MeshBasicMaterial({ color: 0x3a0805 });
  const gate = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.8), mat);
  gate.position.set(Math.sin(a) * (ARENA_R - 0.05), 1.4, Math.cos(a) * (ARENA_R - 0.05));
  gate.lookAt(0, 1.4, 0);
  scene.add(gate);
  gates.push({ angle: a, mat, glow: 0 });
}

// Rising embers
const EMBERS = 260;
const emberGeo = new THREE.BufferGeometry();
const emberPos = new Float32Array(EMBERS * 3);
for (let i = 0; i < EMBERS; i++) {
  const r = Math.sqrt(Math.random()) * (ARENA_R - 1), a = Math.random() * Math.PI * 2;
  emberPos.set([Math.sin(a) * r, Math.random() * 14, Math.cos(a) * r], i * 3);
}
emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
  color: 0xff5a20, size: 0.035, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
}));
scene.add(embers);

// =====================================================================
// The Ledger's body: a giant eye and a wall screen
// =====================================================================
const eye = new THREE.Group();
eye.position.set(0, 8.2, -10.4);
scene.add(eye);
const eyeShell = new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 20), darkMetal);
eye.add(eyeShell);
const irisMat = new THREE.MeshBasicMaterial({ color: 0xff2010, fog: false });
const iris = new THREE.Mesh(new THREE.CircleGeometry(0.75, 40), irisMat);
iris.position.z = 1.38;
eye.add(iris);
const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.28, 32), new THREE.MeshBasicMaterial({ color: 0x050000, fog: false }));
pupil.position.z = 1.4;
eye.add(pupil);
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2;
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.4, 6), darkMetal);
  spike.position.set(Math.cos(a) * 2.0, Math.sin(a) * 2.0, -0.3);
  spike.rotation.z = a - Math.PI / 2;
  eye.add(spike);
}
const eyeTarget = new THREE.Object3D();
eyeTarget.position.copy(eye.position);
scene.add(eyeTarget);

const MOOD_COLORS = { anger: '#ff1a0a', amusement: '#ff7a1a', curiosity: '#ffd23a', boredom: '#8a7a9a' };

const ledgerScreen = art.makeScreen(7.5, 2.5, 1024, 342);
ledgerScreen.mesh.position.set(0, 4.4, -10.9);
scene.add(ledgerScreen.mesh);

const speech = { queue: [], text: '', shown: 0, hold: 0, lastDrawn: -1 };
function speak(text) {
  speech.queue.push(text);
  if (speech.queue.length > 3) speech.queue.shift();
}

const ledger = new Ledger(speak);

function drawLedgerScreen() {
  const g = ledgerScreen.ctx, W = 1024, H = 342;
  g.fillStyle = '#0c0403'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#5a1a10'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
  // left: what it is saying
  const dom = ledger.dominant();
  g.fillStyle = MOOD_COLORS[dom]; g.font = 'bold 22px monospace'; g.textBaseline = 'top';
  g.fillText(`THE LEDGER  //  ${dom.toUpperCase()}`, 24, 20);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 38px monospace';
  const lines = art.wrapText(g, speech.text.slice(0, Math.floor(speech.shown)), 640);
  lines.slice(-6).forEach((l, i) => g.fillText(l, 24, 64 + i * 44));
  // right: its mood and interests
  g.fillStyle = '#7a3a2a'; g.font = 'bold 18px monospace';
  g.fillText('MOOD', 712, 20);
  EMOTIONS.forEach((k, i) => {
    const y = 48 + i * 30;
    g.fillStyle = '#9a6a5a'; g.font = '18px monospace'; g.fillText(k.toUpperCase(), 712, y);
    g.fillStyle = '#2a0f0b'; g.fillRect(860, y + 2, 140, 16);
    g.fillStyle = MOOD_COLORS[k]; g.fillRect(860, y + 2, 140 * ledger.mood[k], 16);
  });
  g.fillStyle = '#7a3a2a'; g.font = 'bold 18px monospace';
  g.fillText('INTERESTS', 712, 176);
  INTERESTS.forEach((k, i) => {
    const y = 202 + i * 26;
    g.fillStyle = '#9a6a5a'; g.font = '16px monospace'; g.fillText(k.toUpperCase(), 712, y);
    g.fillStyle = '#2a0f0b'; g.fillRect(860, y + 2, 140, 13);
    g.fillStyle = '#c84a2a'; g.fillRect(860, y + 2, 140 * ledger.interests[k], 13);
  });
  ledgerScreen.refresh();
}

let screenTimer = 0;
function updateSpeech(dt) {
  if (speech.shown < speech.text.length) {
    const before = Math.floor(speech.shown);
    speech.shown = Math.min(speech.text.length, speech.shown + dt * 38);
    if (Math.floor(speech.shown) !== before && before % 3 === 0) tone(90 + Math.random() * 60, 0.05, 0.05, 'sawtooth');
  } else if (speech.hold > 0) {
    speech.hold -= dt;
  } else if (speech.queue.length) {
    speech.text = speech.queue.shift();
    speech.shown = 0;
    speech.hold = 3.5;
  }
  screenTimer -= dt;
  if (screenTimer <= 0) { drawLedgerScreen(); screenTimer = 1 / 12; }
}

const tmpColor = new THREE.Color();
const camWorld = new THREE.Vector3();
function updateEye(dt, t) {
  camera.getWorldPosition(camWorld);
  eyeTarget.lookAt(camWorld);
  eye.quaternion.slerp(eyeTarget.quaternion, Math.min(1, dt * 2));
  tmpColor.set(MOOD_COLORS[ledger.dominant()]);
  irisMat.color.lerp(tmpColor, Math.min(1, dt * 2));
  const talking = speech.shown < speech.text.length;
  const s = 1 + (talking ? Math.sin(t * 30) * 0.06 : Math.sin(t * 1.5) * 0.03);
  iris.scale.setScalar(s);
  pupil.scale.setScalar(0.8 + ledger.mood.anger * 0.6);
  coreLight.color.copy(irisMat.color);
  coreLight.intensity = 12 + ledger.mood.anger * 30 + (Math.random() < 0.03 ? -8 : 0);
}

// =====================================================================
// In-world UI: keypad terminal, hopper and shop
// =====================================================================
const buttons = [];

function makeConsole(x, z) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.lookAt(0, 0, 0);
  scene.add(group);
  // The stand stays below and behind the tilted panel so it never covers buttons
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.3), darkMetal);
  pedestal.position.set(0, 0.4, -0.05);
  group.add(pedestal);
  const deck = new THREE.Group();
  deck.position.set(0, 1.1, 0.06);
  deck.rotation.x = -0.55;
  group.add(deck);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.64, 0.03), darkMetal);
  deck.add(back);
  return { group, deck };
}

function place(deck, btn, x, y) {
  btn.mesh.position.set(x, y, 0.017);
  deck.add(btn.mesh);
  return btn;
}

// ---- Keypad terminal ----
const terminal = makeConsole(-1.0, -1.25);
const termScreen = art.makeScreen(0.62, 0.2, 512, 165);
termScreen.mesh.position.set(0, 0.2, 0.017);
terminal.deck.add(termScreen.mesh);
let termMessage = 'ENTER SCRAP CODE';
let termColor = '#ffb38a';
function setTermMessage(msg, color = '#ffb38a') { termMessage = msg; termColor = color; drawTerminal(); }
function drawTerminal() {
  const g = termScreen.ctx;
  g.fillStyle = '#080302'; g.fillRect(0, 0, 512, 165);
  g.fillStyle = '#7a3a2a'; g.font = 'bold 18px monospace'; g.textBaseline = 'top';
  g.fillText(`WAVE ${G.wave}   HP ${Math.ceil(G.health)}   CR ${G.credits}`, 14, 10);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 60px monospace';
  const shown = (G.entry + '_____').slice(0, 5).split('').join(' ');
  g.fillText(shown, 14, 42);
  g.fillStyle = termColor; g.font = 'bold 22px monospace';
  g.fillText(termMessage, 14, 124);
  termScreen.refresh();
}

const keyLayout = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'ENT'];
keyLayout.forEach((k, i) => {
  const col = i % 3, row = Math.floor(i / 3);
  const btn = art.makeButton(0.082, 0.082, k, () => pressKey(k), buttons);
  if (k === 'ENT') btn.accent = '#1f3a14';
  if (k === 'CLR') btn.accent = '#3a1a0a';
  btn.draw();
  place(terminal.deck, btn, -0.27 + col * 0.092, 0.035 - row * 0.092);
});
const startBtn = place(terminal.deck, art.makeButton(0.26, 0.2, 'START WAVE', () => startWave(), buttons), 0.18, -0.1);
startBtn.accent = '#5a1408'; startBtn.draw();

function pressKey(k) {
  if (k === 'CLR') { G.entry = ''; setTermMessage('ENTER SCRAP CODE'); return; }
  if (k === 'ENT') { submitCode(); return; }
  if (G.entry.length < 5) G.entry += k;
  drawTerminal();
}

function submitCode() {
  const code = G.entry;
  G.entry = '';
  const s = G.scraps.find(sc => sc.code === code);
  if (!s) {
    setTermMessage('UNKNOWN CODE', '#ff5a3a');
    tone(140, 0.3, 0.15, 'sawtooth');
    ledger.observe('badCode');
    return;
  }
  if (s.logged) { setTermMessage('ALREADY LOGGED', '#ffcf6a'); return; }
  s.logged = true;
  art.drawBarcode(s.canvas, s.code, { gold: s.gold, logged: true });
  s.tex.needsUpdate = true;
  setTermMessage(`LOGGED ${code}: FEED HOPPER`, '#6aff8a');
  tone(660, 0.08, 0.12); setTimeout(() => tone(990, 0.12, 0.12), 90);
  ledger.observe('registered', { code });
}

// ---- Hopper ----
const HOPPER = new THREE.Vector3(-1.9, 0, -0.45);
const hopper = new THREE.Group();
hopper.position.copy(HOPPER);
scene.add(hopper);
for (const [x, z, w, d] of [[0, -0.27, 0.6, 0.06], [0, 0.27, 0.6, 0.06], [-0.27, 0, 0.06, 0.6], [0.27, 0, 0.06, 0.6]]) {
  const side = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, d), darkMetal);
  side.position.set(x, 0.5, z);
  hopper.add(side);
}
const hopperGlowMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
const hopperGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.48).rotateX(-Math.PI / 2), hopperGlowMat);
hopperGlow.position.y = 0.85;
hopper.add(hopperGlow);
// Sliding hatch: stays shut unless you bring scrap whose barcode is logged
const HATCH_Y = 1.0;
const hatch = { open: 0, doors: [] };
const hatchMat = new THREE.MeshStandardMaterial({ color: 0x5a4a40, roughness: 0.5, metalness: 0.8 });
for (const side of [-1, 1]) {
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.025, 0.5), hatchMat);
  door.position.set(side * 0.125, HATCH_Y, 0);
  door.userData.side = side;
  hopper.add(door);
  hatch.doors.push(door);
}
const lampMat = new THREE.MeshBasicMaterial({ color: 0xff1a0a });
const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), lampMat);
lamp.position.set(0, 1.25, 0.3);
hopper.add(lamp);
const hopperSign = art.makeScreen(0.5, 0.14, 256, 72);
{
  const g = hopperSign.ctx;
  g.fillStyle = '#140605'; g.fillRect(0, 0, 256, 72);
  g.fillStyle = '#ff8a4a'; g.font = 'bold 40px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('FEED ME', 128, 38);
  hopperSign.refresh();
}
hopperSign.mesh.position.set(0, 1.12, 0);
hopper.add(hopperSign.mesh);
hopper.lookAt(0, 0, 0);
hopperSign.mesh.position.z = 0.3;

function inHopper(p) {
  return Math.abs(p.x - HOPPER.x) < 0.36 && Math.abs(p.z - HOPPER.z) < 0.36 && p.y > 0.6 && p.y < 1.6;
}

// ---- Shop ----
const shop = makeConsole(1.0, -1.25);
const shopScreen = art.makeScreen(0.62, 0.2, 512, 165);
shopScreen.mesh.position.set(0, 0.2, 0.017);
shop.deck.add(shopScreen.mesh);
function price(base) { return Math.round(base * ledger.priceFactor()); }
const buyButtons = {
  shotgun: place(shop.deck, art.makeButton(0.3, 0.085, '', () => buy('shotgun'), buttons), -0.17, 0.03),
  rifle:   place(shop.deck, art.makeButton(0.3, 0.085, '', () => buy('rifle'), buttons), -0.17, -0.07),
  repair:  place(shop.deck, art.makeButton(0.3, 0.085, '', () => buy('repair'), buttons), -0.17, -0.17),
};
const equipButtons = {};
['pistol', 'shotgun', 'rifle'].forEach((w, i) => {
  equipButtons[w] = place(shop.deck, art.makeButton(0.3, 0.085, '', () => equip(w), buttons), 0.18, 0.03 - i * 0.1);
});

let shopTimer = 0;
function drawShop() {
  const g = shopScreen.ctx;
  g.fillStyle = '#080302'; g.fillRect(0, 0, 512, 165);
  g.textBaseline = 'top';
  g.fillStyle = '#ffd8c0'; g.font = 'bold 54px monospace';
  g.fillText(`${G.credits} CR`, 14, 14);
  g.fillStyle = '#9a6a5a'; g.font = '20px monospace';
  g.fillText(`SCRAP PAYS x${ledger.payout().toFixed(2)}`, 14, 84);
  g.fillText(`PRICES   x${ledger.priceFactor().toFixed(2)}`, 14, 112);
  g.fillStyle = '#7a3a2a'; g.font = 'bold 18px monospace';
  g.fillText('BUY', 20, 142); g.fillText('EQUIP', 300, 142);
  shopScreen.refresh();
  for (const w of ['shotgun', 'rifle']) {
    const owned = G.owned[w];
    buyButtons[w].set(owned ? `${WEAPONS[w].name} OWNED` : `${WEAPONS[w].name} ${price(WEAPONS[w].price)}`, !owned && G.credits >= price(WEAPONS[w].price));
  }
  buyButtons.repair.set(`REPAIR ${price(REPAIR.price)}`, G.health < G.maxHealth && G.credits >= price(REPAIR.price));
  for (const w of ['pistol', 'shotgun', 'rifle']) {
    equipButtons[w].set(G.weapon === w ? `> ${WEAPONS[w].name}` : WEAPONS[w].name, G.owned[w] && G.weapon !== w);
  }
}

function buy(item) {
  if (item === 'repair') {
    const cost = price(REPAIR.price);
    if (G.credits < cost || G.health >= G.maxHealth) return;
    G.credits -= cost;
    G.health = Math.min(G.maxHealth, G.health + REPAIR.amount);
    tone(440, 0.2, 0.12, 'triangle', 880);
    ledger.observe('bought', { item: 'repair' });
  } else {
    const cost = price(WEAPONS[item].price);
    if (G.owned[item] || G.credits < cost) return;
    G.credits -= cost;
    G.owned[item] = true;
    equip(item);
    tone(330, 0.15, 0.15); setTimeout(() => tone(500, 0.2, 0.15), 120);
    ledger.observe('bought', { item: WEAPONS[item].name.toLowerCase() });
  }
  drawShop(); drawTerminal();
}

// =====================================================================
// Weapons
// =====================================================================
const gun = new THREE.Group();
const gunModels = {};
const gunMat = new THREE.MeshStandardMaterial({ color: 0x3a3634, roughness: 0.4, metalness: 0.8 });
const gunAccent = new THREE.MeshBasicMaterial({ color: 0xff4a1a });
function box(w, h, d, x, y, z, mat = gunMat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
gunModels.pistol = new THREE.Group().add(
  box(0.035, 0.045, 0.16, 0, 0, 0.02), box(0.03, 0.09, 0.04, 0, -0.055, 0.07), box(0.01, 0.01, 0.06, 0, 0.026, 0.02, gunAccent));
gunModels.shotgun = new THREE.Group().add(
  box(0.05, 0.05, 0.42, 0, 0, 0.1), box(0.035, 0.1, 0.05, 0, -0.06, 0.2), box(0.045, 0.06, 0.14, 0, -0.01, 0.36),
  box(0.06, 0.012, 0.3, 0, 0.032, 0.05, gunAccent));
gunModels.rifle = new THREE.Group().add(
  box(0.04, 0.06, 0.5, 0, 0, 0.12), box(0.03, 0.09, 0.04, 0, -0.065, 0.2), box(0.03, 0.12, 0.04, 0, -0.08, 0.08),
  box(0.012, 0.012, 0.4, 0, 0.036, 0.1, gunAccent));
for (const [name, model] of Object.entries(gunModels)) { model.visible = name === G.weapon; gun.add(model); }

const flash = new THREE.Sprite(new THREE.SpriteMaterial({
  map: art.glowTexture('rgba(255,200,120,1)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
}));
flash.scale.setScalar(0.18);
flash.position.z = -0.1;
flash.visible = false;
gun.add(flash);

function equip(w) {
  if (!G.owned[w]) return;
  G.weapon = w;
  for (const [name, model] of Object.entries(gunModels)) model.visible = name === w;
  tone(200, 0.06, 0.1);
  drawShop();
}

// Tracers
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffb060, transparent: true, blending: THREE.AdditiveBlending });
const tracers = Array.from({ length: 16 }, () => {
  const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), tracerMat);
  line.frustumCulled = false; line.visible = false; scene.add(line);
  return { line, life: 0 };
});
let tracerIdx = 0;
function tracer(a, b) {
  const t = tracers[tracerIdx++ % tracers.length];
  const p = t.line.geometry.attributes.position;
  p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
  t.line.visible = true; t.life = 0.05;
}

const raycaster = new THREE.Raycaster();
let fireCooldown = 0;
let flashTime = 0;
const shotDir = new THREE.Vector3(), shotEnd = new THREE.Vector3();

function fire(origin, dir, hand) {
  if (G.state === 'gameover' || fireCooldown > 0) return;
  const w = WEAPONS[G.weapon];
  fireCooldown = w.cooldown;
  flashTime = 0.04;
  noise(w.pitch * 3, 0.12 + (G.weapon === 'shotgun' ? 0.2 : 0), 0.35);
  tone(w.pitch / 4, 0.08, 0.15, 'square', w.pitch / 10);
  if (hand) pulse(hand, G.weapon === 'shotgun' ? 1 : 0.5, G.weapon === 'shotgun' ? 90 : 40);
  ledger.observe('shot');
  const hitboxes = G.enemies.map(e => e.hitbox);
  let hitAny = false;
  for (let i = 0; i < w.pellets; i++) {
    shotDir.copy(dir);
    shotDir.x += (Math.random() - 0.5) * w.spread * 2;
    shotDir.y += (Math.random() - 0.5) * w.spread * 2;
    shotDir.z += (Math.random() - 0.5) * w.spread * 2;
    shotDir.normalize();
    raycaster.set(origin, shotDir);
    raycaster.far = 40;
    const hit = raycaster.intersectObjects(hitboxes, false)[0];
    if (hit) {
      shotEnd.copy(hit.point);
      damageEnemy(hit.object.userData.enemy, w.damage);
      hitAny = true;
    } else {
      shotEnd.copy(origin).addScaledVector(shotDir, 30);
    }
    tracer(origin, shotEnd);
  }
  if (hitAny) ledger.observe('hit');
}

// =====================================================================
// Enemies
// =====================================================================
const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2010 });
const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });

function buildEnemy(type) {
  const group = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x2e2422, roughness: 0.5, metalness: 0.7, emissive: 0x000000 });
  const parts = {};
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); group.add(m); return m; };
  let hitbox;
  if (type === 'crawler') {
    add(new THREE.BoxGeometry(0.5, 0.18, 0.7), body, 0, 0.25, 0);
    add(new THREE.SphereGeometry(0.05, 8, 6), eyeMat, -0.1, 0.3, 0.36);
    add(new THREE.SphereGeometry(0.05, 8, 6), eyeMat, 0.1, 0.3, 0.36);
    parts.legs = [];
    for (const sx of [-1, 1]) for (const sz of [-0.25, 0, 0.25]) {
      const leg = add(new THREE.BoxGeometry(0.35, 0.04, 0.04), body, sx * 0.35, 0.18, sz);
      leg.rotation.z = sx * 0.6; parts.legs.push(leg);
    }
    hitbox = add(new THREE.BoxGeometry(0.8, 0.5, 0.9), hitboxMat, 0, 0.25, 0);
  } else if (type === 'husk' || type === 'brute') {
    add(new THREE.BoxGeometry(0.45, 0.7, 0.3), body, 0, 1.15, 0);
    add(new THREE.BoxGeometry(0.3, 0.6, 0.22), body, 0, 0.55, 0);
    const head = add(new THREE.SphereGeometry(0.17, 12, 8), body, 0, 1.65, 0.03);
    head.scale.set(1, 1.2, 1);
    add(new THREE.SphereGeometry(0.035, 8, 6), eyeMat, -0.06, 1.68, 0.17);
    add(new THREE.SphereGeometry(0.035, 8, 6), eyeMat, 0.06, 1.68, 0.17);
    parts.arms = [
      add(new THREE.BoxGeometry(0.09, 0.7, 0.09), body, -0.3, 1.1, 0.1),
      add(new THREE.BoxGeometry(0.09, 0.7, 0.09), body, 0.3, 1.1, 0.1),
    ];
    parts.legs = [
      add(new THREE.BoxGeometry(0.11, 0.55, 0.11), body, -0.12, 0.27, 0),
      add(new THREE.BoxGeometry(0.11, 0.55, 0.11), body, 0.12, 0.27, 0),
    ];
    hitbox = add(new THREE.BoxGeometry(0.7, 1.9, 0.5), hitboxMat, 0, 0.95, 0);
    if (type === 'brute') {
      group.scale.setScalar(1.6);
      add(new THREE.ConeGeometry(0.06, 0.3, 6), eyeMat, -0.15, 1.85, 0);
      add(new THREE.ConeGeometry(0.06, 0.3, 6), eyeMat, 0.15, 1.85, 0);
    }
  } else if (type === 'drone') {
    add(new THREE.SphereGeometry(0.22, 14, 10), body, 0, 0, 0);
    const halo = add(new THREE.TorusGeometry(0.34, 0.03, 6, 24), body, 0, 0, 0);
    halo.rotation.x = Math.PI / 2;
    parts.halo = halo;
    add(new THREE.SphereGeometry(0.08, 10, 8), eyeMat, 0, 0, 0.2);
    hitbox = add(new THREE.SphereGeometry(0.4, 8, 6), hitboxMat, 0, 0, 0);
  }
  return { group, hitbox, body, parts };
}

function spawnEnemy(type, gold) {
  const spec = ENEMY_TYPES[type];
  const gate = gates[Math.floor(Math.random() * gates.length)];
  gate.glow = 1;
  const built = buildEnemy(type);
  const r = ARENA_R - 0.8;
  built.group.position.set(Math.sin(gate.angle) * r, spec.fly ?? 0, Math.cos(gate.angle) * r);
  scene.add(built.group);
  const e = {
    type, spec, ...built, hp: spec.hp, gold, t: Math.random() * 10, flash: 0,
    speed: spec.speed * G.speedMul * (0.85 + Math.random() * 0.3),
  };
  built.hitbox.userData.enemy = e;
  G.enemies.push(e);
  noise(200, 0.4, 0.15);
}

function damageEnemy(e, amount) {
  if (e.hp <= 0) return;
  e.hp -= amount;
  e.flash = 0.08;
  if (e.hp <= 0) killEnemy(e);
}

function killEnemy(e) {
  const now = clock.elapsedTime;
  G.killTimes = G.killTimes.filter(t => now - t < 1);
  G.killTimes.push(now);
  camera.getWorldPosition(camWorld);
  const distance = Math.hypot(e.group.position.x - camWorld.x, e.group.position.z - camWorld.z);
  ledger.observe('kill', { weapon: G.weapon, distance, recentKills: G.killTimes.length });
  scene.remove(e.group);
  G.enemies.splice(G.enemies.indexOf(e), 1);
  spawnGibs(e.group.position, e.type === 'brute' ? 14 : 7);
  noise(500, 0.25, 0.3);
  tone(110, 0.25, 0.15, 'sawtooth', 40);
  spawnScrap(e.group.position, e.spec.value * (e.gold ? 3 : 1), e.gold);
}

const sepVec = new THREE.Vector3();
function updateEnemies(dt) {
  camera.getWorldPosition(camWorld);
  for (const e of G.enemies) {
    e.t += dt;
    const p = e.group.position;
    const dx = camWorld.x - p.x, dz = camWorld.z - p.z;
    const dist = Math.hypot(dx, dz);
    e.group.rotation.y = Math.atan2(dx, dz);
    if (dist > e.spec.reach) {
      p.x += (dx / dist) * e.speed * dt;
      p.z += (dz / dist) * e.speed * dt;
      e.attacking = false;
    } else if (G.state === 'wave') {
      e.attacking = true;
      hurtPlayer(e.spec.dps * dt);
    }
    // keep them from stacking on top of each other
    for (const o of G.enemies) {
      if (o === e) continue;
      sepVec.subVectors(p, o.group.position); sepVec.y = 0;
      const d = sepVec.length();
      if (d > 0.001 && d < 0.8) p.addScaledVector(sepVec, ((0.8 - d) / d) * 0.5 * dt * 4);
    }
    // animation
    const stride = Math.sin(e.t * e.speed * 5);
    if (e.parts.legs) e.parts.legs.forEach((l, i) => { l.rotation.x = stride * 0.5 * (i % 2 ? 1 : -1); });
    if (e.parts.arms) e.parts.arms.forEach((a, i) => { a.rotation.x = e.attacking ? -1.4 + Math.sin(e.t * 12) * 0.4 : stride * 0.4 * (i % 2 ? -1 : 1); });
    if (e.parts.halo) e.parts.halo.rotation.z += dt * 4;
    if (e.spec.fly) p.y = e.spec.fly + Math.sin(e.t * 2) * 0.15;
    e.flash -= dt;
    e.body.emissive.setHex(e.flash > 0 ? 0xff3010 : (e.gold ? 0x3a2a00 : 0x000000));
  }
}

// Debris
const gibGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
const gibs = Array.from({ length: 50 }, () => {
  const m = new THREE.Mesh(gibGeo, darkMetal);
  m.visible = false; scene.add(m);
  return { m, v: new THREE.Vector3(), life: 0 };
});
let gibIdx = 0;
function spawnGibs(pos, n) {
  for (let i = 0; i < n; i++) {
    const g = gibs[gibIdx++ % gibs.length];
    g.m.position.copy(pos).add(new THREE.Vector3(0, 0.5, 0));
    g.v.set((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4);
    g.life = 0.9; g.m.visible = true;
  }
}
function updateGibs(dt) {
  for (const g of gibs) {
    if (g.life <= 0) continue;
    g.life -= dt;
    g.v.y -= GRAVITY * dt;
    g.m.position.addScaledVector(g.v, dt);
    g.m.rotation.x += dt * 8;
    if (g.m.position.y < 0.03) { g.m.position.y = 0.03; g.v.multiplyScalar(0.4); g.v.y = Math.abs(g.v.y); }
    if (g.life <= 0) g.m.visible = false;
  }
}

// =====================================================================
// Scrap
// =====================================================================
const scrapEdgeMat = new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 0.6, metalness: 0.8 });
const glowOrange = art.glowTexture('rgba(255,120,40,0.9)');
const glowGold = art.glowTexture('rgba(255,210,60,0.95)');

function newCode() {
  let code;
  do code = String(Math.floor(Math.random() * 100000)).padStart(5, '0');
  while (G.scraps.some(s => s.code === code));
  return code;
}

function spawnScrap(pos, value, gold) {
  const code = newCode();
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  art.drawBarcode(canvas, code, { gold });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.2 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.015), [scrapEdgeMat, scrapEdgeMat, scrapEdgeMat, scrapEdgeMat, face, face]);
  mesh.position.set(pos.x, 1.0 + Math.random() * 0.25, pos.z);
  mesh.rotation.y = Math.random() * Math.PI * 2;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: gold ? glowGold : glowOrange, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.55);
  mesh.add(halo);
  scene.add(mesh);
  const s = {
    mesh, halo, canvas, tex, code, value, gold, logged: false, heldBy: null, t: Math.random() * 6, feeding: 0,
    vel: new THREE.Vector3(), spin: new THREE.Vector3(), flying: false, rest: 0,
  };
  mesh.userData.scrap = s;
  G.scraps.push(s);
  return s;
}

function removeScrap(s) {
  scene.remove(s.mesh);
  s.mesh.removeFromParent();
  s.tex.dispose();
  G.scraps.splice(G.scraps.indexOf(s), 1);
}

function feedHopper(s) {
  if (!s.logged || hatch.open < 0.3) { rejectScrap(s); return; }
  {
    const value = Math.round(s.value * ledger.payout());
    G.credits += value;
    s.feeding = 0.4; // sink-in animation, then removed
    s.mesh.position.set(HOPPER.x, 1.0, HOPPER.z);
    tone(880, 0.08, 0.12); setTimeout(() => tone(1320, 0.15, 0.12), 80);
    hopperGlowMat.color.setHex(0x6aff8a);
    setTermMessage(`+${value} CR`, '#6aff8a');
    ledger.observe('sold', { value });
    drawShop();
  }
}

// Unscanned scrap can't go in: it clanks off the closed hatch and slides off
function rejectScrap(s) {
  const p = s.mesh.position;
  p.y = Math.max(p.y, HATCH_Y + 0.04);
  s.vel.set(-HOPPER.x, 0, -HOPPER.z).normalize().multiplyScalar(0.9);
  s.vel.y = 1.2;
  s.spin.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
  s.flying = true;
  s.rest = 0;
  noise(2500, 0.08, 0.2); // clank
  const now = clock.elapsedTime;
  if (now - (s.rejectedAt ?? -9) < 2) return; // don't nag on every bounce
  s.rejectedAt = now;
  if (s.logged) return; // logged scrap just arrived before the hatch finished opening
  tone(120, 0.4, 0.2, 'sawtooth', 60);
  lampMat.color.setHex(0xffffff);
  setTermMessage('ENTER ITS BARCODE FIRST', '#ff5a3a');
  ledger.observe('rejected');
}

const handWorld = new THREE.Vector3();
function updateScraps(dt) {
  for (const s of [...G.scraps]) {
    s.t += dt;
    if (s.feeding > 0) {
      s.feeding -= dt;
      s.mesh.position.y -= dt * 1.5;
      s.mesh.scale.setScalar(Math.max(0.01, s.feeding / 0.4));
      if (s.feeding <= 0) removeScrap(s);
      continue;
    }
    // Glow brighter when a hand is close enough to grab it
    let near = false;
    for (const h of hands) {
      if (!h.inputSource || h.held) continue;
      h.grip.getWorldPosition(handWorld);
      if (handWorld.distanceTo(s.mesh.position) < GRAB_REACH) near = true;
    }
    s.halo.scale.setScalar(s.heldBy ? 0.4 : near ? 0.9 : 0.55);
    if (s.heldBy) continue;
    if (s.flying) { flyScrap(s, dt); continue; }
    if (s.desktopFly) {
      const target = new THREE.Vector3(HOPPER.x, 1.05, HOPPER.z);
      s.mesh.position.lerp(target, Math.min(1, dt * 4));
      if (s.mesh.position.distanceTo(target) < 0.05) { s.desktopFly = false; feedHopper(s); }
      continue;
    }
    // Hovering: drift back up to hand height, level out and slowly turn
    if (s.mesh.position.y < HOVER_Y - 0.1) s.mesh.position.y += dt * 0.8;
    s.mesh.rotation.x *= 1 - dt * 3;
    s.mesh.rotation.z *= 1 - dt * 3;
    s.mesh.rotation.y += dt * 0.6;
    s.mesh.position.y += Math.sin(s.t * 2) * dt * 0.05;
  }
  hopperGlowMat.color.lerp(tmpColor.setHex(0xff6a1a), Math.min(1, dt * 2));

  // Open the hatch when logged scrap comes near it, shut it otherwise
  const wantOpen = G.scraps.some(sc => sc.logged && sc.feeding <= 0 &&
    Math.hypot(sc.mesh.getWorldPosition(handWorld).x - HOPPER.x, handWorld.z - HOPPER.z) < 2.5);
  const before = hatch.open;
  hatch.open = THREE.MathUtils.clamp(hatch.open + (wantOpen ? 5 : -3) * dt, 0, 1);
  if ((before === 0 && hatch.open > 0) || (before === 1 && hatch.open < 1)) noise(400, 0.25, 0.1);
  for (const d of hatch.doors) d.position.x = d.userData.side * (0.125 + hatch.open * 0.25);
  lampMat.color.lerp(tmpColor.setHex(hatch.open > 0.3 ? 0x2aff5a : 0xff1a0a), Math.min(1, dt * 4));
}

// Thrown scrap: gravity, bounces, and lands in the hopper if you aim well
function flyScrap(s, dt) {
  const p = s.mesh.position, v = s.vel;
  v.y -= GRAVITY * dt;
  p.addScaledVector(v, dt);
  s.mesh.rotation.x += s.spin.x * dt;
  s.mesh.rotation.y += s.spin.y * dt;
  s.mesh.rotation.z += s.spin.z * dt;
  // Reaching the hatch: logged scrap drops through, anything else bounces off
  if (Math.abs(p.x - HOPPER.x) < 0.27 && Math.abs(p.z - HOPPER.z) < 0.27 && p.y < HATCH_Y + 0.03 && p.y > HATCH_Y - 0.3) {
    if (s.logged && hatch.open > 0.3) { s.flying = false; feedHopper(s); return; }
    rejectScrap(s);
  }
  // Bounce off the hopper's outside walls instead of passing through them
  const hx = p.x - HOPPER.x, hz = p.z - HOPPER.z;
  if (p.y < 1.0 && Math.abs(hx) < 0.33 && Math.abs(hz) < 0.33) {
    if (Math.abs(hx) > Math.abs(hz)) { p.x = HOPPER.x + Math.sign(hx) * 0.33; v.x *= -0.4; }
    else { p.z = HOPPER.z + Math.sign(hz) * 0.33; v.z *= -0.4; }
  }
  // Floor
  if (p.y < 0.04) {
    p.y = 0.04;
    if (v.y < -1) { v.y = -v.y * 0.35; noise(1200, 0.06, 0.12); } else v.y = 0;
    v.x *= 0.7; v.z *= 0.7;
    s.spin.multiplyScalar(0.6);
  }
  // Arena wall
  const r = Math.hypot(p.x, p.z);
  if (r > ARENA_R - 0.3) {
    p.x *= (ARENA_R - 0.3) / r; p.z *= (ARENA_R - 0.3) / r;
    v.x *= -0.5; v.z *= -0.5;
  }
  // Once it settles, its antigrav kicks back in and it floats up again
  s.rest = v.lengthSq() < 0.05 ? s.rest + dt : 0;
  if (s.rest > 0.8) { s.flying = false; s.rest = 0; }
}

// =====================================================================
// Player health
// =====================================================================
const vignette = new THREE.Mesh(
  new THREE.SphereGeometry(0.4, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false })
);
vignette.renderOrder = 999;
camera.add(vignette);

let hurtAccum = 0;
function hurtPlayer(amount) {
  if (G.state !== 'wave') return;
  G.health -= amount;
  G.damageFlash = Math.min(0.5, G.damageFlash + amount * 0.04);
  hurtAccum += amount;
  if (hurtAccum > 5) {
    ledger.observe('hurt', { amount: hurtAccum });
    for (const h of hands) pulse(h, 0.8, 60);
    noise(150, 0.15, 0.25);
    hurtAccum = 0;
  }
  if (G.health <= 0) gameOver();
}

// =====================================================================
// Wave flow
// =====================================================================
function startWave() {
  if (G.state === 'gameover') { restart(); return; }
  if (G.state !== 'intermission') return;
  const left = G.scraps.filter(s => !s.heldBy && s.feeding <= 0);
  if (left.length) {
    ledger.observe('lostScrap', { count: left.length });
    left.forEach(removeScrap);
  }
  G.wave++;
  G.state = 'wave';
  G.waveTime = 0;
  const plan = ledger.planWave(G.wave);
  G.speedMul = plan.speed;
  G.spawnQueue = plan.list.sort(() => Math.random() - 0.5).map(type => ({ type, gold: false }));
  for (let i = 0; i < plan.gold && i < G.spawnQueue.length; i++) G.spawnQueue[i].gold = true;
  G.spawnQueue.sort(() => Math.random() - 0.5);
  G.spawnTimer = 1.5;
  ledger.observe('waveStart', { wave: G.wave });
  ledger.say('wave_start', { n: G.wave });
  for (const note of plan.notes) ledger.say(note, { n: G.wave });
  tone(55, 1.2, 0.3, 'sawtooth', 30);
  startBtn.set('WAVE ' + G.wave, false);
  setTermMessage('SURVIVE');
}

function updateWave(dt) {
  if (G.state !== 'wave') return;
  G.waveTime += dt;
  G.spawnTimer -= dt;
  if (G.spawnTimer <= 0 && G.spawnQueue.length && G.enemies.length < MAX_ALIVE) {
    const next = G.spawnQueue.shift();
    spawnEnemy(next.type, next.gold);
    G.spawnTimer = Math.max(0.5, 1.4 - G.wave * 0.06);
  }
  if (!G.spawnQueue.length && !G.enemies.length) {
    G.state = 'intermission';
    ledger.observe('waveClear', { wave: G.wave, time: G.waveTime });
    startBtn.set('START WAVE', true);
    setTermMessage('COLLECT AND LOG SCRAP');
    tone(220, 0.3, 0.15, 'triangle', 440);
  }
}

function gameOver() {
  G.state = 'gameover';
  G.health = 0;
  ledger.observe('death', { wave: G.wave });
  startBtn.set('RESTART', true);
  setTermMessage('BALANCE CLOSED', '#ff5a3a');
  tone(80, 2, 0.35, 'sawtooth', 25);
}

function restart() {
  for (const e of [...G.enemies]) scene.remove(e.group);
  for (const s of [...G.scraps]) removeScrap(s);
  Object.assign(G, {
    state: 'intermission', wave: 0, credits: 0, health: G.maxHealth,
    owned: { pistol: true, shotgun: false, rifle: false }, enemies: [], spawnQueue: [], entry: '',
  });
  equip('pistol');
  startBtn.set('START WAVE', true);
  setTermMessage('ENTER SCRAP CODE');
  ledger.greet();
}

// =====================================================================
// Controllers
// =====================================================================
const modelFactory = new XRControllerModelFactory();
const arcOk = new THREE.LineBasicMaterial({ color: 0x4dff88 });
const arcBad = new THREE.LineBasicMaterial({ color: 0xff4d4d });
const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4dff88 }));
marker.visible = false;
scene.add(marker);
const laserMat = new THREE.LineBasicMaterial({ color: 0xffcf6a });

// Wrist display on the left hand
const wrist = art.makeScreen(0.13, 0.07, 384, 207);
wrist.mesh.position.set(0, 0.04, 0.05);
wrist.mesh.rotation.x = -Math.PI / 2.6;
let wristTimer = 0;
function drawWrist() {
  const g = wrist.ctx;
  g.fillStyle = '#0a0403'; g.fillRect(0, 0, 384, 207);
  g.fillStyle = '#2a0f0b'; g.fillRect(16, 16, 352, 40);
  g.fillStyle = G.health > 35 ? '#ff6a2a' : '#ff1a0a'; g.fillRect(16, 16, 352 * Math.max(0, G.health) / G.maxHealth, 40);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 30px monospace'; g.textBaseline = 'top';
  g.fillText(`HP ${Math.ceil(Math.max(0, G.health))}`, 24, 22);
  g.fillText(`${G.credits} CR`, 16, 76);
  g.fillText(`WAVE ${G.wave}`, 16, 120);
  g.fillStyle = '#9a6a5a'; g.font = '24px monospace';
  g.fillText(WEAPONS[G.weapon].name, 16, 166);
  wrist.refresh();
}

const hands = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  const model = modelFactory.createControllerModel(grip);
  grip.add(model);
  player.add(ray, grip);

  const arc = new THREE.Line(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3)), arcOk);
  arc.visible = false; arc.frustumCulled = false;
  scene.add(arc);

  const laser = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), laserMat);
  laser.visible = false;
  ray.add(laser);

  const hand = {
    ray, grip, model, arc, laser, side: null, inputSource: null, held: null,
    hoverButton: null, triggerDown: false, history: [],
    aiming: false, turnLatched: false, target: null,
  };
  grip.addEventListener('connected', (e) => {
    hand.inputSource = e.data;
    hand.side = e.data.handedness;
    if (hand.side === 'right') { model.visible = false; mountGun(); }
    if (hand.side === 'left') grip.add(wrist.mesh);
  });
  grip.addEventListener('disconnected', () => { release(hand); hand.inputSource = null; });
  grip.addEventListener('selectstart', () => {
    if (hand.hoverButton) { pressButton(hand.hoverButton, hand); return; }
    if (hand.side === 'right') { hand.triggerDown = true; shootFromHand(hand); }
  });
  grip.addEventListener('selectend', () => { hand.triggerDown = false; });
  grip.addEventListener('squeezestart', () => grab(hand));
  grip.addEventListener('squeezeend', () => release(hand));
  return hand;
});

function rightHand() { return hands.find(h => h.side === 'right'); }

function mountGun() {
  const rh = rightHand();
  if (renderer.xr.isPresenting && rh) {
    rh.ray.add(gun);
    gun.position.set(0, -0.02, 0.06);
    gun.rotation.set(0, 0, 0);
  } else {
    camera.add(gun);
    gun.position.set(0.22, -0.22, -0.45);
    gun.rotation.set(0, 0, 0);
  }
}
mountGun();
renderer.xr.addEventListener('sessionstart', () => { audio(); mountGun(); });
renderer.xr.addEventListener('sessionend', mountGun);

function pulse(hand, intensity, ms) {
  try { hand?.inputSource?.gamepad?.hapticActuators?.[0]?.pulse(intensity, ms); } catch { /* optional */ }
}

function pressButton(btn, hand) {
  if (!btn.enabled) { tone(90, 0.06, 0.08); return; }
  btn.pressT = 0.1;
  tone(520, 0.04, 0.1);
  pulse(hand, 0.3, 20);
  btn.onPress();
}

const rayOrigin = new THREE.Vector3(), rayDir = new THREE.Vector3(), rayQuat = new THREE.Quaternion();
function handRay(hand) {
  hand.ray.getWorldPosition(rayOrigin);
  hand.ray.getWorldQuaternion(rayQuat);
  rayDir.set(0, 0, -1).applyQuaternion(rayQuat);
}

function shootFromHand(hand) {
  handRay(hand);
  fire(rayOrigin.clone().addScaledVector(rayDir, 0.05), rayDir.clone(), hand);
}

function attachScrap(s, hand) {
  if (s.heldBy && s.heldBy !== hand) s.heldBy.held = null;
  s.heldBy = hand;
  hand.held = s;
  hand.grip.attach(s.mesh);
  pulse(hand, 0.4, 30);
  tone(700, 0.04, 0.08);
}

// You have to physically reach the scrap to pick it up
function grab(hand) {
  if (hand.held) return;
  hand.grip.getWorldPosition(handWorld);
  let best = null, bestD = GRAB_REACH;
  for (const s of G.scraps) {
    if (s.feeding > 0) continue;
    const d = s.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(handWorld);
    if (d < bestD) { best = s; bestD = d; }
  }
  if (!best) return;
  best.flying = false;
  best.desktopFly = false;
  hand.history = [];
  attachScrap(best, hand);
}

// Let go: drop it, throw it, or drop it straight into the hopper
function release(hand) {
  const s = hand.held;
  if (!s) return;
  hand.held = null;
  s.heldBy = null;
  scene.attach(s.mesh);
  if (inHopper(s.mesh.position)) { feedHopper(s); return; }
  const h = hand.history;
  s.vel.set(0, 0, 0);
  if (h.length >= 2) {
    const last = h[h.length - 1];
    const first = h.find(e => last.t - e.t <= 0.1) ?? h[0];
    const span = last.t - first.t;
    if (span > 0.005) s.vel.subVectors(last.p, first.p).divideScalar(span).multiplyScalar(THROW_BOOST);
  }
  const speed = s.vel.length();
  s.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(speed * 4);
  s.flying = speed > 0.4; // a gentle let-go leaves it hovering where you put it
  s.rest = 0;
}

// Track where the held scrap has been, to work out throw speed
function trackHeld(hand, now) {
  if (!hand.held) return;
  (hand.history ??= []).push({ p: hand.held.mesh.getWorldPosition(new THREE.Vector3()), t: now });
  while (hand.history.length > 2 && now - hand.history[0].t > 0.2) hand.history.shift();
}

// Pointing at terminal and shop buttons
const pointTargets = [];
function updatePointer(hand) {
  handRay(hand);
  raycaster.set(rayOrigin, rayDir);
  raycaster.far = 1.6; // buttons only work up close
  pointTargets.length = 0;
  for (const b of buttons) pointTargets.push(b.mesh);
  const hit = raycaster.intersectObjects(pointTargets, false)[0];
  hand.hoverButton = hit?.object.userData.button ?? null;
  hand.laser.visible = !!hand.hoverButton;
  if (hit) hand.laser.scale.z = hit.distance;
}

// Teleport arc
const arcVel = new THREE.Vector3(), arcP = new THREE.Vector3(), arcPrev = new THREE.Vector3();
const blockers = [new THREE.Vector3(-1.0, 0, -1.25), new THREE.Vector3(1.0, 0, -1.25), HOPPER];
function updateArc(hand) {
  handRay(hand);
  arcVel.copy(rayDir).multiplyScalar(8);
  arcP.copy(rayOrigin);
  const pos = hand.arc.geometry.attributes.position;
  let count = 0, hit = null;
  for (let i = 0; i < ARC_POINTS; i++) {
    pos.setXYZ(i, arcP.x, arcP.y, arcP.z); count++;
    arcPrev.copy(arcP);
    arcP.addScaledVector(arcVel, 0.03);
    arcVel.y -= GRAVITY * 0.03;
    if (arcP.y <= 0) {
      arcP.lerpVectors(arcPrev, arcP, arcPrev.y / (arcPrev.y - arcP.y));
      if (i + 1 < ARC_POINTS) { pos.setXYZ(i + 1, arcP.x, 0, arcP.z); count++; }
      hit = arcP.clone();
      break;
    }
  }
  pos.needsUpdate = true;
  hand.arc.geometry.setDrawRange(0, count);
  const valid = hit && Math.hypot(hit.x, hit.z) < PLAY_R && blockers.every(b => Math.hypot(hit.x - b.x, hit.z - b.z) > 0.6);
  hand.arc.material = valid ? arcOk : arcBad;
  hand.target = valid ? hit : null;
  marker.visible = !!valid;
  if (valid) marker.position.set(hit.x, 0.02, hit.z);
}

function teleportTo(point) {
  camera.getWorldPosition(camWorld);
  player.position.x += point.x - camWorld.x;
  player.position.z += point.z - camWorld.z;
  for (const h of hands) h.history = [];
}
function snapTurn(angle) {
  camera.getWorldPosition(camWorld);
  player.position.sub(camWorld).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).add(camWorld);
  player.rotation.y += angle;
  for (const h of hands) h.history = [];
}

function updateHand(hand) {
  if (!hand.inputSource) return;
  trackHeld(hand, clock.elapsedTime);
  updatePointer(hand);
  if (hand.triggerDown && hand === rightHand() && WEAPONS[G.weapon].auto) shootFromHand(hand);

  const axes = hand.inputSource.gamepad?.axes;
  if (!axes) return;
  const x = axes.length >= 4 ? axes[2] : axes[0] ?? 0;
  const y = axes.length >= 4 ? axes[3] : axes[1] ?? 0;
  if (y < -0.6) hand.aiming = true;
  if (hand.aiming) {
    hand.arc.visible = true;
    updateArc(hand);
    if (Math.abs(y) < 0.3 && Math.abs(x) < 0.5) {
      if (hand.target) { teleportTo(hand.target); noise(2000, 0.15, 0.1); }
      hand.aiming = false; hand.arc.visible = false; marker.visible = false;
    }
    return;
  }
  if (!hand.turnLatched && Math.abs(x) > 0.7) { snapTurn(x > 0 ? -SNAP_ANGLE : SNAP_ANGLE); hand.turnLatched = true; }
  else if (Math.abs(x) < 0.3) hand.turnLatched = false;
}

// =====================================================================
// Desktop testing: drag to look, click to shoot / press / send scrap
// =====================================================================
let yaw = 0, pitch = 0, dragging = false, dragMoved = 0, lastX = 0, lastY = 0;
const mouse = new THREE.Vector2();
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
  audio();
  dragging = true; dragMoved = 0; lastX = e.clientX; lastY = e.clientY;
});
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  dragMoved += Math.abs(dx) + Math.abs(dy);
  if (dragMoved > 6) {
    yaw -= dx * 0.004; pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.2, 1.2);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  lastX = e.clientX; lastY = e.clientY;
});
window.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  if (dragMoved > 6 || renderer.xr.isPresenting) return;
  desktopClick(e.clientX, e.clientY);
});
function desktopClick(cx, cy) {
  mouse.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(mouse, camera);
  raycaster.far = 8;
  const targets = [...buttons.map(b => b.mesh), ...G.scraps.filter(s => !s.heldBy && s.feeding <= 0).map(s => s.mesh)];
  const hit = raycaster.intersectObjects(targets, false)[0];
  if (hit?.object.userData.button) { pressButton(hit.object.userData.button, null); return; }
  if (hit?.object.userData.scrap) {
    const s = hit.object.userData.scrap;
    setTermMessage(`SCRAP CODE ${s.code}`, '#ffcf6a');
    if (s.logged) s.desktopFly = true;
    return;
  }
  const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
  fire(origin, raycaster.ray.direction.clone(), null);
}
window.addEventListener('keydown', (e) => {
  if (renderer.xr.isPresenting) return;
  if (/^[0-9]$/.test(e.key)) pressKey(e.key);
  else if (e.key === 'Enter') pressKey('ENT');
  else if (e.key === 'Backspace') pressKey('CLR');
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// =====================================================================
// Main loop
// =====================================================================
const clock = new THREE.Clock();
drawTerminal(); drawShop(); drawWrist();
ledger.greet();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  fireCooldown -= dt;

  for (const h of hands) updateHand(h);
  updateWave(dt);
  updateEnemies(dt);
  updateScraps(dt);
  updateGibs(dt);
  ledger.update(dt, G.state === 'intermission');
  updateSpeech(dt);
  updateEye(dt, t);

  // effects
  flashTime -= dt;
  flash.visible = flashTime > 0;
  for (const tr of tracers) if (tr.life > 0) { tr.life -= dt; if (tr.life <= 0) tr.line.visible = false; }
  for (const g of gates) { g.glow = Math.max(0, g.glow - dt); g.mat.color.setRGB(0.05 + g.glow * 0.9, 0.004 + g.glow * 0.15, 0.002); }
  G.damageFlash = Math.max(0, G.damageFlash - dt * 0.8);
  vignette.material.opacity = G.damageFlash + (G.state === 'gameover' ? 0.35 : 0);
  for (const b of buttons) {
    const hovered = hands.some(h => h.hoverButton === b);
    if (hovered !== b.hovered) { b.hovered = hovered; b.draw(); }
    if (b.pressT > 0) { b.pressT -= dt; b.mesh.position.z = b.pressT > 0 ? 0.008 : 0.017; }
  }
  const ep = emberGeo.attributes.position;
  for (let i = 0; i < EMBERS; i++) {
    let y = ep.getY(i) + dt * (0.3 + (i % 7) * 0.08);
    if (y > 14) y = 0;
    ep.setY(i, y);
  }
  ep.needsUpdate = true;

  wristTimer -= dt; shopTimer -= dt;
  if (wristTimer <= 0) { drawWrist(); drawTerminal(); wristTimer = 0.25; }
  if (shopTimer <= 0) { drawShop(); shopTimer = 1; }

  renderer.render(scene, camera);
});

// Handy for debugging from the browser console
window.game = {
  G, ledger, camera, startWave, submitCode, pressKey, feedHopper, buy, equip,
  killAll: () => [...G.enemies].forEach(killEnemy),
};
