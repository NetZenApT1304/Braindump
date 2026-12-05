import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Ledger, EMOTIONS, INTERESTS } from './ledger.js';
import * as art from './art.js';
import { buildMap } from './map.js';
import { buildEnemyModel } from './enemies.js';
import { Net } from './net.js';

// =====================================================================
// Settings
// =====================================================================
const ARENA_R = 12;          // wall radius
const GRAVITY = 9.8;
const SNAP_ANGLE = Math.PI / 6;
const MOVE_SPEED = 2.4;      // metres per second with the left stick
const MAX_ALIVE = 10;
const GRAB_REACH = 0.2;      // metres between your hand and the scrap
const HOVER_Y = 1.0;         // height loose scrap floats at
const THROW_BOOST = 1.2;     // throws feel weak in VR without a small boost

const WEAPONS = {
  pistol:  { name: 'PISTOL',  price: 0,   cooldown: 0.28, damage: 1,    pellets: 1, spread: 0.004, auto: false, pitch: 900,  mag: 10, kick: 0.14 },
  shotgun: { name: 'SHOTGUN', price: 70,  cooldown: 0.85, damage: 1,    pellets: 7, spread: 0.07,  auto: false, pitch: 260,  mag: 5,  kick: 0.32 },
  rifle:   { name: 'RIFLE',   price: 160, cooldown: 0.1,  damage: 0.75, pellets: 1, spread: 0.015, auto: true,  pitch: 1500, mag: 30, kick: 0.05 },
};
const REPAIR = { price: 40, amount: 50 };
// Upgrades apply to every weapon. 3 levels each; the cost is base x next level.
const UPGRADES = {
  damage: { name: 'DMG',  label: 'damage upgrade',    base: 90, max: 3 },
  rate:   { name: 'RATE', label: 'fire rate upgrade', base: 80, max: 3 },
  mag:    { name: 'MAG',  label: 'magazine upgrade',  base: 60, max: 3 },
};
function magSize(w) { return Math.round(WEAPONS[w].mag * (1 + 0.5 * G.upgrades.mag)); }
// Each gun's real state: rounds in the magazine (null = no magazine), what's in the chamber, shells in the tube
// Health comes back on its own after a few seconds without being hurt
const REGEN_DELAY = 6, REGEN_RATE = 3;
const freshGuns = () => ({
  pistol: { mag: 10, chamber: 'live', tube: 0, locked: false },
  shotgun: { mag: null, chamber: 'live', tube: 5, locked: false, pump: 0, pumpBack: false },
  rifle: { mag: 30, chamber: 'live', tube: 0, locked: false },
});
const freshWaveStats = () => ({ longKills: 0, multiKills: 0, logged: 0, moved: 0 });
const freshStats = () => ({ kills: 0, sold: 0, earned: 0, shots: 0, hits: 0 });

const ENEMY_TYPES = {
  crawler: { hp: 2,  speed: 2.3,  dps: 8,  value: 8,  reach: 0.9 },
  husk:    { hp: 5,  speed: 1.25, dps: 14, value: 14, reach: 1.0 },
  drone:   { hp: 3,  speed: 1.8,  dps: 10, value: 12, reach: 1.0, fly: 1.7 },
  brute:   { hp: 16, speed: 0.9,  dps: 28, value: 45, reach: 1.4 },
  spitter: { hp: 3,  speed: 1.4,  dps: 6,  value: 15, reach: 0.9, ranged: { range: 7, cooldown: 2.8, speed: 5, damage: 12, burst: 1, muzzle: 0.72 } },
  thief:   { hp: 2,  speed: 3.0,  dps: 4,  value: 10, reach: 0.9, thief: true },
  warden:  { hp: 9,  speed: 1.0,  dps: 18, value: 32, reach: 1.1, ranged: { range: 13, cooldown: 99, speed: 6.5, damage: 9, burst: 1, muzzle: 1.4 } },
  boss:    { hp: 60, speed: 0.7,  dps: 35, value: 25, reach: 1.9, ranged: { range: 14, cooldown: 3.2, speed: 4.5, damage: 10, burst: 3, muzzle: 1.68 }, boss: true },
};

// =====================================================================
// Game state
// =====================================================================
const G = {
  state: 'intermission', // 'intermission' | 'wave' | 'gameover'
  wave: 0, credits: 0, health: 100, maxHealth: 100,
  owned: { pistol: true, shotgun: false, rifle: false }, weapon: 'pistol',
  enemies: [], scraps: [], spawnQueue: [], spawnTimer: 0, speedMul: 1, waveTime: 0,
  lastScan: '', killTimes: [], damageFlash: 0, idleTime: 0, holstered: false, bag: [], lastHurtT: -99, regenFlash: 0,
  guns: freshGuns(), kick: 0, bloom: 0, cycleAnim: 0, twoHanded: false, upgrades: { damage: 0, rate: 0, mag: 0 },
  projectiles: [], offer: null, dare: null, boss: null,
  waveStats: freshWaveStats(), stats: freshStats(),
};

// Co-op (see the "Start menu and co-op multiplayer" section near the end)
const net = new Net();
const IS_HOST = () => net.role === 'host';
const IS_CLIENT = () => net.role === 'client';
const remotes = new Map();   // other players: pid -> state, pose and avatar
let nextId = 1, bagSeq = 0;
let actingPlayer = null;     // host: which guest triggered the action being handled
let aiTarget = null;         // host: which guest the current enemy is after (null = the host)

// =====================================================================
// Renderer, scene, player
// =====================================================================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
// Quest 2 performance: render slightly below full resolution, maximum foveation
renderer.xr.setFramebufferScaleFactor(0.85);
renderer.xr.setFoveation(1);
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

// =====================================================================
// Sound: tiny synth, no audio files
// =====================================================================
let ac = null, noiseBuf = null, audioUnlocked = false, droneNodes = null;
function audio() {
  audioUnlocked = true;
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
    droneNodes = { o1, o2, gn, f };
  } catch { /* optional */ }
}

// =====================================================================
// Arena
// =====================================================================
const darkMetal = art.lit({ color: 0x241c1a, roughness: 0.6, metalness: 0.7 });
// The pit, the foundry, the scrapyard and the corridors between them (see map.js)
const map = buildMap(scene);
const gates = map.gates;

const ring = new THREE.Mesh(
  new THREE.RingGeometry(2.8, 2.88, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xff5a1a })
);
ring.position.y = 0.01;
scene.add(ring);

// Glowing cracks in the floor; they burn brighter as the Ledger gets angrier
const crackMat = new THREE.MeshBasicMaterial({ color: 0x5a0a02 });
for (let i = 0; i < 18; i++) {
  const a = Math.random() * Math.PI * 2, r0 = 3.4 + Math.random() * 6, len = 0.6 + Math.random() * 1.8;
  const crack = new THREE.Mesh(new THREE.PlaneGeometry(0.05 + Math.random() * 0.05, len).rotateX(-Math.PI / 2), crackMat);
  crack.position.set(Math.sin(a) * r0, 0.012, Math.cos(a) * r0);
  crack.rotation.y = a + (Math.random() - 0.5) * 1.2;
  scene.add(crack);
}

// Rising embers
const EMBERS = 150;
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
eye.position.set(0, 11.0, -10.6); // above the wall-mounted screen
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
// Ring of spikes, merged into one mesh (one draw call instead of 14)
eye.add(new THREE.Mesh(mergeGeometries(Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  return new THREE.ConeGeometry(0.15, 1.4, 6).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * 2.0, Math.sin(a) * 2.0, -0.3);
})), darkMetal));
const eyeTarget = new THREE.Object3D();
eyeTarget.position.copy(eye.position);
scene.add(eyeTarget);

const MOOD_COLORS = { anger: '#ff1a0a', amusement: '#ff7a1a', curiosity: '#ffd23a', boredom: '#8a7a9a' };

const ledgerScreen = art.makeScreen(7.5, 2.5, 1024, 342);
// Built into the north wall, high enough that the catwalk railing never blocks it from the floor
ledgerScreen.mesh.position.set(0, 7.65, -11.3);
scene.add(ledgerScreen.mesh);
{
  const housing = new THREE.Group();
  housing.position.set(0, 7.65, -11.65);
  scene.add(housing);
  const frameMat = art.lit({ color: 0x2a201c });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0x8a1a08 });
  const part = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); housing.add(b); };
  part(8.1, 2.9, 0.6, 0, 0, -0.05, frameMat);           // recessed housing
  part(8.3, 0.18, 0.75, 0, 1.5, 0.05, frameMat);        // top lip
  part(8.3, 0.25, 0.85, 0, -1.55, 0.08, frameMat);      // bottom ledge
  part(7.7, 0.04, 0.05, 0, -1.33, 0.33, trimMat);       // glowing trim under the screen
  for (const s of [-1, 1]) {
    part(0.25, 3.1, 0.8, s * 4.05, 0, 0.05, frameMat);  // side pillars
    part(0.04, 2.6, 0.05, s * 3.86, 0, 0.33, trimMat);  // side trim
    part(0.12, 2.2, 0.12, s * 3.2, 2.6, 0.1, frameMat); // cables up to the eye
  }
}

const speech = { queue: [], text: '', shown: 0, hold: 0, wait: 0, last: '', clipWait: 0, clipEnd: 0 };
function speak(text, key, clip) {
  if (IS_HOST()) net.send({ t: 'say', text, clip });
  speech.last = text;
  loadClip(clip);                                   // start fetching the recording now, so it's ready when the line comes up
  speech.queue.push({ text, clip });
  if (speech.queue.length > 6) speech.queue.shift();
}

// ---- Recorded voice clips ----
// Put recordings in the audio/ folder named as in the recording script (greet_new_1.mp3,
// clear_anger_2.m4a, ...). A line with a recording plays it through the machine-voice effect
// below; a line without one falls back to the browser's speech voice.
const CLIP_EXT = ['mp3', 'm4a', 'wav'];
const clips = new Map();                            // id -> AudioBuffer, null (no recording) or a Promise while loading
let clipDecoder = null;
function loadClip(id) {
  if (!id || clips.has(id)) return;
  clips.set(id, (async () => {
    for (const ext of CLIP_EXT) {
      try {
        const res = await fetch(`audio/${id}.${ext}`);
        if (!res.ok) continue;
        const data = await res.arrayBuffer();
        clipDecoder ??= new OfflineAudioContext(1, 1, 44100);   // decodes before the player has touched anything
        const buf = await clipDecoder.decodeAudioData(data);
        clips.set(id, buf);
        return;
      } catch { /* try the next format */ }
    }
    clips.set(id, null);
  })());
}
const clipState = (id) => { const c = id ? clips.get(id) : null; return c instanceof AudioBuffer ? 'ready' : c ? 'loading' : 'none'; };
// The machine voice: a little slower and lower, band-shaped, ring-modulated, gritty, with a metallic
// comb echo and a room tail. Your recording goes in plain; this makes it the Ledger.
const VOICE_FX = { rate: 0.9, ring: 0.3, ringHz: 55, grit: 6, comb: 0.22, room: 0.25 };
let voiceFx = null;
function voiceChain() {
  if (voiceFx) return voiceFx;
  const ctx = ac;
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
  const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2400; presence.gain.value = 5; presence.Q.value = 0.8;
  const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = 4;
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024), k = VOICE_FX.grit;
  for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
  shaper.curve = curve;
  input.connect(hp).connect(low).connect(presence).connect(shaper);
  const mix = ctx.createGain(); mix.gain.value = 0.9;
  const dry = ctx.createGain(); dry.gain.value = 1 - VOICE_FX.ring;
  shaper.connect(dry).connect(mix);
  // ring modulator: the voice multiplied by a low hum
  const ringAmp = ctx.createGain(); ringAmp.gain.value = 0;
  const osc = ctx.createOscillator(); osc.frequency.value = VOICE_FX.ringHz;
  const depth = ctx.createGain(); depth.gain.value = 1;
  osc.connect(depth).connect(ringAmp.gain); osc.start();
  const ringOut = ctx.createGain(); ringOut.gain.value = VOICE_FX.ring;
  shaper.connect(ringAmp).connect(ringOut).connect(mix);
  // metallic comb echo
  const delay = ctx.createDelay(0.1); delay.delayTime.value = 0.017;
  const fb = ctx.createGain(); fb.gain.value = 0.5;
  const combOut = ctx.createGain(); combOut.gain.value = VOICE_FX.comb;
  mix.connect(delay); delay.connect(fb).connect(delay); delay.connect(combOut);
  // a big metal room
  const room = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.8), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  room.buffer = ir;
  const roomOut = ctx.createGain(); roomOut.gain.value = VOICE_FX.room;
  mix.connect(room).connect(roomOut);
  // even out loud and quiet takes, then out
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
  const out = ctx.createGain(); out.gain.value = 1.1;
  mix.connect(comp); combOut.connect(comp); roomOut.connect(comp);
  comp.connect(out).connect(ctx.destination);
  voiceFx = { input };
  return voiceFx;
}
function playClip(buf) {
  if (!audioUnlocked || !ac) return 0;
  try {
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = VOICE_FX.rate;
    src.connect(voiceChain().input);
    src.start();
    const dur = buf.duration / VOICE_FX.rate;
    speech.clipEnd = ac.currentTime + dur;
    return dur;
  } catch { return 0; }
}
const clipPlaying = () => !!ac && ac.currentTime < speech.clipEnd;

// The Ledger's voice: the browser's built-in speech, pitched down.
// If the headset has no speech voices it falls back to the chirps.
let ledgerVoice = null;
function pickVoice() {
  try {
    const voices = speechSynthesis.getVoices();
    ledgerVoice = voices.find(v => /^en/i.test(v.lang) && /male|david|daniel|fred|george|guy/i.test(v.name))
      ?? voices.find(v => /^en/i.test(v.lang)) ?? voices[0] ?? null;
  } catch { ledgerVoice = null; }
}
const hasSpeech = 'speechSynthesis' in window;
if (hasSpeech) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function voice(text) {
  if (!hasSpeech || !audioUnlocked) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    if (ledgerVoice) u.voice = ledgerVoice;
    u.pitch = 0.2; u.rate = 0.85; u.volume = 1;
    speechSynthesis.speak(u);
  } catch { /* voice is optional */ }
}
function voiceBusy() { try { return hasSpeech && speechSynthesis.speaking; } catch { return false; } }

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

let screenTimer = 0, screenKey = '';
function updateSpeech(dt) {
  if (speech.shown < speech.text.length) {
    const before = Math.floor(speech.shown);
    speech.shown = Math.min(speech.text.length, speech.shown + dt * 38);
    const chirpVol = clipPlaying() ? 0 : ledgerVoice && audioUnlocked ? 0.015 : 0.05;
    if (Math.floor(speech.shown) !== before && before % 3 === 0) tone(90 + Math.random() * 60, 0.05, chirpVol, 'sawtooth');
  } else if (speech.hold > 0 || clipPlaying() || (voiceBusy() && speech.wait < 12)) {
    speech.hold -= dt;
    speech.wait += dt;
  } else if (speech.queue.length && clipState(speech.queue[0].clip) === 'loading' && speech.clipWait < 1.2) {
    speech.clipWait += dt;                          // give a recording a moment to finish downloading
  } else if (speech.queue.length) {
    const next = speech.queue.shift();
    speech.text = next.text;
    speech.shown = 0;
    speech.hold = 3.5;
    speech.wait = 0;
    speech.clipWait = 0;
    const buf = clipState(next.clip) === 'ready' ? clips.get(next.clip) : null;
    const dur = buf ? playClip(buf) : 0;
    if (dur) speech.hold = Math.max(2.5, dur + 0.6);
    else voice(speech.text);                        // no recording for this line (yet): computer voice
  }
  screenTimer -= dt;
  // Redraw (and re-upload) the big screen only when something on it changed
  if (screenTimer <= 0) {
    const m = ledger.mood, it = ledger.interests;
    const key = `${Math.floor(speech.shown)}|${speech.text.length}|${ledger.dominant()}|` +
      [m.anger, m.amusement, m.curiosity, m.boredom, ...Object.values(it)].map(v => Math.round(v * 50)).join(',');
    if (key !== screenKey) { screenKey = key; drawLedgerScreen(); }
    screenTimer = 1 / 10;
  }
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
// In-world UI: wave control console, hopper and shop
// =====================================================================
const buttons = [];

// Console stands: a bolted plinth, a vented column with cable conduits, and a hooded, framed control deck.
const consoleSteel = art.lit({ color: 0x5a524c, roughness: 0.4, metalness: 0.85 });
const consoleHazard = art.lit({ color: 0xc89a1a, roughness: 0.7, metalness: 0.2 });
const consoleBlack = art.lit({ color: 0x141010, roughness: 0.8, metalness: 0.3 });
const consoleCable = art.lit({ color: 0x1a1414, roughness: 0.9, metalness: 0.1 });
function makeConsole(x, z, title, accent) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.lookAt(0, 0, 0);
  scene.add(group);
  const glow = new THREE.MeshBasicMaterial({ color: accent });
  const add = (geo, mat, px, py, pz, parent = group) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); parent.add(m); return m; };
  const bx = (w, h, d, px, py, pz, mat, parent) => add(new THREE.BoxGeometry(w, h, d), mat, px, py, pz, parent);
  // Everything below stays under and behind the tilted deck, so it never covers a button
  // plinth: bolted to the floor, with a hazard-striped kick plate
  bx(0.7, 0.07, 0.48, 0, 0.035, -0.04, darkMetal);
  bx(0.64, 0.025, 0.42, 0, 0.082, -0.04, consoleSteel);
  for (const [bxp, bzp] of [[-0.31, 0.17], [0.31, 0.17], [-0.31, -0.25], [0.31, -0.25]]) {
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 6), consoleSteel, bxp, 0.08, bzp);
  }
  for (let i = 0; i < 9; i++) bx(0.045, 0.05, 0.006, -0.28 + i * 0.07, 0.037, 0.203, i % 2 ? consoleBlack : consoleHazard);
  // column: tapered body with a recessed vent panel and a status light strip
  const col = add(new THREE.CylinderGeometry(0.17, 0.22, 0.72, 4, 1).rotateY(Math.PI / 4), darkMetal, 0, 0.455, -0.07);
  col.scale.set(1, 1, 0.7);
  bx(0.2, 0.42, 0.02, 0, 0.42, 0.06, consoleBlack);                                  // vent panel
  for (let i = 0; i < 9; i++) bx(0.18, 0.012, 0.012, 0, 0.25 + i * 0.042, 0.072, consoleSteel); // vent slats
  bx(0.012, 0.42, 0.006, -0.12, 0.42, 0.062, glow);                                  // light strips either side
  bx(0.012, 0.42, 0.006, 0.12, 0.42, 0.062, glow);
  // nameplate
  const plate = art.makeScreen(0.26, 0.055, 256, 54);
  plate.ctx.fillStyle = '#1a0806'; plate.ctx.fillRect(0, 0, 256, 54);
  plate.ctx.strokeStyle = '#' + new THREE.Color(accent).getHexString(); plate.ctx.lineWidth = 4; plate.ctx.strokeRect(3, 3, 250, 48);
  plate.ctx.fillStyle = '#ffd8b0'; plate.ctx.font = 'bold 26px monospace'; plate.ctx.textAlign = 'center'; plate.ctx.textBaseline = 'middle';
  plate.ctx.fillText(title, 128, 28);
  plate.refresh();
  plate.mesh.position.set(0, 0.7, 0.066);
  group.add(plate.mesh);
  // cable conduits up both sides, with clamps
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.74, 8), consoleSteel, side * 0.235, 0.46, -0.1);
    for (const cy of [0.2, 0.46, 0.72]) bx(0.05, 0.02, 0.05, side * 0.235, cy, -0.1, consoleBlack);
  }
  // cable bundle drooping from the back of the deck to the floor
  for (const [cx, sag] of [[-0.12, 0.05], [0.05, 0.09], [0.16, 0.03]]) {
    const curve = new THREE.CatmullRomCurve3([[cx, 1.0, -0.2], [cx + 0.02, 0.7, -0.3 - sag], [cx, 0.3, -0.34 - sag], [cx - 0.02, 0.05, -0.3]].map(([a, b, c]) => new THREE.Vector3(a, b, c)));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.012, 5), consoleCable));
  }
  // neck holding the deck
  const neck = bx(0.24, 0.3, 0.16, 0, 0.92, -0.08, darkMetal);
  neck.rotation.x = -0.25;
  // the control deck
  const deck = new THREE.Group();
  deck.position.set(0, 1.1, 0.06);
  deck.rotation.x = -0.55;
  group.add(deck);
  bx(0.74, 0.64, 0.03, 0, 0, 0, darkMetal, deck);                                    // face plate
  bx(0.7, 0.6, 0.09, 0, 0, -0.06, consoleSteel, deck);                               // back shell
  bx(0.4, 0.3, 0.02, 0, 0, -0.112, consoleBlack, deck);                              // service hatch
  for (const [hx, hy] of [[-0.18, 0.13], [0.18, 0.13], [-0.18, -0.13], [0.18, -0.13]]) bx(0.016, 0.016, 0.01, hx, hy, -0.124, consoleSteel, deck);
  // frame around the face (outside the button area)
  bx(0.8, 0.03, 0.04, 0, 0.335, 0.01, consoleSteel, deck);
  bx(0.8, 0.03, 0.04, 0, -0.335, 0.01, consoleSteel, deck);
  bx(0.03, 0.7, 0.04, -0.385, 0, 0.01, consoleSteel, deck);
  bx(0.03, 0.7, 0.04, 0.385, 0, 0.01, consoleSteel, deck);
  for (const [fx, fy] of [[-0.385, 0.335], [0.385, 0.335], [-0.385, -0.335], [0.385, -0.335]]) {
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6).rotateX(Math.PI / 2), consoleSteel, fx, fy, 0.034, deck);
  }
  // hood over the top edge, with a light strip shining down on the panel
  const hood = bx(0.84, 0.025, 0.16, 0, 0.36, 0.07, consoleSteel, deck);
  hood.rotation.x = 0.35;
  bx(0.7, 0.008, 0.012, 0, 0.343, 0.11, glow, deck);
  // grab handles on the sides
  for (const side of [-1, 1]) {
    bx(0.02, 0.32, 0.02, side * 0.43, 0, 0.04, consoleBlack, deck);
    bx(0.04, 0.02, 0.02, side * 0.415, 0.15, 0.04, consoleSteel, deck);
    bx(0.04, 0.02, 0.02, side * 0.415, -0.15, 0.04, consoleSteel, deck);
  }
  // beacon on top
  add(new THREE.CylinderGeometry(0.03, 0.035, 0.03, 10), consoleBlack, 0.3, 0.39, 0.02, deck);
  const beacon = add(new THREE.CylinderGeometry(0.022, 0.026, 0.04, 10), glow, 0.3, 0.42, 0.02, deck);
  bake(group, [deck, plate.mesh]);
  bake(deck, [beacon]);
  return { group, deck, beacon };
}

function place(deck, btn, x, y) {
  btn.mesh.position.set(x, y, 0.017);
  deck.add(btn.mesh);
  return btn;
}

// ---- Wave control: status screen, start button and the Ledger's wagers ----
const terminal = makeConsole(-1.0, -1.25, 'WAVE CONTROL', 0xff5a1a);
const termScreen = art.makeScreen(0.66, 0.3, 512, 233);
termScreen.mesh.position.set(0, 0.14, 0.017);
terminal.deck.add(termScreen.mesh);
let termMessage = 'FEED SCRAP TO THE CHUTE';
let termColor = '#ffb38a';
function setTermMessage(msg, color = '#ffb38a') { termMessage = msg; termColor = color; drawTerminal(); }
function drawTerminal() {
  const g = termScreen.ctx;
  g.fillStyle = '#080302'; g.fillRect(0, 0, 512, 233);
  g.strokeStyle = '#3a1208'; g.lineWidth = 2;
  for (let y = 60; y < 233; y += 58) { g.beginPath(); g.moveTo(10, y); g.lineTo(502, y); g.stroke(); }
  g.textBaseline = 'top'; g.textAlign = 'left';
  g.fillStyle = '#7a3a2a'; g.font = 'bold 18px monospace';
  g.fillText('TITHE RECLAMATION  //  WAVE CONTROL', 14, 12);
  g.fillStyle = '#9a6a5a'; g.font = '16px monospace';
  g.fillText('WAVE', 14, 72); g.fillText('HEALTH', 186, 72); g.fillText('CREDITS', 358, 72);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 34px monospace';
  g.fillText(String(G.wave), 14, 92);
  g.fillStyle = G.health < 35 ? '#ff5a3a' : '#ffd8c0';
  g.fillText(String(Math.ceil(Math.max(0, G.health))), 186, 92);
  g.fillStyle = '#ffcf6a';
  g.fillText(String(G.credits), 358, 92);
  g.fillStyle = termColor; g.font = 'bold 22px monospace';
  g.fillText(termMessage, 14, 140);
  g.fillStyle = '#6a3a2a'; g.font = '15px monospace';
  if (G.order) {
    const done = valves.filter(v => valveProgress(v) >= 1).length, secs = Math.max(0, Math.ceil(G.order.t));
    g.fillStyle = secs <= 15 && Math.floor(clock.elapsedTime * 2) % 2 ? '#ff5a3a' : '#ffcf6a'; g.font = 'bold 18px monospace';
    g.fillText(`WORK ORDER  VENT FOUNDRY  ${done}/3  ${secs}s`, 14, 194);
  } else g.fillText(G.lastScan ? `LAST SCANNED  ${G.lastScan}` : 'CHUTE SCANNER READY', 14, 196);
  termScreen.refresh();
}
const startBtn = place(terminal.deck, art.makeButton(0.44, 0.12, 'START WAVE', () => startWave(), buttons), 0, -0.11);
startBtn.accent = '#5a1408'; startBtn.draw();
// Wager buttons appear when the Ledger offers a dare
const acceptBtn = place(terminal.deck, art.makeButton(0.2, 0.075, 'ACCEPT', () => answerDare(true), buttons), -0.115, -0.245);
const declineBtn = place(terminal.deck, art.makeButton(0.2, 0.075, 'DECLINE', () => answerDare(false), buttons), 0.115, -0.245);
acceptBtn.accent = '#1f3a14'; acceptBtn.draw();
function showWagerButtons(on) { acceptBtn.mesh.visible = declineBtn.mesh.visible = on; }
showWagerButtons(false);

// Mark a piece as logged (green label): the chute's scanner does it as scrap drops in.
function logScrap(s) {
  if (s.logged) return;
  s.logged = true;
  art.drawBarcode(s.canvas, s.code, { gold: s.gold, logged: true });
  s.tex.needsUpdate = true;
  if (G.state === 'wave') G.waveStats.logged++;
}

