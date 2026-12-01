import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/addons/controls/OrbitControls.js';
import * as SkeletonUtils from '../vendor/addons/utils/SkeletonUtils.js';

// ---------- Constants ----------
const COLS = 22, ROWS = 14, MAX_AGENTS = 40, CHAR_SCALE = 0.55;
const MODELS = ['Knight', 'Barbarian', 'Mage', 'Ranger', 'Rogue', 'Rogue_Hooded', 'Skeleton_Minion', 'Skeleton_Warrior', 'Skeleton_Mage', 'Skeleton_Rogue'];
const PROPS = ['mug_full', 'mug_empty', 'spellbook_open', 'spellbook_closed', 'wand', 'staff', 'sword_1handed', 'dagger', 'axe_1handed', 'shield_round', 'crossbow_1handed', 'bow', 'smokebomb', 'Skeleton_Staff', 'Skeleton_Blade', 'Skeleton_Axe', 'Skeleton_Crossbow', 'Skeleton_Shield_Small_A'];
const YAW = {N: Math.PI, S: 0, E: Math.PI / 2, W: -Math.PI / 2};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = document.getElementById('stage'), overlay = document.getElementById('overlay'), loadingEl = document.getElementById('loading');
const rnd = Math.random, pick = a => a[(rnd() * a.length) | 0], range = (a, b) => a + rnd() * (b - a);
function hash(s){ let h = 2166136261; for (const c of s){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
function mulberry(a){ return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296 } }
const srnd = mulberry(1337);

// Only http(s) links reach the page, so a config typo cannot inject javascript: URLs
function safeUrl(u){
  if (typeof u !== 'string' || !u.trim()) return null;
  try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : null } catch { return null }
}

// ---------- Renderer, scene, camera ----------
// No WebGL (old phones, locked-down browsers): send the visitor to the 2D office instead
let renderer;
try { renderer = new THREE.WebGLRenderer({antialias: true, alpha: true}) }
catch { location.replace('/2d/'); throw new Error('WebGL unavailable') }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const target = new THREE.Vector3(11, 0, 7);
// Default view: whole room in frame, seen mostly from the front (azimuth ~20 deg, ~55 deg down)
const AZ = 0.36, POLAR = 0.96;
camera.position.copy(target).add(new THREE.Vector3(Math.sin(POLAR) * Math.sin(AZ), Math.cos(POLAR), Math.sin(POLAR) * Math.cos(AZ)).multiplyScalar(60));
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = true;
controls.minZoom = 0.7; controls.maxZoom = 3.2;
controls.minPolarAngle = 0.55; controls.maxPolarAngle = 1.15;
controls.minAzimuthAngle = 0.05; controls.maxAzimuthAngle = 1.45;
controls.screenSpacePanning = false;
controls.addEventListener('change', () => { controls.target.x = THREE.MathUtils.clamp(controls.target.x, 3, 19); controls.target.z = THREE.MathUtils.clamp(controls.target.z, 2, 12); controls.target.y = 0 });

let VIEW_H = 15;
function resize(){
  const w = stage.clientWidth, h = Math.round(Math.min(w * 0.62, Math.max(320, innerHeight - 180)));
  stage.style.height = h + 'px';
  renderer.setSize(w, h, false);
  const aspect = w / h;
  VIEW_H = aspect < 1 ? 30 : aspect < 1.4 ? 23 : 19;
  camera.left = -VIEW_H * aspect / 2; camera.right = VIEW_H * aspect / 2; camera.top = VIEW_H / 2; camera.bottom = -VIEW_H / 2;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a2f28, 1.6));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(24, 26, 20); sun.target.position.copy(target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 80});
sun.shadow.bias = -0.001; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

// ---------- Geometry helpers ----------
const matCache = new Map();
function mat(c, o = {}){
  const k = c + JSON.stringify(o);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial(Object.assign({color: c, roughness: .82, metalness: 0, flatShading: true}, o)));
  return matCache.get(k);
}
const glow = c => new THREE.MeshBasicMaterial({color: c});
function boxB(parent, w, h, d, c, x = 0, y = 0, z = 0, m){
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || mat(c));
  mesh.position.set(x, y + h / 2, z); mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function cyl(parent, rt, rb, h, c, x, y, z, seg = 10){
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(c));
  mesh.position.set(x, y + h / 2, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function group(x, z, yaw = 0){ const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g); return g }
function canvasTex(w, h, draw){
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------- Grid ----------
const blocked = Array.from({length: ROWS}, () => Array(COLS).fill(false));
const block = (x, z, w = 1, d = 1) => { for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) blocked[j][i] = true };
const center = (tx, tz) => new THREE.Vector2(tx + .5, tz + .5);

