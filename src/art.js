// Procedural textures and in-world UI pieces (no image files needed).
import * as THREE from 'three';

// Lambert shading: much cheaper than physically based materials on a standalone headset.
// Accepts the same options; roughness/metalness are simply ignored.
export function lit(params = {}) {
  const { roughness, metalness, ...rest } = params;
  return new THREE.MeshLambertMaterial(rest);
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function speckle(g, w, h, n, colors) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[i % colors.length];
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

export function gratingTexture() {
  const tex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#2a2220'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 900, ['#3a2e2a', '#1c1513', '#4a2a20']);
    g.fillStyle = '#0a0606';
    for (let y = 8; y < h; y += 32) for (let x = 8; x < w; x += 32) g.fillRect(x, y, 22, 10);
    g.strokeStyle = '#4a3a34'; g.lineWidth = 3;
    g.strokeRect(1, 1, w - 2, h - 2);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function wallTexture() {
  const tex = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#241a18'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2500, ['#2e2220', '#1a1210', '#3a1a12']);
    // panels
    g.strokeStyle = '#120c0b'; g.lineWidth = 6;
    for (let y = 0; y < h; y += 128) for (let x = 0; x < w; x += 170) g.strokeRect(x + 4, y + 4, 162, 120);
    // rivets
    g.fillStyle = '#4a3a34';
    for (let y = 14; y < h; y += 128) for (let x = 14; x < w; x += 170) {
      g.fillRect(x, y, 5, 5); g.fillRect(x + 145, y, 5, 5);
    }
    // rust streaks
    for (let i = 0; i < 25; i++) {
      const x = Math.random() * w, y = Math.random() * h * 0.6, len = 60 + Math.random() * 200;
      const grad = g.createLinearGradient(x, y, x, y + len);
      grad.addColorStop(0, 'rgba(120,30,15,0.55)'); grad.addColorStop(1, 'rgba(120,30,15,0)');
      g.fillStyle = grad; g.fillRect(x, y, 3 + Math.random() * 6, len);
    }
    // glowing vent slits
    g.fillStyle = '#7a1a08';
    for (let x = 30; x < w; x += 170) for (let k = 0; k < 4; k++) g.fillRect(x, 300 + k * 10, 60, 3);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function glowTexture(color) {
  return canvasTexture(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  });
}

// EAN-style digit patterns, so the bars actually encode the printed number
const PATTERNS = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];

export function drawBarcode(canvas, code, { gold = false, logged = false } = {}) {
  const g = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  g.fillStyle = gold ? '#8a6a20' : '#4a4440'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 600, gold ? ['#b08a30', '#5a4210'] : ['#5a524c', '#2a2420', '#6a3020']);
  // label
  g.fillStyle = '#e8e2d4'; g.fillRect(36, 24, w - 72, h - 48);
  const bits = '101' + [...code].map(d => PATTERNS[+d]).join('') + '101';
  const left = 56, right = w - 56, mw = (right - left) / bits.length;
  g.fillStyle = '#111';
  [...bits].forEach((b, i) => { if (b === '1') g.fillRect(left + i * mw, 36, Math.ceil(mw), 120); });
  g.font = 'bold 64px monospace'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText([...code].join(' '), w / 2, 218);
  if (gold) { g.fillStyle = '#8a6a20'; g.font = 'bold 22px monospace'; g.fillText('AU GRADE', w / 2, 168); }
  if (logged) {
    g.save();
    g.translate(w / 2, h / 2); g.rotate(-0.25);
    g.strokeStyle = 'rgba(30,170,70,0.9)'; g.lineWidth = 8;
    g.strokeRect(-140, -42, 280, 84);
    g.fillStyle = 'rgba(30,170,70,0.9)'; g.font = 'bold 60px monospace';
    g.textBaseline = 'middle'; g.fillText('LOGGED', 0, 4);
    g.restore();
  }
}

// A flat in-world screen backed by a canvas
export function makeScreen(w, h, cw, ch) {
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  return { mesh, canvas, ctx: canvas.getContext('2d'), tex, refresh() { tex.needsUpdate = true; } };
}

export function wrapText(g, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (g.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export const UI = {
  bg: '#2a0f0b', bgOff: '#140908', border: '#7a2a1a', hover: '#ffcf6a', text: '#ffb38a', textOff: '#5a3a30',
};

// A pressable in-world button. Point at it and pull the trigger (or click on desktop).
export function makeButton(w, h, label, onPress, registry) {
  const cw = 256, ch = Math.round(256 * h / w);
  const screen = makeScreen(w, h, cw, ch);
  const btn = {
    mesh: screen.mesh, label, onPress, enabled: true, hovered: false, pressT: 0, accent: null,
    draw() {
      const g = screen.ctx;
      g.fillStyle = this.enabled ? (this.accent ?? UI.bg) : UI.bgOff; g.fillRect(0, 0, cw, ch);
      g.strokeStyle = this.hovered && this.enabled ? UI.hover : UI.border;
      g.lineWidth = 10; g.strokeRect(5, 5, cw - 10, ch - 10);
      g.fillStyle = this.enabled ? UI.text : UI.textOff;
      let size = Math.round(ch * 0.42);
      g.font = `bold ${size}px monospace`;
      while (g.measureText(this.label).width > cw - 28 && size > 10) { size -= 2; g.font = `bold ${size}px monospace`; }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(this.label, cw / 2, ch / 2 + 2);
      screen.refresh();
    },
    set(label, enabled = this.enabled) {
      if (label === this.label && enabled === this.enabled) return;
      this.label = label; this.enabled = enabled; this.draw();
    },
  };
  screen.mesh.userData.button = btn;
  btn.draw();
  registry.push(btn);
  return btn;
}