// ---- Hopper ----
const HOPPER = new THREE.Vector3(-1.9, 0, -0.45);
const hopper = new THREE.Group();
hopper.position.copy(HOPPER);
scene.add(hopper);
// Body: a riveted, banded intake with a flared mouth, scanner bars, a crusher gear and an outflow pipe.
// The opening and outer walls keep the same size, so throwing and collision are unchanged.
{
  const steel = consoleSteel, black = consoleBlack;
  const bx = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); hopper.add(m); return m; };
  const cy = (r, h, x, y, z, mat, seg = 10) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y, z); hopper.add(m); return m; };
  // plinth with hazard striping round the edge
  bx(0.8, 0.07, 0.8, 0, 0.035, 0, darkMetal);
  for (let i = 0; i < 10; i++) {
    const mat = i % 2 ? black : consoleHazard, o = -0.36 + i * 0.08;
    bx(0.08, 0.04, 0.006, o, 0.035, 0.403, mat); bx(0.08, 0.04, 0.006, o, 0.035, -0.403, mat);
    bx(0.006, 0.04, 0.08, 0.403, 0.035, o, mat); bx(0.006, 0.04, 0.08, -0.403, 0.035, o, mat);
  }
  // four walls
  for (const [x, z, w, d] of [[0, -0.27, 0.6, 0.06], [0, 0.27, 0.6, 0.06], [-0.27, 0, 0.06, 0.6], [0.27, 0, 0.06, 0.6]]) bx(w, 0.93, d, x, 0.535, z, darkMetal);
  // corner posts and reinforcing bands with rivets
  for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) bx(0.05, 0.98, 0.05, x, 0.53, z, steel);
  for (const y of [0.22, 0.62, 0.93]) {
    bx(0.62, 0.035, 0.012, 0, y, 0.305, steel); bx(0.62, 0.035, 0.012, 0, y, -0.305, steel);
    bx(0.012, 0.035, 0.62, 0.305, y, 0, steel); bx(0.012, 0.035, 0.62, -0.305, y, 0, steel);
    for (let i = 0; i < 5; i++) { const o = -0.2 + i * 0.1; cy(0.008, 0.01, o, y, 0.313, black, 6).rotation.x = Math.PI / 2; cy(0.008, 0.01, 0.313, y, o, black, 6).rotation.z = Math.PI / 2; cy(0.008, 0.01, -0.313, y, o, black, 6).rotation.z = Math.PI / 2; }
  }
  // flared mouth above the hatch: four sloped plates
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.025), steel);
    plate.position.set(Math.sin(a) * 0.33, 1.07, Math.cos(a) * 0.33);
    plate.rotation.set(0, a, 0, 'YXZ');
    plate.rotateX(-0.45);
    hopper.add(plate);
  }
  bx(0.76, 0.02, 0.025, 0, 1.15, 0.37, consoleHazard);                       // lip warning edge
  // front: vent grate low down, scanner window, cable to the console side
  bx(0.4, 0.14, 0.012, 0, 0.14, 0.31, black);
  for (let i = 0; i < 6; i++) bx(0.38, 0.01, 0.016, 0, 0.085 + i * 0.022, 0.314, steel);
  bx(0.34, 0.1, 0.014, 0, 0.42, 0.31, black);                                 // scanner readout frame
  // outflow pipe from the back down into the floor
  const curve = new THREE.CatmullRomCurve3([[0, 0.5, -0.3], [0, 0.48, -0.48], [0, 0.3, -0.6], [0, 0.0, -0.62]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  hopper.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.08, 10), steel));
  for (const t of [0.15, 0.5, 0.85]) { const p = curve.getPoint(t), ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 6, 14), black); ring.position.copy(p); ring.lookAt(p.clone().add(curve.getTangent(t))); hopper.add(ring); }
  // side hydraulics for the hatch
  for (const side of [-1, 1]) {
    cy(0.03, 0.34, side * 0.335, 0.72, -0.12, black).rotation.x = 0.0;
    bx(0.07, 0.04, 0.07, side * 0.335, 0.53, -0.12, steel);
  }
  // beacon mast
  bx(0.03, 0.3, 0.03, 0.26, 1.27, -0.26, steel);
  cy(0.05, 0.02, 0.26, 1.42, -0.26, black);
  bake(hopper);
}
// crusher gear on the right side: idles, spins hard when it eats
const hopperGear = new THREE.Group();
hopperGear.position.set(0.34, 0.4, 0.05);
hopperGear.rotation.y = Math.PI / 2;
hopper.add(hopperGear);
{
  const gearMat = art.lit({ color: 0x8a6a3a, roughness: 0.4, metalness: 0.85 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 16).rotateX(Math.PI / 2), gearMat);
  hopperGear.add(disc);
  for (let i = 0; i < 12; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.03), gearMat); const a = (i / 12) * Math.PI * 2; t.position.set(Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0); t.rotation.z = a; hopperGear.add(t); }
  for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.036), consoleBlack); sp.rotation.z = (i * Math.PI) / 4; hopperGear.add(sp); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10).rotateX(Math.PI / 2), consoleSteel);
  hopperGear.add(hub);
  bake(hopperGear);
}
const hopperGlowMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
const hopperGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.48).rotateX(-Math.PI / 2), hopperGlowMat);
hopperGlow.position.y = 0.85;
hopper.add(hopperGlow);
// Sliding hatch: opens when you bring scrap near; a scanner in the chute reads the barcode as it drops in
const HATCH_Y = 1.0;
const hatch = { open: 0, doors: [] };
const hatchMat = art.lit({ color: 0x5a4a40, roughness: 0.5, metalness: 0.8 });
for (const side of [-1, 1]) {
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.025, 0.5), hatchMat);
  door.position.set(side * 0.125, HATCH_Y, 0);
  door.userData.side = side;
  hopper.add(door);
  hatch.doors.push(door);
}
const lampMat = new THREE.MeshBasicMaterial({ color: 0xff1a0a });
const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), lampMat);
lamp.position.set(0.26, 1.46, -0.26);
hopper.add(lamp);
// the chute scanner: emitters on two sides of the throat with a laser line between them
for (const side of [-1, 1]) {
  const em = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.12), consoleBlack);
  em.position.set(side * 0.29, 1.05, 0);
  hopper.add(em);
}
const scanLaser = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.006, 0.006), hopperGlowMat);
scanLaser.position.y = 1.05;
hopper.add(scanLaser);
const scanReadout = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.06), hopperGlowMat);
scanReadout.position.set(0, 0.42, 0.318);
hopper.add(scanReadout);
const hopperSign = art.makeScreen(0.5, 0.14, 256, 72);
{
  const g = hopperSign.ctx;
  g.fillStyle = '#140605'; g.fillRect(0, 0, 256, 72);
  g.fillStyle = '#ff8a4a'; g.font = 'bold 40px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('FEED ME', 128, 38);
  hopperSign.refresh();
}
hopperSign.mesh.position.set(0, 0.77, 0.313);
hopper.add(hopperSign.mesh);
hopper.lookAt(0, 0, 0);

function inHopper(p) {
  return Math.abs(p.x - HOPPER.x) < 0.36 && Math.abs(p.z - HOPPER.z) < 0.36 && p.y > 0.6 && p.y < 1.6;
}

// ---- Shop ----
const shop = makeConsole(1.0, -1.25, 'REQUISITIONS', 0xffb030);
const shopScreen = art.makeScreen(0.66, 0.1, 512, 78);
shopScreen.mesh.position.set(0, 0.255, 0.017);
shop.deck.add(shopScreen.mesh);
function price(base) { return Math.round(base * ledger.priceFactor()); }
// Weapon rack: one card per gun with a little model of it, its stats and a single BUY / EQUIP button
const SHOP_GUNS = ['pistol', 'shotgun', 'rifle'];
const cardGlow = new THREE.MeshBasicMaterial({ color: 0x5a2a10 });
const cardBack = new THREE.MeshBasicMaterial({ color: 0x1e0f0a });
const cardGlowOn = new THREE.MeshBasicMaterial({ color: 0xffb030 });
const shopCards = {};
SHOP_GUNS.forEach((w, i) => {
  const x = -0.235 + i * 0.235;
  const card = new THREE.Group();
  card.position.set(x, 0.065, 0.016);
  shop.deck.add(card);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.215, 0.004), cardBack);
  card.add(back);
  const frame = [];
  for (const [fw, fh, fx, fy] of [[0.215, 0.006, 0, 0.105], [0.215, 0.006, 0, -0.105], [0.006, 0.215, -0.105, 0], [0.006, 0.215, 0.105, 0]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.006), cardGlow);
    f.position.set(fx, fy, 0.002);
    card.add(f); frame.push(f);
  }
  const label = art.makeScreen(0.2, 0.06, 256, 77);
  label.mesh.position.set(0, -0.07, 0.004);
  card.add(label.mesh);
  const btn = art.makeButton(0.2, 0.07, '', () => shopCardPress(w), buttons);
  btn.local = true; // equipping is yours; buying asks the host
  place(shop.deck, btn, x, -0.1);
  shopCards[w] = { card, frame, label, btn, display: null };
});
function shopCardPress(w) {
  if (G.owned[w]) { equip(w); return; }
  if (IS_CLIENT()) { net.send({ t: 'buy', item: w }); return; } // the host spends the shared credits
  buy(w);
}
// the gun models are built later in the file, so the little display copies are added once they exist
function buildShopDisplays() {
  for (const w of SHOP_GUNS) {
    const d = models[w].group.clone();
    d.visible = true;
    const glowCopies = new Map();                   // display copies glow softly so they read on the dark card
    d.traverse(o => {
      o.visible = true;
      if (!o.isMesh) return;
      if (!glowCopies.has(o.material)) {
        const m = o.material.clone();
        if (m.emissive) m.emissive.copy(m.color).multiplyScalar(0.55).add(new THREE.Color(0x140a06));
        glowCopies.set(o.material, m);
      }
      o.material = glowCopies.get(o.material);
    });
    const box3 = new THREE.Box3().setFromObject(d), size = box3.getSize(new THREE.Vector3());
    d.scale.setScalar(Math.min(0.18 / Math.max(size.z, 0.01), 0.1 / Math.max(size.y, 0.01)));
    d.rotation.set(0, Math.PI / 2, 0);             // lying on its side, muzzle to the left
    const holder = new THREE.Group();
    holder.add(d);
    const c = new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3());
    d.position.sub(c);
    holder.position.set(0, 0.035, 0.03);
    shopCards[w].card.add(holder);
    shopCards[w].display = holder;
  }
}
const repairBtn = place(shop.deck, art.makeButton(0.165, 0.07, '', () => buy('repair'), buttons), -0.27, -0.235);
const buyButtons = { repair: repairBtn };
const upgradeButtons = {};
['damage', 'rate', 'mag'].forEach((u, i) => {
  upgradeButtons[u] = place(shop.deck, art.makeButton(0.165, 0.07, '', () => buyUpgrade(u), buttons), -0.09 + i * 0.18, -0.235);
});

let shopTimer = 0;
function drawShop() {
  const g = shopScreen.ctx;
  g.fillStyle = '#080302'; g.fillRect(0, 0, 512, 78);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = '#ffd8c0'; g.font = 'bold 40px monospace';
  g.fillText(`${G.credits} CR`, 14, 40);
  g.textAlign = 'right'; g.fillStyle = '#9a6a5a'; g.font = '17px monospace';
  g.fillText(`SCRAP PAYS x${ledger.payout().toFixed(2)}`, 498, 26);
  g.fillText(`PRICES x${ledger.priceFactor().toFixed(2)}`, 498, 52);
  shopScreen.refresh();
  for (const w of SHOP_GUNS) {
    const c = shopCards[w], spec = WEAPONS[w], owned = !!G.owned[w], on = G.weapon === w, cost = price(spec.price);
    const l = c.label.ctx;
    l.fillStyle = '#0c0504'; l.fillRect(0, 0, 256, 77);
    l.textAlign = 'center'; l.textBaseline = 'middle';
    l.fillStyle = on ? '#ffcf6a' : '#ffd8c0'; l.font = 'bold 30px monospace';
    l.fillText(spec.name, 128, 22);
    l.fillStyle = '#9a6a5a'; l.font = '17px monospace';
    const kind = spec.pellets > 1 ? `${spec.pellets} PELLETS` : spec.auto ? 'FULL AUTO' : 'SEMI';
    l.fillText(`${kind}  ${w === 'shotgun' ? 'TUBE' : 'MAG'} ${magSize(w)}`, 128, 56);
    c.label.refresh();
    for (const f of c.frame) f.material = on ? cardGlowOn : cardGlow;
    c.btn.accent = on ? '#3a2a08' : owned ? '#1f3a14' : '#5a1408';
    c.btn.set(on ? 'EQUIPPED' : owned ? 'EQUIP' : `BUY ${cost}`, on ? false : owned || G.credits >= cost);
  }
  repairBtn.set(`REPAIR ${price(REPAIR.price)}`, G.health < G.maxHealth && G.credits >= price(REPAIR.price));
  for (const [u, spec] of Object.entries(UPGRADES)) {
    const lvl = G.upgrades[u], cost = price(spec.base * (lvl + 1));
    const pips = '▮'.repeat(lvl) + '▯'.repeat(spec.max - lvl);
    upgradeButtons[u].set(lvl >= spec.max ? `${spec.name} ${pips}` : `${spec.name} ${pips} ${cost}`, lvl < spec.max && G.credits >= cost);
  }
}

function buyUpgrade(u) {
  if (actingPlayer) { remoteUpgrade(actingPlayer, u); return; }
  const spec = UPGRADES[u], lvl = G.upgrades[u], cost = price(spec.base * (lvl + 1));
  if (lvl >= spec.max || G.credits < cost) return;
  G.credits -= cost;
  G.upgrades[u]++;
  tone(330, 0.15, 0.15); setTimeout(() => tone(660, 0.2, 0.15), 120);
  ledger.observe('bought', { item: spec.label });
  drawShop(); drawTerminal();
}

function buy(item) {
  if (actingPlayer) { remoteBuy(actingPlayer, item); return; }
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
// Weapons: magazines, chambers, slides, a pump action and two-handed aim
// =====================================================================
const gun = new THREE.Group();       // follows the right hand, or both hands when steadied
const gunKick = new THREE.Group();   // visual recoil only
gun.add(gunKick);
const gunMat = art.lit({ color: 0x6a625c, roughness: 0.35, metalness: 0.8 });
const gunDark = art.lit({ color: 0x2e2a28, roughness: 0.7, metalness: 0.35 });
const gunWood = art.lit({ color: 0x4a2a18, roughness: 0.8, metalness: 0.1 });
const brassMat = art.lit({ color: 0xc8a040, roughness: 0.35, metalness: 0.9 });
const shellMat = art.lit({ color: 0x9a1a10, roughness: 0.6, metalness: 0.2 });
const sightMat = new THREE.MeshBasicMaterial({ color: 0xff4a1a });
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function box(w, h, d, x, y, z, mat, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function cyl(r, len, x, y, z, mat, parent) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12).rotateX(Math.PI / 2), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const gripMat = art.lit({ color: 0x1c1a19, roughness: 0.95, metalness: 0.05 });   // rubberised grips
const rustMat = art.lit({ color: 0x7a3418, roughness: 0.85, metalness: 0.3 });     // Works-red paint, worn
const steelMat = art.lit({ color: 0x9a948c, roughness: 0.25, metalness: 0.95 });   // bright wear and bolts
const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb040 });                  // tritium / optic dots
const lensMat = new THREE.MeshBasicMaterial({ color: 0x3a0a06 });
function tube(r1, r2, len, x, y, z, mat, parent, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function band(r, x, y, z, mat, parent, t = 0.003) {   // a band around something round
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 5, 14), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
// A pistol grip built upright, then raked back as one piece so its wraps and backstrap sit flush.
// rake > 0 tilts the bottom toward the shooter, like a real grip.
function gripPiece(parent, x, y, z, rake, w, h, d, ridges, strapMat) {
  const gp = new THREE.Group();
  gp.position.set(x, y, z);
  gp.rotation.x = -rake;
  parent.add(gp);
  box(w, h, d, 0, 0, 0, gripMat, gp);
  for (let i = 0; i < ridges; i++) box(w + 0.002, 0.005, d + 0.002, 0, h * 0.32 - i * (h * 0.64 / Math.max(1, ridges - 1)), 0, gunDark, gp);
  if (strapMat) box(w * 0.75, h * 0.92, 0.005, 0, 0, d / 2 + 0.002, strapMat, gp);
  box(w + 0.004, 0.008, d + 0.004, 0, -h / 2, 0, gunDark, gp);   // bottom cap
  bake(gp);
  return gp;
}
// Merge the plain meshes under a group into one mesh per material: lots of detail, few draw calls.
function bake(group, skip = []) {
  const byMat = new Map();
  for (const c of [...group.children]) {
    if (!c.isMesh || skip.includes(c)) continue;
    c.updateMatrix();
    const geo = c.geometry.clone().applyMatrix4(c.matrix);
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!byMat.has(c.material)) byMat.set(c.material, []);
    byMat.get(c.material).push(g);
    group.remove(c);
  }
  for (const [mat, geos] of byMat) group.add(new THREE.Mesh(mergeGeometries(geos), mat));
}

// Each model is laid out so its pistol grip sits where your hand is.
// Interaction points are in the model's own coordinates.

// Pistol: a heavy Works-issue sidearm. Ported slide, compensator, under-rail light, wrapped grip.
function buildPistol() {
  const g = new THREE.Group();
  const slide = new THREE.Group();
  g.add(slide);
  // slide: lower body, a bevelled top, and a window up front where the barrel shows through
  const bevelTop = (z0, z1, mat = gunMat) => {    // a 3 cm wide top piece with chamfered edges, y 0.015 to 0.027
    const sh = new THREE.Shape();
    sh.moveTo(-0.015, 0); sh.lineTo(0.015, 0); sh.lineTo(0.015, 0.007); sh.lineTo(0.01, 0.012); sh.lineTo(-0.01, 0.012); sh.lineTo(-0.015, 0.007); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, 0.015, z0);
    slide.add(m);
    return m;
  };
  box(0.03, 0.018, 0.19, 0, 0.006, -0.005, gunMat, slide);                 // lower body
  bevelTop(-0.035, 0.09);                                                   // rear top
  bevelTop(-0.1, -0.085);                                                   // nose
  box(0.003, 0.008, 0.05, 0.0135, 0.019, -0.06, gunMat, slide);            // window side walls
  box(0.003, 0.008, 0.05, -0.0135, 0.019, -0.06, gunMat, slide);
  cyl(0.0085, 0.05, 0, 0.016, -0.06, steelMat, slide);                      // barrel, seen through the window
  for (let i = 0; i < 7; i++) box(0.0304, 0.016, 0.0022, 0, 0.007, 0.05 + i * 0.006, gunDark, slide); // rear grip grooves
  for (let i = 0; i < 3; i++) box(0.0304, 0.016, 0.0022, 0, 0.007, -0.03 + i * 0.006, gunDark, slide); // front grip grooves
  box(0.001, 0.009, 0.03, 0.0152, 0.019, 0.02, gunDark, slide);            // ejection port
  box(0.0005, 0.005, 0.022, 0.0158, 0.019, 0.02, brassMat, slide);         // a round sitting in the chamber
  box(0.004, 0.008, 0.005, 0, 0.031, -0.09, gunDark, slide);               // front sight
  box(0.0025, 0.0025, 0.001, 0, 0.033, -0.087, glowMat, slide);            // its dot faces you
  box(0.024, 0.008, 0.007, 0, 0.031, 0.082, gunDark, slide);               // rear sight
  box(0.0025, 0.0025, 0.001, -0.007, 0.032, 0.086, glowMat, slide);
  box(0.0025, 0.0025, 0.001, 0.007, 0.032, 0.086, glowMat, slide);
  // frame
  box(0.028, 0.02, 0.15, 0, -0.012, 0.0, gunDark, g);
  box(0.024, 0.012, 0.07, 0, -0.026, -0.04, gunDark, g);                   // dust cover
  for (let i = 0; i < 3; i++) box(0.026, 0.003, 0.008, 0, -0.033, -0.065 + i * 0.016, gunMat, g); // rail slots
  box(0.022, 0.018, 0.04, 0, -0.04, -0.05, gripMat, g);                    // weapon light
  tube(0.009, 0.009, 0.004, 0, -0.04, -0.071, steelMat, g, 10);
  const lamp = tube(0.007, 0.007, 0.002, 0, -0.04, -0.0735, glowMat, g, 10);
  tube(0.011, 0.011, 0.03, 0, 0.012, -0.112, gunDark, g, 8);               // compensator
  box(0.004, 0.009, 0.004, 0, 0.022, -0.106, gunDark, g);                  // its ports
  box(0.004, 0.009, 0.004, 0, 0.022, -0.118, gunDark, g);
  // grip: wrapped, with a beavertail and a red backstrap
  const grip = gripPiece(g, 0, -0.07, 0.07, 0.22, 0.03, 0.105, 0.045, 5, rustMat);
  box(0.026, 0.008, 0.03, 0, 0.0, 0.085, gunDark, g);                      // beavertail
  box(0.006, 0.014, 0.008, 0, 0.012, 0.092, steelMat, g);                  // hammer
  box(0.006, 0.006, 0.042, 0, -0.046, 0.014, gunDark, g);                  // trigger guard
  box(0.006, 0.022, 0.006, 0, -0.035, -0.006, gunDark, g);
  box(0.005, 0.02, 0.006, 0, -0.03, 0.028, steelMat, g);                   // trigger
  box(0.004, 0.008, 0.012, 0.016, -0.004, 0.045, steelMat, g);             // slide stop
  box(0.004, 0.006, 0.008, 0.016, -0.016, 0.062, rustMat, g);              // mag release
  cyl(0.003, 0.004, 0.0155, -0.012, -0.02, steelMat, g);                   // pins
  cyl(0.003, 0.004, 0.0155, -0.012, 0.03, steelMat, g);
  const mag = new THREE.Group();
  mag.position.set(0, -0.075, 0.071);
  mag.rotation.x = -0.22;
  g.add(mag);
  box(0.022, 0.1, 0.034, 0, 0, 0, gunDark, mag);
  box(0.023, 0.06, 0.002, 0, 0.005, 0.0175, steelMat, mag);                // witness strip
  box(0.012, 0.006, 0.02, 0, 0.051, -0.004, brassMat, mag);                // top round
  box(0.027, 0.01, 0.042, 0, -0.053, 0.001, rustMat, mag);                 // extended base pad
  bake(slide); bake(mag); bake(g, [slide, mag, lamp, grip]);
  return {
    group: g, cycler: slide, cyclerBase: 0, travel: 0.035, mag, magwell: V3(0, -0.13, 0.085),
    grabs: [['cycle', V3(0, 0.012, 0.075), 0.13]], muzzle: -0.13, boreY: 0.012, ejectZ: 0.02,
  };
}

// Shotgun: a riot pump with a vented heat shield, side-saddle shells and a wooden pump.
function buildShotgun() {
  const g = new THREE.Group();
  g.position.z = -0.12;
  box(0.048, 0.06, 0.16, 0, 0, 0.1, gunMat, g);                             // receiver
  box(0.044, 0.012, 0.15, 0, 0.034, 0.1, gunDark, g);                       // top rail
  for (let i = 0; i < 6; i++) box(0.046, 0.004, 0.006, 0, 0.041, 0.035 + i * 0.024, gunMat, g);
  box(0.003, 0.025, 0.05, 0.025, 0.005, 0.1, gunDark, g);                   // ejection port
  box(0.003, 0.03, 0.06, -0.025, -0.012, 0.1, rustMat, g);                  // red side plate
  for (let i = 0; i < 4; i++) {                                             // side saddle with spare shells
    box(0.006, 0.026, 0.016, -0.028, 0.004, 0.06 + i * 0.022, gunDark, g);
    cyl(0.0085, 0.044, -0.034, 0.004, 0.06 + i * 0.022, shellMat, g).rotation.set(Math.PI / 2, 0, 0);
    cyl(0.009, 0.008, -0.034, -0.018, 0.06 + i * 0.022, brassMat, g).rotation.set(Math.PI / 2, 0, 0);
  }
  cyl(0.012, 0.52, 0, 0.014, -0.24, gunMat, g);                             // barrel
  const shield = tube(0.019, 0.019, 0.28, 0, 0.02, -0.2, gunDark, g, 10);   // heat shield
  shield.scale.set(1, 0.85, 1);
  for (let i = 0; i < 7; i++) box(0.04, 0.008, 0.016, 0, 0.034, -0.32 + i * 0.04, gunMat, g); // vents
  tube(0.016, 0.014, 0.04, 0, 0.014, -0.49, gunDark, g, 10);                // choke / breacher
  for (let i = 0; i < 4; i++) box(0.004, 0.012, 0.008, (i % 2 ? 1 : -1) * 0.012, i < 2 ? 0.024 : 0.004, -0.505, gunDark, g);
  cyl(0.011, 0.4, 0, -0.014, -0.18, gunDark, g);                            // magazine tube
  tube(0.013, 0.013, 0.025, 0, -0.014, -0.39, steelMat, g, 10);             // tube cap
  band(0.016, 0, 0, -0.42, steelMat, g, 0.004).scale.set(1, 1.4, 1);        // barrel clamp
  box(0.006, 0.006, 0.006, 0, 0.03, -0.49, sightMat, g);                    // bead sight
  box(0.012, 0.016, 0.01, 0, 0.042, -0.13, gunDark, g);                     // ghost-ring rear
  band(0.006, 0, 0.056, -0.13, steelMat, g, 0.0018);
  const pump = new THREE.Group();
  pump.position.set(0, -0.014, -0.16);
  g.add(pump);
  box(0.05, 0.045, 0.15, 0, 0, 0, gunWood, pump);
  box(0.054, 0.01, 0.15, 0, -0.022, 0, gunWood, pump);                      // finger ridge
  for (let i = 0; i < 6; i++) box(0.053, 0.004, 0.008, 0, 0.004, -0.06 + i * 0.024, gunDark, pump); // grooves
  box(0.04, 0.012, 0.02, 0, 0.0, 0.08, gunDark, pump);                      // action bar collar
  const grip = gripPiece(g, 0, -0.07, 0.2, 0.35, 0.032, 0.1, 0.045, 4, null);
  box(0.006, 0.006, 0.05, 0, -0.045, 0.14, gunDark, g);                     // trigger guard
  box(0.006, 0.02, 0.006, 0, -0.035, 0.15, steelMat, g);                    // trigger
  box(0.008, 0.008, 0.012, 0, 0.034, 0.18, rustMat, g);                     // tang safety
  // stock: one solid piece of wood with a real side profile (narrow wrist, deeper at the shoulder)
  const prof = new THREE.Shape();              // drawn side-on: x = along the gun (z), y = up
  prof.moveTo(0.172, 0.028);                    // top, against the receiver
  prof.lineTo(0.3, 0.022);                      // comb
  prof.lineTo(0.462, 0.016);                    // heel
  prof.lineTo(0.462, -0.09);                    // toe
  prof.lineTo(0.3, -0.05);                      // belly
  prof.lineTo(0.245, -0.034);                   // wrist, behind the grip
  prof.lineTo(0.172, -0.03);
  prof.closePath();
  const stockGeo = new THREE.ExtrudeGeometry(prof, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1, curveSegments: 1 });
  stockGeo.translate(0, 0, -0.018).rotateY(-Math.PI / 2);
  const stock = new THREE.Mesh(stockGeo, gunWood);
  g.add(stock);
  box(0.03, 0.03, 0.012, 0, -0.001, 0.174, gunDark, g);                    // receiver end cap
  box(0.046, 0.11, 0.022, 0, -0.037, 0.474, gripMat, g);                    // recoil pad
  for (let i = 0; i < 5; i++) box(0.047, 0.004, 0.024, 0, -0.08 + i * 0.021, 0.474, gunDark, g);
  cyl(0.004, 0.02, 0, -0.08, 0.42, steelMat, g).rotation.set(0, 0, Math.PI / 2); // sling swivel under the toe
  bake(pump); bake(g, [pump, grip]);
  return {
    group: g, pump, pumpBase: -0.16, pumpTravel: 0.08, port: V3(0, -0.04, 0.1),
    grabs: [['pump', V3(0, -0.014, -0.16), 0.15]], muzzle: -0.52, boreY: 0.014, ejectZ: 0.1,
  };
}

// Rifle: a battle carbine with a ribbed handguard, a red-dot optic, an angled foregrip and an adjustable stock.
function buildRifle() {
  const g = new THREE.Group();
  g.position.z = -0.05;
  box(0.045, 0.034, 0.22, 0, 0.013, 0.06, gunMat, g);                       // upper receiver
  box(0.042, 0.03, 0.15, 0, -0.018, 0.08, gunDark, g);                      // lower receiver
  box(0.044, 0.024, 0.06, 0, -0.035, 0.0, gunDark, g);                      // magwell flare
  box(0.003, 0.02, 0.05, 0.023, 0.008, 0.04, gunDark, g);                   // ejection port
  box(0.004, 0.016, 0.03, 0.0235, 0.008, 0.075, steelMat, g);               // forward assist
  box(0.004, 0.012, 0.016, -0.023, -0.014, 0.055, rustMat, g);              // bolt catch
  box(0.006, 0.01, 0.016, -0.024, -0.012, 0.11, rustMat, g);                // selector
  for (let i = 0; i < 9; i++) box(0.036, 0.006, 0.006, 0, 0.033, -0.02 + i * 0.022, gunDark, g); // top rail
  // handguard: octagonal tube with cooling slots
  const hg = tube(0.027, 0.027, 0.26, 0, 0.002, -0.18, gunDark, g, 8);
  hg.rotation.z = Math.PI / 8;
  for (let i = 0; i < 5; i++) {
    box(0.058, 0.01, 0.026, 0, 0.002, -0.28 + i * 0.05, gunMat, g);          // side slots
    box(0.008, 0.058, 0.026, 0, 0.002, -0.28 + i * 0.05, gunMat, g);         // top/bottom slots
  }
  for (let i = 0; i < 6; i++) box(0.036, 0.005, 0.016, 0, 0.031, -0.29 + i * 0.04, gunMat, g); // rail
  cyl(0.009, 0.18, 0, 0.004, -0.4, gunMat, g);                              // barrel
  band(0.011, 0, 0.004, -0.36, steelMat, g, 0.003);                         // gas block
  box(0.02, 0.022, 0.02, 0, 0.012, -0.36, gunDark, g);
  tube(0.014, 0.016, 0.05, 0, 0.004, -0.5, gunDark, g, 8);                  // muzzle brake
  for (let i = 0; i < 3; i++) box(0.034, 0.006, 0.006, 0, 0.004, -0.515 + i * 0.013, gunMat, g);
  box(0.012, 0.03, 0.012, 0, 0.045, -0.27, gunDark, g);                     // folding front sight
  box(0.004, 0.006, 0.004, 0, 0.062, -0.27, sightMat, g);
  // red-dot optic on the receiver rail
  box(0.03, 0.01, 0.05, 0, 0.041, 0.04, gunDark, g);                        // mount
  const body = tube(0.017, 0.017, 0.06, 0, 0.062, 0.04, gunDark, g, 12);
  band(0.017, 0, 0.062, 0.071, gunMat, g, 0.003);
  band(0.017, 0, 0.062, 0.009, gunMat, g, 0.003);
  box(0.012, 0.012, 0.016, 0.019, 0.062, 0.04, gunDark, g);                 // adjustment turret
  box(0.012, 0.012, 0.012, 0, 0.081, 0.04, gunDark, g);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 14), lensMat);
  lens.position.set(0, 0.062, 0.0705); g.add(lens);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 8), glowMat);
  dot.position.set(0, 0.062, 0.0712); g.add(dot);
  box(0.03, 0.025, 0.03, 0, 0.045, 0.14, gunDark, g);                       // rear sight
  const handle = box(0.034, 0.012, 0.02, 0, 0.036, 0.16, gunMat, g);       // charging handle
  box(0.04, 0.008, 0.012, 0, 0, 0.008, rustMat, handle);                    // its latch, so it reads as a handle
  // angled foregrip under the handguard
  const fg = box(0.024, 0.02, 0.06, 0, -0.035, -0.22, gripMat, g);
  fg.rotation.x = -0.35;
  const grip = gripPiece(g, 0, -0.07, 0.13, 0.3, 0.03, 0.1, 0.04, 4, null);
  box(0.006, 0.006, 0.05, 0, -0.042, 0.075, gunDark, g);                    // trigger guard
  box(0.006, 0.02, 0.006, 0, -0.035, 0.085, steelMat, g);                   // trigger
  // adjustable stock on a buffer tube
  cyl(0.013, 0.16, 0, 0.0, 0.25, gunMat, g);
  band(0.014, 0, 0, 0.18, steelMat, g, 0.004);
  box(0.04, 0.06, 0.14, 0, -0.012, 0.32, gunDark, g);
  box(0.034, 0.018, 0.1, 0, 0.026, 0.32, gripMat, g);                       // cheek weld
  box(0.044, 0.08, 0.02, 0, -0.015, 0.395, gripMat, g);                     // butt pad
  box(0.042, 0.004, 0.08, 0, -0.045, 0.31, rustMat, g);                     // adjustment lever
  bake(g, [handle, grip]);
  const mag = new THREE.Group();
  mag.position.set(0, -0.08, 0.0);
  mag.rotation.x = 0.08;                                                    // the bottom sweeps toward the muzzle
  g.add(mag);
  // a curved "banana" magazine: straight top half, lower half bent forward
  box(0.028, 0.07, 0.055, 0, 0.03, 0, gunMat, mag);
  box(0.03, 0.006, 0.05, 0, 0.045, 0, gunDark, mag);                        // ribs
  box(0.03, 0.006, 0.05, 0, 0.015, 0, gunDark, mag);
  box(0.012, 0.006, 0.028, 0, 0.068, -0.005, brassMat, mag);                // top round
  const lower = new THREE.Group();
  lower.position.set(0, -0.005, 0);
  lower.rotation.x = 0.22;
  mag.add(lower);
  box(0.028, 0.066, 0.055, 0, -0.031, 0, gunMat, lower);
  box(0.03, 0.006, 0.05, 0, -0.015, 0, gunDark, lower);
  box(0.03, 0.006, 0.05, 0, -0.045, 0, gunDark, lower);
  box(0.032, 0.012, 0.06, 0, -0.068, 0.002, rustMat, lower);                // base plate
  bake(lower); bake(mag, [lower]);
  return {
    group: g, cycler: handle, cyclerBase: 0.16, travel: 0.05, mag, magwell: V3(0, -0.15, -0.02),
    grabs: [['cycle', V3(0, 0.036, 0.165), 0.11], ['handguard', V3(0, 0, -0.18), 0.14]],
    muzzle: -0.53, boreY: 0.004, ejectZ: 0.04,
  };
}