// ---------- Room shell ----------
function buildRoom(){
  boxB(scene, COLS + .6, .5, ROWS + .3, '#2b2f3d', COLS / 2 - .3, -.52, ROWS / 2 - .15);
  const floorTex = canvasTex(256, 256, (g) => {
    for (let r = 0; r < 8; r++){
      g.fillStyle = r % 2 ? '#c08a55' : '#b57f4b'; g.fillRect(0, r * 32, 256, 32);
      g.fillStyle = '#8e5f36'; g.fillRect(0, r * 32 + 30, 256, 2);
      g.fillStyle = '#9b6a3e'; const off = (r * 83) % 128; g.fillRect(off, r * 32, 2, 30); g.fillRect(off + 128, r * 32, 2, 30);
    }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(COLS / 4, ROWS / 4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(COLS, ROWS), new THREE.MeshStandardMaterial({map: floorTex, roughness: .9}));
  floor.rotation.x = -Math.PI / 2; floor.position.set(COLS / 2, 0, ROWS / 2); floor.receiveShadow = true; scene.add(floor);
  // North and west walls only, so the camera looks into an open diorama
  boxB(scene, COLS + .3, 2.8, .3, '#ece6d6', COLS / 2 - .15, 0, -.15);
  boxB(scene, .3, 2.8, ROWS, '#e4ddcb', -.15, 0, ROWS / 2);
  boxB(scene, COLS + .3, .18, .34, '#6b4a2f', COLS / 2 - .15, 0, -.15);
  boxB(scene, .34, .18, ROWS, '#6b4a2f', -.15, 0, ROWS / 2);
  boxB(scene, COLS + .4, .1, .4, '#3d4250', COLS / 2 - .15, 2.8, -.15);
  boxB(scene, .4, .1, ROWS, '#3d4250', -.15, 2.8, ROWS / 2);
  // Windows on the west wall; sky colour follows the visitor's local time
  const hr = new Date().getHours(), night = hr < 6 || hr >= 18;
  const glass = glow(night ? '#1f2a52' : '#a8d8f0');
  for (const z of [3.5, 7, 10.5]){
    boxB(scene, .12, 1.5, 2.2, '#7f8ea3', .02, .9, z);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.3), glass); p.rotation.y = Math.PI / 2; p.position.set(.09, 1.65, z); scene.add(p);
    for (let i = 0; i < 4; i++) boxB(scene, .03, .02, 2, night ? '#2c3a6b' : '#93c4dd', .1, 1.1 + i * .33, z);
    boxB(scene, .25, .05, 2.3, '#cfc8b6', .1, .88, z);
  }
  // Whiteboard and neon sign on the north wall
  const wb = canvasTex(300, 140, (g) => {
    g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 300, 140);
    [[20, 50, '#3b82f6'], [45, 70, '#3b82f6'], [70, 40, '#3b82f6'], [95, 90, '#10b981']].forEach(([x, h, c]) => { g.fillStyle = c; g.fillRect(x, 120 - h, 18, h) });
    g.strokeStyle = '#ef4444'; g.lineWidth = 4; g.beginPath(); g.moveTo(140, 100); g.lineTo(180, 70); g.lineTo(215, 82); g.lineTo(270, 30); g.stroke();
    g.fillStyle = '#1f2937'; g.font = '20px VT323, monospace'; g.fillText('Q4: ship it', 150, 125);
  });
  boxB(scene, 3.2, 1.5, .06, '#8d96a1', 8.5, .95, .02);
  const wbm = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.35), new THREE.MeshStandardMaterial({map: wb, roughness: .6})); wbm.position.set(8.5, 1.7, .06); scene.add(wbm);
  const sign = canvasTex(512, 96, (g, w, h) => {
    g.font = '52px Silkscreen, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#ff6ec7'; g.shadowBlur = 18; g.fillStyle = '#ffd0ef'; g.fillText('berzileux.space', w / 2, h / 2 + 2);
    g.shadowBlur = 6; g.fillText('berzileux.space', w / 2, h / 2 + 2);
  });
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(4.6, .86), new THREE.MeshBasicMaterial({map: sign, transparent: true})); sm.position.set(13.2, 2.05, .04); scene.add(sm);
}

