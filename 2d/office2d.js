{
// World constants: 24x15 tiles of 16px, rendered at internal resolution then scaled by integer factor
const T = 16, COLS = 24, ROWS = 15, W = COLS * T, H = ROWS * T;
const MAX_AGENTS = 40;
const cv = document.getElementById('office');
const ctx = cv.getContext('2d');
const overlay = document.getElementById('overlay');
cv.width = W; cv.height = H;
let scale = 2, t = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Seeded RNG so static decor (books, mugs) is stable between reloads
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let x=Math.imul(a^a>>>15,1|a);x=x+Math.imul(x^x>>>7,61|x)^x;return((x^x>>>14)>>>0)/4294967296}}
const srnd = mulberry(1337);
const rnd = Math.random;
const pick = arr => arr[(rnd() * arr.length) | 0];
const range = (a, b) => a + rnd() * (b - a);
function hash(s){let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0}

function shade(hex, amt){
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
  return '#' + [f(n >> 16 & 255), f(n >> 8 & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
}
const HEX = /^#[0-9a-fA-F]{6}$/;
function R(x, y, w, h, c, g = ctx){g.fillStyle = c; g.fillRect(x | 0, y | 0, w, h)}

// Only http(s) links are allowed through, so a bad config cannot inject javascript: URLs
function safeUrl(u){
  if (typeof u !== 'string' || !u.trim()) return null;
  try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : null } catch { return null }
}

// ---------- Map and furniture ----------
const blocked = [];
for (let y = 0; y < ROWS; y++){ blocked[y] = []; for (let x = 0; x < COLS; x++) blocked[y][x] = (x === 0 || x === COLS - 1 || y < 2 || y === ROWS - 1) }
const furn = [];
function addF(tx, ty, tw, th, draw, opts = {}){
  const f = Object.assign({tx, ty, tw, th, draw, key: (ty + th) * T - 1}, opts);
  furn.push(f);
  if (opts.block !== false) for (let y = ty; y < ty + th; y++) for (let x = tx; x < tx + tw; x++) blocked[y][x] = true;
  return f;
}

const desks = [];
const MUGS = ['#e76f51', '#2a9d8f', '#e9c46a', '#f4a261', '#8ecae6', '#ffffff'];
for (const dy of [5, 8, 11]) for (const dx of [2, 5, 8, 11, 14]){
  const d = {dx, dy, owner: null, lit: false, mug: MUGS[(srnd() * MUGS.length) | 0], papers: srnd() < .5};
  d.seatX = dx * T + 16; d.seatY = (dy + 1) * T + 8;
  d.approach = [dx, dy + 2];
  desks.push(d);
  addF(dx, dy, 2, 1, () => drawDesk(d));
  addF(dx, dy + 1, 2, 1, () => drawChair(d.seatX, d.seatY), {key: d.seatY + 5});
}
addF(1, 2, 1, 1, drawVending);
addF(2, 2, 1, 1, drawCooler);
addF(3, 2, 3, 1, drawCounter);
addF(12, 2, 1, 1, (f) => drawPlant(f));
addF(17, 2, 1, 1, drawPrinter);
addF(19, 2, 3, 1, drawShelf);
addF(22, 2, 1, 1, drawRack);
addF(22, 5, 1, 1, drawArcade);
addF(18, 8, 4, 1, drawCouch);
addF(19, 10, 2, 1, drawTable);
addF(1, 13, 1, 1, (f) => drawPlant(f));
addF(22, 13, 1, 1, (f) => drawPlant(f));
addF(16, 5, 1, 1, (f) => drawPlant(f));

// Spots agents like to visit: approach tile, facing direction, optional seat
const spots = [
  {tile: [1, 3], face: 'up', kind: 'vending', say: ['Snack run.', 'Out of chips again?']},
  {tile: [2, 3], face: 'up', kind: 'water', say: ['Hydrate or diedrate.']},
  {tile: [3, 3], face: 'up', kind: 'coffee', say: ['Coffee first.', 'Espresso deploy.']},
  {tile: [5, 3], face: 'up', kind: 'micro', say: ['Leftover adobo.']},
  {tile: [17, 3], face: 'up', kind: 'printer', say: ['PC LOAD LETTER?!']},
  {tile: [20, 3], face: 'up', kind: 'books', say: ['RTFM time.']},
  {tile: [22, 3], face: 'up', kind: 'rack', say: ['Uptime looks good.', 'Who pulled a cable?']},
  {tile: [22, 6], face: 'up', kind: 'arcade', say: ['New high score!', 'One more round.']},
  ...[18, 19, 20, 21].map(x => ({tile: [x, 9], face: 'down', kind: 'couch', sit: {x: x * T + 8, y: 8 * T + 11}, say: ['Standup? I mean sitdown.', 'Five minute break.']}))
];
spots.forEach(s => s.by = null);

// ---------- Static background (floor, walls) baked once ----------
const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
const bgx = bg.getContext('2d');
function bakeBackground(){
  const g = bgx;
  R(0, 0, W, H, '#2f3442', g);
  // Wood floor planks with staggered joints
  for (let y = 32; y < H - 10; y += 4){
    const row = (y - 32) / 4;
    R(8, y, W - 16, 3, row % 2 ? '#b98451' : '#b07c4a', g);
    R(8, y + 3, W - 16, 1, '#8e5f36', g);
    for (let x = 8 + (row * 11) % 32; x < W - 8; x += 32) R(x, y, 1, 3, '#94653b', g);
  }
  // Lounge rug
  R(275, 138, 90, 72, '#3e3166', g); R(277, 140, 86, 68, '#6a5aa0', g); R(281, 144, 78, 60, '#5b4b8a', g);
  for (let y = 150; y < 200; y += 12) for (let x = 290; x < 355; x += 14){ R(x, y, 2, 2, '#8a7bc4', g) }
  // Top wall
  R(0, 0, W, 4, '#3d4250', g);
  R(0, 4, W, 25, '#ece6d6', g);
  for (let x = 0; x < W; x += 6) R(x, 4, 1, 25, '#e3dcc9', g);
  R(0, 28, W, 4, '#6b4a2f', g); R(0, 28, W, 1, '#8a6240', g);
  for (const wx of [24, 62, 270]){
    R(wx, 6, 30, 19, '#7f8ea3', g); R(wx + 2, 8, 26, 15, '#a8d8f0', g);
    for (let i = 0; i < 5; i++) R(wx + 2, 9 + i * 3, 26, 1, '#93c4dd', g);
    R(wx + 4, 10, 2, 2, '#e2f5fc', g); R(wx + 6, 12, 2, 2, '#e2f5fc', g);
    R(wx - 1, 25, 32, 2, '#cfc8b6', g);
  }
  // Whiteboard with a tiny chart
  R(102, 6, 62, 21, '#8d96a1', g); R(104, 8, 58, 17, '#fbfbf8', g);
  [[108, 6, '#3b82f6'], [113, 9, '#3b82f6'], [118, 5, '#3b82f6'], [123, 12, '#10b981']].forEach(([x, h, c]) => R(x, 22 - h, 3, h, c, g));
  R(132, 11, 22, 1, '#ef4444', g); R(132, 15, 16, 1, '#1f2937', g); R(132, 19, 19, 1, '#1f2937', g);
  R(104, 25, 58, 1, '#6b7280', g); R(110, 24, 4, 1, '#ef4444', g); R(116, 24, 4, 1, '#2563eb', g);
  // Neon sign in a 3x5 pixel font
  drawPixelText(g, 'BERZILEUX.SPACE', 196, 11, '#ff6ec7', '#7a2a63');
  // Side and bottom walls
  R(0, 0, 8, H, '#3d4250', g); R(6, 32, 2, H - 42, '#2a2e3a', g);
  R(W - 8, 0, 8, H, '#3d4250', g); R(W - 8, 32, 2, H - 42, '#2a2e3a', g);
  R(0, H - 10, W, 10, '#3d4250', g); R(8, H - 10, W - 16, 2, '#2a2e3a', g);
}
const FONT = {B:'110101110101110',E:'111100110100111',R:'110101110101101',Z:'111001010100111',I:'111010010010111',L:'100100100100111',U:'101101101101111',X:'101101010101101','.':'000000000000010',S:'111100111001111',P:'110101110100100',A:'010101111101101',C:'111100100100111'};
function drawPixelText(g, s, x, y, col, glow){
  let cx = x;
  for (const ch of s){
    const bits = FONT[ch];
    if (bits) for (let i = 0; i < 15; i++) if (bits[i] === '1'){ R(cx + i % 3, y + ((i / 3) | 0) + 1, 1, 1, glow, g); R(cx + i % 3, y + ((i / 3) | 0), 1, 1, col, g) }
    cx += 4;
  }
}

// ---------- Furniture drawing ----------
function drawDesk(d){
  const X = d.dx * T, Y = d.dy * T;
  R(X + 1, Y + 13, 2, 3, '#5c3d22'); R(X + 29, Y + 13, 2, 3, '#5c3d22');
  R(X, Y + 2, 32, 10, '#d9a066'); R(X, Y + 2, 32, 1, '#e8b880'); R(X, Y + 12, 32, 2, '#a8743f');
  // Monitor
  R(X + 14, Y + 1, 4, 3, '#2b2f3a'); R(X + 11, Y + 3, 10, 1, '#2b2f3a');
  R(X + 7, Y - 9, 18, 11, '#2b2f3a');
  if (d.lit){
    R(X + 8, Y - 8, 16, 9, '#0f2a3f');
    for (let i = 0; i < 4; i++){
      const w = 3 + (hash(d.dx + ':' + d.dy + ':' + ((t * 3 | 0) + i)) % 11);
      R(X + 9 + (i % 2) * 2, Y - 7 + i * 2, w, 1, i % 3 ? '#4fd1c5' : '#fbd38d');
    }
  } else { R(X + 8, Y - 8, 16, 9, '#1e293b'); R(X + 9, Y - 7, 3, 1, '#334155') }
  // Keyboard, mug, papers
  R(X + 10, Y + 7, 12, 3, '#e5e7eb'); R(X + 10, Y + 9, 12, 1, '#b8bcc4');
  R(X + 26, Y + 4, 3, 4, d.mug); R(X + 29, Y + 5, 1, 2, d.mug);
  if (d.papers){ R(X + 2, Y + 4, 5, 6, '#ffffff'); R(X + 3, Y + 5, 3, 1, '#9ca3af'); R(X + 3, Y + 7, 3, 1, '#9ca3af') }
}
function drawChair(x, y){
  R(x - 4, y - 11, 8, 2, '#4b5466');
  R(x - 5, y - 9, 10, 9, '#3f4656'); R(x - 5, y - 9, 10, 1, '#5a6478');
  R(x - 1, y, 2, 3, '#1f2229'); R(x - 4, y + 3, 8, 1, '#111318');
  R(x - 5, y + 4, 1, 1, '#111318'); R(x + 4, y + 4, 1, 1, '#111318');
}
function drawVending(){
  const X = 16, Y = 32;
  R(X + 1, Y - 16, 14, 31, '#b83228'); R(X + 1, Y - 16, 14, 1, '#d9483c');
  R(X + 3, Y - 13, 8, 20, '#1f2b38');
  const cans = ['#f6c90e', '#3ec1d3', '#ff6f59', '#9be564'];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) R(X + 4 + c * 2 + (c > 0 ? c - 1 : 0), Y - 12 + r * 5, 2, 3, cans[(r + c) % 4]);
  R(X + 12, Y - 12, 2, 8, '#95a5a6'); R(X + 12, Y - 9, 2, 1, '#2ecc71');
  R(X + 3, Y + 9, 8, 3, '#111'); R(X + 1, Y + 14, 14, 1, '#7a1f18');
}
function drawCooler(){
  const X = 32, Y = 32;
  R(X + 5, Y - 10, 6, 9, '#7cc3ee'); R(X + 6, Y - 9, 2, 6, '#b9e2fa'); R(X + 6, Y - 11, 4, 1, '#5aa9db');
  R(X + 4, Y - 1, 8, 15, '#eef1f4'); R(X + 4, Y + 3, 8, 1, '#c6ccd3');
  R(X + 5, Y + 1, 1, 2, '#3b82f6'); R(X + 10, Y + 1, 1, 2, '#ef4444');
}
function drawCounter(){
  const X = 48, Y = 32;
  R(X, Y - 1, 48, 5, '#e3e5e8'); R(X, Y - 1, 48, 1, '#f4f5f7');
  R(X, Y + 4, 48, 11, '#8d6e63'); for (let i = 1; i < 4; i++) R(X + i * 12, Y + 4, 1, 11, '#6d5048');
  for (let i = 0; i < 4; i++) R(X + 5 + i * 12, Y + 8, 2, 1, '#d7ccc8');
  // Coffee machine with blinking light
  R(X + 3, Y - 12, 10, 11, '#2d3436'); R(X + 5, Y - 9, 6, 3, '#636e72'); R(X + 6, Y - 4, 3, 3, '#fff');
  R(X + 11, Y - 11, 1, 1, (t * 2 | 0) % 2 ? '#2ecc71' : '#145a32');
  // Microwave
  R(X + 22, Y - 9, 16, 8, '#b2bec3'); R(X + 24, Y - 7, 9, 4, '#2d3436'); R(X + 35, Y - 7, 2, 1, '#e74c3c');
  R(X + 42, Y - 3, 4, 2, '#fff'); R(X + 42, Y - 4, 4, 1, '#cfd8dc');
}
function drawPlant(f){
  const X = f.tx * T, Y = f.ty * T;
  R(X + 4, Y + 7, 8, 8, '#c4632a'); R(X + 4, Y + 7, 8, 1, '#e07a3f'); R(X + 5, Y + 14, 6, 1, '#8d4119');
  const L = [[7, -8, 2, 15, '#2f7d32'], [3, -4, 4, 9, '#3fa34d'], [9, -5, 4, 9, '#3fa34d'], [1, 0, 4, 6, '#56c26a'], [11, -1, 4, 6, '#56c26a'], [5, -10, 3, 5, '#56c26a']];
  for (const [x, y, w, h, c] of L) R(X + x, Y + y, w, h, c);
}
function drawPrinter(){
  const X = 17 * T, Y = 32;
  R(X + 1, Y + 6, 14, 9, '#5b5f6b');
  R(X + 1, Y - 3, 14, 10, '#dfe6e9'); R(X + 1, Y - 3, 14, 1, '#fff');
  R(X + 3, Y + 3, 10, 1, '#2d3436'); R(X + 4, Y - 6, 8, 4, '#ffffff'); R(X + 12, Y - 1, 2, 1, '#00b894');
}
function drawShelf(){
  const X = 19 * T, Y = 32;
  R(X, Y - 17, 48, 32, '#5d4037'); R(X, Y - 17, 48, 1, '#795548');
  const r2 = mulberry(77);
  const cols = ['#e63946', '#457b9d', '#f1faee', '#a8dadc', '#ffb703', '#2a9d8f', '#8338ec', '#fb8500'];
  for (let s = 0; s < 3; s++){
    const sy = Y - 15 + s * 10;
    R(X + 2, sy, 44, 8, '#3e2723');
    for (let x = X + 3; x < X + 44;){ const w = 2 + (r2() * 2 | 0), h = 5 + (r2() * 3 | 0); R(x, sy + 8 - h, w, h, cols[(r2() * cols.length) | 0]); x += w + (r2() < .15 ? 3 : 0) }
    R(X + 1, sy + 8, 46, 1, '#795548');
  }
}
function drawRack(){
  const X = 22 * T, Y = 32;
  R(X + 1, Y - 17, 14, 32, '#1e272e'); R(X + 1, Y - 17, 14, 1, '#485460');
  for (let i = 0; i < 6; i++){
    R(X + 3, Y - 14 + i * 5, 10, 3, '#2f3640');
    const on = (hash(i + ':' + (t * 4 | 0)) % 3) !== 0;
    R(X + 4, Y - 13 + i * 5, 1, 1, on ? '#44ff88' : '#14532d'); R(X + 6, Y - 13 + i * 5, 1, 1, i % 2 ? '#ffb020' : '#44ff88');
  }
}
function drawArcade(){
  const X = 22 * T, Y = 5 * T;
  R(X + 1, Y - 15, 14, 30, '#5f3dc4'); R(X + 1, Y - 15, 14, 3, '#ff6ec7');
  R(X + 3, Y - 10, 10, 8, '#0b0b1a');
  const hue = (t * 60) % 360;
  R(X + 4, Y - 9, 8, 6, `hsl(${hue},70%,35%)`); R(X + 5 + ((t * 4 | 0) % 6), Y - 6, 2, 2, '#fff');
  R(X + 2, Y, 12, 3, '#3b2a8a'); R(X + 5, Y - 2, 1, 2, '#111'); R(X + 4, Y - 3, 3, 1, '#ef4444');
  R(X + 9, Y - 1, 2, 1, '#facc15'); R(X + 12, Y - 1, 1, 1, '#22d3ee');
}
function drawCouch(){
  const X = 18 * T, Y = 8 * T;
  R(X - 1, Y - 7, 66, 9, '#c0563e'); R(X - 1, Y - 7, 66, 1, '#e07a5f');
  R(X - 1, Y + 2, 66, 8, '#e07a5f'); for (let i = 1; i < 4; i++) R(X + i * 16, Y + 2, 1, 7, '#c0563e');
  R(X - 3, Y - 3, 4, 16, '#a9442f'); R(X + 63, Y - 3, 4, 16, '#a9442f');
  R(X - 1, Y + 10, 66, 4, '#8e3424');
}
function drawTable(){
  const X = 19 * T, Y = 10 * T;
  R(X + 2, Y + 3, 28, 8, '#8d6e63'); R(X + 2, Y + 3, 28, 1, '#a1887f'); R(X + 2, Y + 11, 28, 2, '#5d4037');
  R(X + 4, Y + 13, 2, 3, '#4e342e'); R(X + 26, Y + 13, 2, 3, '#4e342e');
  R(X + 8, Y + 4, 6, 4, '#ffffff'); R(X + 20, Y + 4, 3, 3, '#e76f51');
}
function drawClock(){
  const cx = 182, cy = 15;
  for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++){ const d = x * x + y * y; if (d <= 36) R(cx + x, cy + y, 1, 1, d > 25 ? '#2d3436' : '#fdfdfd') }
  const now = new Date();
  const hand = (ang, len, c) => { for (let i = 1; i <= len; i++) R(Math.round(cx + Math.sin(ang) * i), Math.round(cy - Math.cos(ang) * i), 1, 1, c) };
  hand((now.getHours() % 12 + now.getMinutes() / 60) / 12 * Math.PI * 2, 3, '#111');
  hand(now.getMinutes() / 60 * Math.PI * 2, 5, '#444');
}