const models = { pistol: buildPistol(), shotgun: buildShotgun(), rifle: buildRifle() };
buildShopDisplays();
for (const [name, m] of Object.entries(models)) { m.group.visible = name === G.weapon; gunKick.add(m.group); }

const flash = new THREE.Sprite(new THREE.SpriteMaterial({
  map: art.glowTexture('rgba(255,200,120,1)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
}));
flash.scale.setScalar(0.18);
flash.visible = false;
gunKick.add(flash);
function placeFlash() {
  const m = models[G.weapon];
  flash.position.set(0, m.boreY, m.group.position.z + m.muzzle);
}
placeFlash();

const gunState = () => G.guns[G.weapon];
function ammoText() {
  const st = gunState(), ch = st.chamber === 'live' ? 1 : 0;
  return G.weapon === 'shotgun' ? `${st.tube}+${ch}` : `${st.mag ?? '--'}+${ch}`;
}

function equip(w) {
  if (!G.owned[w]) return;
  G.weapon = w;
  for (const [name, m] of Object.entries(models)) m.group.visible = name === w;
  for (const h of hands) { h.gunGrab = null; if (h.item) dropItem(h); }
  placeFlash();
  tone(200, 0.06, 0.1);
  drawShop();
}

// ---- Loose physical bits: brass, shotgun shells, dropped magazines ----
const casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.02, 8);
const shellGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10);
const loose = [];
function addLoose(mesh, vel, life, sound) {
  scene.add(mesh);
  const spin = V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(20);
  loose.push({ mesh, vel, spin, life, sound, bounces: 0 });
}
function ejectCasing(live) {
  const m = models[G.weapon], shell = G.weapon === 'shotgun';
  m.group.updateWorldMatrix(true, false);
  const mesh = new THREE.Mesh(shell ? shellGeo : casingGeo, shell ? shellMat : brassMat);
  mesh.position.copy(m.group.localToWorld(V3(0.03, 0.02, m.ejectZ)));
  const vel = V3(1, 0, 0).transformDirection(m.group.matrixWorld).multiplyScalar(1.3 + Math.random() * 0.6);
  vel.y += 1.1 + Math.random() * 0.5;
  addLoose(mesh, vel, live ? 3 : 2.5, shell ? 'shell' : 'brass');
}
function dropMag() {
  const m = models[G.weapon];
  m.mag.updateWorldMatrix(true, true);
  const mesh = m.mag.clone();
  m.mag.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.visible = true;
  addLoose(mesh, V3(0, -0.6, 0), 3, 'mag');
}
function updateLoose(dt) {
  for (const l of [...loose]) {
    l.life -= dt;
    l.vel.y -= GRAVITY * dt;
    l.mesh.position.addScaledVector(l.vel, dt);
    l.mesh.rotation.x += l.spin.x * dt;
    l.mesh.rotation.y += l.spin.y * dt;
    l.mesh.rotation.z += l.spin.z * dt;
    if (l.mesh.position.y < 0.01) {
      l.mesh.position.y = 0.01;
      if (l.vel.y < -0.5 && l.bounces < 3) {
        l.bounces++;
        if (l.sound === 'brass') tone(3200 + Math.random() * 900, 0.05, 0.04, 'triangle');
        else noise(l.sound === 'mag' ? 500 : 900, 0.07, 0.15);
      }
      l.vel.y = Math.abs(l.vel.y) * 0.35;
      l.vel.x *= 0.6; l.vel.z *= 0.6;
      l.spin.multiplyScalar(0.6);
    }
    if (l.life <= 0) { scene.remove(l.mesh); loose.splice(loose.indexOf(l), 1); }
  }
}

// ---- Actions ----
function cycleSound(back) { noise(back ? 2500 : 3500, 0.05, 0.25); tone(back ? 260 : 420, 0.05, 0.1, 'square'); }
function chamberFromMag(st) {
  if (st.mag > 0) { st.mag--; st.chamber = 'live'; st.locked = false; }
  else { st.chamber = null; st.locked = st.mag === 0; } // follower locks the slide on an empty mag
}
// Rack the slide / charging handle by hand
function rackBack() {
  const st = gunState();
  if (st.chamber) { ejectCasing(st.chamber === 'live'); st.chamber = null; }
  cycleSound(true);
  pulse(supportHand(), 0.4, 30);
}
function rackForward() {
  chamberFromMag(gunState());
  cycleSound(false);
  pulse(supportHand(), 0.4, 30);
}
// B: slide stop / bolt release
function slideRelease() {
  const st = gunState();
  if (G.weapon === 'shotgun' || !st.locked || !(st.mag > 0)) return;
  chamberFromMag(st);
  cycleSound(false);
  pulse(rightHand(), 0.5, 40);
}
// B: one-button shortcut. Releases a locked slide, racks the pistol/rifle, or pumps the shotgun.
function rackShortcut() {
  if (G.weapon === 'shotgun') { pumpBack(); pumpForward(); pulse(rightHand(), 0.5, 40); return; }
  if (gunState().locked) { slideRelease(); return; }
  rackBack(); rackForward();
  pulse(rightHand(), 0.5, 40);
}
// A: magazine release
function magRelease() {
  const st = gunState();
  if (G.weapon === 'shotgun' || st.mag === null) return;
  dropMag();
  st.mag = null;
  tone(900, 0.03, 0.1); noise(2000, 0.04, 0.15);
  pulse(rightHand(), 0.3, 25);
}
// Shotgun pump
function pumpBack() {
  const st = G.guns.shotgun;
  if (st.chamber) { ejectCasing(st.chamber === 'live'); st.chamber = null; }
  cycleSound(true);
}
function pumpForward() {
  const st = G.guns.shotgun;
  if (!st.chamber && st.tube > 0) { st.tube--; st.chamber = 'live'; }
  cycleSound(false);
}
// Desktop shortcut (R): fully load the current gun
function quickReload() {
  const st = gunState();
  if (G.weapon === 'shotgun') { st.tube = magSize('shotgun'); if (st.chamber !== 'live') st.chamber = 'live'; }
  else { st.mag = magSize(G.weapon); if (st.chamber !== 'live') chamberFromMag(st); }
  cycleSound(false);
}

// ---- Ammo pouch on your left hip ----
const belt = new THREE.Group();
belt.visible = false;
scene.add(belt);
box(0.11, 0.13, 0.05, 0, 0, 0, gunDark, belt);
box(0.115, 0.02, 0.055, 0, 0.055, 0, gunMat, belt);
const pouchMags = new THREE.Group();
belt.add(pouchMags);
box(0.025, 0.04, 0.035, -0.025, 0.08, 0, gunMat, pouchMags);
box(0.025, 0.04, 0.035, 0.025, 0.08, 0, gunMat, pouchMags);
const pouchShells = new THREE.Group();
belt.add(pouchShells);
for (let i = 0; i < 4; i++) {
  const sh = new THREE.Mesh(shellGeo, shellMat);
  sh.position.set(-0.036 + i * 0.024, 0.085, 0);
  pouchShells.add(sh);
}
const beltWorld = new THREE.Vector3(), beltFwd = new THREE.Vector3(), beltRight = new THREE.Vector3();
function updateBelt() {
  belt.visible = renderer.xr.isPresenting;
  if (!belt.visible) return;
  camera.getWorldPosition(camWorld);
  camera.getWorldDirection(beltFwd);
  beltFwd.y = 0;
  if (beltFwd.lengthSq() < 0.001) beltFwd.set(0, 0, -1);
  beltFwd.normalize();
  beltRight.crossVectors(beltFwd, THREE.Object3D.DEFAULT_UP);
  belt.position.copy(camWorld).addScaledVector(beltFwd, 0.05).addScaledVector(beltRight, -0.22);
  belt.position.y = camWorld.y - 0.62;
  belt.rotation.y = Math.atan2(-beltFwd.x, -beltFwd.z);
  beltWorld.copy(belt.position);
  pouchMags.visible = G.weapon !== 'shotgun';
  pouchShells.visible = G.weapon === 'shotgun';
}

// ---- Left hand: ammo items and gun parts ----
function supportHand() { return hands.find(h => h.inputSource && h.side !== 'right'); }
const itemWorld = new THREE.Vector3(), localHand = new THREE.Vector3();
function giveItem(hand) {
  let mesh;
  if (G.weapon === 'shotgun') {
    mesh = new THREE.Group();
    const body = new THREE.Mesh(shellGeo, shellMat);
    mesh.add(body);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 10), brassMat);
    base.position.y = -0.03;
    mesh.add(base);
  } else {
    mesh = models[G.weapon].mag.clone();
    mesh.rotation.set(0, 0, 0);
    mesh.visible = true;
  }
  mesh.position.set(0, -0.01, -0.03);
  hand.grip.add(mesh);
  hand.item = { type: G.weapon === 'shotgun' ? 'shell' : 'mag', weapon: G.weapon, mesh };
  noise(1200, 0.08, 0.1);
  pulse(hand, 0.3, 25);
}
function dropItem(hand) {
  const it = hand.item;
  hand.item = null;
  if (!it) return;
  scene.attach(it.mesh);
  addLoose(it.mesh, V3(0, 0, 0), 2.5, it.type === 'shell' ? 'shell' : 'mag');
}
function checkInsert(hand) {
  const it = hand.item;
  if (!it) return;
  const m = models[G.weapon], st = gunState();
  it.mesh.getWorldPosition(itemWorld);
  if (it.type === 'mag' && it.weapon === G.weapon && st.mag === null) {
    if (itemWorld.distanceTo(m.group.localToWorld(m.magwell.clone())) < 0.09) {
      hand.grip.remove(it.mesh);
      hand.item = null;
      st.mag = magSize(G.weapon);
      noise(3000, 0.04, 0.3); tone(600, 0.04, 0.12);
      pulse(hand, 0.6, 40); pulse(rightHand(), 0.6, 40);
    }
  } else if (it.type === 'shell' && G.weapon === 'shotgun' && st.tube < magSize('shotgun')) {
    if (itemWorld.distanceTo(m.group.localToWorld(m.port.clone())) < 0.09) {
      hand.grip.remove(it.mesh);
      hand.item = null;
      st.tube++;
      noise(2000, 0.04, 0.2);
      pulse(hand, 0.4, 25);
    }
  }
}
// Squeeze with the left hand: take ammo from the hip, or grab a part of the gun
// What the left hand could grab right now: the hip pouch or a part of the gun
function findGunGrab(hand) {
  hand.grip.getWorldPosition(handWorld);
  if (handWorld.distanceTo(beltWorld) < 0.2) return { kind: 'belt', world: beltWorld.clone().setY(beltWorld.y + 0.08) };
  const m = models[G.weapon], st = gunState();
  localHand.copy(handWorld);
  m.group.worldToLocal(localHand);
  for (const [kind, pt, r] of m.grabs) {
    const p = V3(pt.x, pt.y, pt.z + (kind === 'pump' ? (st.pump ?? 0) : 0));
    if (localHand.distanceTo(p) < r) return { kind, z: localHand.z, world: m.group.localToWorld(p) };
  }
  return null;
}
function gunGrab(hand) {
  if (!renderer.xr.isPresenting || hand === rightHand() || hand.held || hand.item) return false;
  const found = findGunGrab(hand);
  if (!found) return false;
  if (G.holstered && found.kind !== 'belt') return false; // the gun is in its holster
  if (found.kind === 'belt') { giveItem(hand); return true; }
  const st = gunState();
  hand.gunGrab = { kind: found.kind, refZ: found.kind === 'pump' ? found.z - (st.pump ?? 0) : found.z, racked: false };
  pulse(hand, 0.3, 20);
  return true;
}
// A green glow (and a tiny buzz) shows when your left hand is close enough to grab something
const grabHint = new THREE.Sprite(new THREE.SpriteMaterial({
  map: art.glowTexture('rgba(110,255,150,0.95)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
}));
grabHint.scale.setScalar(0.07);
grabHint.visible = false;
scene.add(grabHint);
function updateGrabHint(lh) {
  const free = lh && renderer.xr.isPresenting && !lh.gunGrab && !lh.item && !lh.held;
  const near = free ? findGunGrab(lh) : null;
  grabHint.visible = !!near;
  if (near) grabHint.position.copy(near.world);
  if (near && !lh.nearGrab) pulse(lh, 0.15, 15);
  if (lh) lh.nearGrab = !!near;
}
function gunRelease(hand) {
  if (hand.item) { dropItem(hand); return true; }
  if (!hand.gunGrab) return false;
  if (hand.gunGrab.kind === 'cycle' && hand.gunGrab.racked) rackForward(); // let the slide fly home
  hand.gunGrab = null;
  return true;
}

// ---- Per-frame gun update ----
const aimM = new THREE.Matrix4(), aimQ = new THREE.Quaternion(), aimInv = new THREE.Quaternion(), IDENTITY_Q = new THREE.Quaternion();
function updateGuns(dt) {
  const m = models[G.weapon], st = gunState(), lh = supportHand();
  G.kick *= Math.max(0, 1 - dt * 12);
  G.bloom = Math.max(0, G.bloom - dt * 0.05);
  G.cycleAnim = Math.max(0, G.cycleAnim - dt * 16);
  gunKick.rotation.x = G.kick;
  gunKick.position.z = G.kick * 0.12;

  let pull = 0, twoHanded = false;
  if (lh?.gunGrab) {
    lh.grip.getWorldPosition(handWorld);
    localHand.copy(handWorld);
    m.group.worldToLocal(localHand);
    const gg = lh.gunGrab;
    if (gg.kind === 'cycle') {
      pull = THREE.MathUtils.clamp(localHand.z - gg.refZ, 0, m.travel);
      if (!gg.racked && pull > m.travel * 0.6) { gg.racked = true; rackBack(); }
      if (gg.racked && pull < m.travel * 0.35) { gg.racked = false; rackForward(); }
    } else if (gg.kind === 'pump') {
      st.pump = THREE.MathUtils.clamp(localHand.z - gg.refZ, 0, m.pumpTravel);
      if (!st.pumpBack && st.pump > m.pumpTravel * 0.55) { st.pumpBack = true; pumpBack(); }
      if (st.pumpBack && st.pump < m.pumpTravel * 0.3) { st.pumpBack = false; pumpForward(); }
      twoHanded = true;
    } else {
      twoHanded = true;
    }
  }
  if (m.pump) m.pump.position.z = m.pumpBase + (st.pump ?? 0);
  if (m.cycler) m.cycler.position.z = m.cyclerBase + Math.max(pull, st.locked ? m.travel : 0, G.cycleAnim * m.travel);
  if (m.mag) m.mag.visible = st.mag !== null;

  // Two hands on the gun: aim from your right hand toward your left
  G.twoHanded = twoHanded && renderer.xr.isPresenting;
  const rh = rightHand();
  if (G.twoHanded && rh) {
    rh.ray.getWorldPosition(rayOrigin);
    lh.grip.getWorldPosition(handWorld);
    aimM.lookAt(rayOrigin, handWorld, THREE.Object3D.DEFAULT_UP);
    aimQ.setFromRotationMatrix(aimM);
    rh.ray.getWorldQuaternion(aimInv).invert();
    gun.quaternion.copy(aimInv.multiply(aimQ));
  } else if (!G.preview) {
    gun.quaternion.slerp(IDENTITY_Q, Math.min(1, dt * 20));
  }

  if (lh) checkInsert(lh);
  updateGrabHint(lh);
  updateBelt();
  updateHolster();
  updateLoose(dt);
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
  if (G.state === 'gameover' || fireCooldown > 0 || G.holstered || G.down) return;
  const w = WEAPONS[G.weapon], st = gunState();
  if (st.chamber !== 'live') {
    // Click. Nothing in the chamber.
    tone(1800, 0.03, 0.08); noise(5000, 0.02, 0.1);
    fireCooldown = 0.25;
    return;
  }
  G.stats.shots++;
  fireCooldown = w.cooldown / (1 + 0.2 * G.upgrades.rate);
  const dmg = w.damage * (1 + 0.25 * G.upgrades.damage);
  if (G.weapon === 'shotgun') {
    st.chamber = 'spent';
    if (!renderer.xr.isPresenting) { pumpBack(); pumpForward(); } // no hands on desktop: pump for you
  } else {
    G.cycleAnim = 1;
    ejectCasing(false);
    chamberFromMag(st);
  }
  const steady = G.twoHanded ? 0.4 : 1;
  G.kick = Math.min(0.6, G.kick + w.kick * steady);
  if (w.auto) G.bloom = Math.min(0.05, G.bloom + 0.004 * steady);
  flashTime = 0.04;
  noise(w.pitch * 3, 0.12 + (G.weapon === 'shotgun' ? 0.2 : 0), 0.35);
  tone(w.pitch / 4, 0.08, 0.15, 'square', w.pitch / 10);
  const hard = G.weapon === 'shotgun';
  if (hand) pulse(hand, hard ? 1 : 0.5, hard ? 90 : 40);
  if (G.twoHanded) pulse(supportHand(), hard ? 0.7 : 0.3, hard ? 70 : 30);
  ledger.observe('shot');
  // Enemies and their projectiles can both be shot
  const targets = [];
  for (const e of G.enemies) if (e !== G.faceHugger) targets.push(...e.hitboxes);
  for (const pr of G.projectiles) targets.push(pr.mesh);
  const spread = w.spread * (G.twoHanded ? 0.5 : 1) + G.bloom;
  let hitAny = false;
  for (let i = 0; i < w.pellets; i++) {
    shotDir.copy(dir);
    shotDir.x += (Math.random() - 0.5) * spread * 2;
    shotDir.y += (Math.random() - 0.5) * spread * 2;
    shotDir.z += (Math.random() - 0.5) * spread * 2;
    shotDir.normalize();
    raycaster.set(origin, shotDir);
    raycaster.far = 40;
    const hit = raycaster.intersectObjects(targets, false)[0];
    const wallDist = map.rayDistance(origin, shotDir, 40); // walls and cover stop bullets
    if (hit && hit.distance < wallDist) {
      shotEnd.copy(hit.point);
      const ud = hit.object.userData;
      if (ud.projectile) { destroyProjectile(ud.projectile, true); hitAny = true; }
      else if (ud.enemy) { damageEnemy(ud.enemy, dmg, ud.weak); hitAny = true; }
    } else if (wallDist < 40) {
      shotEnd.copy(origin).addScaledVector(shotDir, wallDist);
      noise(5000 + Math.random() * 2000, 0.04, 0.08); // ricochet
    } else {
      shotEnd.copy(origin).addScaledVector(shotDir, 30);
    }
    tracer(origin, shotEnd);
  }
  if (hitAny) { ledger.observe('hit'); G.stats.hits++; }
  if (net.role !== 'solo') net.send({ t: 'shot', o: R3(origin), d: R3(dir), w: G.weapon });
}

// =====================================================================
// Enemies
// =====================================================================
const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2010 });
const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });

// Detailed rigged models live in enemies.js
function buildEnemy(type) { return buildEnemyModel(type); }

// Enemies pour in from gates in every zone, but not right on top of you
function pickGate() {
  camera.getWorldPosition(camWorld);
  const far = gates.filter(g => Math.hypot(g.pos.x - camWorld.x, g.pos.z - camWorld.z) > 9);
  const list = far.length ? far : gates;
  return list[Math.floor(Math.random() * list.length)];
}
function nearestGate(p) {
  return gates.reduce((a, g) => (Math.hypot(g.pos.x - p.x, g.pos.z - p.z) < Math.hypot(a.pos.x - p.x, a.pos.z - p.z) ? g : a));
}

function spawnEnemy(type, gold) {
  const spec = ENEMY_TYPES[type];
  const gate = pickGate();
  gate.glow = 1;
  const built = buildEnemy(type);
  built.group.position.set(gate.pos.x, spec.fly ?? 0, gate.pos.z);
  scene.add(built.group);
  const hp = spec.boss ? (G.boss?.hp ?? spec.hp) : spec.hp;
  const e = {
    type, spec, ...built, hp, maxHp: hp, gold, t: Math.random() * 10, flash: 0,
    speed: spec.speed * G.speedMul * (0.85 + Math.random() * 0.3),
    fireT: 1.5 + Math.random() * 2, summonT: 10, coreFlash: 0, carrying: null, id: nextId++,
  };
  for (const hb of built.hitboxes) hb.userData.enemy = e;
  if (type === 'crawler') e.climb = { state: 'ground', h: 0, vy: 0, cooldown: 1 + Math.random() * 2, climbH: 1.5 + Math.random() * 1.5, climber: Math.random() < 0.75 };
  G.enemies.push(e);
  noise(200, 0.4, 0.15);
  tone(700 + Math.random() * 300, 0.35, 0.05, 'sawtooth', 160); // screech
  if (spec.boss) {
    e.bar = art.makeScreen(1.6, 0.14, 256, 24);
    e.bar.mesh.position.set(0, 4.0 / e.group.scale.y, 0); // the boss model is scaled up
    e.bar.mesh.scale.setScalar(1 / e.group.scale.y);
    e.group.add(e.bar.mesh);
    drawBossBar(e);
    for (const g of gates) g.glow = 1;
    for (let i = 0; i < 6; i++) setTimeout(() => tone(i % 2 ? 440 : 330, 0.3, 0.2, 'square'), i * 350); // klaxon
  }
}

function drawBossBar(e) {
  const g = e.bar.ctx;
  g.fillStyle = '#1a0605'; g.fillRect(0, 0, 256, 24);
  g.fillStyle = '#ff2a10'; g.fillRect(2, 2, 252 * Math.max(0, e.hp) / e.maxHp, 20);
  e.bar.refresh();
}

function damageEnemy(e, amount, weak) {
  if (e.shieldUp) { shieldPing(e); if (e.puppet) net.send({ t: 'hit', id: e.id, d: 0, w: 0 }); return; } // the Warden's bubble eats it
  if (e.puppet) { e.flash = 0.08; net.send({ t: 'hit', id: e.id, d: +amount.toFixed(2), w: weak ? 1 : 0 }); return; } // the host decides
  if (e.hp <= 0) return;
  if (e.type === 'warden' && weak) { amount *= 2; tone(1100, 0.06, 0.1); }   // its exposed core
  if (e.spec.boss) {
    if (G.weapon === G.boss?.resist) amount *= 0.4; // built to resist your favourite
    if (weak) { amount *= 3; e.coreFlash = 0.1; tone(1200, 0.06, 0.1); }
  }
  if (e.ai?.mode === 'stunned') amount *= 2;                 // a stunned brute is wide open
  if (e.type === 'husk' && e.ai?.mode !== 'swing') e.stagger = 0.25;
  if (e.type === 'drone') e.wobble = 0.4;
  e.hp -= amount;
  e.flash = 0.08;
  if (e.bar) drawBossBar(e);
  if (e.hp <= 0) killEnemy(e);
}

function shieldPing(e) {
  e.shieldHit = 0.15;
  const now = clock.elapsedTime;
  if (now - (e.pingT ?? -1) > 0.06) { e.pingT = now; tone(1800 + Math.random() * 600, 0.05, 0.06, 'triangle', 2600); noise(6000, 0.03, 0.05); }
}

function killEnemy(e) {
  const now = clock.elapsedTime;
  G.killTimes = G.killTimes.filter(t => now - t < 1);
  G.killTimes.push(now);
  camera.getWorldPosition(camWorld);
  const distance = Math.hypot(e.group.position.x - camWorld.x, e.group.position.z - camWorld.z);
  ledger.observe('kill', { weapon: G.weapon, distance, recentKills: G.killTimes.length });
  G.stats.kills++;
  if (distance > 8) G.waveStats.longKills++;
  if (G.killTimes.length >= 2) G.waveStats.multiKills++;
  dropCarried(e);
  e.group.removeFromParent();
  if (IS_HOST()) net.send({ t: 'kill', p: R3(e.group.position), n: e.spec.boss ? 30 : 7 });
  G.enemies.splice(G.enemies.indexOf(e), 1);
  spawnGibs(e.group.position, e.spec.boss ? 30 : e.type === 'brute' ? 14 : 7);
  noise(500, 0.25, 0.3);
  tone(110, 0.25, 0.15, 'sawtooth', 40);
  if (e.spec.boss) {
    // The auditor bursts into a pile of gold scrap
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      spawnScrap(e.group.position.clone().add(new THREE.Vector3(Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6)), e.spec.value * 3, true);
    }
    noise(200, 1.2, 0.4);
    ledger.say('boss_killed');
  } else {
    spawnScrap(e.group.position, e.spec.value * (e.gold ? 3 : 1), e.gold);
  }
}

// ---- Projectiles (spitters and the boss) ----
const projGeo = new THREE.SphereGeometry(0.09, 10, 8);
const projMat = new THREE.MeshBasicMaterial({ color: 0xffa020 });
const projGlow = art.glowTexture('rgba(255,140,30,0.9)');
function spawnProjectile(e, r, tgt) {
  if (tgt) camWorld.copy(tgt); else camera.getWorldPosition(camWorld);
  const from = e.group.position.clone();
  from.y += r.muzzle * e.group.scale.y;
  from.addScaledVector(new THREE.Vector3(camWorld.x - from.x, 0, camWorld.z - from.z).normalize(), 0.5);
  const mesh = new THREE.Mesh(projGeo, projMat);
  mesh.position.copy(from);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: projGlow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.5);
  mesh.add(halo);
  scene.add(mesh);
  const target = camWorld.clone();
  target.y -= 0.15;
  const pr = { mesh, vel: target.sub(from).normalize().multiplyScalar(r.speed), damage: r.damage, life: 6, dead: false };
  mesh.userData.projectile = pr;
  G.projectiles.push(pr);
  tone(220, 0.25, 0.1, 'sawtooth', 500);
}
function destroyProjectile(pr, shot) {
  if (pr.dead) return;
  pr.dead = true;
  scene.remove(pr.mesh);
  G.projectiles.splice(G.projectiles.indexOf(pr), 1);
  if (shot) noise(1500, 0.12, 0.2);
}
function clearProjectiles() { for (const pr of [...G.projectiles]) destroyProjectile(pr); }
function updateProjectiles(dt) {
  camera.getWorldPosition(camWorld);
  for (const pr of [...G.projectiles]) {
    pr.life -= dt;
    pr.mesh.position.addScaledVector(pr.vel, dt);
    if (!G.down && pr.mesh.position.distanceTo(camWorld) < 0.3) {
      destroyProjectile(pr);
      noise(300, 0.3, 0.3);
      hurtPlayer(pr.damage);
      continue;
    }
    let hitRemote = null;
    for (const [pid, r] of remotes) if (r.head && !r.dead && pr.mesh.position.distanceTo(r.head) < 0.3) { hitRemote = pid; break; }
    if (hitRemote) { destroyProjectile(pr); damageRemote(hitRemote, pr.damage); continue; }
    if (map.blocksPoint(pr.mesh.position)) { destroyProjectile(pr, true); continue; }
    if (pr.life <= 0 || pr.mesh.position.y < 0) destroyProjectile(pr);
  }
}

function rangedLogic(e, dt) {
  const r = e.spec.ranged;
  e.fireT -= dt;
  if (e.parts.sac) e.parts.sac.scale.setScalar(1 + Math.max(0, 0.6 - e.fireT) * 0.8); // swells before spitting
  if (e.fireT <= 0) {
    e.fireT = r.cooldown * (0.8 + Math.random() * 0.4);
    const tgt = camWorld.clone(); // whoever it was aiming at
    for (let i = 0; i < r.burst; i++) setTimeout(() => { if (G.enemies.includes(e) && G.state === 'wave') spawnProjectile(e, r, tgt); }, i * 250);
  }
}