// ---------- Furniture ----------
const desks = [], animated = [];
let codeTex;
function makeCodeTexture(){
  const c = document.createElement('canvas'); c.width = 128; c.height = 80;
  const g = c.getContext('2d'); const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  let line = 0;
  tex.tick = () => {
    g.fillStyle = '#0d2236'; g.fillRect(0, 0, 128, 80);
    for (let i = 0; i < 9; i++){ const h = hash('l' + (line + i)); g.fillStyle = ['#4fd1c5', '#fbd38d', '#90cdf4', '#f687b3'][h % 4]; g.fillRect(8 + (h >> 3) % 3 * 8, 6 + i * 8, 20 + (h >> 6) % 70, 4) }
    line++; tex.needsUpdate = true;
  };
  tex.tick(); return tex;
}
function buildDesk(dx, dz){
  const g = group(dx + 1, dz + .5);
  boxB(g, 1.9, .06, .85, '#d9a066', 0, .7, 0);
  boxB(g, .08, .7, .6, '#374151', -.8, 0, 0); boxB(g, .08, .7, .6, '#374151', .8, 0, 0);
  boxB(g, .3, .02, .2, '#2b2f3a', 0, .76, -.25); boxB(g, .07, .22, .07, '#2b2f3a', 0, .76, -.27);
  boxB(g, .96, .58, .06, '#1f2330', 0, .95, -.3);
  const off = new THREE.MeshStandardMaterial({color: '#18202e', roughness: .4});
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(.86, .48), off); screen.position.set(0, 1.24, -.266); g.add(screen);
  boxB(g, .52, .025, .16, '#e5e7eb', 0, .76, .12);
  cyl(g, .05, .05, .11, pick(['#e76f51', '#2a9d8f', '#e9c46a', '#8ecae6', '#ffffff']), .7, .76, -.05);
  if (srnd() < .5) boxB(g, .22, .01, .3, '#ffffff', -.65, .76, .02);
  const lit = new THREE.MeshBasicMaterial({map: codeTex});
  const d = {dx, dz, owner: null, seat: new THREE.Vector2(dx + 1, dz + 1.28), approach: [dx, dz + 2], setLit(on){ screen.material = on ? lit : off }, top: new THREE.Vector3(dx + 1, 1.6, dz + .2)};
  block(dx, dz, 2, 2);
  desks.push(d);
}
function buildPlant(tx, tz){
  const g = group(tx + .5, tz + .5);
  cyl(g, .25, .2, .45, '#c4632a', 0, 0, 0, 8); cyl(g, .23, .23, .03, '#4a3324', 0, .45, 0, 8);
  const leaf = mat('#3fa34d'), leaf2 = mat('#56c26a');
  [[0, .85, 0, .32, leaf], [.18, .7, .1, .22, leaf2], [-.16, .72, -.08, .24, leaf2], [.02, 1.1, .05, .2, leaf2]].forEach(([x, y, z, r, m]) => {
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), m); s.position.set(x, y, z); s.castShadow = true; g.add(s);
  });
  block(tx, tz);
}
const leds = [];
function buildFurniture(){
  codeTex = makeCodeTexture();
  for (const dz of [3, 6, 9]) for (const dx of [2, 5, 8, 11, 14]) buildDesk(dx, dz);
  // Vending machine
  let g = group(1.5, .45);
  boxB(g, .85, 1.75, .7, '#c0392b'); boxB(g, .52, 1.15, .02, '#1f2b38', -.1, .45, .36);
  const cans = ['#f6c90e', '#3ec1d3', '#ff6f59', '#9be564'];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) boxB(g, .1, .16, .02, cans[(r + c) % 4], -.25 + c * .15, .55 + r * .26, .38);
  boxB(g, .14, .5, .02, '#95a5a6', .3, .9, .36); boxB(g, .4, .1, .02, '#111', -.1, .2, .37);
  block(1, 0);
  // Water cooler
  g = group(2.5, .35);
  boxB(g, .4, .95, .4, '#eef1f4');
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, .45, 10), new THREE.MeshStandardMaterial({color: '#7cc3ee', transparent: true, opacity: .75})); bottle.position.y = 1.18; g.add(bottle);
  block(2, 0);
  // Kitchen counter, coffee machine, microwave
  g = group(4.5, .42);
  boxB(g, 3, .82, .78, '#8d6e63'); boxB(g, 3.05, .06, .82, '#e3e5e8', 0, .82, 0);
  for (let i = -1; i <= 1; i++) boxB(g, .02, .7, .01, '#6d5048', i * 1 + .5, .05, .395);
  boxB(g, .42, .48, .36, '#2d3436', -1.1, .88, -.1); boxB(g, .16, .12, .02, '#636e72', -1.1, 1.1, .09);
  const coffeeLed = boxB(g, .04, .04, .02, '', -.95, 1.25, .09, glow('#2ecc71')); animated.push(t => coffeeLed.visible = (t * 2 | 0) % 2 === 0);
  boxB(g, .62, .36, .42, '#b2bec3', .9, .88, -.08); boxB(g, .38, .24, .02, '#2d3436', .82, .94, .14);
  cyl(g, .05, .05, .1, '#ffffff', .1, .88, .1);
  block(3, 0, 3, 1);
  buildPlant(0, 0); buildPlant(0, 13); buildPlant(21, 13); buildPlant(16, 13); buildPlant(16, 4);
  // Bookshelf
  g = group(17, .3);
  boxB(g, 1.9, 2.05, .08, '#5d4037', 0, 0, -.21); boxB(g, .08, 2.05, .5, '#5d4037', -.91, 0, 0); boxB(g, .08, 2.05, .5, '#5d4037', .91, 0, 0); boxB(g, 1.9, .08, .5, '#795548', 0, 1.97, 0);
  const bookCols = ['#e63946', '#457b9d', '#f1faee', '#a8dadc', '#ffb703', '#2a9d8f', '#8338ec', '#fb8500'];
  for (let s = 0; s < 4; s++){
    boxB(g, 1.75, .04, .45, '#3e2723', 0, .12 + s * .48, .03);
    for (let x = -.8; x < .78;){ const w = .06 + srnd() * .07, h = .26 + srnd() * .14; boxB(g, w, h, .3, bookCols[(srnd() * 8) | 0], x + w / 2, .16 + s * .48, .08); x += w + (srnd() < .12 ? .1 : .01) }
  }
  block(16, 0, 2, 1);
  // Printer
  g = group(18.5, .35);
  boxB(g, .7, .55, .55, '#5b5f6b'); boxB(g, .72, .26, .57, '#dfe6e9', 0, .55, 0); boxB(g, .4, .01, .3, '#ffffff', 0, .82, -.05);
  block(18, 0);
  // Server racks with blinking LEDs
  for (const x of [20, 21]){
    g = group(x + .5, .42);
    boxB(g, .86, 2.15, .78, '#1e272e');
    for (let i = 0; i < 7; i++){
      boxB(g, .7, .2, .02, '#2f3640', 0, .25 + i * .26, .4);
      for (let j = 0; j < 3; j++){ const l = boxB(g, .04, .04, .02, '', -.25 + j * .08, .33 + i * .26, .42, glow(j === 2 ? '#ffb020' : '#44ff88')); leds.push(l) }
    }
    block(x, 0);
  }
  animated.push(t => { if ((t * 4 | 0) !== leds.tick){ leds.tick = t * 4 | 0; for (const l of leds) l.visible = rnd() > .25 } });
  // Arcade cabinet facing west
  g = group(21.5, 5.5, -Math.PI / 2);
  boxB(g, .8, 1.75, .75, '#5f3dc4'); boxB(g, .82, .25, .3, '', 0, 1.62, .2, glow('#ff6ec7'));
  const arcadeScreen = new THREE.Mesh(new THREE.PlaneGeometry(.6, .45), new THREE.MeshBasicMaterial({color: '#22d3ee'}));
  arcadeScreen.position.set(0, 1.25, .38); arcadeScreen.rotation.x = -.2; g.add(arcadeScreen);
  boxB(g, .8, .12, .3, '#3b2a8a', 0, .92, .45); boxB(g, .04, .1, .04, '#ef4444', -.15, 1.04, .45); boxB(g, .06, .03, .06, '#facc15', .15, 1.04, .45);
  animated.push(t => arcadeScreen.material.color.setHSL((t * .15) % 1, .7, .5));
  block(21, 5);
  // Lounge: rug, couch, coffee table, ping pong
  boxB(scene, 4.6, .02, 6, '#4a3b75', 19.6, 0, 9.8); boxB(scene, 4.2, .022, 5.6, '#6a5aa0', 19.6, 0, 9.8);
  g = group(21.55, 9.5, -Math.PI / 2);
  boxB(g, 2.7, .42, .8, '#e07a5f'); boxB(g, 2.7, .65, .25, '#c0563e', 0, .4, -.28);
  boxB(g, .25, .62, .82, '#a9442f', -1.35, 0, 0); boxB(g, .25, .62, .82, '#a9442f', 1.35, 0, 0);
  for (const x of [-.85, 0, .85]) boxB(g, .8, .08, .5, '#ea8c73', x, .42, .08);
  block(21, 8, 1, 3);
  g = group(19.5, 9);
  boxB(g, .8, .32, 1.4, '#8d6e63'); boxB(g, .3, .02, .2, '#ffffff', 0, .32, -.3); cyl(g, .05, .05, .1, '#e76f51', .1, .32, .3);
  block(19, 8, 1, 2);
  g = group(19, 11.5);
  boxB(g, 1.9, .05, 1.05, '#2e7d5b', 0, .68, 0); boxB(g, 1.9, .006, .03, '#ffffff', 0, .73, 0);
  boxB(g, .03, .14, 1.05, '#eeeeee', 0, .73, 0);
  for (const x of [-.8, .8]) for (const z of [-.4, .4]) boxB(g, .06, .68, .06, '#222', x, 0, z);
  block(18, 11, 2, 1);
}

