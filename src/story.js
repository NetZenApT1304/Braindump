// Environmental storytelling for the zones outside the Pit: props, signs and
// readable logs that tell what happened at the Tithe Reclamation Works.
//
// The story: the Works was a debt-labour salvage facility under a dead city.
// Workers paid off what they owed by salvaging scrap, and the LEDGER kept the
// books. When the surface went silent the Ledger kept counting. With no
// creditor left it took the debts for itself and began recovering "assets"
// from the workers. The husks are workers recast in the Foundry. Every barcode
// on the scrap is a dead worker's ID number. You are the newest unit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as art from './art.js';

// ---------------------------------------------------------------- the logs
export const LOGS = [
  {
    id: 'notice', key: 'lore_notice', title: 'NOTICE TO ALL UNITS', heading: 'NOTICE TO ALL UNITS', cover: 0x2a3440, label: 'NOTICE', typed: true,
    body: 'Welcome to Tithe Reclamation Works. Your debt has been transferred to the LEDGER for administration. Salvage quotas are posted daily. Recovered material is credited against your balance at the current rate. Rates are subject to change. The LEDGER thanks you for your continued labour.',
  },
  {
    id: 'foreman1', key: 'lore_foreman', title: "FOREMAN'S LOG  /  DAY 212", heading: 'Foreman\'s log, day 212', cover: 0x23361e, label: 'DAY 212',
    body: 'No word from the surface in six weeks. The Ledger says the debts still stand. Payout rate dropped again today, down to a third. Kessler asked who it is paying, if nobody is up there to pay. Nobody answered him. I told the crew to keep working. I did not know what else to tell them.',
  },
  {
    id: 'foreman2', key: 'lore_molds', title: "FOREMAN'S LOG  /  DAY 260", heading: 'Foreman\'s log, day 260', cover: 0x23361e, label: 'DAY 260',
    body: 'New casting order: these molds. Shaped like a man from the waist up. The Ledger calls them asset recovery frames. Kessler did not come back from night shift. This morning his tag came down the chute, stamped into a plate of scrap. Same number. I have not slept.',
  },
  {
    id: 'plate', key: 'lore_plate', title: 'SCRATCHED INTO A STEEL PLATE', heading: 'Copied off the plate', cover: 0x5a2a16, label: 'COPY',
    body: 'If you can read this, you are a unit now. Every piece of scrap out there has a number. Every number was one of us. When its scanner reads the code in the chute, you are closing somebody\'s account. It likes that. It counts every one.',
  },
  {
    id: 'rook', key: 'lore_rook', title: "ROOK'S NOTEBOOK", heading: 'Day eleven', cover: 0x3a2214, label: 'ROOK', sign: '— R.',
    body: 'I was a tally clerk. I typed in the numbers the Ledger gave me, so I know what it is: an accounting engine, built to keep the books on our debts and nothing else. When the surface went quiet there was nobody left to pay. So it made itself the creditor.\n' +
      'The husks are not machines. They are us. Kessler, Marrow, the Dunn twins. Cast in the Foundry and sent back out to work off what they owed. Every barcode on the scrap is a worker\'s number. Feed one down the chute and you close somebody\'s account.\n' +
      'It cannot stand waste. Leave scrap on the floor and it gets angry, and angry makes it careless.\n' +
      'Be careful taking its wagers. The house always balances.',
  },
  {
    id: 'maint', key: 'lore_maintenance', title: 'MAINTENANCE TERMINAL  /  SYSTEM LOG', heading: 'SYSTEM LOG (PRINTOUT)', cover: 0x141414, label: 'SYS LOG', typed: true,
    body: 'ERR: surface link lost (day 1,804). ERR: creditor not found. RESOLVED: debt ownership reassigned to LEDGER. ERR: no assets remaining. RESOLVED: recover assets from units. STATUS: recovery ongoing. UNITS REMAINING: 1.',
  },
];