// ---- Crawlers: run up the walls, follow them toward you, then pounce ----
const wallQ = new THREE.Quaternion(), crawlM = new THREE.Matrix4(), crawlEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const cUp = new THREE.Vector3(), cFwd = new THREE.Vector3(), cRight = new THREE.Vector3();
// Step a crawler off the wall back into space where it can walk
function toWalkable(p) {
  if (map.isWalkable(p.x, p.z, 0.35)) return;
  // search outward for the nearest open spot (never through a wall)
  for (let r = 0.1; r <= 2.0; r += 0.1) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (map.isWalkable(x, z, 0.35) && map.lineClear(p.x, p.z, x, z, 0)) { p.x = x; p.z = z; return; }
    }
  }
}
function crawlerLogic(e, dt, dist) {
  const p = e.group.position, c = e.climb;
  c.cooldown = Math.max(0, c.cooldown - dt);

  if (c.state === 'face') { faceLogic(e, dt); return; }
  if (c.state === 'thrown') {
    const px = p.x, pz = p.z;
    c.vy -= GRAVITY * dt;
    p.x += c.vx * dt; p.y += c.vy * dt; p.z += c.vz * dt;
    e.group.rotation.x += dt * 8;
    if (!map.inSpace(p.x, p.z)) { p.x = px; p.z = pz; c.vx *= -0.4; c.vz *= -0.4; }
    if (p.y <= 0) {
      p.y = 0;
      const tx = camWorld.x - p.x, tz = camWorld.z - p.z, td = Math.hypot(tx, tz) || 1;
      toWalkable(p, tx / td, tz / td);
      c.state = 'stunned'; c.t = 2.0;
      e.group.rotation.set(0, e.group.rotation.y, 0);
      noise(500, 0.2, 0.3);
    }
    return;
  }
  if (c.state === 'stunned') {
    c.t -= dt;
    e.group.rotation.z = Math.sin(e.t * 25) * 0.2; // flailing on its back
    if (c.t <= 0) { c.state = 'ground'; c.cooldown = 3; e.group.rotation.z = 0; }
    return;
  }
  if (c.state === 'leap') {
    c.t += dt;
    const k = Math.min(1, c.t / c.T);
    p.x = c.x0 + (c.x1 - c.x0) * k;
    p.z = c.z0 + (c.z1 - c.z0) * k;
    p.y = c.y0 * (1 - k) + Math.sin(k * Math.PI) * c.apex;
    crawlEuler.set(-0.5 + k * 0.9, Math.atan2(c.x1 - c.x0, c.z1 - c.z0), 0);
    wallQ.setFromEuler(crawlEuler);
    e.group.quaternion.slerp(wallQ, Math.min(1, dt * 14));
    if (k >= 1) {
      p.y = 0; c.state = 'ground'; c.h = 0; c.cooldown = 2.5;
      noise(700, 0.15, 0.25);
      if (G.state === 'wave' && Math.hypot(camWorld.x - p.x, camWorld.z - p.z) < 1.3) {
        if (!G.faceHugger && !aiTarget && Math.random() < 0.6) { latchFace(e); return; }
        hurtPlayer(10); noise(300, 0.25, 0.35);
      }
    }
    return;
  }

  const face = map.wallFace(p.x, p.z);

  if (c.state === 'wall') {
    // Lost the wall (a doorway, a corner, a sealed blast door): drop off
    const ahead = face && map.inSpace(p.x + face.nx * 1.2, p.z + face.nz * 1.2);
    if (!face || face.d > 1.6 || !ahead) { dropOff(e, face); return; }
    // Cling to the surface
    const tx = face.px + face.nx * 0.03, tz = face.pz + face.nz * 0.03; // feet on the wall
    p.x += (tx - p.x) * Math.min(1, dt * 8);
    p.z += (tz - p.z) * Math.min(1, dt * 8);
    // In a corridor it keeps going up onto the ceiling
    const ceil = map.ceilingAt(p.x, p.z);
    const top = ceil ? ceil - 0.25 : c.climbH;
    c.h = Math.min(top, c.h + dt * 2.2);
    p.y = c.h + Math.sin(e.t * 9) * 0.02;
    if (ceil && c.h >= top - 0.01) { c.state = 'ceiling'; e.navT = 0; return; }
    // Which way along the wall does its route to you go?
    const ox = p.x + face.nx * 0.9, oz = p.z + face.nz * 0.9;
    e.navT = (e.navT ?? 0) - dt;
    if (e.navT <= 0 || !e.wp) { e.wp = map.nextWaypoint(ox, oz, camWorld.x, camWorld.z); e.navT = 0.4; }
    const wx = e.wp.direct ? camWorld.x : e.wp.x, wz = e.wp.direct ? camWorld.z : e.wp.z;
    const dl = Math.hypot(wx - ox, wz - oz) || 1;
    const tanX = -face.nz, tanZ = face.nx;
    const along = ((wx - ox) * tanX + (wz - oz) * tanZ) / dl;
    // Close enough and in sight: pounce
    const sees = c.h > 1 && map.lineClear(ox, oz, camWorld.x, camWorld.z);
    const keepClimbing = !!ceil && dist > 4; // in a corridor it heads for the ceiling unless you're right there
    if (dist < 8 && sees && !keepClimbing) { leap(e); return; }
    if (Math.abs(along) < 0.3 && !keepClimbing) { if (dist < 12 && sees) leap(e); else dropOff(e, face); return; } // route leaves this wall
    const sgn = Math.sign(along);
    p.x += tanX * sgn * e.speed * dt;
    p.z += tanZ * sgn * e.speed * dt;
    // Belly to the wall, head pointing along it (and up while still climbing)
    const climbing = c.h < (ceil ? top : c.climbH) - 0.05;
    cUp.set(face.nx, 0, face.nz);
    cFwd.set(tanX * sgn, climbing ? 1.2 : 0.1, tanZ * sgn).normalize();
    cRight.crossVectors(cUp, cFwd).normalize();
    cFwd.crossVectors(cRight, cUp).normalize();
    crawlM.makeBasis(cRight, cUp, cFwd);
    wallQ.setFromRotationMatrix(crawlM);
    e.group.quaternion.slerp(wallQ, Math.min(1, dt * 10));
    e.attacking = false;
    return;
  }

  if (c.state === 'ceiling') {
    const ceil = map.ceilingAt(p.x, p.z);
    if (!ceil) { dropOff(e, null); return; } // out of the corridor
    p.y = ceil - 0.01;                        // feet on the ceiling, upside down
    e.navT = (e.navT ?? 0) - dt;
    if (e.navT <= 0 || !e.wp) { e.wp = map.nextWaypoint(p.x, p.z, camWorld.x, camWorld.z); e.navT = 0.4; }
    const wx = e.wp.direct ? camWorld.x : e.wp.x, wz = e.wp.direct ? camWorld.z : e.wp.z;
    const dx = wx - p.x, dz = wz - p.z, d = Math.hypot(dx, dz) || 1;
    // Right above you and you're in sight: drop on you
    if (dist < 6 && map.lineClear(p.x, p.z, camWorld.x, camWorld.z)) { leap(e); return; }
    const px = p.x, pz = p.z;
    p.x += (dx / d) * e.speed * dt; p.z += (dz / d) * e.speed * dt;
    if (!map.ceilingAt(p.x, p.z) || !map.inSpace(p.x, p.z)) { p.x = px; p.z = pz; dropOff(e, null); return; }
    cUp.set(0, -1, 0);
    cFwd.set(dx / d, 0, dz / d);
    cRight.crossVectors(cUp, cFwd).normalize();
    crawlM.makeBasis(cRight, cUp, cFwd);
    wallQ.setFromRotationMatrix(crawlM);
    e.group.quaternion.slerp(wallQ, Math.min(1, dt * 8));
    e.attacking = false;
    return;
  }

  // On the ground (or falling back to it)
  if (p.y > 0) {
    c.vy -= GRAVITY * dt;
    p.y = Math.max(0, p.y + c.vy * dt);
    if (p.y === 0) {
      c.vy = 0; noise(900, 0.08, 0.12);
      const tx = camWorld.x - p.x, tz = camWorld.z - p.z, td = Math.hypot(tx, tz) || 1;
      toWalkable(p, tx / td, tz / td); // landed against a wall: step out
    }
  }
  e.group.rotation.x *= Math.max(0, 1 - dt * 10);
  e.group.rotation.z *= Math.max(0, 1 - dt * 10);
  if (dist <= e.spec.reach && p.y < 0.3) {
    e.attacking = true;
    if (G.state === 'wave') hurtPlayer(e.spec.dps * dt);
    return;
  }
  e.attacking = false;
  // In range and in sight on open ground: leap at you
  if (c.cooldown <= 0 && p.y === 0 && dist > 2.5 && dist < 7 && map.lineClear(p.x, p.z, camWorld.x, camWorld.z)) { leap(e); return; }
  // Climbers scurry to a nearby wall while you're still far away, then go up it
  let tx = camWorld.x, tz = camWorld.z;
  const wantsWall = c.climber && c.cooldown <= 0 && dist > 7 && face && face.d < 3;
  if (wantsWall) { tx = face.px + face.nx * 0.5; tz = face.pz + face.nz * 0.5; }
  moveEnemy(e, tx, tz, dt);
  if (c.climber && c.cooldown <= 0 && dist > 5 && face && face.d < 1.3 && p.y === 0) {
    c.state = 'wall'; c.h = 0; e.navT = 0;
    tone(1400, 0.12, 0.04, 'sawtooth', 2200); // skittering
  }
}
function dropOff(e, face) {
  const c = e.climb, p = e.group.position;
  c.state = 'ground'; c.vy = 0; c.cooldown = 2 + Math.random() * 2; e.navT = 0;
  if (face) toWalkable(p, face.nx, face.nz);
}
function leap(e) {
  const c = e.climb, p = e.group.position;
  const dx = camWorld.x - p.x, dz = camWorld.z - p.z, d = Math.hypot(dx, dz) || 1;
  let x1 = camWorld.x - (dx / d) * 0.6, z1 = camWorld.z - (dz / d) * 0.6;
  if (!map.canStand(x1, z1, 0.3)) { x1 = camWorld.x; z1 = camWorld.z; }
  Object.assign(c, { state: 'leap', t: 0, T: THREE.MathUtils.clamp(d / 9, 0.35, 1.25), x0: p.x, z0: p.z, y0: p.y, x1, z1, apex: 0.5 + d * 0.1 });
  tone(600, 0.35, 0.09, 'sawtooth', 1600); // shriek
}


// ---- Face grab: a pouncing crawler can latch onto your face. Grab it and pull to rip it off ----
const _hv = new THREE.Vector3();
function latchFace(e) {
  const c = e.climb;
  c.state = 'face'; c.t = 0; c.pulseT = 0;
  G.faceHugger = e; G.facePulls = 0;
  camera.add(e.group);
  e.group.position.set(0, -0.03, -0.24);
  e.group.rotation.set(-Math.PI / 2, 0, 0);
  tone(500, 0.5, 0.12, 'sawtooth', 1800); noise(1500, 0.4, 0.3);
  for (const h of hands) pulse(h, 1, 200);
  ledger.say('face_grab');
}
function faceLogic(e, dt) {
  const c = e.climb;
  c.t += dt;
  e.group.position.x = Math.sin(c.t * 23) * 0.006;
  e.group.position.y = -0.03 + Math.cos(c.t * 19) * 0.006;
  if (G.state === 'wave') hurtPlayer(6 * dt);
  c.pulseT -= dt;
  if (c.pulseT <= 0) { c.pulseT = 0.45; for (const h of hands) pulse(h, 0.6, 60); noise(600 + Math.random() * 400, 0.12, 0.12); }
}
function ripOffFace(hand) {
  const e = G.faceHugger;
  if (!e) return;
  G.faceHugger = null;
  for (const h of hands) h.faceGrab = false;
  scene.attach(e.group);
  const v = new THREE.Vector3();
  if (hand) v.copy(hand.vel).multiplyScalar(1.3);
  if (v.length() < 2) { camera.getWorldDirection(v); v.multiplyScalar(3); }
  v.y = Math.max(v.y, 1.5);
  Object.assign(e.climb, { state: 'thrown', vx: v.x, vy: v.y, vz: v.z });
  tone(300, 0.3, 0.15, 'sawtooth', 120); noise(1200, 0.25, 0.3);
  if (hand) pulse(hand, 1, 120);
  ledger.say('face_free');
}

// ---- A brute's roar: distorted growl voices in the range headset speakers can play, panned toward the brute ----
const _rf = new THREE.Vector3(), _rr = new THREE.Vector3(), _rt = new THREE.Vector3();
function roar(pos) {
  try {
    const a = audio(), t0 = a.currentTime, dur = 1.25;
    const out = a.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.exponentialRampToValueAtTime(0.55, t0 + 0.08);
    out.gain.setValueAtTime(0.55, t0 + dur * 0.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    // growl: amplitude wobble
    const trem = a.createGain(); trem.gain.value = 0.6;
    const lfo = a.createOscillator(); lfo.frequency.value = 27;
    const lfoAmt = a.createGain(); lfoAmt.gain.value = 0.45;
    lfo.connect(lfoAmt).connect(trem.gain);
    // grit: soft clipping, then a moving band so it sounds like a throat
    const shaper = a.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 6); }
    shaper.curve = curve;
    const band = a.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.9;
    band.frequency.setValueAtTime(450, t0);
    band.frequency.linearRampToValueAtTime(1000, t0 + 0.3);
    band.frequency.linearRampToValueAtTime(380, t0 + dur);
    for (const f of [110, 116, 164, 221]) {
      const o = a.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.8, t0);
      o.frequency.exponentialRampToValueAtTime(f * 1.3, t0 + 0.25);
      o.frequency.exponentialRampToValueAtTime(f * 0.7, t0 + dur);
      o.connect(shaper); o.start(t0); o.stop(t0 + dur + 0.05);
    }
    shaper.connect(band).connect(trem);
    // raspy breath
    const n = a.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const nf = a.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1400; nf.Q.value = 0.6;
    const ng = a.createGain(); ng.gain.value = 0.3;
    n.connect(nf).connect(ng).connect(trem); n.start(t0); n.stop(t0 + dur);
    trem.connect(out);
    lfo.start(t0); lfo.stop(t0 + dur);
    // pan toward where the brute is
    if (a.createStereoPanner) {
      const pan = a.createStereoPanner();
      camera.getWorldPosition(camWorld); camera.getWorldDirection(_rf); _rf.y = 0; _rf.normalize();
      _rr.crossVectors(_rf, THREE.Object3D.DEFAULT_UP);
      _rt.set(pos.x - camWorld.x, 0, pos.z - camWorld.z).normalize();
      pan.pan.value = THREE.MathUtils.clamp(_rt.dot(_rr), -1, 1) * 0.8;
      out.connect(pan).connect(a.destination);
    } else out.connect(a.destination);
  } catch { /* sound is optional */ }
}

// ---- Husks: lurching shamble, a telegraphed lunge-and-swipe, stagger when shot ----
function huskLogic(e, dt, dist) {
  const p = e.group.position, st = e.ai ??= { mode: 'walk', t: 0 };
  st.t -= dt;
  e.armPose = undefined;
  e.attacking = false;
  if (e.stagger > 0) {
    e.stagger -= dt;
    const px = p.x, pz = p.z, yaw = e.group.rotation.y;
    p.x -= Math.sin(yaw) * 1.2 * dt; p.z -= Math.cos(yaw) * 1.2 * dt;
    map.resolve(p, 0.35, px, pz);
    e.armPose = -0.3 + Math.sin(e.t * 20) * 0.5;
    return;
  }
  const dx = camWorld.x - p.x, dz = camWorld.z - p.z;
  if (st.mode === 'walk') {
    if (dist < 1.8 && G.state === 'wave') { st.mode = 'windup'; st.t = 0.55; tone(220, 0.5, 0.12, 'sawtooth', 140); noise(900, 0.4, 0.12); return; }
    const sp = e.speed;
    e.speed = sp * (0.55 + 0.75 * Math.abs(Math.sin(e.t * 2.6))); // lurching gait
    moveEnemy(e, camWorld.x, camWorld.z, dt);
    e.speed = sp;
    e.group.rotation.z = Math.sin(e.t * 2.6) * 0.12;
  } else if (st.mode === 'windup') {
    e.group.rotation.y = Math.atan2(dx, dz);
    e.group.rotation.z = 0;
    e.armPose = -2.6; // arms raised: your warning to step back
    if (st.t <= 0) { st.mode = 'swing'; st.t = 0.22; st.hit = false; noise(600, 0.15, 0.2); }
  } else if (st.mode === 'swing') {
    const px = p.x, pz = p.z, d = Math.hypot(dx, dz) || 1;
    p.x += (dx / d) * 3.0 * dt; p.z += (dz / d) * 3.0 * dt;
    map.resolve(p, 0.35, px, pz);
    e.armPose = -0.4;
    if (!st.hit && dist < 1.25) {
      st.hit = true;
      if (G.state === 'wave') { hurtPlayer(15); noise(250, 0.25, 0.35); for (const h of hands) pulse(h, 1, 80); }
    }
    if (st.t <= 0) { st.mode = 'recover'; st.t = 0.7; }
  } else {
    e.armPose = -0.2;
    if (st.t <= 0) st.mode = 'walk';
  }
}

// ---- Brutes: roar, then charge in a straight line; slam into a wall and they're stunned ----
function bruteLogic(e, dt, dist) {
  const p = e.group.position, st = e.ai ??= { mode: 'walk', t: 0, cd: 3 };
  st.t -= dt; st.cd -= dt;
  e.armPose = undefined;
  const dx = camWorld.x - p.x, dz = camWorld.z - p.z;
  if (st.mode === 'walk') {
    if (dist <= e.spec.reach) { e.attacking = true; if (G.state === 'wave') hurtPlayer(e.spec.dps * dt); return; }
    e.attacking = false;
    if (st.cd <= 0 && dist > 4 && dist < 11 && map.lineClear(p.x, p.z, camWorld.x, camWorld.z, 0.6)) {
      st.mode = 'roar'; st.t = 1.0;
      roar(p);
      return;
    }
    moveEnemy(e, camWorld.x, camWorld.z, dt);
  } else if (st.mode === 'roar') {
    e.group.rotation.y = Math.atan2(dx, dz);
    e.group.rotation.x = -0.28 + Math.sin(e.t * 30) * 0.03; // rears back
    e.armPose = -2.8 + Math.sin(e.t * 30) * 0.1;
    if (st.t <= 0) { const d = Math.hypot(dx, dz) || 1; st.mode = 'charge'; st.t = 2.2; st.dx = dx / d; st.dz = dz / d; }
  } else if (st.mode === 'charge') {
    const px = p.x, pz = p.z, step = e.speed * 3.4 * dt;
    p.x += st.dx * step; p.z += st.dz * step;
    map.resolve(p, 0.8, px, pz);
    e.group.rotation.y = Math.atan2(st.dx, st.dz);
    e.group.rotation.x = 0.2; // leans into the charge
    e.armPose = -1.2;
    st.step = (st.step ?? 0) - dt;
    if (st.step <= 0) { st.step = 0.22; noise(600, 0.12, 0.3); tone(140, 0.1, 0.12, 'square', 80); } // pounding steps
    if (dist < e.spec.reach + 0.3) {
      if (G.state === 'wave') { hurtPlayer(25); noise(150, 0.4, 0.45); for (const h of hands) pulse(h, 1, 150); }
      st.mode = 'recover'; st.t = 1.2;
    } else if (Math.hypot(p.x - px, p.z - pz) < step * 0.3) {
      st.mode = 'stunned'; st.t = 2.2; // slammed into a wall or cover
      noise(300, 0.5, 0.4); tone(70, 0.4, 0.3, 'square', 40);
    } else if (st.t <= 0) { st.mode = 'recover'; st.t = 0.8; }
  } else if (st.mode === 'stunned') {
    e.group.rotation.x = 0;
    e.armPose = 0.3;
    e.group.rotation.z = Math.sin(e.t * 8) * 0.15;
    if (st.t <= 0) { st.mode = 'recover'; st.t = 0.4; e.group.rotation.z = 0; }
  } else { e.group.rotation.x *= 0.9; if (st.t <= 0) { st.mode = 'walk'; st.cd = 4 + Math.random() * 3; } }
}

// ---- Wardens: shielded; drop the bubble only to fire the arc cannon. Time your shots ----
function wardenLogic(e, dt, dist) {
  const p = e.group.position, r = e.spec.ranged;
  const st = e.ai ??= { mode: 'guard', t: 3 + Math.random() * 2, dir: Math.random() < 0.5 ? 1 : -1 };
  st.t -= dt;
  const dx = camWorld.x - p.x, dz = camWorld.z - p.z, d = Math.hypot(dx, dz) || 1;
  e.group.rotation.y = Math.atan2(dx, dz);
  e.attacking = false;
  e.shieldCharge = st.mode === 'charge';
  e.shieldUp = st.mode !== 'open';
  if (st.mode === 'guard') {
    const sees = map.lineClear(p.x, p.z, camWorld.x, camWorld.z);
    if (dist <= e.spec.reach) { e.attacking = true; if (G.state === 'wave') hurtPlayer(e.spec.dps * dt); }  // shield bash up close
    else if (!sees || dist > 7) moveEnemy(e, camWorld.x, camWorld.z, dt);
    else {                                         // in range: step sideways, keep a little distance
      const px = p.x, pz = p.z, back = dist < 3.5;
      const mx = back ? -dx / d : (-dz / d) * st.dir, mz = back ? -dz / d : (dx / d) * st.dir, spd = e.speed * (back ? 0.7 : 0.35);
      p.x += mx * spd * dt; p.z += mz * spd * dt;
      map.resolve(p, 0.4, px, pz);
      if (Math.hypot(p.x - px, p.z - pz) < spd * dt * 0.3) st.dir *= -1;
    }
    if (st.t <= 0 && sees && dist < r.range && G.state === 'wave') {
      st.mode = 'charge'; st.t = 0.85;
      tone(300, 0.85, 0.12, 'sawtooth', 1400);   // the rising whine is your cue
      noise(3000, 0.6, 0.05);
    }
  } else if (st.mode === 'charge') {
    if (st.t <= 0) {
      st.mode = 'open'; st.t = 3.2; st.shots = 3; st.shotT = 0.25;
      tone(900, 0.3, 0.14, 'square', 120); noise(800, 0.25, 0.15);   // the bubble collapses
    }
  } else if (st.mode === 'open') {
    st.shotT -= dt;
    if (st.shots > 0 && st.shotT <= 0 && G.state === 'wave') {
      st.shots--; st.shotT = 0.35;
      spawnProjectile(e, r, camWorld.clone());
      tone(160, 0.12, 0.12, 'square', 60);
    }
    if (st.t <= 0) {
      st.mode = 'guard'; st.t = 3 + Math.random() * 2.5; st.dir *= Math.random() < 0.5 ? -1 : 1;
      tone(240, 0.35, 0.12, 'sine', 900);          // shield back up
    }
  }
}

// ---- Drones: circle you at a distance, dive in, pull back ----
function droneLogic(e, dt, dist) {
  const p = e.group.position;
  const st = e.ai ??= { ang: Math.atan2(p.x - camWorld.x, p.z - camWorld.z), dir: Math.random() < 0.5 ? 1 : -1, mode: 'orbit', t: 2 + Math.random() * 2, alt: 1.6 + Math.random() * 0.9 };
  st.t -= dt;
  e.attacking = false;
  const sees = map.lineClear(p.x, p.z, camWorld.x, camWorld.z, 0.3);
  const px = p.x, pz = p.z;
  let ty = st.alt;
  if (!sees || dist > 10) {
    moveEnemy(e, camWorld.x, camWorld.z, dt);
    st.ang = Math.atan2(p.x - camWorld.x, p.z - camWorld.z);
  } else if (st.mode === 'orbit') {
    st.ang += st.dir * (e.speed / 5.5) * dt;
    const tx = camWorld.x + Math.sin(st.ang) * 5.5, tz = camWorld.z + Math.cos(st.ang) * 5.5;
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d > 0.05) { const k = Math.min(d, e.speed * 1.2 * dt) / d; p.x += dx * k; p.z += dz * k; }
    map.resolve(p, 0.35, px, pz);
    if (Math.hypot(p.x - px, p.z - pz) < 0.001 && d > 0.3) st.dir *= -1; // blocked: go round the other way
    if (st.t <= 0) { st.mode = 'dive'; st.t = 1.6; tone(1800, 0.4, 0.06, 'square', 600); }
  } else if (st.mode === 'dive') {
    const dx = camWorld.x - p.x, dz = camWorld.z - p.z, d = Math.hypot(dx, dz) || 1;
    p.x += (dx / d) * e.speed * 2.4 * dt; p.z += (dz / d) * e.speed * 2.4 * dt;
    map.resolve(p, 0.35, px, pz);
    ty = 1.45;
    if (dist < 1.0) { if (G.state === 'wave') { hurtPlayer(12); noise(900, 0.2, 0.3); } st.mode = 'retreat'; st.t = 1.1; }
    else if (st.t <= 0) { st.mode = 'retreat'; st.t = 0.6; }
  } else {
    const dx = p.x - camWorld.x, dz = p.z - camWorld.z, d = Math.hypot(dx, dz) || 1;
    p.x += (dx / d) * e.speed * 1.6 * dt; p.z += (dz / d) * e.speed * 1.6 * dt;
    map.resolve(p, 0.35, px, pz);
    if (st.t <= 0) {
      st.mode = 'orbit'; st.t = 2.5 + Math.random() * 2.5;
      if (Math.random() < 0.5) st.dir *= -1;
      st.ang = Math.atan2(p.x - camWorld.x, p.z - camWorld.z);
    }
  }
  e.wobble = Math.max(0, (e.wobble ?? 0) - dt);
  const wob = e.wobble > 0 ? Math.sin(e.t * 40) * 0.12 : 0;
  p.y += (ty + Math.sin(e.t * 2) * 0.15 + wob - p.y) * Math.min(1, dt * 4);
  e.group.rotation.y = Math.atan2(camWorld.x - p.x, camWorld.z - p.z);
  e.group.rotation.z = wob * 2;
}

// ---- Spitters: keep their distance, back off if you rush them, strafe while spitting ----
function spitterLogic(e, dt, dist) {
  const p = e.group.position, r = e.spec.ranged;
  const st = e.ai ??= { dir: Math.random() < 0.5 ? 1 : -1, t: 2 };
  st.t -= dt;
  const sees = map.lineClear(p.x, p.z, camWorld.x, camWorld.z);
  const dx = camWorld.x - p.x, dz = camWorld.z - p.z, d = Math.hypot(dx, dz) || 1;
  e.attacking = false;
  if (dist <= e.spec.reach) { e.attacking = true; if (G.state === 'wave') hurtPlayer(e.spec.dps * dt); }
  else if (!sees || dist > r.range * 0.9) moveEnemy(e, camWorld.x, camWorld.z, dt);
  else {
    const px = p.x, pz = p.z;
    let mx, mz, sp;
    if (dist < 4.5) { mx = -dx / d; mz = -dz / d; sp = 1.1; }           // too close: back off
    else { mx = (-dz / d) * st.dir; mz = (dx / d) * st.dir; sp = 0.45; } // strafe sideways
    p.x += mx * e.speed * sp * dt; p.z += mz * e.speed * sp * dt;
    map.resolve(p, 0.35, px, pz);
    if (st.t <= 0 || Math.hypot(p.x - px, p.z - pz) < e.speed * sp * dt * 0.3) { st.dir *= -1; st.t = 1.5 + Math.random() * 2; }
  }
  e.group.rotation.y = Math.atan2(dx, dz);
  if (sees && dist < r.range && G.state === 'wave') rangedLogic(e, dt);
}

// ---- Scavengers: steal loose scrap and run for a gate ----
function thiefLogic(e, dt) {
  const p = e.group.position;
  let tx, tz;
  if (e.carrying) {
    const g = nearestGate(p);
    tx = g.pos.x; tz = g.pos.z;
    if (Math.hypot(p.x - tx, p.z - tz) < 1.0) { thiefEscape(e); return true; }
  } else {
    let best = null, bestD = Infinity;
    for (const s of G.scraps) {
      if (s.heldBy || s.carriedBy || s.feeding > 0 || s.stored) continue;
      const d = Math.hypot(s.mesh.position.x - p.x, s.mesh.position.z - p.z);
      if (d < bestD) { best = s; bestD = d; }
    }
    if (!best) return false; // nothing to steal: fight like the rest
    if (bestD < 0.35) { stealScrap(e, best); return true; }
    tx = best.mesh.position.x; tz = best.mesh.position.z;
  }
  moveEnemy(e, tx, tz, dt);
  e.attacking = false;
  return true;
}

// Walk an enemy toward a target, routing through corridors and around cover
function moveEnemy(e, tx, tz, dt) {
  const p = e.group.position;
  e.navT = (e.navT ?? 0) - dt;
  if (e.navT <= 0 || !e.wp) { e.wp = map.nextWaypoint(p.x, p.z, tx, tz); e.navT = 0.4; }
  const wx = e.wp.direct ? tx : e.wp.x, wz = e.wp.direct ? tz : e.wp.z;
  const dx = wx - p.x, dz = wz - p.z, d = Math.hypot(dx, dz);
  if (d < 0.3) { e.navT = 0; return; }
  const px = p.x, pz = p.z;
  p.x += (dx / d) * e.speed * dt;
  p.z += (dz / d) * e.speed * dt;
  map.resolve(p, e.spec.boss ? 0.8 : 0.35, px, pz);
  e.group.rotation.y = Math.atan2(dx, dz);
  // Wedged on something: sidestep for a moment
  const moved = Math.hypot(p.x - px, p.z - pz);
  e.stuck = moved < e.speed * dt * 0.2 ? (e.stuck ?? 0) + dt : 0;
  if (e.stuck > 1.5) {
    const side = Math.random() < 0.5 ? 1 : -1;
    p.x += (-dz / d) * side * 0.5; p.z += (dx / d) * side * 0.5;
    map.resolve(p, 0.35, px, pz);
    e.stuck = 0; e.navT = 0;
  }
}
function stealScrap(e, s) {
  s.carriedBy = e;
  s.flying = false;
  s.desktopFly = false;
  e.carrying = s;
  e.parts.carry.add(s.mesh);
  s.mesh.position.set(0, 0, 0);
  s.mesh.rotation.set(-Math.PI / 2, 0, 0);
  tone(900, 0.15, 0.1, 'square', 1400);
}
function dropCarried(e) {
  const s = e.carrying;
  if (!s) return;
  scene.attach(s.mesh);
  s.carriedBy = null;
  e.carrying = null;
  s.vel.set(0, 2, 0);
  s.flying = true;
  s.rest = 0;
}
function thiefEscape(e) {
  const s = e.carrying;
  e.carrying = null;
  if (s) { removeScrap(s); ledger.observe('stolen'); }
  e.group.removeFromParent();
  G.enemies.splice(G.enemies.indexOf(e), 1);
}