const spots = [
  {tile: [1, 1], face: 'N', kind: 'vending', anim: 'Interact', say: ['Snack run.', 'Out of chips again?']},
  {tile: [2, 1], face: 'N', kind: 'water', anim: 'Use_Item', say: ['Hydrate.']},
  {tile: [3, 1], face: 'N', kind: 'coffee', anim: 'Interact', say: ['Coffee first.', 'Espresso deploy.']},
  {tile: [5, 1], face: 'N', kind: 'micro', anim: 'Interact', say: ['Leftover adobo.']},
  {tile: [17, 1], face: 'N', kind: 'books', anim: 'Interact', say: ['RTFM time.']},
  {tile: [18, 1], face: 'N', kind: 'printer', anim: 'Interact', say: ['PC LOAD LETTER?!']},
  {tile: [20, 1], face: 'N', kind: 'rack', anim: 'Interact', say: ['Uptime looks good.', 'Who pulled a cable?']},
  {tile: [21, 1], face: 'N', kind: 'rack', anim: 'Interact', say: ['kubectl get pods']},
  {tile: [20, 5], face: 'E', kind: 'arcade', anim: 'Interact', loop: true, say: ['New high score!', 'One more round.']},
  {tile: [20, 8], face: 'E', kind: 'lounge', anim: 'Idle_B', say: ['Five minute break.']},
  {tile: [18, 9], face: 'E', kind: 'lounge', anim: 'Idle_B', say: ['Standup? More like sitdown.']},
  {tile: [17, 11], face: 'E', kind: 'pingpong', anim: 'Interact', loop: true, say: ['Your serve.', '11 to 9!']},
  {tile: [20, 11], face: 'W', kind: 'pingpong', anim: 'Interact', loop: true, say: ['Spin shot!']},
  {tile: [0, 5], face: 'W', kind: 'window', anim: 'Idle_B', say: ['Nice view of Bulacan.']},
  {tile: [0, 9], face: 'W', kind: 'window', anim: 'Idle_A', say: ['Is it raining?']}
];
spots.forEach(s => s.by = null);