// ---------- Characters ----------
const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d4a373'];
const HAIRS = ['#1b1b1b', '#3b2314', '#6b4226', '#a0522d', '#d9a441', '#9e9e9e', '#5e2c82'];
const SHIRTS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'];
const PANTS = ['#1f2937', '#334155', '#3f3a5a', '#2c3e50', '#4b3b2a'];
const STYLES = ['short', 'long', 'bun', 'spiky', 'bald', 'cap'];
function resolveLook(id, look = {}){
  const h = hash(id);
  const v = (k, list, i) => (typeof look[k] === 'string' && HEX.test(look[k])) ? look[k] : list[(h >>> i) % list.length];
  return {
    skin: v('skin', SKINS, 0), hair: v('hair', HAIRS, 3), shirt: v('shirt', SHIRTS, 6), pants: v('pants', PANTS, 9), accent: v('accent', SHIRTS, 12),
    hairStyle: STYLES.includes(look.hairStyle) ? look.hairStyle : STYLES[(h >>> 15) % STYLES.length],
    accessory: ['none', 'glasses', 'headset'].includes(look.accessory) ? look.accessory : 'none'
  };
}
// Anchor (x, y) is the feet point. Poses: stand, sitUp (desk, back to viewer), sitDown (couch, facing viewer)
function drawPerson(g, L, x, y, o){
  const P = (px, py, w, h, c) => R(px, py, w, h, c, g);
  const pose = o.pose || 'stand', dir = pose === 'sitUp' ? 'up' : pose === 'sitDown' ? 'down' : (o.dir || 'down');
  const step = o.step || 0, sd = shade(L.shirt, -.22), sk = L.skin;
  let hip;
  if (pose === 'stand'){
    hip = y - 5;
    P(x - 4, y - 1, 8, 2, 'rgba(0,0,0,.25)');
    const l = step === 1 ? 1 : 0, r = step === 3 ? 1 : 0;
    const lx = dir === 'left' || dir === 'right' ? -2 : -3, rx = dir === 'left' || dir === 'right' ? 0 : 1;
    P(x + lx, hip, 2, 5 - l, L.pants); P(x + rx, hip, 2, 5 - r, L.pants);
    P(x + lx, y - 1 - l, 2, 1, '#26211f'); P(x + rx, y - 1 - r, 2, 1, '#26211f');
  } else if (pose === 'sitUp'){ hip = y - 8 }
  else { hip = y - 3; P(x - 3, hip, 2, 3, L.pants); P(x + 1, hip, 2, 3, L.pants); P(x - 3, hip + 3, 2, 1, '#26211f'); P(x + 1, hip + 3, 2, 1, '#26211f') }
  // Torso and arms
  P(x - 4, hip - 7, 8, 7, L.shirt); P(x + 2, hip - 7, 2, 7, sd);
  if (dir === 'down') P(x - 1, hip - 7, 2, 1, sk);
  const swing = pose === 'stand' && (step === 1 || step === 3) ? (step === 1 ? 1 : -1) : 0;
  const type = o.typing ? ((t * 10 | 0) % 2) : 0;
  if (dir === 'left' || dir === 'right'){ P(x - 1, hip - 6, 2, 4, sd); P(x - 1, hip - 2, 2, 1, sk) }
  else {
    P(x - 5, hip - 6 + swing - type, 1, 4, sd); P(x - 5, hip - 2 + swing - type, 1, 1, sk);
    P(x + 4, hip - 6 - swing - (o.typing ? 1 - type : 0), 1, 4, sd); P(x + 4, hip - 2 - swing - (o.typing ? 1 - type : 0), 1, 1, sk);
  }
  // Head
  const hx = x - 3, hy = hip - 14, hc = L.hair, st = L.hairStyle;
  P(hx, hy, 6, 7, sk);
  if (st !== 'bald'){
    if (dir === 'up') P(hx, hy, 6, st === 'long' ? 9 : 6, hc);
    else {
      P(hx, hy, 6, 2, hc);
      if (dir === 'down'){ P(hx, hy + 2, 1, 2, hc); P(hx + 5, hy + 2, 1, 2, hc); if (st === 'long'){ P(hx - 1, hy + 1, 1, 8, hc); P(hx + 6, hy + 1, 1, 8, hc) } }
      if (dir === 'left'){ P(hx + 4, hy + 2, 2, st === 'long' ? 7 : 4, hc) }
      if (dir === 'right'){ P(hx, hy + 2, 2, st === 'long' ? 7 : 4, hc) }
    }
    if (st === 'bun') P(hx + 2, hy - 2, 2, 2, hc);
    if (st === 'spiky'){ P(hx, hy - 1, 1, 1, hc); P(hx + 2, hy - 1, 1, 1, hc); P(hx + 4, hy - 1, 1, 1, hc); P(hx + 5, hy - 2, 1, 1, hc) }
  } else { P(hx + 1, hy, 3, 1, shade(sk, .12)); if (dir === 'up') P(hx, hy + 5, 6, 1, shade(sk, -.12)) }
  if (st === 'cap'){
    P(hx, hy - 1, 6, 2, L.accent); P(hx + 1, hy - 1, 3, 1, shade(L.accent, .2));
    const b = shade(L.accent, -.3);
    if (dir === 'down') P(hx, hy + 1, 6, 1, b); if (dir === 'left') P(hx - 2, hy + 1, 3, 1, b); if (dir === 'right') P(hx + 5, hy + 1, 3, 1, b);
  }
  // Face
  const eye = '#1b1b1b';
  if (dir === 'down'){ P(hx + 1, hy + 4, 1, 1, eye); P(hx + 4, hy + 4, 1, 1, eye) }
  if (dir === 'left') P(hx + 1, hy + 4, 1, 1, eye);
  if (dir === 'right') P(hx + 4, hy + 4, 1, 1, eye);
  if (L.accessory === 'glasses' && dir !== 'up'){
    if (dir === 'down'){ P(hx, hy + 3, 2, 2, eye); P(hx + 4, hy + 3, 2, 2, eye); P(hx + 2, hy + 3, 2, 1, eye); P(hx, hy + 3, 1, 1, '#bfe3ff'); P(hx + 4, hy + 3, 1, 1, '#bfe3ff') }
    else { const gx = dir === 'left' ? hx : hx + 4; P(gx, hy + 3, 2, 2, eye); P(gx, hy + 3, 1, 1, '#bfe3ff') }
  }
  if (L.accessory === 'headset'){
    P(hx - 1, hy - 1, 8, 1, '#222');
    if (dir !== 'right') P(hx - 1, hy + 2, 1, 3, '#222');
    if (dir !== 'left') P(hx + 6, hy + 2, 1, 3, '#222');
    if (dir === 'down'){ P(hx + 5, hy + 5, 1, 1, '#222'); P(hx + 4, hy + 6, 1, 1, '#ef4444') }
  }
  return hip - 16;
}