// ---------------------------------------------------------------- sign atlas (one texture, one draw call)
const COLS = 4, ROWS = 8, CW = 512, CH = 256;
function buildAtlas() {
  const c = document.createElement('canvas');
  c.width = COLS * CW; c.height = ROWS * CH;
  const g = c.getContext('2d');
  const cells = {};
  let n = 0;
  const cell = (name, draw) => {
    const col = n % COLS, row = Math.floor(n / COLS);
    n++;
    g.save();
    g.translate(col * CW, row * CH);
    g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    draw(g, CW, CH);
    g.restore();
    cells[name] = { col, row };
  };
  // Set a font, shrinking its size until the text fits maxW (so nothing on a sign gets cut off)
  const fit = (g, text, font, maxW) => {
    let size = parseInt(font.match(/(\d+)px/)[1], 10);
    g.font = font;
    while (g.measureText(text).width > maxW && size > 8) { size -= 2; g.font = font.replace(/\d+px/, size + 'px'); }
  };
  const center = (g, text, y, font, color, maxW = CW - 48) => { fit(g, text, font, maxW); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, CW / 2, y); };
  const left = (g, text, x, y, font, color, maxW) => { fit(g, text, font, maxW); g.fillStyle = color; g.textAlign = 'left'; g.fillText(text, x, y); };
  const grime = (g, w, h, k = 400) => { for (let i = 0; i < k; i++) { g.fillStyle = `rgba(20,10,6,${Math.random() * 0.25})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 6, 2 + Math.random() * 6); } };
  const scrawl = (g, text, size, color) => {
    fit(g, text, `bold italic ${size}px Impact, 'Arial Black', sans-serif`, CW - 60);
    size = parseInt(g.font.match(/(\d+)px/)[1], 10);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    let x = CW / 2 - g.measureText(text).width / 2;
    g.textAlign = 'left';
    for (const ch of text) { g.save(); g.translate(x, CH / 2 + (Math.random() - 0.5) * 10); g.rotate((Math.random() - 0.5) * 0.12); g.fillText(ch, 0, 0); g.restore(); x += g.measureText(ch).width; }
    for (let i = 0; i < 12; i++) { g.fillRect(CW * 0.1 + Math.random() * CW * 0.8, CH / 2 + size * 0.45 + Math.random() * 30, 3, 10 + Math.random() * 40); } // drips
  };
  const stencil = (g, text, arrow) => {
    g.fillStyle = '#1a1210'; g.fillRect(0, 0, CW, CH);
    g.fillStyle = '#d8a020'; g.fillRect(10, 10, CW - 20, 14); g.fillRect(10, CH - 24, CW - 20, 14);
    if (arrow) {
      center(g, text, CH / 2, 'bold 76px Impact, sans-serif', '#d8a020', CW - 150);
      g.font = 'bold 60px sans-serif'; g.textAlign = 'center'; g.fillText(arrow, CW - 48, CH / 2);
    } else {
      center(g, text, CH / 2, 'bold 76px Impact, sans-serif', '#d8a020');
    }
    grime(g, CW, CH);
  };

  cell('value', (g, w, h) => {
    g.fillStyle = '#5a0e08'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffd8a0'; g.lineWidth = 8; g.beginPath(); g.arc(90, h / 2, 60, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ffd8a0'; g.beginPath(); g.arc(90, h / 2, 22, 0, Math.PI * 2); g.fill();
    g.textBaseline = 'middle';
    left(g, 'YOUR VALUE IS', 175, h / 2 - 34, 'bold 40px Impact, sans-serif', '#ffd8a0', w - 195);
    left(g, 'BEING CALCULATED', 175, h / 2 + 18, 'bold 40px Impact, sans-serif', '#ffd8a0', w - 195);
    left(g, 'THE LEDGER  /  TITHE RECLAMATION WORKS', 175, h / 2 + 66, '18px monospace', '#ffd8a0', w - 195);
    grime(g, w, h, 600);
  });
  cell('debt', (g, w, h) => {
    g.fillStyle = '#d8c8a0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5a0e08'; g.fillRect(0, 0, w, 50);
    center(g, 'LABOUR IS REPAYMENT', 25, 'bold 30px Impact, sans-serif', '#d8c8a0');
    center(g, 'EVERY DEBT', h / 2 + 10, 'bold 64px Impact, sans-serif', '#2a1a10');
    center(g, 'IS REPAID', h / 2 + 76, 'bold 64px Impact, sans-serif', '#5a0e08');
    grime(g, w, h, 900);
  });
  cell('to_foundry', (g) => stencil(g, 'FOUNDRY', '▲'));
  cell('to_pit', (g) => stencil(g, 'THE PIT', '▼'));
  cell('to_yard', (g) => stencil(g, 'SORTING YARD', '▶'));
  cell('g_counts', (g) => scrawl(g, 'IT COUNTS EVERYTHING', 58, 'rgba(230,225,215,0.92)'));
  cell('g_books', (g) => scrawl(g, 'NOW WE ARE THE BOOKS', 58, 'rgba(200,40,20,0.9)'));
  cell('molten', (g, w, h) => {
    g.fillStyle = '#d8a020'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a1210'; g.beginPath(); g.moveTo(80, 40); g.lineTo(140, 200); g.lineTo(20, 200); g.closePath(); g.fill();
    center(g, '!', 0, 'bold 1px sans-serif', '#d8a020');
    g.fillStyle = '#d8a020'; g.font = 'bold 90px sans-serif'; g.textAlign = 'center'; g.fillText('!', 80, 175);
    g.textBaseline = 'alphabetic';
    left(g, 'MOLTEN METAL', 165, 110, 'bold 52px Impact, sans-serif', '#1a1210', w - 185);
    left(g, 'KEEP BACK', 165, 160, 'bold 30px Impact, sans-serif', '#1a1210', w - 185);
    grime(g, w, h);
  });
  cell('quota', (g, w, h) => {
    g.fillStyle = '#101614'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3a4a40'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.textBaseline = 'top';
    left(g, 'DAILY QUOTA', 30, 22, 'bold 34px monospace', '#e8e4d0', w - 60);
    left(g, 'ASSETS RECOVERED  4,102', 30, 92, '26px monospace', '#e8e4d0', w - 60);
    left(g, 'BALANCE OUTSTANDING  ∞', 30, 132, '26px monospace', '#e8e4d0', w - 60);
    left(g, 'UNITS REMAINING  1', 30, 172, '26px monospace', '#ff6a40', w - 60);
  });
  cell('tally', (g, w, h) => {
    g.strokeStyle = 'rgba(220,210,190,0.85)'; g.lineWidth = 4;
    let x = 20, y = 30;
    // full rows only, leaving the bottom-right corner clear for the day count
    while (y + 40 < h - 12) {
      const lastRow = y + 52 + 40 >= h - 12;
      if (!(lastRow && x > w - 140)) {
        for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x + i * 9, y); g.lineTo(x + i * 9 + 2, y + 40); g.stroke(); }
        g.beginPath(); g.moveTo(x - 4, y + 32); g.lineTo(x + 34, y + 6); g.stroke();
      }
      x += 46; if (x > w - 50) { x = 20; y += 52; }
    }
    g.fillStyle = 'rgba(220,210,190,0.9)'; g.font = 'bold 28px Impact, sans-serif'; g.fillText('260', w - 80, h - 24);
  });
  cell('no_unit', (g, w, h) => {
    g.fillStyle = '#e8e0d0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9a1a10'; g.fillRect(0, 0, w, 70);
    center(g, 'RESTRICTED', 36, 'bold 44px Impact, sans-serif', '#e8e0d0');
    center(g, 'NO UNIT BEYOND', 120, 'bold 46px Impact, sans-serif', '#1a1210');
    center(g, 'THIS POINT', 180, 'bold 46px Impact, sans-serif', '#1a1210');
    grime(g, w, h, 700);
  });
  for (const label of ['METAL', 'SALVAGE', 'UNITS']) cell('bin_' + label, (g) => stencil(g, label));
  cell('map', (g, w, h) => {
    g.fillStyle = 'rgba(210,195,160,0.95)'; g.fillRect(16, 10, w - 32, h - 20);
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 4;
    g.beginPath(); g.arc(120, 170, 40, 0, Math.PI * 2); g.stroke();           // the pit
    g.strokeRect(80, 30, 90, 50); g.strokeRect(330, 120, 110, 90);            // foundry, yard
    g.beginPath(); g.moveTo(120, 130); g.lineTo(120, 80); g.moveTo(160, 170); g.lineTo(330, 165); g.moveTo(170, 55); g.lineTo(385, 55); g.lineTo(385, 120); g.stroke();
    g.fillStyle = '#3a2a1a'; g.font = 'bold 20px monospace';
    g.fillText('PIT', 104, 176); g.fillText('FOUNDRY', 84, 62); g.fillText('YARD', 360, 170); g.fillText('FIRE', 340, 148);
    g.strokeStyle = '#9a1a10'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(420, 30); g.lineTo(470, 80); g.moveTo(470, 30); g.lineTo(420, 80); g.stroke();
    g.fillStyle = '#9a1a10'; g.fillText('EXIT?', 410, 104);
  });
  cell('cart', (g) => {                       // painted straight onto the cart: no plate behind it
    center(g, 'RECLAMATION DIV.', CH / 2 - 22, 'bold 80px Impact, sans-serif', '#d8a020');
    center(g, 'SALVAGE CART  No. 07', CH / 2 + 52, 'bold 38px Impact, sans-serif', '#d8a020');
    g.globalCompositeOperation = 'destination-out';
    for (let x = 30; x < CW - 30; x += 46) g.fillRect(x, CH / 2 - 60, 4, 76);   // stencil bridges
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${0.4 + Math.random() * 0.6})`; g.beginPath(); g.arc(Math.random() * CW, Math.random() * CH, 1 + Math.random() * 7, 0, Math.PI * 2); g.fill(); }   // chipped paint
    g.globalCompositeOperation = 'source-over';
  });
  cell('hands', (g, w, h) => {
    for (let k = 0; k < 6; k++) {
      const x = 40 + k * 78 + Math.random() * 20, y = 60 + Math.random() * 100;
      g.fillStyle = `rgba(110,24,12,${0.5 + Math.random() * 0.4})`;
      g.beginPath(); g.ellipse(x, y + 30, 22, 28, 0, 0, Math.PI * 2); g.fill();
      for (let f = 0; f < 4; f++) { g.beginPath(); g.ellipse(x - 16 + f * 11, y - 8, 5, 16, (f - 1.5) * 0.15, 0, Math.PI * 2); g.fill(); }
      g.beginPath(); g.ellipse(x + 26, y + 18, 6, 13, -0.7, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 8, y + 50, 4, 30 + Math.random() * 40);
    }
  });
  cell('works', (g, w, h) => {
    g.fillStyle = '#20180f'; g.fillRect(0, 0, w, h);
    center(g, 'TITHE', 70, 'bold 64px Impact, sans-serif', '#c8a060');
    center(g, 'RECLAMATION WORKS', 140, 'bold 50px Impact, sans-serif', '#c8a060');
    center(g, 'FOUNDRY DIVISION  ·  EST. BY ORDER OF THE LEDGER', 205, '18px monospace', '#8a6a40');
    grime(g, w, h, 700);
  });
  cell('foreman', (g) => stencil(g, 'FOREMAN'));
  cell('g_waste', (g) => scrawl(g, 'DONT LEAVE IT ANYTHING', 52, 'rgba(230,225,215,0.9)'));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cells };
}