// ---------- Pathfinding ----------
function bfs(s, goal){
  const [gx, gz] = goal;
  if (blocked[gz]?.[gx]) return null;
  const key = (x, z) => z * COLS + x, prev = new Map([[key(...s), null]]), q = [s];
  while (q.length){
    const [x, z] = q.shift();
    if (x === gx && z === gz){ const out = []; let k = key(x, z); while (k !== null){ out.push([k % COLS, (k / COLS) | 0]); k = prev.get(k) } return out.reverse() }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]){
      const nx = x + dx, nz = z + dz, nk = key(nx, nz);
      if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS || blocked[nz][nx] || prev.has(nk)) continue;
      prev.set(nk, key(x, z)); q.push([nx, nz]);
    }
  }
  return null;
}

// ---------- Assets ----------
const loader = new GLTFLoader();
const modelCache = {}, propCache = {};
let clips = {};
async function loadAssets(models, props, onStep){
  const jobs = [
    ...models.map(m => async () => { modelCache[m] = await loader.loadAsync(`/assets/characters/${m}.glb`) }),
    ...['General', 'MovementBasic'].map(n => async () => { const g = await loader.loadAsync(`/assets/animations/Rig_Medium_${n}.glb`); for (const c of g.animations) clips[c.name] = c }),
    ...props.map(p => async () => { try { propCache[p] = (await loader.loadAsync(`/assets/props/${p}.gltf`)).scene } catch { } })
  ];
  let done = 0;
  await Promise.all(jobs.map(j => j().then(() => onStep(++done, jobs.length))));
}
function makeCharacter(cfg){
  const base = modelCache[cfg.modelName].scene;
  const model = SkeletonUtils.clone(base);
  const hide = cfg.hide.map(h => h.toLowerCase());
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
    if (hide.some(h => o.name.toLowerCase().includes(h))) o.visible = false;
    if (cfg.tint && /body/i.test(o.name)){ o.material = o.material.clone(); o.material.color.set(cfg.tint) }
  });
  model.scale.setScalar(CHAR_SCALE);
  return model;
}
function attachProp(model, name){
  const src = propCache[name]; if (!src) return null;
  let slot = null; model.traverse(o => { if (o.name === 'handslot.r' || o.name === 'handslotr') slot = o });
  if (!slot) return null;
  const p = src.clone(); p.traverse(o => { if (o.isMesh) o.castShadow = true }); slot.add(p); return p;
}