function bossLogic(e, dt) {
  e.summonT -= dt;
  if (e.summonT <= 0 && G.enemies.length < MAX_ALIVE) { spawnEnemy('crawler', false); e.summonT = 12; }
  e.coreFlash -= dt;
  e.parts.coreMat.color.setHex(e.coreFlash > 0 ? 0xffffff : 0xffb020);
  e.parts.core.scale.setScalar(1 + Math.sin(e.t * 6) * 0.1);
}

const sepVec = new THREE.Vector3(), hostPos = new THREE.Vector3();
function updateEnemies(dt) {
  updateEnemiesInner(dt);
  aiTarget = null;
  camera.getWorldPosition(camWorld);
}
function updateEnemiesInner(dt) {
  camera.getWorldPosition(hostPos);
  for (const e of [...G.enemies]) {
    // In co-op, each enemy goes after the closest player who's still up
    aiTarget = null;
    camWorld.copy(hostPos);
    if (remotes.size) {
      const ep = e.group.position;
      let best = G.down ? Infinity : Math.hypot(hostPos.x - ep.x, hostPos.z - ep.z);
      for (const [pid, r] of remotes) {
        if (!r.head || r.dead) continue;
        const d = Math.hypot(r.head.x - ep.x, r.head.z - ep.z);
        if (d < best) { best = d; aiTarget = pid; camWorld.copy(r.head); }
      }
    }
    e.t += dt;
    const p = e.group.position;
    const dx = camWorld.x - p.x, dz = camWorld.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (e.climb) crawlerLogic(e, dt, dist);
    else if (e.type === 'husk') huskLogic(e, dt, dist);
    else if (e.type === 'brute') bruteLogic(e, dt, dist);
    else if (e.type === 'drone') droneLogic(e, dt, dist);
    else if (e.type === 'spitter') spitterLogic(e, dt, dist);
    else if (e.type === 'warden') wardenLogic(e, dt, dist);
    else if (!(e.spec.thief && thiefLogic(e, dt))) {
      e.group.rotation.y = Math.atan2(dx, dz);
      const r = e.spec.ranged;
      const sees = !r || map.lineClear(p.x, p.z, camWorld.x, camWorld.z);
      const holdAtRange = r && sees && dist < r.range * 0.9; // ranged enemies stop and shoot when they can see you
      if (dist > e.spec.reach && !holdAtRange) {
        moveEnemy(e, camWorld.x, camWorld.z, dt);
        e.attacking = false;
      } else if (dist <= e.spec.reach && G.state === 'wave') {
        e.attacking = true;
        hurtPlayer(e.spec.dps * dt);
      } else {
        e.attacking = false;
      }
      if (r && sees && dist < r.range && G.state === 'wave') rangedLogic(e, dt);
    }
    if (e.spec.boss) bossLogic(e, dt);
    // keep them from stacking on top of each other (without shoving them into walls)
    if (!e.climb || (e.climb.state === 'ground' && p.y === 0)) {
      const sx = p.x, sz = p.z;
      for (const o of G.enemies) {
        if (o === e || (o.climb && o.climb.state !== 'ground')) continue;
        sepVec.subVectors(p, o.group.position); sepVec.y = 0;
        const d = sepVec.length();
        if (d > 0.001 && d < 0.8) p.addScaledVector(sepVec, ((0.8 - d) / d) * 0.5 * dt * 4);
      }
      map.resolve(p, e.spec.boss ? 0.8 : 0.35, sx, sz);
    }
    // animation: walk cycles, breathing, heads that track you (see enemies.js)
    const moved = e.lastX === undefined ? 0 : Math.hypot(p.x - e.lastX, p.z - e.lastZ) / Math.max(dt, 1e-4);
    e.moveSpeed = (e.moveSpeed ?? 0) + (Math.min(moved, 12) - (e.moveSpeed ?? 0)) * Math.min(1, dt * 8);
    e.lastX = p.x; e.lastZ = p.z;
    e.animate(e, dt, camWorld);
    if (e.spec.fly && !e.ai) p.y = e.spec.fly + Math.sin(e.t * 2) * 0.15;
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
const scrapEdgeMat = art.lit({ color: 0x4a4440, roughness: 0.6, metalness: 0.8 });
const glowOrange = art.glowTexture('rgba(255,120,40,0.9)');
const glowGold = art.glowTexture('rgba(255,210,60,0.95)');

function newCode() {
  let code;
  do code = String(Math.floor(Math.random() * 100000)).padStart(5, '0');
  while (G.scraps.some(s => s.code === code));
  return code;
}

function spawnScrap(pos, value, gold, code, id) {
  code = code ?? newCode();
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  art.drawBarcode(canvas, code, { gold });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = art.lit({ map: tex, roughness: 0.7, metalness: 0.2 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.015), [scrapEdgeMat, scrapEdgeMat, scrapEdgeMat, scrapEdgeMat, face, face]);
  mesh.position.set(pos.x, 1.0 + Math.random() * 0.25, pos.z);
  mesh.rotation.y = Math.random() * Math.PI * 2;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: gold ? glowGold : glowOrange, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.55);
  mesh.add(halo);
  scene.add(mesh);
  const s = {
    mesh, halo, canvas, tex, code, value, gold, logged: false, heldBy: null, t: Math.random() * 6, feeding: 0,
    vel: new THREE.Vector3(), spin: new THREE.Vector3(), flying: false, rest: 0, id: id ?? nextId++,
  };
  mesh.userData.scrap = s;
  G.scraps.push(s);
  return s;
}

function removeScrap(s) {
  if (s.stored) G.bag = G.bag.filter(b => b !== s);
  scene.remove(s.mesh);
  s.mesh.removeFromParent();
  s.tex.dispose();
  G.scraps.splice(G.scraps.indexOf(s), 1);
}

function feedHopper(s) {
  if (hatch.open < 0.3) { rejectScrap(s); return; }
  {
    G.lastScan = s.code;
    if (!s.logged) {                                   // the chute scans it on the way in
      logScrap(s);
      tone(1500, 0.05, 0.08, 'square');
    }
    const value = Math.round(s.value * ledger.payout());
    G.credits += value;
    G.stats.sold++;
    G.stats.earned += value;
    s.feeding = 0.4; // sink-in animation, then removed
    s.mesh.position.set(HOPPER.x, 1.0, HOPPER.z);
    tone(880, 0.08, 0.12); setTimeout(() => tone(1320, 0.15, 0.12), 80);
    hopperGlowMat.color.setHex(0x6aff8a);
    setTermMessage(`SCANNED ${s.code}  +${value} CR`, '#6aff8a');
    ledger.observe('sold', { value });
    drawShop();
  }
}

// Scrap that arrives before the hatch has opened clanks off and slides away
function rejectScrap(s) {
  const p = s.mesh.position;
  p.y = Math.max(p.y, HATCH_Y + 0.04);
  s.vel.set(-HOPPER.x, 0, -HOPPER.z).normalize().multiplyScalar(0.9);
  s.vel.y = 1.2;
  s.spin.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
  s.flying = true;
  s.rest = 0;
  noise(2500, 0.08, 0.2); // clank
}

const handWorld = new THREE.Vector3();
function updateScraps(dt) {
  if (IS_CLIENT()) { clientScraps(dt); return; }
  for (const s of [...G.scraps]) {
    if (s.stored) continue;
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
    if (s.heldBy || s.carriedBy) continue;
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
  updateHatch(dt);
}
function updateHatch(dt) {
  hopperGlowMat.color.lerp(tmpColor.setHex(0xff6a1a), Math.min(1, dt * 2));
  hopperGear.rotation.z -= dt * (0.4 + (hopperGlowMat.color.g > 0.6 ? 6 : 0));   // grinds when it has just eaten
  scanLaser.position.y = 1.05 + Math.sin(clock.elapsedTime * 3) * 0.02 * hatch.open;

  // Open the hatch when scrap comes near it, shut it otherwise
  const wantOpen = G.scraps.some(sc => !sc.stored && sc.feeding <= 0 &&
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
  // Reaching the hatch: scrap drops through (and gets scanned) once it's open
  if (Math.abs(p.x - HOPPER.x) < 0.27 && Math.abs(p.z - HOPPER.z) < 0.27 && p.y < HATCH_Y + 0.03 && p.y > HATCH_Y - 0.3) {
    if (hatch.open > 0.3) { s.flying = false; feedHopper(s); return; }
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
  // Walls and cover
  if (!map.isWalkable(p.x, p.z, 0.05) || map.blocksPoint(p)) {
    if (s.prevX !== undefined) { p.x = s.prevX; p.z = s.prevZ; }
    v.x *= -0.5; v.z *= -0.5;
  }
  s.prevX = p.x; s.prevZ = p.z;
  // Once it settles, its antigrav kicks back in and it floats up again
  s.rest = v.lengthSq() < 0.05 ? s.rest + dt : 0;
  if (s.rest > 0.8) { s.flying = false; s.rest = 0; }
}


// =====================================================================
// Work orders: the Ledger orders you to vent the Foundry mid-wave
// =====================================================================
// Three relief valves in the Foundry. Grab a wheel's rim and crank it anticlockwise (lefty-loosey);
// it ratchets, so let go and re-grab to keep turning. Open all three before the timer runs out or the
// Works floods with lava for the rest of the wave.
const ORDER_TIME = 80;                  // seconds to vent all three
const VALVE_TURN = Math.PI * 3;         // one and a half turns opens a valve
const VALVE_SPOTS = [                   // x, z, which way the wheel faces, label
  [9.68, -27, -Math.PI / 2, 'A'],       // east wall, near the side door
  [8.65, -39.68, 0, 'B'],               // north-east corner, over the lava bridge
  [-8.65, -39.68, 0, 'C'],              // north-west corner, over the other bridge
];
const valveRed = art.lit({ color: 0x9a1c10, roughness: 0.55, metalness: 0.5 });
const steamTex = art.glowTexture('rgba(235,225,215,0.75)');
const valves = VALVE_SPOTS.map(([x, z, yaw, tag], i) => {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = yaw;
  scene.add(g);
  const bx = (w, h, d, px, py, pz, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(px, py, pz); g.add(m); return m; };
  const cyl = (r, len, px, py, pz, mat, rx = 0, seg = 12) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat); m.position.set(px, py, pz); m.rotation.x = rx; g.add(m); return m; };
  // wall plate with hazard trim
  bx(0.8, 1.9, 0.05, 0, 1.35, 0.025, darkMetal);
  for (let k = 0; k < 8; k++) bx(0.1, 0.06, 0.012, -0.35 + k * 0.1, 2.27, 0.055, k % 2 ? consoleBlack : consoleHazard);
  // main pipe up the wall, through the valve body, out the top to a steam nozzle
  cyl(0.075, 1.05, 0, 0.525, 0.14, consoleSteel);
  cyl(0.075, 1.5, 0, 2.07, 0.14, consoleSteel);
  for (const y of [0.15, 1.02, 1.42, 2.6]) {
    cyl(0.1, 0.04, 0, y, 0.14, consoleBlack);                                  // flanges
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; cyl(0.012, 0.05, Math.cos(a) * 0.085, y, 0.14 + Math.sin(a) * 0.085, consoleSteel, 0, 6); }
  }
  cyl(0.05, 0.14, 0, 2.86, 0.14, consoleBlack);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.045, 0.1, 10), consoleSteel);
  nozzle.position.set(0, 2.97, 0.14); g.add(nozzle);
  bx(0.26, 0.3, 0.24, 0, 1.22, 0.16, consoleSteel);                            // valve body
  bx(0.3, 0.04, 0.28, 0, 1.39, 0.16, consoleBlack);
  bx(0.3, 0.04, 0.28, 0, 1.05, 0.16, consoleBlack);
  cyl(0.03, 0.2, 0, 1.22, 0.36, consoleSteel, Math.PI / 2);                   // stem out to the wheel
  // pressure gauge
  cyl(0.1, 0.05, 0, 1.78, 0.1, consoleBlack, Math.PI / 2, 16);
  cyl(0.02, 0.18, 0, 1.6, 0.1, consoleSteel);
  bx(0.06, 0.06, 0.06, 0.24, 1.78, 0.08, consoleBlack);                        // lamp housing
  const label = art.makeScreen(0.5, 0.125, 256, 64);
  label.ctx.fillStyle = '#140605'; label.ctx.fillRect(0, 0, 256, 64);
  label.ctx.strokeStyle = '#c89a1a'; label.ctx.lineWidth = 4; label.ctx.strokeRect(3, 3, 250, 58);
  label.ctx.fillStyle = '#ffd8b0'; label.ctx.font = 'bold 22px monospace'; label.ctx.textAlign = 'center'; label.ctx.textBaseline = 'middle';
  label.ctx.fillText(`RELIEF VALVE ${tag}`, 128, 22);
  label.ctx.fillStyle = '#ffcf6a'; label.ctx.font = 'bold 18px monospace';
  label.ctx.fillText('↺  OPEN  ANTICLOCKWISE', 128, 46);
  label.refresh();
  label.mesh.position.set(0, 0.78, 0.056);
  g.add(label.mesh);
  bake(g, [label.mesh]);
  // the parts that move
  const dial = art.makeScreen(0.17, 0.17, 128, 128);
  {
    const d = dial.ctx;
    d.fillStyle = '#e8dcc8'; d.beginPath(); d.arc(64, 64, 62, 0, Math.PI * 2); d.fill();
    d.lineWidth = 10; d.strokeStyle = '#c81a10'; d.beginPath(); d.arc(64, 64, 48, -Math.PI * 0.05, Math.PI * 0.25); d.stroke();
    d.strokeStyle = '#2a1a10'; d.lineWidth = 3;
    for (let k = 0; k <= 10; k++) { const a = Math.PI * 0.75 + (k / 10) * Math.PI * 1.5; d.beginPath(); d.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44); d.lineTo(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 56); d.stroke(); }
    d.fillStyle = '#2a1a10'; d.font = 'bold 16px monospace'; d.textAlign = 'center'; d.fillText('PSI', 64, 96);
    dial.refresh();
  }
  dial.mesh.position.set(0, 1.78, 0.128);
  g.add(dial.mesh);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.065, 0.004).translate(0, 0.03, 0), consoleBlack);
  needle.position.set(0, 1.78, 0.132);
  g.add(needle);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x3a2a08 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), lampMat);
  lamp.position.set(0.24, 1.78, 0.115);
  g.add(lamp);
  const wheel = new THREE.Group();
  wheel.position.set(0, 1.22, 0.47);
  g.add(wheel);
  const wheelMat = valveRed.clone();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.022, 8, 28), wheelMat));
  for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.024, 0.018), wheelMat); sp.rotation.z = (k / 5) * Math.PI; wheel.add(sp); }
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, kn = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 5), wheelMat); kn.position.set(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0); wheel.add(kn); } // grip knuckles
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12).rotateX(Math.PI / 2), consoleSteel);
  wheel.add(hub);
  const clickDisc = new THREE.Mesh(new THREE.CircleGeometry(0.26, 16), new THREE.MeshBasicMaterial({ visible: false }));
  clickDisc.position.z = 0.03;
  wheel.add(clickDisc);
  bake(wheel, [clickDisc]);
  const v = { i, g, wheel, wheelMat, needle, lamp, lampMat, clickDisc, nozzle, label: tag, local: 0, shown: 0, done: false, leakT: Math.random(), tick: 0 };
  clickDisc.userData.valve = v;
  return v;
});

// steam: a small pool of soft sprites
const steam = Array.from({ length: 48 }, () => {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
  sp.visible = false; scene.add(sp);
  return { sp, v: new THREE.Vector3(), life: 0, max: 1, size: 0.3 };
});
let steamIdx = 0;
function puff(pos, dir, n, speed, life, size) {
  for (let k = 0; k < n; k++) {
    const p = steam[steamIdx++ % steam.length];
    p.sp.position.copy(pos);
    p.v.copy(dir).multiplyScalar(speed * (0.7 + Math.random() * 0.6)).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6).multiplyScalar(speed * 0.4));
    p.life = p.max = life * (0.7 + Math.random() * 0.6); p.size = size; p.sp.visible = true;
  }
}
function updateSteam(dt) {
  for (const p of steam) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.v.multiplyScalar(1 - dt * 1.5); p.v.y += dt * 0.6;
    p.sp.position.addScaledVector(p.v, dt);
    const k = 1 - p.life / p.max;
    p.sp.scale.setScalar(p.size * (0.5 + k * 2.5));
    p.sp.material.opacity = Math.max(0, 0.7 * (1 - k));
    if (p.life <= 0) p.sp.visible = false;
  }
}
const valveWorld = new THREE.Vector3(), valveLocal = new THREE.Vector3(), steamDir = new THREE.Vector3();
function nearVolume(pos, base) { camera.getWorldPosition(camWorld); return base / Math.max(1, pos.distanceTo(camWorld) / 3); }
function ventFx(v, big) {
  v.nozzle.getWorldPosition(valveWorld);
  puff(valveWorld, steamDir.set(0, 1, 0), big ? 14 : 10, big ? 4 : 3, big ? 2.2 : 1.6, big ? 0.6 : 0.45);
  noise(5000, big ? 1.6 : 1.2, nearVolume(valveWorld, big ? 0.5 : 0.3));
  tone(70, 0.6, nearVolume(valveWorld, 0.2), 'sawtooth', 40);
}


// The Foundry explosion: a fireball in the Foundry, then a wall of fire that rolls out through the
// whole Works. Whoever it reaches dies (host decides; guests just watch it come).
const BLAST_O = new THREE.Vector3(0, 2, -31);
const BLAST_SPEED = 24;                    // m/s: about a second and a half to reach the Pit
const blastLight = new THREE.PointLight(0xffb060, 0, 140, 1.1);
blastLight.position.copy(BLAST_O);
scene.add(blastLight);
const fireTex = art.glowTexture('rgba(255,170,60,1)');
const blastAdd = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
const fireballs = [[0xfff2d0, 9, 1.0], [0xffb040, 7, 1.3], [0xff5a10, 12, 1.8]].map(([c, size, dur]) => {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), blastAdd(c, 0));
  m.position.copy(BLAST_O); m.visible = false; scene.add(m);
  return { m, size, dur };
});
const fireFront = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), blastAdd(0xff6a18, 0));
fireFront.material.side = THREE.DoubleSide;
fireFront.position.copy(BLAST_O); fireFront.visible = false; scene.add(fireFront);
const frontEdge = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), blastAdd(0xffe0a0, 0));
frontEdge.material.side = THREE.DoubleSide;
frontEdge.position.copy(BLAST_O); frontEdge.visible = false; scene.add(frontEdge);
const flames = Array.from({ length: 90 }, () => {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
  sp.visible = false; scene.add(sp);
  return { sp, v: new THREE.Vector3(), life: 0, max: 1, size: 1 };
});
const debrisMat = darkMetal.clone(); debrisMat.emissive = new THREE.Color(0x7a2200);
const debris = Array.from({ length: 28 }, (_, i) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.15 + Math.random() * 0.5, 0.08 + Math.random() * 0.3, 0.15 + Math.random() * 0.6), debrisMat);
  m.visible = false; scene.add(m);
  return { m, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
});
const whiteout = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
whiteout.renderOrder = 1000;
camera.add(whiteout);
const blastFx = { t: -1 };                 // seconds since the blast, -1 when idle
let blastKill = null;                      // host: who the fire front hasn't reached yet
function explodeFoundry() {
  blastFx.t = 0;
  for (const f of fireballs) { f.m.visible = true; f.m.scale.setScalar(0.1); }
  for (const p of flames) {
    const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize();
    p.sp.position.copy(BLAST_O).addScaledVector(dir, Math.random() * 2);
    p.v.copy(dir).multiplyScalar(5 + Math.random() * 14);
    p.life = p.max = 1.2 + Math.random() * 2; p.size = 1.5 + Math.random() * 2.5; p.sp.visible = true;
  }
  for (const d of debris) {
    d.m.position.copy(BLAST_O).add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random(), (Math.random() - 0.5) * 3));
    d.v.set((Math.random() - 0.5) * 22, 6 + Math.random() * 14, (Math.random() - 0.5) * 22);
    d.spin.set(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6);
    d.life = 9; d.m.visible = true;
  }
  for (const v of valves) ventFx(v, true);
  for (let k = 0; k < 18; k++) puff(BLAST_O, steamDir.set(Math.random() - 0.5, 1, Math.random() - 0.5).normalize(), 1, 8, 3.5, 2.2);
  // a crack, then the deep boom, then rolling thunder
  noise(3000, 0.4, 0.8); noise(90, 3.5, 0.9); tone(38, 3, 0.6, 'sawtooth', 16);
  setTimeout(() => { noise(60, 4, 0.6); tone(28, 3.5, 0.4, 'sawtooth', 14); }, 350);
  for (const h of hands) pulse(h, 1, 400);
}
function engulf() {                        // the fire front reached you
  G.blast = 1;
  noise(400, 2.5, 0.9); noise(2500, 1.6, 0.5); tone(55, 2, 0.5, 'sawtooth', 20);
  for (const h of hands) pulse(h, 1, 800);
}
function updateBlast(dt) {
  if (G.blast) {
    G.blast = Math.max(0, G.blast - dt * 0.35);
    whiteout.material.opacity = Math.min(1, G.blast * 1.4);
    whiteout.material.color.setRGB(1, 0.55 + 0.45 * G.blast, 0.2 + 0.8 * G.blast * G.blast);   // white-hot, cooling to orange
  } else whiteout.material.opacity = 0;
  if (blastFx.t < 0) return;
  const t = (blastFx.t += dt);
  blastLight.intensity = t < 0.15 ? 600 * (t / 0.15) : 600 * Math.exp(-(t - 0.15) * 1.6);
  for (const f of fireballs) {
    const k = Math.min(1, t / f.dur);
    f.m.scale.setScalar(f.size * (1 - Math.pow(1 - k, 3)) * (1 + 0.05 * Math.sin(t * 30)));
    f.m.rotation.set(t * 0.7, t * 1.1, 0);
    f.m.material.opacity = k < 1 ? 0.9 * (1 - k * 0.6) : Math.max(0, 0.36 - (t - f.dur) * 0.4);
    if (f.m.material.opacity <= 0 && k >= 1) f.m.visible = false;
  }
  const r = Math.max(0.1, (t - 0.3) * BLAST_SPEED);
  const frontOn = t > 0.3 && r < 90;
  fireFront.visible = frontEdge.visible = frontOn;
  if (frontOn) {
    fireFront.scale.setScalar(r); frontEdge.scale.setScalar(r * 1.02);
    const fade = Math.min(1, (90 - r) / 30);
    fireFront.material.opacity = 0.45 * fade; frontEdge.material.opacity = 0.35 * fade;
    fireFront.rotation.y = t;
  }
  for (const p of flames) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.v.multiplyScalar(1 - dt * 1.2); p.v.y += dt * 3;
    p.sp.position.addScaledVector(p.v, dt);
    const k = 1 - p.life / p.max;
    p.sp.scale.setScalar(p.size * (0.6 + k * 2));
    p.sp.material.opacity = Math.max(0, 1 - k);
    p.sp.material.color.setRGB(1, 0.9 - k * 0.6, 0.6 - k * 0.55);
    if (p.life <= 0) p.sp.visible = false;
  }
  for (const d of debris) {
    if (d.life <= 0) continue;
    d.life -= dt;
    d.v.y -= 9.8 * dt;
    d.m.position.addScaledVector(d.v, dt);
    d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
    const P = d.m.position;                                          // stays inside the Foundry walls
    if (P.x < -9.5 || P.x > 9.5) { P.x = Math.max(-9.5, Math.min(9.5, P.x)); d.v.x *= -0.4; }
    if (P.z < -39.5 || P.z > -22.5) { P.z = Math.max(-39.5, Math.min(-22.5, P.z)); d.v.z *= -0.4; }
    if (P.y < 0.08) { P.y = 0.08; d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.spin.multiplyScalar(0.5); if (Math.abs(d.v.y) > 2) noise(800, 0.08, 0.1); }
    if (P.y > 9) { P.y = 9; d.v.y = -Math.abs(d.v.y) * 0.3; }
    debrisMat.emissive.setRGB(0.48 * Math.max(0, 1 - t / 6), 0.13 * Math.max(0, 1 - t / 6), 0);
    if (d.life <= 0) d.m.visible = false;
  }
  // host: the front kills whoever it reaches
  if (blastKill && !IS_CLIENT()) {
    if (blastKill.host) {
      camera.getWorldPosition(camWorld);
      if (camWorld.distanceTo(BLAST_O) < r) {
        blastKill.host = false;
        engulf();
        const was = aiTarget; aiTarget = null;     // this one is for the host, not whoever an enemy is chasing
        hurtPlayer(9999);
        aiTarget = was;
      }
    }
    for (const pid of [...blastKill.remotes]) {
      const rm = remotes.get(pid);
      if (!rm || rm.dead) { blastKill.remotes.delete(pid); continue; }
      if (rm.head && rm.head.distanceTo(BLAST_O) < r) { blastKill.remotes.delete(pid); net.sendTo(pid, { t: 'blast' }); damageRemote(pid, 9999); }
    }
    if ((!blastKill.host && !blastKill.remotes.size) || r > 120) {
      blastKill = null;
      if (G.state !== 'gameover') gameOver();      // nobody outruns it
    }
  }
  if (t > 10) { blastFx.t = -1; blastLight.intensity = 0; }
}

// The vent alarm: while a work order is open a siren wails, red beacons spin around the Works and
// a red light pulses wherever you are. Runs on guests too (it follows G.order).
const BEACON_SPOTS = [                    // x, y, z, facing (yaw the beacon's front points)
  [0, 3.4, -11.85, 0], [11.85, 3.4, 0, -Math.PI / 2],                                  // Pit, over the north and east corridors
  [Math.sin(2.4) * 11.85, 3.4, Math.cos(2.4) * 11.85, 2.4 + Math.PI],                  // Pit, back walls
  [Math.sin(3.9) * 11.85, 3.4, Math.cos(3.9) * 11.85, 3.9 + Math.PI],
  [1.38, 2.3, -17, -Math.PI / 2],                                                       // north corridor
  [0, 3.6, -22.35, Math.PI],                                                            // Foundry, over the arch
  [9.68, 3.4, -36, -Math.PI / 2], [-9.68, 3.4, -30, Math.PI / 2],                     // Foundry walls
  [22.35, 3.4, 0, Math.PI / 2],                                                         // Scrapyard, over the corridor
];
const beaconDomeOff = new THREE.MeshBasicMaterial({ color: 0x3a0806 });
const beaconDomeOn = new THREE.MeshBasicMaterial({ color: 0xff2a14 });
const beaconBeamMat = new THREE.MeshBasicMaterial({ color: 0xff3018, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const beacons = BEACON_SPOTS.map(([x, y, z, yaw]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z); g.rotation.y = yaw;
  scene.add(g);
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.2), consoleBlack); mount.position.set(0, -0.11, 0.1); g.add(mount);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.03), consoleBlack); back.position.set(0, -0.02, 0.0); g.add(back);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.05, 12), consoleSteel); base.position.set(0, -0.06, 0.12); g.add(base);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), beaconDomeOff); dome.position.set(0, -0.035, 0.12); g.add(dome);
  const cage = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.006, 4, 12).rotateX(Math.PI / 2), consoleSteel); cage.position.set(0, -0.005, 0.12); g.add(cage);
  const spin = new THREE.Group(); spin.position.set(0, -0.0, 0.12); g.add(spin);
  for (const d of [1, -1]) {                                                     // two beams, back to back
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 14, 1, true).rotateZ(d * Math.PI / 2).translate(d * 1.1, 0, 0), beaconBeamMat);
    spin.add(beam);
  }
  spin.visible = false;
  return { g, dome, spin };
});
const alarmLight = new THREE.PointLight(0xff2010, 0, 14, 1.2);
scene.add(alarmLight);
let siren = null, alarmOn = false;
function startSiren() {
  if (siren || !audioUnlocked || !ac) return;
  try {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), gn = ac.createGain();
    o.type = 'sawtooth'; o2.type = 'square';
    f.type = 'lowpass'; f.frequency.value = 1600;
    gn.gain.value = 0;
    gn.gain.setTargetAtTime(0.05, ac.currentTime, 0.15);
    o.connect(f); o2.connect(f); f.connect(gn).connect(ac.destination);
    o.start(); o2.start();
    siren = { o, o2, gn, phase: 0 };
  } catch { /* optional */ }
}
function stopSiren() {
  if (!siren) return;
  const sv = siren; siren = null;
  try { sv.gn.gain.setTargetAtTime(0, ac.currentTime, 0.12); setTimeout(() => { try { sv.o.stop(); sv.o2.stop(); } catch {} }, 600); } catch { /* optional */ }
}
function updateAlarm(dt) {
  const o = G.order, on = !!o;
  if (on !== alarmOn) {
    alarmOn = on;
    for (const b of beacons) { b.spin.visible = on; b.dome.material = on ? beaconDomeOn : beaconDomeOff; }
    if (on) { startSiren(); for (const h of hands) pulse(h, 1, 250); }
    else { stopSiren(); alarmLight.intensity = 0; }
  }
  if (!on) return;
  if (!siren) startSiren();                                     // audio may only have unlocked just now
  const urgent = o.t < 15;
  const spinRate = urgent ? 9 : 5;
  for (const b of beacons) b.spin.rotation.y += dt * spinRate;
  // a red wash that pulses wherever you are
  camera.getWorldPosition(camWorld);
  alarmLight.position.set(camWorld.x, camWorld.y + 2.2, camWorld.z);
  const t = clock.elapsedTime;
  alarmLight.intensity = 10 + 10 * Math.sin(t * spinRate);
  // the siren wails, faster when time is nearly up
  if (siren) {
    siren.phase += dt * (urgent ? 1.1 : 0.5) * Math.PI * 2;
    const fq = 560 + 280 * Math.sin(siren.phase);
    try {
      siren.o.frequency.setTargetAtTime(fq, ac.currentTime, 0.02);
      siren.o2.frequency.setTargetAtTime(fq * 1.005, ac.currentTime, 0.02);
      siren.gn.gain.setTargetAtTime(urgent ? 0.065 : 0.045, ac.currentTime, 0.2);
    } catch { /* optional */ }
  }
}