// ---------- Pathfinding (BFS on tile grid; agents may pass through each other) ----------
function bfs(sx, sy, gx, gy){
  if (blocked[gy]?.[gx]) return null;
  const prev = new Map(), key = (x, y) => y * COLS + x, q = [[sx, sy]];
  prev.set(key(sx, sy), null);
  while (q.length){
    const [x, y] = q.shift();
    if (x === gx && y === gy){ const out = []; let k = key(x, y); while (k !== null){ out.push([k % COLS, (k / COLS) | 0]); k = prev.get(k) } return out.reverse() }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]){
      const nx = x + dx, ny = y + dy, nk = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || blocked[ny][nx] || prev.has(nk)) continue;
      prev.set(nk, key(x, y)); q.push([nx, ny]);
    }
  }
  return null;
}
const center = (tx, ty) => ({x: tx * T + 8, y: ty * T + 12});
const walkable = [];
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!blocked[y][x]) walkable.push([x, y]);

// ---------- Agents ----------
class Agent {
  constructor(cfg){
    Object.assign(this, cfg);
    this.L = resolveLook(cfg.id, cfg.look);
    const [tx, ty] = pick(walkable); const c = center(tx, ty);
    this.x = c.x; this.y = c.y; this.tile = [tx, ty];
    this.dir = 'down'; this.pose = 'stand'; this.path = []; this.state = 'idle'; this.timer = range(.3, 2.5);
    this.anim = 0; this.spot = null; this.leave = null; this.bubble = null; this.nextPop = 0;
    this.speed = 34 * Math.min(2, Math.max(.4, Number(cfg.speed) || 1));
  }
  say(text, secs = 2.6){
    if (!text) return;
    if (!this.bubble){ this.bubble = document.createElement('div'); this.bubble.className = 'bubble'; overlay.appendChild(this.bubble) }
    this.bubble.textContent = text; this.bubbleUntil = t + secs;
  }
  releaseSeat(){
    if (this.seatDesk && this.pose === 'sitUp') this.seatDesk.lit = false;
    if (this.spot){ this.spot.by = null; this.spot = null }
    this.pose = 'stand';
  }
  walkTo(tile, extra = [], then){
    let start = this.tile, pre = [];
    if (this.leave){ pre.push(center(...this.leave)); start = this.leave; this.leave = null }
    const tiles = bfs(start[0], start[1], tile[0], tile[1]);
    if (!tiles){ this.state = 'idle'; this.timer = 1; return }
    this.releaseSeat();
    this.path = pre.concat(tiles.slice(1).map(p => center(...p)), extra);
    this.goal = tile; this.then = then; this.state = 'walk';
  }
  decide(){
    const r = rnd();
    if (this.seatDesk && r < .45){
      const d = this.seatDesk;
      this.walkTo(d.approach, [{x: d.seatX, y: d.seatY}], () => {
        this.pose = 'sitUp'; this.dir = 'up'; this.state = 'work'; this.timer = range(7, 15); d.lit = true; this.nextPop = t + range(.8, 2);
        this.leave = d.approach;
      });
    } else if (r < .7){
      const free = spots.filter(s => !s.by);
      if (!free.length) return this.wander();
      const s = pick(free); s.by = this;
      this.walkTo(s.tile, s.sit ? [s.sit] : [], () => {
        this.spot = s; this.dir = s.face; this.state = 'idle';
        if (s.sit){ this.pose = 'sitDown'; this.leave = s.tile; this.timer = range(5, 10) } else this.timer = range(2.5, 5);
        if (s.kind === 'coffee') bumpCoffee();
        if (rnd() < .6) this.say(pick(s.say));
      });
    } else this.wander();
  }
  wander(){
    const [tx, ty] = pick(walkable);
    this.walkTo([tx, ty], [], () => { this.state = 'idle'; this.timer = range(1, 3.5); this.dir = pick(['down', 'left', 'right', 'down']); if (rnd() < .35 && this.quotes.length) this.say(pick(this.quotes)) });
  }
  update(dt){
    if (this.bubble && t > this.bubbleUntil){ this.bubble.remove(); this.bubble = null }
    if (this.held) return;
    if (this.state === 'walk'){
      let budget = this.speed * dt;
      while (budget > 0 && this.path.length){
        const p = this.path[0], dx = p.x - this.x, dy = p.y - this.y, dist = Math.hypot(dx, dy);
        if (Math.abs(dx) > Math.abs(dy)) this.dir = dx > 0 ? 'right' : 'left'; else if (dist > .01) this.dir = dy > 0 ? 'down' : 'up';
        if (dist <= budget){ this.x = p.x; this.y = p.y; budget -= dist; this.path.shift() }
        else { this.x += dx / dist * budget; this.y += dy / dist * budget; budget = 0 }
      }
      this.anim += dt;
      this.tile = [Math.floor(this.x / T), Math.floor((this.y - 4) / T)];
      if (!this.path.length){ this.tile = this.goal; this.state = 'arrived'; const fn = this.then; this.then = null; fn && fn() }
      return;
    }
    if (this.state === 'work' && t > this.nextPop){
      this.nextPop = t + range(1.2, 2.6);
      if (!reduced) popFloat(this.seatDesk.seatX, this.seatDesk.dy * T - 10, '+' + (1 + (rnd() * 9 | 0)));
    }
    this.timer -= dt;
    if (this.timer <= 0) this.decide();
  }
  get sortKey(){ return this.pose === 'sitUp' ? this.y + 4 : this.pose === 'sitDown' ? this.y + 6 : this.y }
  draw(){
    const step = this.state === 'walk' ? ((this.anim * 8) | 0) % 4 : 0;
    this.top = drawPerson(ctx, this.L, Math.round(this.x), Math.round(this.y), {pose: this.pose, dir: this.dir, step, typing: this.state === 'work'});
  }
}