// ---------- Agents ----------
const hitboxMat = new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false});
const ringGeo = new THREE.RingGeometry(.42, .52, 28);
const ringMat = new THREE.MeshBasicMaterial({color: '#ffd166', transparent: true, opacity: .9, depthWrite: false});
const walkable = [];
class Agent {
  constructor(cfg){
    Object.assign(this, cfg);
    this.root = new THREE.Group(); scene.add(this.root);
    this.model = makeCharacter(cfg); this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const [n, c] of Object.entries(clips)) if (n !== 'T-Pose') this.actions[n] = this.mixer.clipAction(c);
    this.held = cfg.hold ? attachProp(this.model, cfg.hold) : null;
    this.mug = null;
    const hb = new THREE.Mesh(new THREE.BoxGeometry(.9, 1.5, .9), hitboxMat); hb.position.y = .75; hb.userData.agent = this; this.root.add(hb); this.hitbox = hb;
    this.ring = new THREE.Mesh(ringGeo, ringMat); this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = .03; this.ring.visible = false; this.root.add(this.ring);
    const [tx, tz] = pick(walkable); this.pos = center(tx, tz); this.tile = [tx, tz];
    this.yaw = rnd() * Math.PI * 2; this.targetYaw = this.yaw;
    this.state = 'spawn'; this.timer = 0; this.path = []; this.spot = null; this.leave = null;
    this.speed = 1.35 * Math.min(2, Math.max(.4, Number(cfg.speed) || 1));
    this.bubble = null; this.nextPop = 0; this.current = null;
    this.sync();
  }
  play(name, {once = false, fade = .25} = {}){
    const a = this.actions[name]; if (!a) return;
    if (this.current === a && !once) return;
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (name.startsWith('Walking')) a.timeScale = this.speed / 1.35;
    if (this.current) a.crossFadeFrom(this.current, fade, false);
    a.play(); this.current = a;
  }
  spawn(delay){
    this.root.visible = false;
    setTimeout(() => { this.root.visible = true; this.play('Spawn_Ground', {once: true, fade: 0}); this.state = 'idle'; this.timer = 1.6 + rnd() }, delay);
  }
  say(text, secs = 2.8){
    if (!text) return;
    if (!this.bubble){ this.bubble = document.createElement('div'); this.bubble.className = 'bubble'; overlay.appendChild(this.bubble) }
    this.bubble.textContent = text; this.bubbleUntil = clock.elapsedTime + secs;
  }
  setMug(on){
    if (this.held) return;
    if (on && !this.mug) this.mug = attachProp(this.model, 'mug_full');
    if (!on && this.mug){ this.mug.parent.remove(this.mug); this.mug = null }
  }
  release(){
    if (this.desk && this.state === 'work') this.desk.setLit(false);
    if (this.spot){ this.spot.by = null; this.spot = null }
  }
  walkTo(tile, extra = [], then){
    let start = this.tile, pre = [];
    if (this.leave){ pre.push(center(...this.leave)); start = this.leave }
    const tiles = bfs(start, tile);
    if (!tiles){ this.state = 'idle'; this.timer = 1; return false }
    this.release(); this.leave = null;
    this.path = pre.concat(tiles.slice(1).map(p => center(...p)), extra);
    this.goal = tile; this.then = then; this.state = 'walk'; this.play('Walking_A');
    return true;
  }
  decide(){
    const r = rnd();
    if (this.desk && r < .45){
      const d = this.desk;
      this.walkTo(d.approach, [d.seat], () => {
        this.state = 'work'; this.targetYaw = YAW.N; this.timer = range(8, 16); d.setLit(true); this.leave = d.approach;
        this.nextPop = clock.elapsedTime + range(1, 2); this.setMug(false); this.play('Interact');
      });
    } else if (r < .75){
      const free = spots.filter(s => !s.by);
      if (!free.length) return this.wander();
      const s = pick(free); s.by = this;
      const ok = this.walkTo(s.tile, [], () => {
        this.spot = s; this.targetYaw = YAW[s.face]; this.state = 'idle'; this.timer = s.loop ? range(5, 9) : range(2.5, 4.5);
        this.play(s.anim, {once: !s.loop && s.anim !== 'Idle_B' && s.anim !== 'Idle_A'});
        if (s.kind === 'coffee'){ bumpCoffee(); this.setMug(true) }
        if (rnd() < .6) this.say(pick(s.say));
      });
      if (!ok) s.by = null;
    } else this.wander();
  }
  wander(){
    this.walkTo(pick(walkable), [], () => {
      this.state = 'idle'; this.timer = range(1.2, 3.5); this.play(rnd() < .7 ? 'Idle_A' : 'Idle_B');
      if (rnd() < .35 && this.quotes.length) this.say(pick(this.quotes));
    });
  }
  update(dt, t){
    this.mixer.update(dt);
    if (this.bubble && t > this.bubbleUntil){ this.bubble.remove(); this.bubble = null }
    if (!this.selected){
      if (this.state === 'walk'){
        let budget = this.speed * dt;
        while (budget > 0 && this.path.length){
          const p = this.path[0], dx = p.x - this.pos.x, dz = p.y - this.pos.y, dist = Math.hypot(dx, dz);
          if (dist > .02) this.targetYaw = Math.atan2(dx, dz);
          if (dist <= budget){ this.pos.copy(p); budget -= dist; this.path.shift() }
          else { this.pos.x += dx / dist * budget; this.pos.y += dz / dist * budget; budget = 0 }
        }
        this.tile = [Math.floor(this.pos.x), Math.floor(this.pos.y)];
        if (!this.path.length){ this.tile = this.goal; this.state = 'arrived'; this.play('Idle_A'); const fn = this.then; this.then = null; fn && fn() }
      } else if (this.state === 'work' && t > this.nextPop){
        this.nextPop = t + range(1.3, 2.8);
        if (!reduced) popFloat(this.desk.top, '+' + (1 + (rnd() * 9 | 0)));
      } else if (this.state !== 'spawn' && this.state !== 'walk'){
        this.timer -= dt;
        if (this.timer <= 0) this.decide();
      }
    }
    let d = this.targetYaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 10);
    this.sync();
    this.ring.visible = this === hover || this === selected;
  }
  sync(){ this.root.position.set(this.pos.x, 0, this.pos.y); this.model.rotation.y = this.yaw }
}