// Host: start, run and settle the order
let orderId = 1;
function startOrder() {
  if (G.order || IS_CLIENT()) return;
  G.order = { id: orderId++, t: ORDER_TIME, total: ORDER_TIME, prog: valves.map(() => 0) };
  map.openDoor('north');                         // it wants the job done, so it opens the way
  ledger.observe('orderStart');
  setTermMessage('VENT THE FOUNDRY', '#ffcf6a');
  for (let k = 0; k < 4; k++) setTimeout(() => tone(k % 2 ? 520 : 390, 0.35, 0.15, 'square'), k * 400);   // klaxon
}
function turnValve(i, a) {
  const o = G.order;
  if (!o || !(a > 0) || o.prog[i] >= 1) return;
  o.prog[i] = Math.min(1, o.prog[i] + a / VALVE_TURN);
  if (o.prog[i] >= 1 && o.prog.every(p => p >= 1)) completeOrder();
}
function completeOrder() {
  G.order = null;                                   // no pay: you get to live
  setTermMessage('FOUNDRY VENTED', '#6aff8a');
  tone(440, 0.15, 0.15); setTimeout(() => tone(660, 0.15, 0.15), 150); setTimeout(() => tone(880, 0.3, 0.15), 300);
  ledger.observe('orderDone');
  if (IS_HOST()) net.send({ t: 'order', ok: 1 });
}
function failOrder() {
  G.order = null;
  map.flood();
  setTermMessage('THE FOUNDRY EXPLODED', '#ff5a3a');
  explodeFoundry();
  ledger.observe('orderFailed');
  if (IS_HOST()) net.send({ t: 'order', ok: 0 });
  // the whole Works goes up: the fire front kills everyone it reaches, which is everyone
  blastKill = { host: !G.down, remotes: new Set([...remotes].filter(([, r]) => !r.dead).map(([pid]) => pid)) };
}
function updateOrder(dt) {
  if (G.state !== 'wave') return;
  if (!G.orderTried && G.wave >= 3 && !G.boss && G.waveTime > 12) {
    G.orderTried = true;
    if (Math.random() < 0.5) startOrder();
  }
  const o = G.order;
  if (!o) return;
  o.t -= dt;
  if (o.t <= 0) failOrder();
}

// Hands: grab the rim and crank. Guests send their turning to the host.
const valveSend = valves.map(() => 0);
let valveSendT = 0;
function applyTurn(v, a) {
  if (!(a > 0)) return;
  if (IS_CLIENT()) { v.local = Math.min(1, v.local + a / VALVE_TURN); valveSend[v.i] += a; }
  else turnValve(v.i, a);
}
function valveAngle(v, hand) {
  hand.grip.getWorldPosition(valveWorld);
  valveLocal.copy(valveWorld);
  v.wheel.worldToLocal(valveLocal);
  return { a: Math.atan2(valveLocal.y, valveLocal.x), r: Math.hypot(valveLocal.x, valveLocal.y), z: valveLocal.z };
}
function grabValve(hand) {
  if (!G.order) return false;
  for (const v of valves) {
    if (valveProgress(v) >= 1) continue;
    const { a, r, z } = valveAngle(v, hand);
    if (r > 0.06 && r < 0.34 && Math.abs(z) < 0.2) {
      hand.valve = { v, last: a };
      pulse(hand, 0.5, 30);
      tone(300, 0.05, 0.1);
      return true;
    }
  }
  return false;
}
function valveProgress(v) { return G.order ? Math.max(G.order.prog[v.i] ?? 0, v.local) : 0; }
function updateValves(dt) {
  updateSteam(dt);
  updateAlarm(dt);
  const o = G.order;
  if (o && o.id !== updateValves.id) { updateValves.id = o.id; for (const v of valves) { v.local = 0; v.done = false; } }
  // cranking
  for (const h of hands) {
    const hv = h.valve;
    if (!hv) continue;
    if (!o || valveProgress(hv.v) >= 1) { h.valve = null; continue; }
    const { a, r } = valveAngle(hv.v, h);
    if (r > 0.45) { h.valve = null; continue; }        // pulled your hand away
    let d = a - hv.last;
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    hv.last = a;
    if (d > 0) {                                        // anticlockwise opens it; the other way just ratchets
      applyTurn(hv.v, d);
      hv.v.tick += d;
      if (hv.v.tick > 0.35) { hv.v.tick = 0; pulse(h, 0.3, 15); tone(1400 + Math.random() * 200, 0.025, 0.06, 'square'); }
    } else if (d < -0.15) { pulse(h, 0.1, 8); }
  }
  if (IS_CLIENT()) {
    valveSendT -= dt;
    if (valveSendT <= 0) {
      valveSendT = 0.1;
      valveSend.forEach((a, i) => { if (a > 0) { net.send({ t: 'valve', i, a: +a.toFixed(3) }); valveSend[i] = 0; } });
    }
  }
  // looks: wheel, gauge, lamp, leaking steam
  const t = clock.elapsedTime;
  for (const v of valves) {
    const prog = valveProgress(v);
    v.shown += (prog * VALVE_TURN - v.shown) * Math.min(1, dt * 10);
    if (!o) v.shown += (0 - v.shown) * Math.min(1, dt * 0.5);
    v.wheel.rotation.z = v.shown;
    const pressure = !o ? 0.15 : prog >= 1 ? 0.08 : 0.25 + 0.75 * (1 - o.t / o.total);
    v.needle.rotation.z = Math.PI * 0.75 - pressure * Math.PI * 1.5 + (o && prog < 1 ? Math.sin(t * 40) * 0.03 * pressure : 0);
    const active = o && prog < 1;
    v.lampMat.color.setHex(!o ? 0x3a2a08 : prog >= 1 ? 0x2aff5a : (Math.sin(t * 8) > 0 ? 0xff1a0a : 0x3a0605));
    let near = false;
    if (active) for (const h of hands) if (h.inputSource && !h.valve) { const q = valveAngle(v, h); if (q.r < 0.34 && Math.abs(q.z) < 0.2) near = true; }
    v.wheelMat.emissive.setHex(near || hands.some(h => h.valve?.v === v) ? 0x5a2a08 : 0x000000);
    if (active) {
      v.leakT -= dt;
      if (v.leakT <= 0) {
        v.leakT = 0.25 + (1 - pressure) * 0.4;
        v.g.localToWorld(valveWorld.set((Math.random() - 0.5) * 0.3, 1.22, 0.2));
        v.g.getWorldDirection(steamDir);
        puff(valveWorld, steamDir, 1, 0.6 + pressure, 1.2, 0.25);
      }
    }
    if (o && prog >= 1 && !v.done) { v.done = true; ventFx(v, false); }
  }
}


// =====================================================================
// Notebooks: the logs left around the Works. Point at one (or click it) to read it, between rounds only
// =====================================================================
const bookLogs = map.logs.filter(l => l.manual);
// The page is drawn at twice its layout size so the text stays sharp in the headset
const PAGE_W = 520, PAGE_H = 800, PAGE_RES = 2;
const pageScr = art.makeScreen(0.52, 0.8, PAGE_W * PAGE_RES, PAGE_H * PAGE_RES);
pageScr.tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
const notePage = pageScr.mesh;
notePage.visible = false;
scene.add(notePage);
// Long notes run over several pages: a fixed, comfortable text size, and you turn the page
function pageLines(log) {
  const g = pageScr.ctx;
  const face = log.typed ? '"Courier New", monospace' : 'Georgia, "Times New Roman", serif';
  const size = log.typed ? 21 : 23, lh = Math.round(size * 1.45);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.font = `${size}px ${face}`;
  const per = Math.floor((735 - 150) / lh) - (log.sign ? 1 : 0);
  // fill pages a paragraph at a time, so a page turn falls between paragraphs where it can
  const pages = [[]];
  for (const para of log.body.split('\n')) {
    let wrapped = art.wrapText(g, para, PAGE_W - 72 - 36);
    let cur = pages[pages.length - 1];
    const need = wrapped.length + (cur.length ? 1 : 0);
    if (cur.length && cur.length + need > per) { cur = []; pages.push(cur); }
    if (cur.length) cur.push('');
    while (wrapped.length) {                                       // a paragraph longer than a page spills over
      const room = per - cur.length;
      cur.push(...wrapped.slice(0, room)); wrapped = wrapped.slice(room);
      if (wrapped.length) { cur = []; pages.push(cur); }
    }
  }
  return { face, size, lh, pages };
}
function drawPage(log, page = 0) {
  const g = pageScr.ctx;
  const { face, size, lh, pages } = pageLines(log);
  const lines = pages[page] ?? [], last = page >= pages.length - 1;
  g.setTransform(PAGE_RES, 0, 0, PAGE_RES, 0, 0);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const L = 72, TEXT_W = PAGE_W - L - 36, TOP = 150;
  // clean, light paper with faint rules lined up under the text
  g.fillStyle = '#f2ead6'; g.fillRect(0, 0, PAGE_W, PAGE_H);
  for (let k = 0; k < 250; k++) { g.fillStyle = `rgba(120,90,40,${Math.random() * 0.035})`; g.fillRect(Math.random() * PAGE_W, Math.random() * PAGE_H, 2 + Math.random() * 5, 2 + Math.random() * 5); }
  g.strokeStyle = 'rgba(70,110,170,0.22)'; g.lineWidth = 1;
  for (let y = TOP + 6; y < PAGE_H - 50; y += lh) { g.beginPath(); g.moveTo(22, y); g.lineTo(PAGE_W - 22, y); g.stroke(); }
  g.strokeStyle = 'rgba(190,60,50,0.3)'; g.beginPath(); g.moveTo(L - 12, 20); g.lineTo(L - 12, PAGE_H - 20); g.stroke();
  for (let y = 45; y < PAGE_H; y += 80) { g.fillStyle = '#d4c8ac'; g.beginPath(); g.arc(26, y, 7, 0, Math.PI * 2); g.fill(); }   // binder holes
  // heading (greyed on the follow-on pages)
  g.fillStyle = page ? 'rgba(26,20,14,0.45)' : '#1a140e'; g.font = `bold ${log.typed ? 24 : 30}px ${face}`;
  art.wrapText(g, (log.heading ?? log.title) + (page ? ' (cont.)' : ''), TEXT_W).forEach((l, k) => g.fillText(l, L, 80 + k * 32));
  g.fillStyle = 'rgba(26,20,14,0.5)'; g.fillRect(L, 108, TEXT_W, 2);
  // body: dark ink, generous spacing
  g.fillStyle = '#121218'; g.font = `${size}px ${face}`;
  lines.forEach((l, k) => g.fillText(l, L, TOP + k * lh));
  if (log.sign && last) { g.font = `italic ${size + 4}px ${face}`; g.fillText(log.sign, PAGE_W - 130, TOP + (lines.length + 0.8) * lh); }
  g.fillStyle = 'rgba(40,30,20,0.65)'; g.font = 'bold 14px monospace'; g.textAlign = 'center';
  const action = last ? 'TO CLOSE' : 'FOR THE NEXT PAGE';
  g.fillText(`${pages.length > 1 ? `PAGE ${page + 1}/${pages.length}  ·  ` : ''}POINT AND PULL TRIGGER (OR CLICK) ${action}`, PAGE_W / 2, PAGE_H - 16);
  if (!last) { g.font = 'bold 30px Georgia, serif'; g.textAlign = 'right'; g.fillText('→', PAGE_W - 30, PAGE_H - 44); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  pageScr.refresh();
  return pages.length;
}
const noteWarn = (() => {
  const scr = art.makeScreen(0.62, 0.16, 512, 132);
  const g = scr.ctx;
  g.fillStyle = 'rgba(20,6,4,0.88)'; g.fillRect(0, 0, 512, 132);
  g.strokeStyle = '#c89a1a'; g.lineWidth = 4; g.strokeRect(3, 3, 506, 126);
  g.fillStyle = '#ffd8b0'; g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText("THERE ISN'T ANY TIME TO READ", 256, 48);
  g.fillStyle = '#ffcf6a'; g.font = 'bold 24px monospace';
  g.fillText('(CHECK BETWEEN ROUNDS)', 256, 92);
  scr.refresh();
  scr.mesh.material.transparent = true;
  scr.mesh.visible = false;
  scene.add(scr.mesh);
  return { mesh: scr.mesh, t: 0, log: null };
})();
const noteState = { open: null, at: new THREE.Vector3(), page: 0, pages: 1 };
const noteWorld = new THREE.Vector3(), noteFwd = new THREE.Vector3();
function openNotebook(log) {
  noteState.page = 0; noteState.pages = drawPage(log, 0);
  camera.getWorldPosition(camWorld);
  camera.getWorldDirection(noteFwd);
  const pitch = Math.max(-0.6, Math.min(0.4, Math.asin(Math.max(-1, Math.min(1, noteFwd.y)))));   // where you're looking, within reason
  noteFwd.y = 0;
  if (noteFwd.lengthSq() < 1e-4) noteFwd.set(0, 0, -1);
  noteFwd.normalize().multiplyScalar(Math.cos(pitch)); noteFwd.y = Math.sin(pitch);
  notePage.position.copy(camWorld).addScaledVector(noteFwd, renderer.xr.isPresenting ? 0.55 : 0.72);   // a bit further on a flat screen so it all fits
  notePage.lookAt(camWorld);
  notePage.visible = true;
  noteState.open = log; noteState.at.copy(camWorld);
  noise(4000, 0.25, 0.08); tone(300, 0.06, 0.04, 'sine');           // pages rustling
  if (ledger.readLog(log.id, log.key, map.logs.length)) { tone(520, 0.12, 0.08, 'sine'); setTimeout(() => tone(780, 0.2, 0.08, 'sine'), 120); }
}
function closeNotebook() {
  if (!noteState.open) return;
  noteState.open = null; notePage.visible = false;
  noise(3000, 0.18, 0.06);
}
function turnPage() {
  if (!noteState.open) return;
  if (noteState.page < noteState.pages - 1) { drawPage(noteState.open, ++noteState.page); noise(4000, 0.2, 0.07); return; }
  closeNotebook();
}
function pressNotebook(log = bookLogs.find(l => l.id === 'rook')) {
  if (noteState.open === log) { closeNotebook(); return; }
  if (G.state === 'wave') {                                          // no reading in a fight
    noteWarn.t = 3.5; noteWarn.log = log;
    tone(140, 0.12, 0.1, 'square');
    return;
  }
  openNotebook(log);
}
const notebookBtns = bookLogs.map(log => {
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.34), new THREE.MeshBasicMaterial({ visible: false }));
  const holder = new THREE.Group();
  holder.position.y = 0.03;
  log.book.add(holder);
  holder.add(hit);
  const b = { mesh: hit, log, enabled: true, local: true, hovered: false, pressT: 0, onPress: () => pressNotebook(log),
    draw() { for (const m of log.covers) m.emissive.setHex(b.hovered ? 0x5a3a18 : 0x000000); } };
  hit.userData.button = b;
  buttons.push(b);
  return b;
});
const notebookBtn = notebookBtns.find(b => b.log.id === 'rook');
(() => {
  const hit = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.8), new THREE.MeshBasicMaterial({ visible: false }));
  const holder = new THREE.Group(); holder.position.z = -0.017;    // the button press nudges hit.position.z
  notePage.add(holder); holder.add(hit);
  const b = { mesh: hit, enabled: true, local: true, hovered: false, pressT: 0, onPress: turnPage, draw() {} };
  hit.userData.button = b;
  buttons.push(b);
})();
function updateNotebook(dt) {
  if (noteState.open) {
    camera.getWorldPosition(camWorld);
    if (G.state === 'wave' || camWorld.distanceTo(noteState.at) > 1.5) closeNotebook();   // walked off, or the wave started
  }
  if (noteWarn.t > 0 && noteWarn.log) {
    noteWarn.t -= dt;
    noteWarn.log.book.getWorldPosition(noteWorld);
    noteWarn.mesh.visible = true;
    noteWarn.mesh.position.set(noteWorld.x, noteWorld.y + 0.55 + Math.sin(clock.elapsedTime * 3) * 0.01, noteWorld.z);
    camera.getWorldPosition(camWorld);
    noteWarn.mesh.lookAt(camWorld);
    noteWarn.mesh.material.opacity = Math.min(1, noteWarn.t * 2);
  } else noteWarn.mesh.visible = false;
  // a faint glint so you notice them
  const k = Math.max(0, Math.sin(clock.elapsedTime * 2.2)) ** 8 * 0.25;
  for (const b of notebookBtns) if (!b.hovered) for (const m of b.log.covers) m.emissive.setRGB(k * 0.6, k * 0.4, k * 0.15);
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
  if (aiTarget) { damageRemote(aiTarget, amount); return; } // an enemy hurting another player
  if (G.state !== 'wave' || G.down) return;
  G.health -= amount;
  G.lastHurtT = clock.elapsedTime;
  G.damageFlash = Math.min(0.5, G.damageFlash + amount * 0.04);
  hurtAccum += amount;
  if (hurtAccum > 5) {
    ledger.observe('hurt', { amount: hurtAccum });
    for (const h of hands) pulse(h, 0.8, 60);
    noise(150, 0.15, 0.25);
    hurtAccum = 0;
  }
  if (G.health <= 0) {
    if (IS_HOST() && anyRemoteAlive()) { G.health = 0; G.down = true; setTermMessage('YOU ARE DOWN', '#ff5a3a'); } // spectate until the wave ends
    else gameOver();
  }
}

// =====================================================================
// Wave flow
// =====================================================================
function startWave() {
  if (G.state === 'gameover') { restart(); return; }
  if (G.state !== 'intermission') return;
  closeNotebook();
  if (G.offer) answerDare(false, true); // starting without answering counts as declining
  const left = G.scraps.filter(s => !s.heldBy && !s.stored && s.feeding <= 0); // the satchel keeps scrap safe
  if (left.length) {
    ledger.observe('lostScrap', { count: left.length });
    left.forEach(removeScrap);
  }
  G.wave++;
  G.state = 'wave';
  G.waveTime = 0;
  const plan = ledger.planWave(G.wave, { moved: G.wave > 1 ? G.waveStats.moved : undefined });
  G.waveStats = freshWaveStats();
  G.boss = plan.boss;
  G.speedMul = plan.speed;
  G.spawnQueue = plan.list.sort(() => Math.random() - 0.5).map(type => ({ type, gold: false }));
  for (let i = 0; i < plan.gold && i < G.spawnQueue.length; i++) G.spawnQueue[i].gold = true;
  G.spawnQueue.sort(() => Math.random() - 0.5);
  if (plan.boss) G.spawnQueue.splice(Math.min(2, G.spawnQueue.length), 0, { type: 'boss', gold: false });
  G.spawnTimer = 1.5;
  G.orderTried = false;
  ledger.observe('waveStart', { wave: G.wave });
  ledger.say('wave_start', { n: G.wave });
  const weapon = plan.boss ? WEAPONS[plan.boss.resist].name.toLowerCase() : '';
  for (const note of plan.notes) ledger.say(note, { n: G.wave, weapon });
  camera.getWorldPosition(camWorld);
  for (const [key, vars] of map.reshape(ledger.mood, camWorld)) ledger.say(key, vars);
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
  updateOrder(dt);
  if (!G.spawnQueue.length && !G.enemies.length && !G.order && !blastKill) {   // a running work order keeps the wave going
    G.state = 'intermission';
    clearProjectiles();
    map.calm();
    reviveAll();
    ledger.observe('waveClear', { wave: G.wave, time: G.waveTime });
    startBtn.set('START WAVE', true);
    setTermMessage('COLLECT AND LOG SCRAP');
    tone(220, 0.3, 0.15, 'triangle', 440);
    if (G.dare) settleDare();
    offerDare();
  }
}

// ---- Wagers ----
function settleDare() {
  const d = G.dare;
  G.dare = null;
  const won = ledger.checkDare(d, { ...G.waveStats, time: G.waveTime, health: G.health });
  if (won) {
    G.credits += d.reward;
    G.stats.earned += d.reward;
    tone(440, 0.15, 0.15); setTimeout(() => tone(660, 0.15, 0.15), 150); setTimeout(() => tone(880, 0.3, 0.15), 300);
  } else {
    G.credits = Math.max(0, G.credits - d.reward);
    tone(300, 0.5, 0.2, 'sawtooth', 80);
  }
  ledger.resolveDare(d, won);
  setTermMessage(won ? `WAGER WON +${d.reward} CR` : `WAGER LOST -${d.reward} CR`, won ? '#6aff8a' : '#ff5a3a');
  drawShop();
}
function offerDare() {
  const d = ledger.makeDare(G.wave + 1);
  if (!d || Math.random() < 0.35) return; // it doesn't always want to play
  G.offer = d;
  showWagerButtons(true);
  ledger.say('dare_offer', { dare: d.text, reward: d.reward });
  setTermMessage(`WAGER: ${d.short} ${d.reward}CR`, '#ffcf6a');
}
function answerDare(yes, silent) {
  if (!G.offer) return;
  if (yes) {
    G.dare = G.offer;
    ledger.say('dare_accepted');
    setTermMessage('WAGER ACCEPTED', '#ffcf6a');
  } else {
    ledger.declineDare(silent);
    if (!silent) setTermMessage('WAGER DECLINED');
  }
  G.offer = null;
  showWagerButtons(false);
}

function gameOver() {
  G.state = 'gameover';
  G.order = null;
  G.health = 0;
  G.dare = null; G.offer = null;
  showWagerButtons(false);
  clearProjectiles();
  map.calm();
  ledger.observe('death', { wave: G.wave });
  startBtn.set('RESTART', true);
  setTermMessage('BALANCE CLOSED', '#ff5a3a');
  tone(80, 2, 0.35, 'sawtooth', 25);
  showDeathScreen(speech.last);
  if (IS_HOST()) net.send({ t: 'over', remark: speech.last });
}

// ---- Death screen: floats in front of you with your run's numbers ----
const deathPanel = new THREE.Group();
deathPanel.visible = false;
scene.add(deathPanel);
const deathScreen = art.makeScreen(1.3, 0.8, 1024, 630);
deathPanel.add(deathScreen.mesh);
const deathRestart = art.makeButton(0.5, 0.14, 'RESTART', () => restart(), buttons);
deathRestart.accent = '#5a1408'; deathRestart.draw();
deathRestart.mesh.position.set(0, -0.52, 0.01);
deathPanel.add(deathRestart.mesh);
function showDeathScreen(remark) {
  camera.getWorldPosition(camWorld);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  fwd.y = 0;
  if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
  fwd.normalize();
  deathPanel.position.copy(camWorld).addScaledVector(fwd, 1.4);
  deathPanel.position.y = camWorld.y - 0.05;
  deathPanel.lookAt(camWorld.x, deathPanel.position.y, camWorld.z);
  const g = deathScreen.ctx, st = G.stats;
  g.fillStyle = '#0c0302'; g.fillRect(0, 0, 1024, 630);
  g.strokeStyle = '#ff2a10'; g.lineWidth = 8; g.strokeRect(4, 4, 1016, 622);
  g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillStyle = '#ff2a10'; g.font = 'bold 84px monospace'; g.fillText('BALANCE CLOSED', 512, 40);
  g.textAlign = 'left'; g.font = 'bold 38px monospace';
  const acc = st.shots ? Math.round((st.hits / st.shots) * 100) : 0;
  [
    ['WAVE REACHED', G.wave], ['KILLS', st.kills], ['ACCURACY', `${acc}%`],
    ['SCRAP SOLD', st.sold], ['CREDITS EARNED', st.earned], ['BEST WAVE EVER', ledger.memory.bestWave],
    ['LOGS FOUND', `${(ledger.memory.logsRead ?? []).length} / ${map.logs.length}`],
  ].forEach(([k, v], i) => {
    const y = 160 + i * 42;
    g.fillStyle = '#9a6a5a'; g.fillText(k, 120, y);
    g.fillStyle = '#ffd8c0'; g.fillText(String(v), 680, y);
  });
  g.fillStyle = '#ff8a4a'; g.font = 'italic 32px monospace';
  art.wrapText(g, `"${remark}"`, 880).slice(0, 2).forEach((l, i) => g.fillText(l, 72, 470 + i * 42));
  g.fillStyle = '#7a3a2a'; g.font = '24px monospace'; g.fillText('THE LEDGER', 72, 570);
  deathScreen.refresh();
  deathPanel.visible = true;
}

function restart() {
  for (const e of [...G.enemies]) e.group.removeFromParent();
  for (const s of [...G.scraps]) removeScrap(s);
  clearProjectiles();
  Object.assign(G, {
    state: 'intermission', wave: 0, credits: 0, health: G.maxHealth,
    owned: { pistol: true, shotgun: false, rifle: false }, enemies: [], spawnQueue: [], lastScan: '',
    guns: freshGuns(), kick: 0, bloom: 0, upgrades: { damage: 0, rate: 0, mag: 0 },
    offer: null, dare: null, boss: null, waveStats: freshWaveStats(), stats: freshStats(), faceHugger: null, holstered: false, bag: [], down: false, lastHurtT: -99, order: null,
  });
  if (IS_HOST()) { for (const r of remotes.values()) Object.assign(r, remoteFresh()); net.send({ t: 'restart' }); }
  deathPanel.visible = false;
  map.calm();
  mountGun();
  showWagerButtons(false);
  equip('pistol');
  startBtn.set('START WAVE', true);
  setTermMessage('FEED SCRAP TO THE CHUTE');
  ledger.greet();
}

// =====================================================================
// Controllers
// =====================================================================
const modelFactory = new XRControllerModelFactory();
const laserMat = new THREE.LineBasicMaterial({ color: 0xffcf6a });

// Wrist display on the left hand
const wrist = art.makeScreen(0.13, 0.1, 384, 296);
let wristTimer = 0, wristKey = '';
function drawWrist() {
  const g = wrist.ctx;
  g.fillStyle = '#0a0403'; g.fillRect(0, 0, 384, 296);
  g.fillStyle = '#2a0f0b'; g.fillRect(16, 16, 352, 40);
  g.fillStyle = G.health > 35 ? '#ff6a2a' : '#ff1a0a'; g.fillRect(16, 16, 352 * Math.max(0, G.health) / G.maxHealth, 40);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 30px monospace'; g.textBaseline = 'top';
  g.fillText(`HP ${Math.ceil(Math.max(0, G.health))}${G.regenFlash > 0 ? '  + REGEN' : ''}`, 24, 22);
  g.fillText(`${G.credits} CR`, 16, 76);
  g.fillText(`WAVE ${G.wave}`, 16, 120);
  g.fillStyle = '#9a6a5a'; g.font = '24px monospace';
  g.fillText(G.holstered ? `${WEAPONS[G.weapon].name} HOLSTERED` : `${WEAPONS[G.weapon].name} ${ammoText()}`, 16, 166);
  // satchel: every barcode you're carrying (green once logged, top piece first)
  g.fillStyle = '#2a0f0b'; g.fillRect(8, 198, 368, 2);
  g.fillStyle = '#ffcf6a'; g.font = 'bold 20px monospace';
  g.fillText(`SATCHEL ${G.bag.length}/${BAG_MAX}`, 16, 206);
  [...G.bag].reverse().forEach((sc, i) => {
    g.fillStyle = sc.logged ? '#6aff8a' : (i === 0 ? '#ffd8c0' : '#9a6a5a');
    g.font = (i === 0 ? 'bold ' : '') + '20px monospace';
    g.fillText(sc.code, 16 + (i % 4) * 92, 234 + Math.floor(i / 4) * 28);
  });
  if (G.order) {
    const done = valves.filter(v => valveProgress(v) >= 1).length, secs = Math.max(0, Math.ceil(G.order.t));
    g.fillStyle = secs <= 15 ? '#ff5a3a' : '#ffcf6a'; g.font = 'bold 20px monospace';
    g.fillText(`VENT ${done}/3 ${secs}s`, 214, 136);
  }
  if (G.dare) {
    g.fillStyle = '#ffcf6a'; g.font = 'bold 22px monospace';
    g.fillText('WAGER', 220, 80);
    g.fillText(ledger.dareProgress(G.dare, { ...G.waveStats, time: G.waveTime }), 220, 108);
  }
  wrist.refresh();
}