let agents = [], hover = null, selected = null, coffee = 0, cfgSite = {};
function bumpCoffee(){ coffee++; document.getElementById('hCoffee').textContent = coffee }
function popFloat(x, y, text){
  const el = document.createElement('div'); el.className = 'float'; el.textContent = text;
  el.style.left = x * scale + 'px'; el.style.top = y * scale + 'px';
  overlay.appendChild(el); setTimeout(() => el.remove(), 1300);
}

// ---------- Rendering ----------
const tag = document.createElement('div'); tag.className = 'tag'; tag.hidden = true; overlay.appendChild(tag);
function render(){
  ctx.drawImage(bg, 0, 0);
  drawClock();
  const items = furn.map(f => ({k: f.key, d: () => f.draw(f)}));
  for (const a of agents){
    items.push({k: a.sortKey, d: () => a.draw()});
    // Seated agents sit behind their chair back: redraw the chair after the agent
    if (a.pose === 'sitUp') items.push({k: a.y + 5, d: () => drawChair(a.seatDesk.seatX, a.seatDesk.seatY)});
  }
  items.sort((p, q) => p.k - q.k).forEach(i => i.d());
  for (const a of [selected, hover]){
    if (!a) continue;
    const b = reduced ? 0 : Math.round(Math.sin(t * 6) * 1.5), x = Math.round(a.x), y = a.top - 4 + b;
    R(x - 4, y - 5, 9, 1, '#07080c'); R(x - 3, y - 4, 7, 1, '#ffd166'); R(x - 2, y - 3, 5, 1, '#ffd166'); R(x - 1, y - 2, 3, 1, '#ffd166'); R(x, y - 1, 1, 1, '#ffd166');
  }
  for (const a of agents) if (a.bubble){ a.bubble.style.left = a.x * scale + 'px'; a.bubble.style.top = (a.top - 3) * scale + 'px' }
  if (hover && !hover.bubble){ tag.hidden = false; tag.textContent = hover.name; tag.style.left = hover.x * scale + 'px'; tag.style.top = (hover.top - 9) * scale + 'px' }
  else tag.hidden = true;
}