// ---------- HUD, floats, labels ----------
let agents = [], hover = null, selected = null, coffee = 0, site = {};
const clock = new THREE.Clock();
function bumpCoffee(){ document.getElementById('hCoffee').textContent = ++coffee }
const tmp = new THREE.Vector3();
function toScreen(v){ tmp.copy(v).project(camera); return {x: (tmp.x + 1) / 2 * stage.clientWidth, y: (1 - tmp.y) / 2 * stage.clientHeight} }
function place(el, v, dy = 0){ const s = toScreen(v); el.style.transform = `translate(${s.x}px,${s.y + dy}px) translate(-50%,-100%)` }
function popFloat(v, text){
  const el = document.createElement('div'); el.className = 'float'; el.textContent = text;
  overlay.appendChild(el); place(el, v); setTimeout(() => el.remove(), 1300);
}
const tag = document.createElement('div'); tag.className = 'tag'; tag.hidden = true; overlay.appendChild(tag);
const headOffset = new THREE.Vector3(0, 1.55, 0);
function updateLabels(){
  for (const a of agents) if (a.bubble) place(a.bubble, tmp.copy(a.root.position).add(headOffset), -6);
  if (hover && !hover.bubble){ tag.hidden = false; tag.textContent = hover.name; place(tag, tmp.copy(hover.root.position).add(headOffset), -4) }
  else tag.hidden = true;
}

// ---------- Input ----------
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
function agentAt(e){
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(agents.map(a => a.hitbox), false)[0];
  return hit ? hit.object.userData.agent : null;
}
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => { downAt = {x: e.clientX, y: e.clientY} });
renderer.domElement.addEventListener('pointermove', e => { if (e.pointerType === 'mouse'){ hover = agentAt(e); renderer.domElement.style.cursor = hover ? 'pointer' : 'grab' } });
renderer.domElement.addEventListener('pointerleave', () => { hover = null });
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
  const a = agentAt(e); if (a) activate(a);
});

const card = document.getElementById('card');
let lastFocus = null;
function activate(a){
  const url = safeUrl(a.url);
  if (site.clickBehavior === 'direct' && url){ location.href = url; return }
  openCard(a);
}
function openCard(a){
  if (selected) selected.selected = false;
  selected = a; a.selected = true;
  // Turn toward the camera and hop
  const toCam = new THREE.Vector3().subVectors(camera.position, a.root.position);
  if (a.state !== 'work') a.targetYaw = Math.atan2(toCam.x, toCam.z);
  a.play('Jump_Full_Short', {once: true, fade: .1});
  setTimeout(() => { if (a.selected) a.play('Idle_B') }, 1100);
  a.say(pick(['Hi! Here\'s my work.', 'Hey there!', 'Want a demo?']), 3);
  document.getElementById('cName').textContent = a.name;
  document.getElementById('cRole').textContent = a.role;
  document.getElementById('cDesc').textContent = a.description;
  document.getElementById('cStack').replaceChildren(...a.stack.map(s => { const e = document.createElement('span'); e.textContent = s; return e }));
  setLink(document.getElementById('cVisit'), safeUrl(a.url), a.status === 'wip' ? 'Coming soon' : (a.cta || 'Open live site'), a.status === 'wip' ? 'Coming soon' : 'No live demo');
  setLink(document.getElementById('cRepo'), safeUrl(a.repo), 'Source', 'Private repo');
  document.getElementById('portrait').src = a.portrait || '';
  lastFocus = document.activeElement; card.hidden = false;
  (safeUrl(a.url) ? document.getElementById('cVisit') : document.getElementById('cClose')).focus();
}
function setLink(el, href, label, emptyLabel){
  if (href){ el.href = href; el.textContent = label; el.removeAttribute('aria-disabled') }
  else { el.removeAttribute('href'); el.textContent = emptyLabel; el.setAttribute('aria-disabled', 'true') }
}
function closeCard(){
  card.hidden = true;
  if (selected){
    const a = selected; a.selected = false; selected = null;
    if (a.state === 'work') { a.targetYaw = YAW.N; a.play('Interact') }
    else if (a.state === 'walk') a.play('Walking_A');
    else a.play('Idle_A');
  }
  lastFocus?.focus?.();
}
document.getElementById('cClose').addEventListener('click', closeCard);
card.addEventListener('click', e => { if (e.target === card) closeCard() });
addEventListener('keydown', e => { if (e.key === 'Escape' && !card.hidden) closeCard() });