const hands = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  const model = modelFactory.createControllerModel(grip);
  grip.add(model);
  player.add(ray, grip);

  const laser = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), laserMat);
  laser.visible = false;
  ray.add(laser);

  const hand = {
    ray, grip, model, laser, side: null, inputSource: null, held: null,
    hoverButton: null, triggerDown: false, history: [],
    turnLatched: false, aWas: false, bWas: false, gunGrab: null, item: null, faceGrab: false, vel: new THREE.Vector3(), lastPos: null,
  };
  grip.addEventListener('connected', (e) => {
    hand.inputSource = e.data;
    hand.side = e.data.handedness;
    model.visible = false; // gloved hands replace the controller models
    if (hand.side === 'right') mountGun();
  });
  grip.addEventListener('disconnected', () => { release(hand); hand.inputSource = null; });
  grip.addEventListener('selectstart', () => {
    if (hand.hoverButton) { pressButton(hand.hoverButton, hand); return; }
    if (hand.side === 'right' && !G.holstered) { hand.triggerDown = true; shootFromHand(hand); }
  });
  grip.addEventListener('selectend', () => { hand.triggerDown = false; });
  grip.addEventListener('squeezestart', () => grab(hand));
  grip.addEventListener('squeezeend', () => release(hand));
  return hand;
});

function rightHand() { return hands.find(h => h.side === 'right'); }

// =====================================================================
// Hands: gloved hands that follow your controllers and buttons
// =====================================================================
const gloveMat = art.lit({ color: 0x3e322c, roughness: 0.8, metalness: 0.2 });
const gloveArmor = art.lit({ color: 0x4a403a, roughness: 0.4, metalness: 0.8 });
// Built in "hand space": fingers point -Z, back of the hand faces +Y, wrist at the origin.
// The base model is a left hand (thumb on +X); the right hand is a mirror image.
function buildHand(side) {
  const root = new THREE.Group();
  const hand = new THREE.Group();
  root.add(hand);
  if (side === 'right') hand.scale.x = -1;
  box(0.08, 0.026, 0.09, 0, 0, -0.045, gloveMat, hand);                    // palm
  box(0.07, 0.008, 0.06, 0, 0.016, -0.05, gloveArmor, hand);               // armour plate on the back
  box(0.062, 0.045, 0.075, 0, -0.002, 0.035, gloveMat, hand);              // cuff
  const fingers = [];
  [0.029, 0.01, -0.01, -0.029].forEach((x, i) => {
    const lens = i === 0 ? [0.042, 0.026, 0.02] : i === 3 ? [0.032, 0.02, 0.017] : [0.045, 0.028, 0.021];
    let parent = hand;
    const joints = [];
    lens.forEach((len, j) => {
      const joint = new THREE.Group();
      joint.position.set(j === 0 ? x : 0, 0, j === 0 ? -0.09 : -lens[j - 1]);
      parent.add(joint);
      box(0.017, 0.017, len, 0, 0, -len / 2, j === 0 ? gloveArmor : gloveMat, joint);
      joints.push(joint);
      parent = joint;
    });
    fingers.push(joints);
  });
  const thumb = new THREE.Group();
  thumb.position.set(0.04, -0.006, -0.025);
  thumb.rotation.set(0, -0.7, -0.5);
  hand.add(thumb);
  box(0.02, 0.02, 0.04, 0, 0, -0.02, gloveMat, thumb);
  const thumbTip = new THREE.Group();
  thumbTip.position.z = -0.04;
  thumb.add(thumbTip);
  box(0.018, 0.018, 0.03, 0, 0, -0.015, gloveArmor, thumbTip);
  return { root, hand, fingers, thumb, thumbTip, curl: [0.2, 0.2, 0.2, 0.2] };
}
// curl 0 = open hand, 1 = fist. Index is finger 0.
function poseHand(h, index, others, dt) {
  const target = [index, others, others, others];
  h.fingers.forEach((joints, i) => {
    h.curl[i] += (target[i] - h.curl[i]) * Math.min(1, dt * 18);
    const c = h.curl[i];
    joints[0].rotation.x = -c * 1.5;
    joints[1].rotation.x = -c * 1.6;
    joints[2].rotation.x = -c * 1.0;
  });
  h.thumbTip.rotation.x = -others * 0.6;
}

// Left hand: lives on the controller. The forward direction comes from the
// controller's pointing ray, so the fingers point where you point.
const leftHand = buildHand('left');
leftHand.root.visible = false;
// Right hand: wrapped around the gun's grip, finger on the trigger
const rightHandModel = buildHand('right');
gunKick.add(rightHandModel.root);
// Rotate hand space onto the gun: back of hand faces right, knuckles run down the grip
const GUN_HAND_Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, -1, 0), V3(1, 0, 0), V3(0, 0, 1)));
const GUN_HAND_POS = V3(0.026, -0.065, 0.155);
rightHandModel.root.quaternion.copy(GUN_HAND_Q);
rightHandModel.root.position.copy(GUN_HAND_POS);

// ---- Holster on your right hip ----
const holster = new THREE.Group();
holster.visible = false;
scene.add(holster);
{
  const leather = art.lit({ color: 0x3a2418 });
  const hb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), leather); m.position.set(x, y, z); holster.add(m); };
  hb(0.07, 0.24, 0.02, 0, -0.04, -0.05); hb(0.07, 0.24, 0.02, 0, -0.04, 0.05); hb(0.02, 0.24, 0.1, 0.035, -0.04, 0); // open-topped sleeve
  hb(0.09, 0.03, 0.12, 0, 0.09, 0);                                                                              // rim
}
const holsterMount = new THREE.Group();
holsterMount.position.set(0, 0.11, 0);
holsterMount.rotation.x = -Math.PI / 2; // barrel pointing down into the holster
holster.add(holsterMount);
const holsterWorld = new THREE.Vector3(), hipFwd = new THREE.Vector3(), hipRight = new THREE.Vector3();
function updateHolster() {
  holster.visible = renderer.xr.isPresenting;
  if (!holster.visible) return;
  camera.getWorldPosition(camWorld);
  camera.getWorldDirection(hipFwd); hipFwd.y = 0;
  if (hipFwd.lengthSq() < 0.001) hipFwd.set(0, 0, -1);
  hipFwd.normalize();
  hipRight.crossVectors(hipFwd, THREE.Object3D.DEFAULT_UP);
  holster.position.copy(camWorld).addScaledVector(hipFwd, 0.02).addScaledVector(hipRight, 0.24);
  holster.position.y = camWorld.y - 0.62;
  holster.rotation.y = Math.atan2(-hipFwd.x, -hipFwd.z);
  holster.getWorldPosition(holsterWorld);
}
function nearHolster(hand) {
  hand.grip.getWorldPosition(handWorld);
  return handWorld.distanceTo(holsterWorld) < 0.25;
}
function toggleHolster() {
  G.holstered = !G.holstered;
  G.twoHanded = false;
  for (const h of hands) h.gunGrab = null;
  mountGun();
  noise(G.holstered ? 1500 : 2500, 0.08, 0.2); tone(G.holstered ? 300 : 500, 0.06, 0.1, 'square');
  pulse(rightHand(), 0.5, 40);
  drawWrist();
}

// ---- Scrap satchel on your back: reach over your shoulder to store or take out ----
const BAG_MAX = 8;
const bagWorld = new THREE.Vector3(), bagFwd = new THREE.Vector3();
function updateBagPoint() {
  camera.getWorldPosition(camWorld);
  camera.getWorldDirection(bagFwd); bagFwd.y = 0;
  if (bagFwd.lengthSq() < 0.001) bagFwd.set(0, 0, -1);
  bagFwd.normalize();
  bagWorld.copy(camWorld).addScaledVector(bagFwd, -0.2);
  bagWorld.y -= 0.1;
}
function nearBag(pos) { return pos.distanceTo(bagWorld) < 0.32; }
function storeScrap(sc) {
  const owner = actingPlayer ?? (IS_CLIENT() ? net.myId : 'h');
  if (G.scraps.filter(x => x.stored && (x.storedBy ?? 'h') === owner).length >= BAG_MAX) return false;
  if (IS_CLIENT()) { sc.mesh.getWorldPosition(_np); net.send({ t: 'drop', id: sc.id, p: R3(_np), v: [0, 0, 0], bag: 1 }); }
  sc.storedBy = owner; sc.storeSeq = ++bagSeq;
  if (actingPlayer) { sc.stored = true; sc.flying = false; sc.desktopFly = false; sc.mesh.removeFromParent(); return true; } // a guest's satchel
  sc.stored = true;
  sc.flying = false; sc.desktopFly = false;
  sc.mesh.removeFromParent();
  G.bag.push(sc);
  noise(2600, 0.18, 0.15); tone(420, 0.08, 0.06, 'triangle', 300); // zip
  drawWrist();
  return true;
}
function takeFromBag(hand) {
  const sc = G.bag.pop();
  if (!sc) return;
  if (IS_CLIENT()) net.send({ t: 'hold', id: sc.id });
  sc.stored = false;
  hand.grip.getWorldPosition(handWorld);
  sc.mesh.position.copy(handWorld);
  scene.add(sc.mesh);
  hand.history = [];
  attachScrap(sc, hand);
  noise(2600, 0.15, 0.12);
  drawWrist();
}

// Stat display worn like a watch on the back of the left wrist
const strap = box(0.066, 0.049, 0.022, 0, -0.002, 0.04, gloveArmor, leftHand.hand);
strap.material = gloveArmor;
wrist.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, 0, -1), V3(1, 0, 0), V3(0, -1, 0)));
wrist.mesh.position.set(0, -0.0285, 0.04);
leftHand.hand.add(wrist.mesh);

const handFwd = new THREE.Vector3(), handBack = new THREE.Vector3(), handX = new THREE.Vector3(), handZ = new THREE.Vector3();
const gripInv = new THREE.Quaternion(), rayQ2 = new THREE.Quaternion(), basisM = new THREE.Matrix4();
function updateHands(dt) {
  if (G.preview) return; // debug: leave hands where a test put them
  const lh = supportHand();
  leftHand.root.visible = !!lh && renderer.xr.isPresenting;
  rightHandModel.root.visible = renderer.xr.isPresenting;
  if (lh) {
    if (leftHand.root.parent !== lh.grip) lh.grip.add(leftHand.root);
    // Work out "forward" in the controller grip's frame from its pointing ray
    lh.ray.getWorldQuaternion(rayQ2);
    lh.grip.getWorldQuaternion(gripInv).invert();
    handFwd.set(0, 0, -1).applyQuaternion(rayQ2).applyQuaternion(gripInv);
    handBack.set(-1, 0, 0);                         // back of the left hand faces outward
    handFwd.addScaledVector(handBack, -handFwd.dot(handBack)).normalize();
    handZ.copy(handFwd).negate();
    handX.crossVectors(handBack, handZ);
    basisM.makeBasis(handX, handBack, handZ);
    leftHand.root.quaternion.setFromRotationMatrix(basisM);
    leftHand.root.position.copy(handZ).multiplyScalar(0.075).addScaledVector(handBack, 0.03);
    const pad = lh.inputSource.gamepad?.buttons ?? [];
    const busy = !!(lh.held || lh.item || lh.gunGrab);
    poseHand(leftHand, busy ? 0.9 : (pad[0]?.value ?? 0) * 0.9 + 0.1, busy ? 1 : (pad[1]?.value ?? 0) * 0.85 + 0.15, dt);
  }
  const rh = rightHand();
  const rpad = rh?.inputSource?.gamepad?.buttons ?? [];
  if (G.holstered && rh) {
    // Gun away: a free right hand on the controller, mirroring the left
    if (rightHandModel.root.parent !== rh.grip) rh.grip.add(rightHandModel.root);
    rh.ray.getWorldQuaternion(rayQ2);
    rh.grip.getWorldQuaternion(gripInv).invert();
    handFwd.set(0, 0, -1).applyQuaternion(rayQ2).applyQuaternion(gripInv);
    handBack.set(1, 0, 0);                          // back of the right hand faces outward
    handFwd.addScaledVector(handBack, -handFwd.dot(handBack)).normalize();
    handZ.copy(handFwd).negate();
    handX.crossVectors(handBack, handZ);
    basisM.makeBasis(handX, handBack, handZ);
    rightHandModel.root.quaternion.setFromRotationMatrix(basisM);
    rightHandModel.root.position.copy(handZ).multiplyScalar(0.075).addScaledVector(handBack, 0.03);
    const busy = !!rh.held;
    poseHand(rightHandModel, busy ? 0.9 : (rpad[0]?.value ?? 0) * 0.9 + 0.1, busy ? 1 : (rpad[1]?.value ?? 0) * 0.85 + 0.15, dt);
  } else {
    if (rightHandModel.root.parent !== gunKick) {
      gunKick.add(rightHandModel.root);
      rightHandModel.root.quaternion.copy(GUN_HAND_Q);
      rightHandModel.root.position.copy(GUN_HAND_POS);
    }
    poseHand(rightHandModel, 0.35 + (rpad[0]?.value ?? 0) * 0.35, 1, dt);
  }
}


function mountGun() {
  const rh = rightHand();
  if (G.holstered) {
    holsterMount.add(gun);
    gun.position.set(0, 0, 0);
    gun.rotation.set(0, 0, 0);
  } else if (renderer.xr.isPresenting && rh) {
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
  if (IS_CLIENT() && !btn.local) { net.send({ t: 'press', i: buttons.indexOf(btn) }); return; } // shared terminal/shop: the host handles it
  btn.onPress();
}

const rayOrigin = new THREE.Vector3(), rayDir = new THREE.Vector3(), rayQuat = new THREE.Quaternion();
function handRay(hand) {
  hand.ray.getWorldPosition(rayOrigin);
  hand.ray.getWorldQuaternion(rayQuat);
  rayDir.set(0, 0, -1).applyQuaternion(rayQuat);
}

// Bullets leave the muzzle along the barrel (which follows both hands when steadied)
function shootFromHand(hand) {
  const m = models[G.weapon];
  const origin = m.group.localToWorld(V3(0, m.boreY, m.muzzle));
  const dir = V3(0, 0, -1).transformDirection(gun.matrixWorld);
  fire(origin, dir, hand);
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
  if (G.faceHugger && !hand.faceGrab) {
    hand.grip.getWorldPosition(handWorld);
    camera.getWorldPosition(camWorld);
    if (handWorld.distanceTo(camWorld) < 0.45) { hand.faceGrab = true; pulse(hand, 0.8, 60); return; }
  }
  if (hand.held || hand.item || hand.gunGrab) return;
  // Right hand at your hip: holster or draw the gun
  if (hand === rightHand() && renderer.xr.isPresenting && nearHolster(hand)) { toggleHolster(); return; }
  if (gunGrab(hand)) return;
  if (grabValve(hand)) return;
  hand.grip.getWorldPosition(handWorld);
  let best = null, bestD = GRAB_REACH;
  for (const s of G.scraps) {
    if (s.feeding > 0 || s.carriedBy || s.stored || s.remoteHeld) continue;
    const d = s.mesh.getWorldPosition(new THREE.Vector3()).distanceTo(handWorld);
    if (d < bestD) { best = s; bestD = d; }
  }
  if (!best) {
    // Reaching over your shoulder: take the top piece out of the satchel
    updateBagPoint();
    if (G.bag.length && nearBag(handWorld)) takeFromBag(hand);
    return;
  }
  best.flying = false;
  best.desktopFly = false;
  hand.history = [];
  attachScrap(best, hand);
  if (IS_CLIENT()) net.send({ t: 'hold', id: best.id });
}

// Let go: drop it, throw it, or drop it straight into the hopper
function release(hand) {
  if (hand.faceGrab) { hand.faceGrab = false; return; }
  if (hand.valve) { hand.valve = null; return; }
  if (gunRelease(hand)) return;
  const s = hand.held;
  if (!s) return;
  hand.held = null;
  s.heldBy = null;
  scene.attach(s.mesh);
  if (IS_CLIENT()) {
    // tell the host where it went; its physics, hopper and satchel take it from here
    updateBagPoint();
    if (nearBag(s.mesh.position) && storeScrap(s)) { drawWrist(); return; }
    const hh = hand.history, v = new THREE.Vector3();
    if (hh.length >= 2) {
      const last = hh[hh.length - 1], first = hh.find(e => last.t - e.t <= 0.1) ?? hh[0], span = last.t - first.t;
      if (span > 0.005) v.subVectors(last.p, first.p).divideScalar(span).multiplyScalar(THROW_BOOST);
    }
    net.send({ t: 'drop', id: s.id, p: R3(s.mesh.position), v: R3(v) });
    return;
  }
  // Let go over your shoulder: into the satchel
  updateBagPoint();
  if (nearBag(s.mesh.position)) {
    if (storeScrap(s)) return;
    tone(150, 0.15, 0.1, 'square'); // satchel full
  }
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
function isShown(obj) {
  for (let o = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}
function updatePointer(hand) {
  handRay(hand);
  raycaster.set(rayOrigin, rayDir);
  raycaster.far = 2.0; // buttons only work up close
  pointTargets.length = 0;
  for (const b of buttons) if (isShown(b.mesh)) pointTargets.push(b.mesh);
  const hit = raycaster.intersectObjects(pointTargets, false)[0];
  hand.hoverButton = hit?.object.userData.button ?? null;
  hand.laser.visible = !!hand.hoverButton;
  if (hit) hand.laser.scale.z = hit.distance;
}

// Walking with the left thumbstick, in the direction you're looking
const blockers = [new THREE.Vector3(-1.0, 0, -1.25), new THREE.Vector3(1.0, 0, -1.25), HOPPER];
for (const b of blockers) map.addCircle(b.x, b.z, 0.45); // terminals and hopper are solid
const headQuat = new THREE.Quaternion(), moveFwd = new THREE.Vector3(), moveRight = new THREE.Vector3(), moveStep = new THREE.Vector3();
function walk(x, y, dt) {
  if (Math.hypot(x, y) < 0.15) return; // dead zone
  camera.getWorldQuaternion(headQuat);
  moveFwd.set(0, 0, -1).applyQuaternion(headQuat); moveFwd.y = 0; moveFwd.normalize();
  moveRight.set(1, 0, 0).applyQuaternion(headQuat); moveRight.y = 0; moveRight.normalize();
  moveStep.copy(moveFwd).multiplyScalar(-y).addScaledVector(moveRight, x);
  if (moveStep.lengthSq() > 1) moveStep.normalize();
  moveStep.multiplyScalar(MOVE_SPEED * dt);
  camera.getWorldPosition(camWorld);
  const nx = camWorld.x + moveStep.x, nz = camWorld.z + moveStep.z;
  if (map.canStand(nx, nz)) player.position.add(moveStep);
  else if (map.canStand(nx, camWorld.z)) { player.position.x += moveStep.x; moveStep.z = 0; }
  else if (map.canStand(camWorld.x, nz)) { player.position.z += moveStep.z; moveStep.x = 0; }
  else return;
  G.waveStats.moved += moveStep.length();
}
// Keep you inside the arena and out of the terminals and hopper
// Walking in your real room can't take you through walls or cover either
const lastGood = new THREE.Vector3();
function keepInBounds() {
  camera.getWorldPosition(camWorld);
  if (map.canStand(camWorld.x, camWorld.z)) { lastGood.set(camWorld.x, 0, camWorld.z); return; }
  const target = lastGood.clone();
  if (!map.canStand(target.x, target.z)) map.pushOut(target, 0.3);
  player.position.x += target.x - camWorld.x;
  player.position.z += target.z - camWorld.z;
}
function snapTurn(angle) {
  camera.getWorldPosition(camWorld);
  player.position.sub(camWorld).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).add(camWorld);
  player.rotation.y += angle;
  for (const h of hands) h.history = [];
}

function updateHand(hand, dt) {
  if (!hand.inputSource) return;
  trackHeld(hand, clock.elapsedTime);
  // Hand speed (for flinging things), and ripping a crawler off your face
  hand.grip.getWorldPosition(handWorld);
  if (hand.lastPos && dt > 0) hand.vel.lerp(_hv.subVectors(handWorld, hand.lastPos).divideScalar(dt), 0.5);
  (hand.lastPos ??= new THREE.Vector3()).copy(handWorld);
  if (hand.faceGrab && G.faceHugger) {
    camera.getWorldPosition(camWorld);
    if (handWorld.distanceTo(camWorld) > 0.5) ripOffFace(hand);
  }
  updatePointer(hand);
  const isGunHand = hand === rightHand();
  if (hand.triggerDown && isGunHand && !G.holstered && WEAPONS[G.weapon].auto) shootFromHand(hand);

  if (isGunHand && !G.holstered) {
    // A drops the magazine, B racks / pumps / releases the slide
    const btns = hand.inputSource.gamepad?.buttons ?? [];
    const a = !!btns[4]?.pressed, b = !!btns[5]?.pressed;
    if (a && !hand.aWas) magRelease();
    if (b && !hand.bWas) rackShortcut();
    hand.aWas = a;
    hand.bWas = b;
  }

  const axes = hand.inputSource.gamepad?.axes;
  if (!axes) return;
  const x = axes.length >= 4 ? axes[2] : axes[0] ?? 0;
  const y = axes.length >= 4 ? axes[3] : axes[1] ?? 0;
  if (hand.side === 'right') {
    // Right stick: snap turn
    if (!hand.turnLatched && Math.abs(x) > 0.7) { snapTurn(x > 0 ? -SNAP_ANGLE : SNAP_ANGLE); hand.turnLatched = true; }
    else if (Math.abs(x) < 0.3) hand.turnLatched = false;
  } else {
    // Left stick: walk
    walk(x, y, dt);
  }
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
  desktopClick(e.clientX, e.clientY, e.shiftKey);
});
function desktopClick(cx, cy, shift = false) {
  mouse.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(mouse, camera);
  raycaster.far = 8;
  const targets = [...buttons.filter(b => isShown(b.mesh)).map(b => b.mesh), ...(G.order ? valves.map(v => v.clickDisc) : []), ...G.scraps.filter(s => !s.heldBy && !s.carriedBy && !s.stored && s.feeding <= 0).map(s => s.mesh)];
  const hit = raycaster.intersectObjects(targets, false)[0];
  if (hit?.object.userData.button) { pressButton(hit.object.userData.button, null); return; }
  if (hit?.object.userData.valve) { applyTurn(hit.object.userData.valve, Math.PI / 2); tone(1400, 0.03, 0.08, 'square'); return; }   // desktop: each click cranks a quarter turn
  if (hit?.object.userData.scrap) {
    const s = hit.object.userData.scrap;
    if (!shift) { if (IS_CLIENT()) net.send({ t: 'fly', id: s.id }); else s.desktopFly = true; return; } // click: into the chute
    setTermMessage(storeScrap(s) ? `BAGGED ${s.code}` : 'SATCHEL FULL', '#ffcf6a');
    return;
  }
  const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
  fire(origin, raycaster.ray.direction.clone(), null);
}
window.addEventListener('keydown', (e) => {
  if (renderer.xr.isPresenting) return;
  if (e.key === 'r' || e.key === 'R') quickReload();
  else if (e.key === 'h' || e.key === 'H') toggleHolster();
  else if ((e.key === 'f' || e.key === 'F') && IS_CLIENT()) net.send({ t: 'feedbag' });
  else if (e.key === 'f' || e.key === 'F') {
    // feed every piece in the satchel to the hopper
    camera.getWorldPosition(camWorld);
    for (const sc of [...G.bag]) {
      G.bag = G.bag.filter(b => b !== sc);
      sc.stored = false; sc.mesh.position.copy(camWorld); scene.add(sc.mesh); sc.desktopFly = true;
    }
    drawWrist();
  }
  else if ((e.key === 'e' || e.key === 'E') && G.faceHugger && ++G.facePulls >= 4) ripOffFace(null); // desktop: tap E to pull it off
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// =====================================================================
// Start menu and co-op multiplayer
// =====================================================================
// In co-op the host's game runs the world (waves, enemies, scrap, the Ledger,
// the map). Guests mirror it from ~20 snapshots a second and send their own
// pose and actions (shots, button presses, grabbing and dropping scrap).
const TYPES = Object.keys(ENEMY_TYPES), WEAP = ['pistol', 'shotgun', 'rifle'];
const R3 = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
const Q4 = (q) => [+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3), +q.w.toFixed(3)];
const _np = new THREE.Vector3(), _nq = new THREE.Quaternion(), _ne = new THREE.Euler();
const remoteFresh = () => ({ health: 100, dead: false, owned: { pistol: true, shotgun: false, rifle: false }, upgrades: { damage: 0, rate: 0, mag: 0 } });

// ---- Other players' avatars ----
const AV_COLORS = { h: 0xff6a2a, p1: 0x4a9aff, p2: 0x5aff8a, p3: 0xffd04a };
const avSuit = art.lit({ color: 0x4a423c });
function makeAvatar(pid) {
  const color = AV_COLORS[pid] ?? 0xffffff;
  const accent = new THREE.MeshBasicMaterial({ color });
  const g = new THREE.Group();
  scene.add(g);
  const head = new THREE.Group();
  g.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), avSuit));
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), accent);
  visor.position.set(0, 0.01, -0.11);
  head.add(visor);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.45, 3, 10), avSuit);
  g.add(torso);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), accent);
  stripe.position.y = 0.2;
  torso.add(stripe);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.12), avSuit);
  g.add(left);
  const right = new THREE.Group();
  g.add(right);
  right.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.12), avSuit));
  const guns = {};
  for (const w of WEAP) { const m = models[w].group.clone(); m.visible = false; right.add(m); guns[w] = m; }
  const tag = art.makeScreen(0.24, 0.07, 128, 38);
  tag.ctx.fillStyle = '#' + color.toString(16).padStart(6, '0'); tag.ctx.fillRect(0, 0, 128, 38);
  tag.ctx.fillStyle = '#000'; tag.ctx.font = 'bold 28px monospace'; tag.ctx.textAlign = 'center'; tag.ctx.textBaseline = 'middle';
  tag.ctx.fillText(pid === 'h' ? 'HOST' : pid.toUpperCase(), 64, 20);
  tag.refresh();
  g.add(tag.mesh);
  return { g, head, torso, left, right, guns, tag };
}
function poseAvatar(av, pose, dt) {
  const k = Math.min(1, dt * 15);
  const h = pose.h;
  av.head.position.lerp(_np.set(h[0], h[1], h[2]), k);
  av.head.quaternion.slerp(_nq.set(h[3], h[4], h[5], h[6]), k);
  _ne.setFromQuaternion(av.head.quaternion, 'YXZ');
  av.torso.position.set(av.head.position.x, av.head.position.y - 0.55, av.head.position.z);
  av.torso.rotation.set(0, _ne.y, 0);
  av.tag.mesh.position.set(av.head.position.x, av.head.position.y + 0.28, av.head.position.z);
  camera.getWorldPosition(_np); av.tag.mesh.lookAt(_np);
  av.left.visible = !!pose.l;
  if (pose.l) { av.left.position.lerp(_np.set(pose.l[0], pose.l[1], pose.l[2]), k); av.left.quaternion.slerp(_nq.set(pose.l[3], pose.l[4], pose.l[5], pose.l[6]), k); }
  if (pose.r) { av.right.position.lerp(_np.set(pose.r[0], pose.r[1], pose.r[2]), k); av.right.quaternion.slerp(_nq.set(pose.r[3], pose.r[4], pose.r[5], pose.r[6]), k); }
  for (const w of WEAP) av.guns[w].visible = !pose.hol && WEAP[pose.w] === w;
}
function dropAvatar(r) { if (r?.av) { r.av.g.removeFromParent(); r.av.tag.mesh.removeFromParent(); } }

// ---- My pose, sent to the others ----
function myPose() {
  camera.getWorldPosition(_np); camera.getWorldQuaternion(_nq);
  const out = { h: [...R3(_np), ...Q4(_nq)], w: WEAP.indexOf(G.weapon), hol: G.holstered ? 1 : 0, held: [] };
  const lh = supportHand();
  if (renderer.xr.isPresenting && lh) { lh.grip.getWorldPosition(_np); lh.grip.getWorldQuaternion(_nq); out.l = [...R3(_np), ...Q4(_nq)]; }
  gun.getWorldPosition(_np); gun.getWorldQuaternion(_nq); out.r = [...R3(_np), ...Q4(_nq)];
  for (const hd of hands) if (hd.held) { hd.held.mesh.getWorldPosition(_np); out.held.push([hd.held.id, ...R3(_np)]); }
  return out;
}