let last = performance.now();
function loop(now){
  const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt;
  for (const a of agents) a.update(dt);
  render();
  requestAnimationFrame(loop);
}

// ---------- Scaling ----------
function fit(){
  const availW = document.getElementById('wrap').clientWidth - 8;
  const availH = Math.max(260, innerHeight - 170);
  let s = Math.min(availW / W, availH / H);
  s = s >= 1 ? Math.floor(s) : s;
  scale = Math.max(.6, s);
  cv.style.width = W * scale + 'px'; cv.style.height = H * scale + 'px';
}
addEventListener('resize', fit);

// ---------- Input ----------
function agentAt(ev){
  const rc = cv.getBoundingClientRect(), x = (ev.clientX - rc.left) / scale, y = (ev.clientY - rc.top) / scale;
  let best = null;
  for (const a of agents) if (a.top !== undefined && x >= a.x - 7 && x <= a.x + 7 && y >= a.top - 2 && y <= a.y + 2 && (!best || a.sortKey > best.sortKey)) best = a;
  return best;
}
cv.addEventListener('mousemove', e => { hover = agentAt(e); cv.style.cursor = hover ? 'pointer' : 'default' });
cv.addEventListener('mouseleave', () => { hover = null });
cv.addEventListener('click', e => { const a = agentAt(e); if (a) activate(a) });