// ---------- Portraits (rendered once per agent for the roster and card) ----------
function renderPortraits(list){
  const pr = new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true});
  pr.setSize(160, 160);
  const ps = new THREE.Scene();
  ps.add(new THREE.HemisphereLight(0xffffff, 0x666655, 2.2));
  const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(2, 3, 4); ps.add(dl);
  const pc = new THREE.PerspectiveCamera(28, 1, .1, 50); pc.position.set(.55, 1.05, 3.2); pc.lookAt(0, .78, 0);
  for (const a of list){
    const m = makeCharacter(a); if (a.hold) attachProp(m, a.hold);
    const mx = new THREE.AnimationMixer(m); if (clips.Idle_A){ mx.clipAction(clips.Idle_A).play(); mx.update(.4) }
    ps.add(m); pr.render(ps, pc); a.portrait = pr.domElement.toDataURL('image/png'); ps.remove(m);
  }
  pr.dispose(); pr.forceContextLoss?.();
}

// ---------- Config ----------
function normalize(cfg){
  const seen = new Set(), out = [];
  for (const raw of (Array.isArray(cfg.agents) ? cfg.agents : [])){
    if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' || seen.has(raw.id)) continue;
    seen.add(raw.id);
    out.push({
      id: raw.id, name: raw.name.slice(0, 40), role: String(raw.role || '').slice(0, 60), description: String(raw.description || '').slice(0, 280),
      url: raw.url || '', repo: raw.repo || '', cta: String(raw.cta || '').slice(0, 28), stack: Array.isArray(raw.stack) ? raw.stack.slice(0, 8).map(String) : [],
      status: ['live', 'wip', 'archived'].includes(raw.status) ? raw.status : 'live',
      modelName: MODELS.includes(raw.model) ? raw.model : MODELS[hash(raw.id) % MODELS.length],
      hide: Array.isArray(raw.hide) ? raw.hide.map(String).filter(Boolean).slice(0, 6) : [],
      hold: PROPS.includes(raw.hold) ? raw.hold : null,
      tint: typeof raw.tint === 'string' && /^#[0-9a-f]{6}$/i.test(raw.tint) ? raw.tint : null,
      quotes: Array.isArray(raw.quotes) ? raw.quotes.map(String).slice(0, 10) : [],
      speed: raw.speed, desk: raw.desk
    });
    if (out.length >= MAX_AGENTS) break;
  }
  return out;
}
function buildRoster(){
  document.getElementById('roster').replaceChildren(...agents.map(a => {
    const li = document.createElement('li'), link = document.createElement('a');
    link.href = safeUrl(a.url) || safeUrl(a.repo) || '#';
    const img = document.createElement('img'); img.alt = ''; img.src = a.portrait || '';
    const txt = document.createElement('span');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = a.name;
    const st = document.createElement('span'); st.className = 'st ' + a.status; st.textContent = a.status; n.appendChild(st);
    const r = document.createElement('span'); r.className = 'r'; r.textContent = a.role;
    txt.append(n, r); link.append(img, txt);
    link.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; e.preventDefault(); openCard(a) });
    li.appendChild(link); return li;
  }));
}

// ---------- Boot ----------
async function boot(){
  resize();
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
  buildRoom(); buildFurniture();
  for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) if (!blocked[z][x]) walkable.push([x, z]);
  let cfg;
  try { const r = await fetch('/agents.json', {cache: 'no-store'}); if (!r.ok) throw new Error(r.status); cfg = await r.json() }
  catch (err){ loadingEl.textContent = 'Could not load agents.json'; console.error(err); return }
  site = cfg.site || {};
  if (site.subtitle) document.getElementById('subtitle').textContent = String(site.subtitle);
  const list = normalize(cfg);
  const models = [...new Set(list.map(a => a.modelName))];
  const props = [...new Set(['mug_full', ...list.map(a => a.hold).filter(Boolean)])];
  await loadAssets(models, props, (d, n) => { loadingEl.textContent = `Loading the office... ${d}/${n}` });
  agents = list.map(c => new Agent(c));
  for (const a of agents){ const i = Number.isInteger(a.desk) ? a.desk : -1; if (desks[i] && !desks[i].owner){ desks[i].owner = a; a.desk = desks[i] } else a.desk = null }
  for (const a of agents){ if (a.desk) continue; const d = desks.find(d => !d.owner); if (d){ d.owner = a; a.desk = d } }
  renderPortraits(agents);
  buildRoster();
  document.getElementById('hStaff').textContent = agents.length;
  loadingEl.hidden = true;
  agents.forEach((a, i) => a.spawn(reduced ? 0 : 200 + i * 180));
  const hc = document.getElementById('hClock');
  const tick = () => hc.textContent = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) + ' office time';
  tick(); setInterval(tick, 30000);
  let codeTick = 0;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(.05, clock.getDelta()), t = clock.elapsedTime;
    for (const a of agents) a.update(dt, t);
    for (const f of animated) f(t);
    if (t - codeTick > .18){ codeTick = t; codeTex.tick() }
    controls.update();
    renderer.render(scene, camera);
    updateLabels();
  });
}
boot();