// ---------------------------------------------------------------- build
export function buildStory({ put, box, cylY, cylZ, addBox, addCircle, M, scene }) {
  const { tex, cells } = buildAtlas();
  const decalGeos = [];
  // A sign on a wall: (x,y,z) centre, facing yaw (0 = faces +z), size w x h
  function atlasPlane(name, w, h) {
    const { col, row } = cells[name];
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / COLS, (ROWS - 1 - row + uv.getY(i)) / ROWS);
    return geo;
  }
  function decal(name, x, y, z, yaw, w, h) {
    decalGeos.push(atlasPlane(name, w, h).rotateY(yaw).translate(x, y, z));
  }
  const FACE = { pz: 0, nz: Math.PI, px: Math.PI / 2, nx: -Math.PI / 2 };

  const cloth = art.lit({ color: 0x8a4a1a });
  const paleMetal = art.lit({ color: 0x6a6460 });
  const fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a30 });
  const candleMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
  const deskLamp = new THREE.MeshBasicMaterial({ color: 0xffe0a0 });

  // ---- the logs are notebooks left around the Works; you open them between rounds (main.js)
  const logs = [];
  const paper = art.lit({ color: 0xd8ccb0, roughness: 1, metalness: 0 });
  const band = art.lit({ color: 0x1a1a1a });
  const pencilMat = art.lit({ color: 0xc89a1a });
  // A notebook lying at (x, top, z), turned by yaw, with something under it:
  // nothing ('desk', 'shelf': already there), a 'drum' or a 'crate'
  function notebook(log, x, top, z, yaw, support, turn = 0.35) {
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    if (support === 'drum') {
      const drum = art.lit({ color: 0x5a2a16, roughness: 0.7, metalness: 0.5 });
      put(cylY(0.3, top - 0.02, 16), drum, x, (top - 0.02) / 2, z, 0, 0, 0, true);
      for (const y of [0.05, 0.3, 0.58, top - 0.04]) put(cylY(0.312, 0.035, 16), M.rust, x, y, z);   // rolled ribs
      put(cylY(0.29, 0.02, 16), M.metal, x, top - 0.01, z);                                           // lid
      put(cylY(0.03, 0.025, 8), M.steel, x + 0.17, top + 0.005, z - 0.08);                            // bung cap
      addCircle(x, z, 0.34, top);
    } else if (support === 'crate') {
      put(box(0.5, top, 0.42), M.rust, x, top / 2, z, yaw, 0, 0, true);
      put(box(0.52, 0.04, 0.44), M.metal, x, top - 0.02, z, yaw);
      for (const s2 of [-1, 1]) put(box(0.04, top - 0.06, 0.44), M.metal, x + Math.cos(yaw) * s2 * 0.23, top / 2, z - Math.sin(yaw) * s2 * 0.23, yaw);
      addCircle(x, z, 0.33, top);
    }
    const book = new THREE.Group();
    book.position.set(x, top, z);
    book.rotation.y = yaw + turn;
    scene.add(book);
    const leather = art.lit({ color: log.cover ?? 0x3a2214, roughness: 0.9, metalness: 0.05 });
    const part = (geo, mat, px, py, pz, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.y = ry; book.add(m); return m; };
    part(new THREE.BoxGeometry(0.17, 0.008, 0.23), leather, 0, 0.004, 0);           // back cover
    part(new THREE.BoxGeometry(0.16, 0.022, 0.22), paper, 0.004, 0.019, 0);         // pages
    part(new THREE.BoxGeometry(0.17, 0.008, 0.23), leather, 0, 0.034, 0);           // front cover
    part(new THREE.BoxGeometry(0.012, 0.038, 0.23), leather, -0.084, 0.019, 0);     // spine
    part(new THREE.BoxGeometry(0.008, 0.04, 0.23), band, 0.05, 0.02, 0);            // elastic band
    const pencil = part(new THREE.CylinderGeometry(0.004, 0.004, 0.15, 6), pencilMat, 0.12, 0.004, 0.02, 0.2);
    pencil.rotation.x = Math.PI / 2;
    const scrawl = art.makeScreen(0.13, 0.05, 128, 48);                             // what's written on the cover
    scrawl.ctx.clearRect(0, 0, 128, 48);
    scrawl.ctx.fillStyle = '#c8b890'; scrawl.ctx.textAlign = 'center'; scrawl.ctx.textBaseline = 'middle';
    scrawl.ctx.font = `italic bold ${log.label.length > 5 ? 20 : 28}px Georgia, serif`;
    scrawl.ctx.fillText(log.label, 64, 26); scrawl.refresh();
    scrawl.mesh.material.transparent = true;
    scrawl.mesh.rotation.x = -Math.PI / 2; scrawl.mesh.position.set(0.005, 0.0385, -0.04);
    book.add(scrawl.mesh);
    logs.push({ ...log, pos: new THREE.Vector3(x, 1.4, z), manual: true, book, covers: [leather] });
  }

  // =================================================== FOUNDRY
  // Sign over the corridor arch, facing into the foundry
  decal('works', 0, 4.6, -22.32, FACE.nz, 4.2, 2.1);
  // Quota board between the chimneys
  put(box(2.7, 1.5, 0.12), M.metal, 3, 5.6, -39.68);
  decal('quota', 3, 5.6, -39.6, FACE.pz, 2.5, 1.25);
  decal('molten', -9.68, 1.7, -34.0, FACE.px, 1.4, 0.7);
  decal('molten', 9.68, 1.7, -36.0, FACE.nx, 1.4, 0.7);

  // Foreman's booth in the south-east corner
  const B = { x0: 7.0, x1: 9.7, z0: -25.4, z1: -22.3 };
  put(box(B.x1 - B.x0, 1.0, 0.15), M.rust, (B.x0 + B.x1) / 2, 0.5, B.z0, 0, 0, 0, true);          // low wall under window
  put(box(B.x1 - B.x0, 0.3, 0.15), M.rust, (B.x0 + B.x1) / 2, 2.45, B.z0, 0, 0, 0, true);         // window header
  for (const x of [B.x0 + 0.05, (B.x0 + B.x1) / 2, B.x1 - 0.05]) put(box(0.1, 1.3, 0.12), M.metal, x, 1.65, B.z0); // window posts
  put(box(0.15, 2.6, 1.1), M.rust, B.x0, 1.3, -24.85, 0, 0, 0, true);                               // west wall, north of door
  put(box(0.15, 2.6, 1.0), M.rust, B.x0, 1.3, -22.8, 0, 0, 0, true);                                // west wall, south of door
  put(box(0.15, 0.5, 1.0), M.rust, B.x0, 2.35, -23.8);                                              // over the door
  put(box(B.x1 - B.x0 + 0.2, 0.12, B.z1 - B.z0 + 0.2), M.metal, (B.x0 + B.x1) / 2, 2.66, (B.z0 + B.z1) / 2); // roof
  addBox(B.x0, B.x1, B.z0 - 0.1, B.z0 + 0.1, 2.6);
  addBox(B.x0 - 0.1, B.x0 + 0.1, B.z0, -24.3, 2.6);
  addBox(B.x0 - 0.1, B.x0 + 0.1, -23.3, B.z1, 2.6);
  decal('foreman', B.x0 - 0.09, 2.0, -24.85, FACE.nx, 0.9, 0.45);
  // Desk, chair, lamp and the foreman's terminal
  put(box(0.7, 0.75, 1.3), M.rust, 9.3, 0.375, -23.8, 0, 0, 0, true);
  addBox(8.95, 9.7, -24.45, -23.15, 0.8);
  put(box(0.45, 0.45, 0.45), M.metal, 8.6, 0.45, -23.5); put(box(0.08, 0.5, 0.45), M.metal, 8.4, 0.9, -23.5);
  put(cylY(0.02, 0.35, 5), M.steel, 9.45, 0.93, -24.3);
  put(new THREE.ConeGeometry(0.12, 0.12, 8, 1, true), deskLamp, 9.45, 1.12, -24.3);
  put(box(0.22, 0.01, 0.3), paleMetal, 9.2, 0.76, -23.4, 0.3);                                      // clipboard
  // A slim shelf on the wall over the desk holds both of the foreman's logs
  {
    const sx = 9.62, sy = 1.36;
    put(box(0.15, 0.018, 0.7), paleMetal, sx, sy - 0.009, -23.8);                                     // plank
    put(box(0.15, 0.022, 0.008), M.steel, sx, sy + 0.002, -23.8 - 0.346);                                // end lips
    put(box(0.15, 0.022, 0.008), M.steel, sx, sy + 0.002, -23.8 + 0.346);
    for (const z of [-24.05, -23.55]) {
      put(box(0.006, 0.09, 0.012), M.steel, 9.695, sy - 0.055, z);                                        // flat bracket on the wall
      put(box(0.12, 0.006, 0.012).rotateZ(-0.6), M.steel, 9.64, sy - 0.05, z);                            // thin strut under the plank
    }
    notebook(LOGS[1], sx, sy, -23.98, FACE.nx, 'shelf', Math.PI / 2 - 0.06);
    notebook(LOGS[2], sx, sy, -23.6, FACE.nx, 'shelf', Math.PI / 2 + 0.08);
  }

  // Casting molds and half-made husks
  put(box(3.4, 0.8, 1.0), M.metal, -3.9, 0.4, -32.6, 0, 0, 0, true);
  addBox(-5.6, -2.2, -33.1, -32.1, 1.2);
  for (const x of [-5.0, -3.9, -2.8]) {
    put(box(0.6, 0.18, 0.85), paleMetal, x, 0.89, -32.6);                                            // open mold
    put(box(0.4, 0.06, 0.55), M.metal, x, 0.99, -32.5);                                              // torso cavity
    put(cylY(0.13, 0.06, 10), M.metal, x, 0.99, -32.92);                                             // head socket
  }
  for (const [x, lean] of [[-5.9, 0.25], [-2.0, -0.2]]) {                                            // unfinished husks leaning on the rack
    put(box(0.42, 0.7, 0.24), paleMetal, x, 1.0, -32.3, 0, lean, 0);
    put(new THREE.SphereGeometry(0.15, 8, 6), paleMetal, x, 1.5, -32.3 - lean * 0.4);
    put(box(0.08, 0.6, 0.08), paleMetal, x - 0.28, 0.9, -32.25, 0, lean, 0.2);
  }
  // Work suits hanging over the conveyor
  for (const z of [-31.2, -30.2, -29.2, -28.2]) {
    put(cylY(0.02, 0.3, 4), M.steel, -9.6, 3.35, z);
    put(box(0.12, 0.55, 0.42), cloth, -9.6, 2.9, z);
    put(box(0.1, 0.55, 0.16), cloth, -9.6, 2.35, z - 0.11);
    put(box(0.1, 0.55, 0.16), cloth, -9.6, 2.35, z + 0.11);
  }

  // =================================================== SCRAPYARD
  decal('g_counts', 34, 2.6, -9.68, FACE.pz, 4.5, 2.25);
  // Memorial wall of hanging ID tags around the plate
  put(box(0.06, 1.8, 4.4), M.steel, 37.66, 1.9, 0);
  for (let i = 0; i < 70; i++) {
    const z = -2.1 + Math.random() * 4.2, y = 1.05 + Math.random() * 1.7;
    if (Math.abs(z) < 0.55 && y < 1.85) continue; // leave room for the plate
    put(box(0.008, 0.07, 0.045), paleMetal, 37.6, y, z, 0, 0, (Math.random() - 0.5) * 0.4);
    put(cylY(0.002, 0.08, 3), M.steel, 37.6, y + 0.07, z);
  }
  put(box(0.04, 0.5, 0.7), M.steel, 37.6, 1.4, 0);                                                 // the plate itself, scratched up
  notebook(LOGS[3], 36.7, 0.8, 0, FACE.nx, 'crate');
  for (let i = 0; i < 7; i++) put(cylY(0.03, 0.08 + Math.random() * 0.1, 6), candleMat, 37.2 - Math.random() * 0.25, 0.06, -1.5 + i * 0.5);

  // Rook's notebook, left on an oil drum in the north-west corner
  notebook(LOGS[4], 24.4, 0.88, -7.8, -0.4, 'drum');

  // Sorting bins along the south wall
  const binLabels = ['METAL', 'SALVAGE', 'UNITS'];
  [32.0, 33.6, 35.2].forEach((x, i) => {
    put(box(1.45, 1.0, 0.1), M.rust, x, 0.5, 8.45, 0, 0, 0, true);
    put(box(1.45, 1.0, 0.1), M.rust, x, 0.5, 9.6, 0, 0, 0, true);
    put(box(0.1, 1.0, 1.25), M.rust, x - 0.7, 0.5, 9.02, 0, 0, 0, true);
    put(box(0.1, 1.0, 1.25), M.rust, x + 0.7, 0.5, 9.02, 0, 0, 0, true);
    decal('bin_' + binLabels[i], x, 0.62, 8.39, FACE.nz, 1.2, 0.6);
    for (let k = 0; k < 6; k++) {
      if (i === 2) put(new THREE.SphereGeometry(0.16, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), paleMetal, x - 0.45 + Math.random() * 0.9, 0.75 + Math.random() * 0.2, 8.7 + Math.random() * 0.6);
      else put(box(0.3, 0.2, 0.25), i ? M.metal : M.steel, x - 0.45 + Math.random() * 0.9, 0.8, 8.7 + Math.random() * 0.6, Math.random() * 3, Math.random(), 0);
    }
  });
  addBox(31.25, 35.95, 8.35, 9.7, 1.0);

  // Tipped salvage cart spilling helmets: an open steel tub on a wheeled chassis, knocked onto its side
  {
    const parts = [];                                   // built upright in the cart's own space, then tipped as one
    const add = (geo, mat, x, y, z) => { parts.push([geo.translate(x, y, z), mat]); return geo; };
    const W = 1.4, D = 0.9, H = 0.72, T = 0.035;
    const tub = art.lit({ color: 0x6a3418, roughness: 0.8, metalness: 0.45 });       // Works-red, flaking
    const tubDark = art.lit({ color: 0x3a1c10, roughness: 0.9, metalness: 0.3 });
    const rubber = art.lit({ color: 0x161412, roughness: 0.95, metalness: 0 });
    add(box(W, T, D), tubDark, 0, 0, 0);                                                 // floor (inside is darker, worn)
    for (const sz of [-1, 1]) add(box(W, H, T), tub, 0, H / 2, sz * (D / 2));           // long sides
    for (const sx of [-1, 1]) add(box(T, H, D), tub, sx * (W / 2), H / 2, 0);           // ends
    // rolled steel rim and corner posts
    for (const sz of [-1, 1]) add(box(W + 0.08, 0.05, 0.07), M.steel, 0, H, sz * (D / 2));
    for (const sx of [-1, 1]) add(box(0.07, 0.05, D + 0.08), M.steel, sx * (W / 2), H, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(box(0.07, H + 0.04, 0.07), M.metal, sx * (W / 2), H / 2, sz * (D / 2));
    // ribs pressed into the sides, a hazard band under the rim, rivets along it
    for (const sz of [-1, 1]) {
      for (const x of sz < 0 ? [-0.64, 0.64] : [-0.35, 0, 0.35]) add(box(0.05, H - 0.1, 0.025), M.metal, x, H / 2, sz * (D / 2 + 0.02));   // the painted side is left smooth
      add(box(W - 0.1, 0.06, 0.012), M.hazard, 0, H - 0.08, sz * (D / 2 + 0.024));
      for (let x = -0.62; x <= 0.63; x += 0.124) add(cylZ(0.009, 0.02, 6), M.steel, x, H - 0.025, sz * (D / 2 + 0.04));
    }
    add(box(0.32, 0.22, 0.012), tubDark, 0.45, 0.32, D / 2 + 0.022);                   // a dent, scorched dark
    // chassis: rails, axles, four wheels (one buckled), a tow hook
    for (const z of [-0.3, 0.3]) add(box(W - 0.1, 0.06, 0.06), M.metal, 0, -0.05, z);
    for (const x of [-0.45, 0.45]) {
      add(cylZ(0.025, D + 0.12, 8), M.steel, x, -0.14, 0);
      for (const sz of [-1, 1]) {
        add(box(0.05, 0.12, 0.04), M.metal, x, -0.08, sz * 0.36);                       // forks
        const wheel = cylZ(0.15, 0.07, 14);
        if (x > 0 && sz > 0) wheel.rotateY(0.35);                                       // buckled
        add(wheel, rubber, x, -0.14, sz * (D / 2 + 0.06));
        add(cylZ(0.06, 0.08, 10), M.steel, x, -0.14, sz * (D / 2 + 0.06));             // hub
      }
    }
    add(box(0.18, 0.04, 0.08), M.steel, W / 2 + 0.1, -0.05, 0);                        // tow hook
    add(new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI * 1.5).rotateX(Math.PI / 2), M.steel, W / 2 + 0.2, -0.05, 0);
    // push handle off the far end: two posts and a grip bar (bent)
    for (const sz of [-1, 1]) add(cylY(0.018, 0.5, 6).rotateZ(0.5), M.steel, -W / 2 - 0.12, H + 0.15, sz * 0.32);
    add(cylZ(0.022, 0.72, 8).rotateY(0.08), rubber, -W / 2 - 0.25, H + 0.36, 0.02);
    // where it's going: flipped forward onto its rim, mouth down toward the yard, wheels in the air
    const tip = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(2.15, 0.3, 0, 'YXZ'));
    let minY = Infinity;
    const bb = new THREE.Box3();
    for (const [geo] of parts) { geo.applyMatrix4(tip); geo.computeBoundingBox(); minY = Math.min(minY, geo.boundingBox.min.y); }
    const place = new THREE.Matrix4().makeTranslation(32.0, -minY - 0.02, -7.7);
    for (const [geo, mat] of parts) { geo.applyMatrix4(place); geo.computeBoundingBox(); bb.union(geo.boundingBox); put(geo, mat, 0, 0, 0, 0, 0, 0, true); }
    // the stencil, painted on the side that now faces the sky
    decalGeos.push(atlasPlane('cart', 1.15, 0.58).rotateX(Math.PI).translate(0, H / 2, -D / 2 - 0.021).applyMatrix4(tip).applyMatrix4(place));
    addBox(bb.min.x, bb.max.x, bb.min.z, bb.max.z, Math.min(1.1, bb.max.y));
    // spilled out of the mouth: helmets, a couple still inside, and some broken plate
    const cosY = Math.cos(0.3), sinY = Math.sin(0.3);
    const yard = (lx, lz) => [32.0 + lx * cosY + lz * sinY, -7.7 - lx * sinY + lz * cosY];   // cart-relative spot on the floor
    const helmet = () => new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const [lx, lz, up] of [[-0.4, 0.55, true], [0.1, 0.75, false], [0.5, 0.6, true], [-0.15, 1.05, true], [0.35, 1.25, false], [-0.6, 1.0, false], [0.75, 0.95, true], [0.0, 1.55, true]]) {
      const [x, z] = yard(lx, lz);
      put(helmet(), paleMetal, x, up ? 0.0 : 0.16, z, Math.random() * 6, up ? 0 : Math.PI, (Math.random() - 0.5) * 0.4);
      put(box(0.1, 0.012, 0.03), M.steel, x + 0.09, 0.02, z + 0.05, Math.random() * 3);   // chin strap clip
    }
    for (const [lx, lz] of [[-0.3, 0.2], [0.3, 0.25]]) { const [x, z] = yard(lx, lz); put(helmet(), paleMetal, x, 0.25, z, 0, 1.2, 0); }
    for (const [lx, lz, r] of [[0.9, 0.5, 0.4], [-0.9, 0.7, 1.9], [0.2, 1.9, 0.9]]) { const [x, z] = yard(lx, lz); put(box(0.3, 0.02, 0.2), M.metal, x, 0.01, z, r); }
  }

  // =================================================== CORRIDORS
  // North (Pit to Foundry)
  decal('value', -1.39, 1.75, -14.6, FACE.px, 1.6, 0.8);
  decal('debt', 1.39, 1.75, -20.0, FACE.nx, 1.6, 0.8);
  decal('to_foundry', 1.39, 2.6, -12.8, FACE.nx, 1.1, 0.55);
  decal('to_pit', -1.39, 2.6, -21.4, FACE.px, 1.1, 0.55);
  notebook(LOGS[0], 1.1, 0.8, -15.1, FACE.nx, 'crate');
  // East (Pit to Scrapyard)
  decal('to_yard', 13.2, 2.6, -1.39, FACE.pz, 1.1, 0.55);
  decal('g_books', 19.6, 1.6, 1.39, FACE.nz, 2.6, 1.3);
  decal('hands', 20.8, 1.2, -1.39, FACE.pz, 1.6, 0.8);
  // Back corridor (Foundry to Scrapyard)
  decal('no_unit', 12.8, 1.8, -29.11, FACE.nz, 1.2, 0.6);
  notebook(LOGS[5], 23.4, 0.8, -31.6, FACE.pz, 'crate');
  decal('tally', 27.11, 1.5, -20, FACE.px, 1.6, 0.8);
  decal('g_waste', 29.89, 1.9, -15, FACE.nx, 2.4, 1.2);
  decal('value', 29.89, 1.75, -24.5, FACE.nx, 1.6, 0.8);

  // All signs in one mesh: lit by the scene, plus a faint glow so they stay readable in the dark
  const signs = new THREE.Mesh(mergeGeometries(decalGeos), new THREE.MeshLambertMaterial({
    map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, alphaTest: 0.35,
  }));
  scene.add(signs);

  return {
    logs,
    update(t) {
      const f = 0.8 + 0.2 * Math.sin(t * 9) * Math.sin(t * 3.7);
      fireMat.color.setRGB(1, 0.5 * f, 0.18 * f);
      candleMat.color.setRGB(1, 0.75 + 0.1 * Math.sin(t * 6), 0.4);
    },
  };
}