const card = document.getElementById('card');
let lastFocus = null;
function activate(a){
  const url = safeUrl(a.url);
  if (cfgSite.clickBehavior === 'direct' && url){ location.href = url; return }
  openCard(a);
}
function openCard(a){
  if (selected) selected.held = false;
  selected = a; a.held = true;
  if (a.pose === 'stand') a.dir = 'down';
  a.say(pick(['Hi! Here\'s my work.', 'Hey there!', 'Want a demo?']), 3);
  document.getElementById('cName').textContent = a.name;
  document.getElementById('cRole').textContent = a.role || '';
  document.getElementById('cDesc').textContent = a.description || '';
  document.getElementById('cStack').replaceChildren(...(a.stack || []).map(s => { const e = document.createElement('span'); e.textContent = s; return e }));
  setLink(document.getElementById('cVisit'), safeUrl(a.url), a.status === 'wip' ? 'Coming soon' : (a.cta || 'Open live site'), 'No live demo');
  setLink(document.getElementById('cRepo'), safeUrl(a.repo), 'Source', 'Private repo');
  paintPortrait(document.getElementById('portrait'), a.L, 4);
  lastFocus = document.activeElement;
  card.hidden = false;
  (safeUrl(a.url) ? document.getElementById('cVisit') : document.getElementById('cClose')).focus();
}
function setLink(el, href, label, emptyLabel){
  if (href){ el.href = href; el.textContent = label; el.removeAttribute('aria-disabled') }
  else { el.removeAttribute('href'); el.textContent = emptyLabel; el.setAttribute('aria-disabled', 'true') }
}
function closeCard(){
  card.hidden = true;
  if (selected){ selected.held = false; selected = null }
  lastFocus && lastFocus.focus && lastFocus.focus();
}
document.getElementById('cClose').addEventListener('click', closeCard);
card.addEventListener('click', e => { if (e.target === card) closeCard() });
addEventListener('keydown', e => { if (e.key === 'Escape' && !card.hidden) closeCard() });