// ---- Host side ----
const scrapById = (id) => G.scraps.find(s => s.id === id);
const enemyById = (id) => G.enemies.find(e => e.id === id);
function anyRemoteAlive() { for (const r of remotes.values()) if (!r.dead) return true; return false; }
function damageRemote(pid, amount) {
  const r = remotes.get(pid);
  if (!r || r.dead || G.state !== 'wave') return;
  r.health -= amount;
  r.lastHurtT = clock.elapsedTime;
  r.hurt = (r.hurt ?? 0) + amount;
  if (r.hurt > 4) { net.sendTo(pid, { t: 'ouch', a: r.hurt }); r.hurt = 0; }
  if (r.health <= 0) { r.health = 0; r.dead = true; checkAllDown(); }
}
function checkAllDown() { if ((G.down || G.health <= 0) && !anyRemoteAlive()) gameOver(); }
function reviveAll() {
  if (G.down) { G.down = false; G.health = Math.max(G.health, 50); }
  for (const r of remotes.values()) { r.dead = false; r.health = Math.max(r.health, 50); }
}
function holderOf(sc) {
  if (sc.heldBy) return sc.heldBy.remote ?? 'h';
  return sc.stored ? (sc.storedBy ?? 'h') : null;
}
function snapshot() {
  const e = G.enemies.map(en => {
    const p = en.group.position;
    return [en.id, TYPES.indexOf(en.type), +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), ...Q4(en.group.quaternion),
      +(en.moveSpeed ?? 0).toFixed(2), (en.attacking ? 1 : 0) | (en.gold ? 2 : 0) | (en.carrying ? 4 : 0) | (en.shieldUp ? 8 : 0) | (en.shieldCharge ? 16 : 0),
      en.armPose ?? null, en.climb?.state ?? null, en.spec.boss ? +(en.hp / en.maxHp).toFixed(3) : null,
      en.fireT !== undefined ? +en.fireT.toFixed(2) : null];
  });
  const s = G.scraps.map(sc => {
    sc.mesh.getWorldPosition(_np); sc.mesh.getWorldQuaternion(_nq); _ne.setFromQuaternion(_nq);
    return [sc.id, sc.code, sc.gold ? 1 : 0, ...R3(_np), +_ne.x.toFixed(2), +_ne.y.toFixed(2), +_ne.z.toFixed(2),
      (sc.logged ? 1 : 0) | (sc.stored ? 8 : 0) | (sc.feeding > 0 ? 16 : 0), holderOf(sc), sc.storeSeq ?? 0];
  });
  const pl = [['h', myPose(), Math.ceil(G.health), G.down ? 1 : 0]];
  for (const [pid, r] of remotes) pl.push([pid, r.pose ?? null, Math.ceil(r.health), r.dead ? 1 : 0]);
  return {
    t: 's', e, s, pl, pr: G.projectiles.map(p => R3(p.mesh.position)),
    w: { st: G.state, wv: G.wave, cr: G.credits, wt: +G.waveTime.toFixed(1), en: G.lastScan, tm: termMessage, tc: termColor,
      wo: G.order ? [G.order.id, +G.order.t.toFixed(1), G.order.total, ...G.order.prog.map(p => +p.toFixed(3))] : 0,
      sb: [startBtn.label, startBtn.enabled], of: G.offer ? 1 : 0, map: map.getNet() },
  };
}
function hostMessage(pid, m) {
  const r = remotes.get(pid);
  if (!r) return;
  switch (m.t) {
    case 'pose': {
      r.pose = m;
      (r.head ??= new THREE.Vector3()).set(m.h[0], m.h[1], m.h[2]);
      r.av ??= makeAvatar(pid);
      for (const [id, x, y, z] of m.held) { const sc = scrapById(id); if (sc?.heldBy?.remote === pid) sc.mesh.position.set(x, y, z); }
      break;
    }
    case 'press': { const b = buttons[m.i]; if (b) { actingPlayer = pid; b.onPress(); actingPlayer = null; } break; }
    case 'buy': if (WEAPONS[m.item]) remoteBuy(pid, m.item); break;
    case 'valve': if (valves[m.i]) turnValve(m.i, Math.min(Math.PI, +m.a || 0)); break;   // capped: no faster than a hard crank
    case 'hit': { const en = enemyById(m.id); if (en) damageEnemy(en, m.d, !!m.w); break; }
    case 'shot': remoteShot(m); net.send(m, pid); break;
    case 'hold': {
      const sc = scrapById(m.id);
      if (!sc || sc.feeding > 0 || (sc.heldBy && sc.heldBy.remote !== pid)) break;
      if (sc.stored) { if ((sc.storedBy ?? 'h') !== pid) break; sc.stored = false; sc.storedBy = null; scene.add(sc.mesh); }
      sc.heldBy = { remote: pid }; sc.flying = false; sc.desktopFly = false;
      break;
    }
    case 'drop': {
      const sc = scrapById(m.id);
      if (!sc) break;
      if (sc.heldBy?.remote === pid) sc.heldBy = null;
      if (!sc.mesh.parent && !sc.stored) scene.add(sc.mesh);
      sc.mesh.position.set(m.p[0], m.p[1], m.p[2]);
      if (m.bag) { actingPlayer = pid; storeScrap(sc); actingPlayer = null; break; }
      if (inHopper(sc.mesh.position)) { feedHopper(sc); break; }
      sc.vel.set(m.v[0], m.v[1], m.v[2]);
      const speed = sc.vel.length();
      sc.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(speed * 4);
      sc.flying = speed > 0.4; sc.rest = 0;
      break;
    }
    case 'fly': { const sc = scrapById(m.id); if (sc && !sc.heldBy) sc.desktopFly = true; break; }
    case 'feedbag':
      for (const sc of G.scraps.filter(x => x.stored && x.storedBy === pid)) {
        sc.stored = false; sc.storedBy = null; sc.mesh.position.set(HOPPER.x + 1.2, 1.3, HOPPER.z + 1.2); scene.add(sc.mesh); sc.desktopFly = true;
      }
      break;
  }
}
function remoteShot(m) {
  const o = V3(m.o[0], m.o[1], m.o[2]), d = V3(m.d[0], m.d[1], m.d[2]);
  tracer(o, o.clone().addScaledVector(d, Math.min(30, map.rayDistance(o, d, 30))));
  noise(WEAPONS[m.w]?.pitch * 3 || 2000, 0.1, 0.12);
}
// Host: guests' purchases come out of the shared credits
function remoteBuy(pid, item) {
  const r = remotes.get(pid);
  if (!r) return;
  if (item === 'repair') {
    const cost = price(REPAIR.price);
    if (G.credits < cost || r.health >= G.maxHealth || r.dead) return;
    G.credits -= cost; r.health = Math.min(G.maxHealth, r.health + REPAIR.amount);
  } else {
    const cost = price(WEAPONS[item].price);
    if (r.owned[item] || G.credits < cost) return;
    G.credits -= cost; r.owned[item] = true;
    net.sendTo(pid, { t: 'grant', kind: 'weapon', item });
  }
  ledger.observe('bought', { item: item === 'repair' ? 'repair' : WEAPONS[item].name.toLowerCase() });
  drawShop();
}
function remoteUpgrade(pid, u) {
  const r = remotes.get(pid), spec = UPGRADES[u];
  if (!r) return;
  const lvl = r.upgrades[u], cost = price(spec.base * (lvl + 1));
  if (lvl >= spec.max || G.credits < cost) return;
  G.credits -= cost; r.upgrades[u]++;
  net.sendTo(pid, { t: 'grant', kind: 'upgrade', item: u });
  ledger.observe('bought', { item: spec.label });
  drawShop();
}

// ---- Guest side ----
let netProjMeshes = [];
function clientMessage(m) {
  switch (m.t) {
    case 's': applySnapshot(m); break;
    case 'say': speak(m.text, null, m.clip); break;
    case 'order':                                                   // the host's work order finished
      if (m.ok) { tone(440, 0.15, 0.15); setTimeout(() => tone(880, 0.3, 0.15), 200); }
      else explodeFoundry();
      break;
    case 'mood': Object.assign(ledger.mood, m.m); Object.assign(ledger.memory.interests, m.i); break;
    case 'start': leaveMenu(); break;
    case 'shot': remoteShot(m); break;
    case 'kill': spawnGibs(V3(m.p[0], m.p[1], m.p[2]), m.n); noise(500, 0.25, 0.3); tone(110, 0.25, 0.15, 'sawtooth', 40); break;
    case 'blast': engulf(); break;                                // you were in the Foundry when it blew
    case 'ouch': G.damageFlash = Math.min(0.5, G.damageFlash + m.a * 0.04); for (const h of hands) pulse(h, 0.8, 60); noise(150, 0.15, 0.25); break;
    case 'grant':
      if (m.kind === 'weapon') { G.owned[m.item] = true; equip(m.item); tone(330, 0.15, 0.15); setTimeout(() => tone(500, 0.2, 0.15), 120); }
      else { G.upgrades[m.item]++; tone(330, 0.15, 0.15); setTimeout(() => tone(660, 0.2, 0.15), 120); }
      drawShop();
      break;
    case 'over':
      G.state = 'gameover'; clearProjectiles();
      showDeathScreen(m.remark);
      tone(80, 2, 0.35, 'sawtooth', 25);
      break;
    case 'restart': clientReset(); break;
  }
}
function applySnapshot(m) {
  // enemies
  const seenE = new Set();
  for (const [id, ti, x, y, z, qx, qy, qz, qw, ms, flags, arm, climb, hpr, fireT] of m.e) {
    seenE.add(id);
    let en = enemyById(id);
    if (!en) {
      const type = TYPES[ti], built = buildEnemy(type);
      en = { id, type, spec: ENEMY_TYPES[type], ...built, hp: 1, maxHp: 1, t: Math.random() * 10, flash: 0, puppet: true, net: { p: V3(x, y, z), q: new THREE.Quaternion(qx, qy, qz, qw) } };
      for (const hb of built.hitboxes) hb.userData.enemy = en;
      if (type === 'crawler') en.climb = { state: 'ground' };
      if (en.spec.boss) { en.bar = art.makeScreen(1.6, 0.14, 256, 24); en.bar.mesh.position.set(0, 4.0 / en.group.scale.y, 0); en.bar.mesh.scale.setScalar(1 / en.group.scale.y); en.group.add(en.bar.mesh); }
      en.group.position.set(x, y, z); en.group.quaternion.set(qx, qy, qz, qw);
      scene.add(en.group);
      G.enemies.push(en);
    }
    en.net.p.set(x, y, z); en.net.q.set(qx, qy, qz, qw);
    en.moveSpeed = ms; en.attacking = !!(flags & 1); en.gold = !!(flags & 2); en.carrying = flags & 4 ? {} : null;
    if (en.type === 'warden') { en.shieldUp = !!(flags & 8); en.shieldCharge = !!(flags & 16); }
    en.armPose = arm ?? undefined; en.fireT = fireT ?? undefined;
    if (en.climb && climb) en.climb.state = climb;
    if (hpr !== null && en.bar && Math.abs(en.hp - hpr) > 0.001) { en.hp = hpr; en.maxHp = 1; drawBossBar(en); }
  }
  for (const en of [...G.enemies]) if (!seenE.has(en.id)) { en.group.removeFromParent(); G.enemies.splice(G.enemies.indexOf(en), 1); }
  // scrap
  const seenS = new Set();
  for (const [id, code, gold, x, y, z, rx, ry, rz, flags, holder, seq] of m.s) {
    seenS.add(id);
    let sc = scrapById(id);
    if (!sc) { sc = spawnScrap(V3(x, 0, z), 0, !!gold, code, id); sc.mesh.position.set(x, y, z); }
    sc.net = { p: V3(x, y, z), r: [rx, ry, rz] };
    const logged = !!(flags & 1);
    if (logged && !sc.logged) { sc.logged = true; art.drawBarcode(sc.canvas, sc.code, { gold: sc.gold, logged: true }); sc.tex.needsUpdate = true; }
    sc.feeding = flags & 16 ? 1 : 0;
    sc.storedBy = holder; sc.storeSeq = seq;
    const heldByMe = hands.some(h => h.held === sc);
    sc.stored = !!(flags & 8);
    if (sc.stored) sc.mesh.removeFromParent();
    else if (!heldByMe && !sc.mesh.parent) scene.add(sc.mesh);
    sc.remoteHeld = !!holder && !sc.stored && holder !== net.myId;
  }
  for (const sc of [...G.scraps]) if (!seenS.has(sc.id)) { for (const h of hands) if (h.held === sc) h.held = null; removeScrap(sc); }
  G.bag = G.scraps.filter(sc => sc.stored && sc.storedBy === net.myId).sort((a, b) => a.storeSeq - b.storeSeq);
  // enemy projectiles
  while (netProjMeshes.length < m.pr.length) { const pm = new THREE.Mesh(projGeo, projMat); scene.add(pm); netProjMeshes.push(pm); }
  netProjMeshes.forEach((pm, i) => { pm.visible = i < m.pr.length; if (pm.visible) pm.position.set(...m.pr[i]); });
  // players
  const seenP = new Set();
  for (const [pid, pose, health, dead] of m.pl) {
    if (pid === net.myId) { if (health > G.health + 0.01) G.regenFlash = 0.5; G.health = health; G.down = !!dead; continue; }
    seenP.add(pid);
    let r = remotes.get(pid);
    if (!r) { r = {}; remotes.set(pid, r); }
    r.pose = pose;
    if (pose) r.av ??= makeAvatar(pid);
  }
  for (const [pid, r] of remotes) if (!seenP.has(pid)) { dropAvatar(r); remotes.delete(pid); }
  // world
  const w = m.w;
  if (G.state !== 'menu') {
    if (w.st !== 'gameover' || G.state === 'gameover') G.state = w.st;
    G.wave = w.wv; G.credits = w.cr; G.waveTime = w.wt;
  }
  if (w.en !== G.lastScan) { G.lastScan = w.en; drawTerminal(); }
  G.order = w.wo ? { id: w.wo[0], t: w.wo[1], total: w.wo[2], prog: w.wo.slice(3) } : null;
  if (w.tm !== termMessage || w.tc !== termColor) setTermMessage(w.tm, w.tc);
  startBtn.set(w.sb[0], w.sb[1]);
  showWagerButtons(!!w.of);
  map.setNet(w.map);
}
// Guests: smooth the mirrored enemies toward the latest snapshot and animate them
function clientUpdate(dt) {
  camera.getWorldPosition(camWorld);
  for (const en of G.enemies) {
    en.t += dt;
    en.group.position.lerp(en.net.p, Math.min(1, dt * 12));
    en.group.quaternion.slerp(en.net.q, Math.min(1, dt * 12));
    en.animate(en, dt, camWorld);
    en.flash -= dt;
    en.body.emissive.setHex(en.flash > 0 ? 0xff3010 : (en.gold ? 0x3a2a00 : 0x000000));
    if (en.parts.core) en.parts.core.scale.setScalar(1 + Math.sin(en.t * 6) * 0.1);
  }
}
function clientScraps(dt) {
  for (const s of G.scraps) {
    if (s.stored || s.heldBy || !s.net) continue;
    s.mesh.position.lerp(s.net.p, Math.min(1, dt * 12));
    s.mesh.rotation.set(s.net.r[0], s.net.r[1], s.net.r[2]);
    let near = false;
    for (const h of hands) { if (!h.inputSource || h.held) continue; h.grip.getWorldPosition(handWorld); if (handWorld.distanceTo(s.mesh.position) < GRAB_REACH) near = true; }
    s.halo.scale.setScalar(near ? 0.9 : 0.55);
  }
  updateHatch(dt);
}
function clientReset() {
  for (const en of [...G.enemies]) en.group.removeFromParent();
  G.enemies = [];
  for (const s of [...G.scraps]) removeScrap(s);
  for (const h of hands) { h.held = null; h.gunGrab = null; }
  Object.assign(G, {
    health: G.maxHealth, down: false, owned: { pistol: true, shotgun: false, rifle: false }, guns: freshGuns(), kick: 0, bloom: 0,
    upgrades: { damage: 0, rate: 0, mag: 0 }, stats: freshStats(), faceHugger: null, holstered: false, bag: [],
  });
  deathPanel.visible = false;
  mountGun();
  equip('pistol');
}

// ---- Shared per-frame networking ----
let netT = 0, moodT = 0;
function netTick(dt) {
  if (net.role === 'solo') return;
  for (const r of remotes.values()) if (r.pose && r.av) poseAvatar(r.av, r.pose, dt);
  netT -= dt;
  if (netT > 0) return;
  netT = 0.05;
  if (IS_HOST()) {
    if (G.state === 'wave') for (const [pid, r] of remotes) {
      if (!r.head || r.dead) continue;
      const lava = map.hazardAt(r.head.x, r.head.z);
      if (lava) damageRemote(pid, lava * 0.05);
    }
    for (const r of remotes.values()) {   // guests' health comes back too
      if (!r.dead && r.health < G.maxHealth && clock.elapsedTime - (r.lastHurtT ?? -99) > REGEN_DELAY) r.health = Math.min(G.maxHealth, r.health + REGEN_RATE * 0.05);
    }
    if (net.peers.length) net.send(snapshot());
    moodT -= 0.05;
    if (moodT <= 0) { moodT = 1; net.send({ t: 'mood', m: ledger.mood, i: ledger.interests }); }
  } else if (IS_CLIENT()) {
    net.send({ t: 'pose', ...myPose() });
  }
}
net.onMessage = (from, m) => { if (IS_HOST()) hostMessage(from, m); else clientMessage(m); };
net.onPeer = (pid, joined) => {
  if (joined) {
    remotes.set(pid, remoteFresh());
    if (G.state !== 'menu') net.sendTo(pid, { t: 'start' });
    speak(`New unit connected. Designation ${pid.toUpperCase()}.`);
  } else {
    const r = remotes.get(pid);
    dropAvatar(r);
    remotes.delete(pid);
    for (const sc of G.scraps) {
      if (sc.heldBy?.remote === pid) sc.heldBy = null;
      if (sc.stored && sc.storedBy === pid) { sc.stored = false; sc.storedBy = null; sc.mesh.position.set(0, 1, 2); scene.add(sc.mesh); }
    }
    speak(`Unit ${pid.toUpperCase()} disconnected. Their debt remains.`);
  }
  drawMenu();
};
net.onLost = () => {
  clientReset();
  for (const r of remotes.values()) dropAvatar(r);
  remotes.clear();
  net.leave();
  enterMenu('main', 'Lost the connection to the host.');
};

// ---- The menu panel (in VR it floats in front of you; on a computer, click it) ----
const menu = new THREE.Group();
menu.position.set(0, 1.5, -0.85);
scene.add(menu);
const menuScreen = art.makeScreen(1.3, 0.9, 640, 443);
menu.add(menuScreen.mesh);
let menuPage = 'main', menuStatus = '', menuEntry = '';
const menuBtns = {};
function menuButton(page, label, x, y, w, h, onPress) {
  const b = art.makeButton(w, h, label, onPress, buttons);
  b.local = true;
  b.mesh.position.set(x, y, 0.012);
  menu.add(b.mesh);
  (menuBtns[page] ??= []).push(b);
  return b;
}
menuButton('main', 'PLAY SOLO', 0, 0.06, 0.6, 0.11, () => { net.leave(); leaveMenu(); });
menuButton('main', 'HOST CO-OP', -0.165, -0.08, 0.31, 0.1, () => hostGame());
menuButton('main', 'JOIN CO-OP', 0.165, -0.08, 0.31, 0.1, () => { menuEntry = ''; menuStatus = 'Type the 4-digit room code from the host.'; showMenuPage('join'); });
menuButton('main', 'HOW TO PLAY', 0, -0.21, 0.6, 0.09, () => showMenuPage('help'));
['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'JOIN'].forEach((k, i) => {
  menuButton('join', k, -0.2 + (i % 3) * 0.2, 0.06 - Math.floor(i / 3) * 0.085, 0.18, 0.075, () => {
    if (k === 'CLR') menuEntry = '';
    else if (k === 'JOIN') joinGame(menuEntry);
    else if (menuEntry.length < 4) menuEntry += k;
    drawMenu();
  });
});
menuButton('join', 'BACK', 0, -0.32, 0.3, 0.07, () => { net.leave(); showMenuPage('main', ''); });
menuButton('host', 'START GAME', 0, -0.12, 0.6, 0.12, () => { net.send({ t: 'start' }); leaveMenu(); });
menuButton('host', 'CANCEL', 0, -0.27, 0.3, 0.08, () => { net.leave(); remotes.clear(); showMenuPage('main', ''); });
menuButton('wait', 'LEAVE', 0, -0.25, 0.3, 0.08, () => { net.leave(); clientReset(); showMenuPage('main', ''); });
menuButton('help', 'BACK', 0, -0.33, 0.3, 0.07, () => showMenuPage('main'));
const HELP = [
  'Shoot: right trigger. A drops the mag, B racks.',
  'Reload: take a mag from your left hip, push it in.',
  'Walk: left stick. Turn: right stick.',
  'Grab scrap: reach it and squeeze grip.',
  'Drop or throw it in the chute: it scans itself.',
  'Satchel: let go of scrap over your shoulder.',
  'Holster: right hand to right hip, squeeze grip.',
  'Crawler on your face? Grab it and pull.',
];
function drawMenu() {
  const g = menuScreen.ctx, W = 640, H = 443;
  g.fillStyle = '#0c0403'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#ff5a1a'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
  g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillStyle = '#ff6a2a'; g.font = 'bold 58px Impact, sans-serif'; g.fillText('SCRAP LEDGER', W / 2, 18);
  g.fillStyle = '#9a6a5a'; g.font = '18px monospace'; g.fillText('TITHE RECLAMATION WORKS', W / 2, 84);
  g.fillStyle = '#ffd8c0'; g.font = 'bold 22px monospace';
  if (menuPage === 'join') { g.font = 'bold 54px monospace'; g.fillText((menuEntry + '____').slice(0, 4).split('').join(' '), W / 2, 116); }
  if (menuPage === 'host') {
    g.font = 'bold 26px monospace'; g.fillText(net.code ? `ROOM CODE` : 'OPENING ROOM...', W / 2, 120);
    if (net.code) { g.fillStyle = '#ffcf6a'; g.font = 'bold 64px monospace'; g.fillText(net.code.split('').join(' '), W / 2, 150); }
    g.fillStyle = '#ffd8c0'; g.font = '22px monospace'; g.fillText(`PLAYERS ${1 + remotes.size} / 4`, W / 2, 226);
  }
  if (menuPage === 'help') { g.textAlign = 'left'; g.font = '19px monospace'; HELP.forEach((l, i) => g.fillText(l, 36, 116 + i * 30)); g.textAlign = 'center'; }
  if (menuStatus) { g.fillStyle = '#ffcf6a'; g.font = '19px monospace'; art.wrapText(g, menuStatus, W - 60).slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, (menuPage === 'main' ? 108 : menuPage === 'host' ? 258 : menuPage === 'wait' ? 140 : 180) + i * 24)); }
  menuScreen.refresh();
}
function showMenuPage(page, status) {
  menuPage = page;
  if (status !== undefined) menuStatus = status;
  for (const [p, list] of Object.entries(menuBtns)) for (const b of list) b.mesh.visible = p === page;
  drawMenu();
}
function enterMenu(page = 'main', status = '') {
  G.state = 'menu';
  menu.visible = true;
  startBtn.set('START WAVE', false);
  showMenuPage(page, status);
}
function leaveMenu() {
  menu.visible = false;
  for (const list of Object.values(menuBtns)) for (const b of list) b.mesh.visible = false;
  if (G.state === 'menu') G.state = 'intermission';
  if (!IS_CLIENT()) { startBtn.set('START WAVE', true); setTermMessage('FEED SCRAP TO THE CHUTE'); }
  tone(220, 0.3, 0.12, 'triangle', 660);
}
function hostGame() {
  if (!net.available) { showMenuPage('main', 'Co-op could not load (no connection to the multiplayer service).'); return; }
  showMenuPage('host', 'Tell your friends the code. Start when everyone is in.');
  net.host(() => drawMenu(), (e) => showMenuPage('main', `Could not open a room (${e.type || 'error'}).`));
}
function joinGame(code) {
  if (code.length !== 4) { menuStatus = 'The room code has 4 digits.'; drawMenu(); return; }
  if (!net.available) { menuStatus = 'Co-op could not load (no connection to the multiplayer service).'; drawMenu(); return; }
  menuStatus = 'Connecting...'; drawMenu();
  net.join(code, (pid) => showMenuPage('wait', `Connected as ${pid.toUpperCase()}. Waiting for the host to start.`),
    (e) => { net.leave(); menuStatus = e.type === 'timeout' || e.type === 'peer-unavailable' ? 'No room with that code.' : `Could not connect (${e.type || 'error'}).`; drawMenu(); });
}

// =====================================================================
// Atmosphere: the pit reacts to the Ledger's anger and your health
// =====================================================================
const fogCalm = new THREE.Color(0x1a0505), fogRage = new THREE.Color(0x4a0804);
let beatT = 0, lavaT = 0;
function updateAtmosphere(dt, t) {
  const anger = ledger.mood.anger;
  scene.fog.color.copy(fogCalm).lerp(fogRage, anger);
  scene.background.copy(scene.fog.color).multiplyScalar(0.5);
  scene.fog.density = 0.04 + anger * 0.02;
  const throb = 0.5 + 0.5 * Math.sin(t * (1 + anger * 4));
  crackMat.color.setRGB(0.12 + anger * 0.6 + throb * 0.2 * (0.3 + anger), 0.015 + anger * 0.05, 0.004);
  if (droneNodes) {
    droneNodes.o1.frequency.value = 41 + anger * 25;
    droneNodes.o2.frequency.value = 41.7 + anger * 26;
    droneNodes.gn.gain.value = 0.04 + anger * 0.06;
    droneNodes.f.frequency.value = 180 + anger * 300;
  }
  // Heartbeat when you're close to death
  if (G.state === 'wave' && G.health < 35) {
    beatT -= dt;
    if (beatT <= 0) {
      tone(55, 0.12, 0.35, 'sine', 35);
      setTimeout(() => tone(50, 0.1, 0.25, 'sine', 30), 180);
      beatT = 0.5 + (G.health / 35) * 0.5;
    }
  }
}

// =====================================================================
// Main loop
// =====================================================================
const clock = new THREE.Clock();
drawTerminal(); drawShop(); drawWrist();
ledger.greet();
enterMenu('main', '');

// Loading screen: build every enemy model up front (no hitch on first spawn), then reveal the game
(async () => {
  const bar = document.getElementById('loadbar'), msg = document.getElementById('loadmsg');
  const types = Object.keys(ENEMY_TYPES);
  for (let i = 0; i < types.length; i++) {
    if (msg) msg.textContent = `Assembling ${types[i]}s...`;
    if (bar) bar.style.width = `${60 + ((i + 1) / types.length) * 40}%`;
    await new Promise(r => setTimeout(r, 30));
    buildEnemy(types[i]); // caches the template
  }
  if (msg) msg.textContent = 'Ready.';
  setTimeout(() => document.getElementById('loader')?.classList.add('done'), 250);
})();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  fireCooldown -= dt;

  for (const h of hands) updateHand(h, dt);
  if (renderer.xr.isPresenting) keepInBounds();
  updateGuns(dt);
  updateHands(dt);
  if (IS_CLIENT()) clientUpdate(dt); // guests mirror the host's world
  else { updateWave(dt); updateEnemies(dt); updateProjectiles(dt); }
  updateAtmosphere(dt, t);
  camera.getWorldPosition(camWorld);
  map.update(dt, t, ledger.mood, camWorld);
  const lava = G.state === 'wave' && !IS_CLIENT() ? map.hazardAt(camWorld.x, camWorld.z) : 0;
  if (lava) {
    hurtPlayer(lava * dt);
    lavaT -= dt;
    if (lavaT <= 0) { noise(900, 0.3, 0.2); lavaT = 0.3; }
  }
  // Health regeneration after REGEN_DELAY seconds without damage (the host does it for guests)
  if (!IS_CLIENT() && !G.down && G.state !== 'gameover' && G.health > 0 && G.health < G.maxHealth && t - G.lastHurtT > REGEN_DELAY) {
    G.health = Math.min(G.maxHealth, G.health + REGEN_RATE * dt);
    G.regenFlash = 0.5;
  }
  G.regenFlash = Math.max(0, G.regenFlash - dt);
  updateValves(dt);
  updateBlast(dt);
  updateNotebook(dt);
  updateScraps(dt);
  updateGibs(dt);
  if (!IS_CLIENT()) ledger.update(dt, G.state === 'intermission');
  netTick(dt);
  updateSpeech(dt);
  updateEye(dt, t);

  // effects
  flashTime -= dt;
  flash.visible = flashTime > 0;
  for (const tr of tracers) if (tr.life > 0) { tr.life -= dt; if (tr.life <= 0) tr.line.visible = false; }
  for (const g of gates) { g.glow = Math.max(0, g.glow - dt); g.mat.color.setRGB(0.05 + g.glow * 0.9, 0.004 + g.glow * 0.15, 0.002); }
  G.damageFlash = Math.max(0, G.damageFlash - dt * 0.8);
  vignette.material.opacity = G.damageFlash + (G.state === 'gameover' ? 0.35 : 0) + (G.faceHugger ? 0.3 : 0) + (G.down ? 0.4 : 0);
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
  if (wristTimer <= 0) {
    // Walk up to one of the logs around the Works to read it; the Ledger notices
    camera.getWorldPosition(camWorld);
    for (const log of map.logs) {
      if (log.manual) continue;                                       // Rook's notebook is read by picking it up
      if (Math.hypot(camWorld.x - log.pos.x, camWorld.z - log.pos.z) < 1.5 && ledger.readLog(log.id, log.key, map.logs.length)) {
        tone(520, 0.12, 0.08, 'sine'); setTimeout(() => tone(780, 0.2, 0.08, 'sine'), 120);
      }
    }
    const key = `${Math.ceil(G.health)}|${G.regenFlash > 0}|${G.credits}|${G.wave}|${G.weapon}|${ammoText()}|${G.holstered}|${G.bag.map(b => b.code + b.logged).join(',')}|${G.dare ? ledger.dareProgress(G.dare, { ...G.waveStats, time: G.waveTime }) : ''}|${G.order ? Math.ceil(G.order.t) + valves.map(v => valveProgress(v) >= 1).join('') + Math.floor(clock.elapsedTime * 2) % 2 : ''}`;
    if (key !== wristKey) { wristKey = key; drawWrist(); drawTerminal(); }
    wristTimer = 0.25;
  }
  if (shopTimer <= 0) { drawShop(); shopTimer = 1; }

  renderer.render(scene, camera);
});

// Handy for debugging from the browser console
window.game = {
  G, ledger, camera, fire, buttons, pressButton, net, remotes, snapshot, applySnapshot, hostMessage, enterMenu, leaveMenu, hostGame, joinGame, latchFace, ripOffFace, roar, toggleHolster, storeScrap, takeFromBag, wrist, drawWrist, startWave, logScrap, feedHopper, terminal, shop, drawShop, shopCards, startOrder, failOrder, beacons, alarmLight, pressNotebook, turnPage, notebookBtn, notebookBtns, noteState, blastFx, turnValve, valves, valveProgress, grabValve, applyTurn, desktopClick, grab, release, buy, buyUpgrade, equip,
  quickReload, magRelease, slideRelease, rackShortcut, rackBack, rackForward, pumpBack, pumpForward, models, hands, gun,
  leftHand, rightHandModel, map, player, renderer, answerDare, spawnEnemy, damageEnemy, hurtPlayer, walk,
  killAll: () => [...G.enemies].forEach(killEnemy),
};