function paintPortrait(c, L, yOff){
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  drawPerson(g, L, 9, c.height + yOff, {pose: 'stand', dir: 'down'});
}

// ---------- Config ----------
async function loadConfig(){
  try { const r = await fetch('../agents.json', {cache: 'no-store'}); if (r.ok) return await r.json() } catch {}
  return JSON.parse(document.getElementById('default-config').textContent);
}
function normalize(cfg){
  const seen = new Set(), out = [];
  for (const raw of (Array.isArray(cfg.agents) ? cfg.agents : [])){
    if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' || seen.has(raw.id)) continue;
    seen.add(raw.id);
    out.push({
      id: raw.id, name: raw.name.slice(0, 40), role: String(raw.role || '').slice(0, 60), description: String(raw.description || '').slice(0, 280),
      url: raw.url || '', repo: raw.repo || '', cta: String(raw.cta || '').slice(0, 28), stack: Array.isArray(raw.stack) ? raw.stack.slice(0, 8).map(String) : [],
      status: ['live', 'wip', 'archived'].includes(raw.status) ? raw.status : 'live',
      look: raw.look && typeof raw.look === 'object' ? raw.look : {}, quotes: Array.isArray(raw.quotes) ? raw.quotes.map(String).slice(0, 10) : [],
      speed: raw.speed, desk: raw.desk
    });
    if (out.length >= MAX_AGENTS) break;
  }
  return out;
}
function buildRoster(){
  const ul = document.getElementById('roster');
  ul.replaceChildren(...agents.map(a => {
    const li = document.createElement('li'), link = document.createElement('a');
    const href = safeUrl(a.url) || safeUrl(a.repo); if (href) link.href = href; else link.href = '#';
    const c = document.createElement('canvas'); c.width = 18; c.height = 18; paintPortrait(c, a.L, 4);
    const txt = document.createElement('span');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = a.name;
    const st = document.createElement('span'); st.className = 'st ' + a.status; st.textContent = a.status; n.appendChild(st);
    const r = document.createElement('span'); r.className = 'r'; r.textContent = a.role;
    txt.append(n, r); link.append(c, txt);
    link.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; e.preventDefault(); openCard(a) });
    li.appendChild(link); return li;
  }));
}

(async () => {
  bakeBackground(); fit();
  const cfg = await loadConfig();
  cfgSite = cfg.site || {};
  if (cfgSite.subtitle) document.getElementById('subtitle').textContent = String(cfgSite.subtitle);
  agents = normalize(cfg).map(c => new Agent(c));
  // Desk assignment: honour an explicit "desk" index, then fill the rest in order
  for (const a of agents){ const i = Number.isInteger(a.desk) ? a.desk : -1; if (desks[i] && !desks[i].owner){ desks[i].owner = a; a.seatDesk = desks[i] } }
  for (const a of agents){ if (a.seatDesk) continue; const d = desks.find(d => !d.owner); if (d){ d.owner = a; a.seatDesk = d } }
  document.getElementById('hStaff').textContent = agents.length;
  buildRoster();
  const clock = document.getElementById('hClock');
  const tick = () => { clock.textContent = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) + ' office time' };
  tick(); setInterval(tick, 30000);
  requestAnimationFrame(loop);
})();
}
