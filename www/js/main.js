import { ANIMATIONS, GROUPS, bounds, uid, baseLayer, toWorld, toLocal, corners, sheetLayout, atlasJson, safeName, PARTS, exportName, layerData } from './core.js';
import { upload } from './github.js';
import * as updater from './updater.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

const ATLASES = ['hero', 'hero_run', 'hero_parts', 'armor_melee', 'gloves', 'armor_styles', 'armor_run', 'weapons', 'capes', 'world',
  ...new Set(ANIMATIONS.filter((a) => a.group !== 'player').map((a) => a.atlas))];
const RUN_ART = 2;   // bump when the run cycle is redrawn: saved edits of the old drawings no longer fit
const PIX = ['copper_ore', 'fishing_spot', 'pickaxe', 'spider_large', 'spider_small', 'tree'];
const SCENERY = ['arena', 'brindlewick', 'greyhaven', 'mire', 'nest', 'pit', 'warcamp', 'woods'];
const atlases = {}, images = new Map(), strips = new Map(), masks = {};
let hidden = [];   // body part numbers currently switched off

function loadImage(src) {
  if (images.has(src)) return images.get(src).promise;
  const img = new Image(), entry = { img };
  entry.promise = new Promise((ok, no) => { img.onload = () => ok(img); img.onerror = () => no(new Error(`Could not load an image.`)); });
  images.set(src, entry);
  img.src = src;
  return entry.promise;
}
const srcUrl = (src) => src.data || src.url || `game/sprites/${atlases[src.atlas].image}`;

// Draw a layer's bitmap into the given rectangle.
function blit(c, src, x, y, w, h) {
  const entry = images.get(srcUrl(src));
  if (!entry) { loadImage(srcUrl(src)).then(refresh); return; }
  if (!entry.img.complete || !entry.img.naturalWidth) return;
  if (src.atlas) { const f = atlases[src.atlas].frames[src.frame]; c.drawImage(entry.img, f.x, f.y, f.w, f.h, x, y, w, h); }
  else c.drawImage(entry.img, x, y, w, h);
}
// A player frame with the hidden body parts cleared out of it.
function strip(source, l) {
  const [name, frame] = l.part.split('/'), f = atlases[name].frames[frame];
  const cv = el('canvas', { width: f.w, height: f.h }), x = cv.getContext('2d', { willReadFrequently: true });
  x.drawImage(masks[name], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  const mask = x.getImageData(0, 0, f.w, f.h).data;
  x.clearRect(0, 0, f.w, f.h); x.drawImage(source, 0, 0, f.w, f.h);
  const img = x.getImageData(0, 0, f.w, f.h);
  for (let i = 0; i < mask.length; i += 4) if (mask[i + 3] > 128 && hidden.includes(Math.round(mask[i] / 40))) img.data[i + 3] = 0;
  x.putImageData(img, 0, 0);
  return cv;
}
// The layer's picture as shown, or null when it can be drawn straight from its source.
function variant(l) {
  if (!l.part || !hidden.length || !masks[l.part.split('/')[0]]) return null;
  if (stroke?.layer === l && stroke.canvas) return strip(stroke.canvas, l);
  const key = `${l.src.data || `${l.src.atlas}/${l.src.frame}`}|${l.part}|${hidden.join('')}`;
  if (!strips.has(key)) {
    const entry = images.get(srcUrl(l.src));
    if (!entry?.img.complete || !entry.img.naturalWidth) return null;
    const plain = el('canvas', { width: l.w, height: l.h });
    blit(plain.getContext('2d'), l.src, 0, 0, l.w, l.h);
    if (strips.size > 400) strips.clear();
    strips.set(key, strip(plain, l));
  }
  return strips.get(key);
}
function drawLayer(c, l, alpha = 1) {
  if (!l.visible) return;
  c.save();
  c.globalAlpha = l.opacity * alpha;
  c.translate(l.x, l.y); c.rotate((l.rot * Math.PI) / 180); c.scale(l.scale * (l.flip ? -1 : 1), l.scale);
  const shown = variant(l) || (stroke?.layer === l ? stroke.canvas : null);   // body parts off, or being painted on
  if (shown) c.drawImage(shown, -l.w / 2, -l.h / 2, l.w, l.h);
  else blit(c, l.src, -l.w / 2, -l.h / 2, l.w, l.h);
  c.restore();
}

// ---------- state ----------
let docs = {};                       // animation id -> { steps: [{key, frame, ms}], frames: { key: [layer] } }
let animId = 'idle', step = 0, selected = null, tool = 'move', playing = false, loop = true, speed = 1;
const view = { zoom: 2, x: 0, y: 0 };
const undoStack = [], redoStack = [];

const anim = () => ANIMATIONS.find((a) => a.id === animId);
function doc(id = animId) {
  if (docs[id]) return docs[id];
  const a = ANIMATIONS.find((x) => x.id === id), atlas = atlases[a.atlas], frames = {};
  for (const s of a.steps) frames[s.key] ||= [player(a, s.frame, atlas)];
  return (docs[id] = { steps: structuredClone(a.steps), frames });
}
// The game's own drawing on a frame, the layer everything else is placed against.
const player = (a, frame, atlas = atlases[a.atlas]) => ({ ...baseLayer(a.atlas, frame, atlas.frames[frame]), ...(a.group !== 'player' && { name: GROUPS[a.group] }) });
const curStep = () => doc().steps[Math.min(step, doc().steps.length - 1)];
const layers = () => doc().frames[curStep().key];
const sel = () => layers().find((l) => l.id === selected) || layers().at(-1) || null;

// ---------- saving and undo ----------
function db() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('animator', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
let saveTimer = 0;
async function writeSave() {
  clearTimeout(saveTimer);
  try { (await db()).transaction('kv', 'readwrite').objectStore('kv').put({ docs, animId, hidden, colour, runArt: RUN_ART }, 'project'); }
  catch { toast('Could not save on this device.'); }
}
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(writeSave, 400); };
async function readSave() {
  try {
    const d = await db();
    return await new Promise((ok) => { const r = d.transaction('kv').objectStore('kv').get('project'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); });
  } catch { return null; }
}
// Call before a change. Image data strings are shared between snapshots, so this stays small.
const snapshot = () => ({ animId, step, doc: structuredClone(doc()) });
function remember(snap = snapshot()) { undoStack.push(snap); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
function travel(from, to) {
  const s = from.pop();
  if (!s) return;
  animId = s.animId; to.push(snapshot()); docs[animId] = s.doc; step = s.step;
  save(); refresh();
}
function change(fn) { pause(); remember(); fn(); save(); refresh(); }

// ---------- stage ----------
const stage = $('#stage'), ctx = stage.getContext('2d');
let ready = false;   // true once the sprite sheets are loaded
let lasso = null, stroke = null;   // stroke = an erase in progress: { layer, canvas, snap, last }
function draw() {
  if (!ready) return;
  const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (stage.width !== Math.round(r.width * dpr) || stage.height !== Math.round(r.height * dpr)) { stage.width = Math.round(r.width * dpr); stage.height = Math.round(r.height * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  const [ox, oy] = origin(r);
  ctx.strokeStyle = '#ffffff30'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, oy + 0.5); ctx.lineTo(r.width, oy + 0.5); ctx.moveTo(ox + 0.5, 0); ctx.lineTo(ox + 0.5, r.height); ctx.stroke();
  ctx.save();
  ctx.translate(ox, oy); ctx.scale(view.zoom, view.zoom);
  ctx.imageSmoothingQuality = 'high';
  if ($('#onion').checked && !playing && doc().steps.length > 1) {
    const prev = doc().steps[(step + doc().steps.length - 1) % doc().steps.length];
    doc().frames[prev.key].forEach((l) => drawLayer(ctx, l, 0.25));
  }
  layers().forEach((l) => drawLayer(ctx, l));
  const l = sel();
  if (l && !playing && !stroke) {
    const pts = corners(l);
    ctx.lineWidth = 1 / view.zoom; ctx.strokeStyle = '#ffd23f';
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
    if (tool === 'move') { ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(...pts[2], 9 / view.zoom, 0, 7); ctx.fill(); }
  }
  if (lasso?.length) {
    ctx.lineWidth = 1.5 / view.zoom; ctx.strokeStyle = '#8ff0ff';
    ctx.beginPath(); lasso.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}
const origin = (r) => [r.width / 2 + view.x, r.height * 0.82 + view.y];
function fit() {
  const r = stage.getBoundingClientRect(), b = ready && bounds(layers());
  const below = b ? Math.max(0, b.y1) : 0;   // capes hang down from their anchor
  const tall = Math.max(180, b ? (below - b.y0) * 1.1 : 0), wide = Math.max(140, b ? 2 * Math.max(-b.x0, b.x1) : 0);
  view.zoom = Math.max(0.5, Math.min(r.height * 0.7 / tall, r.width * 0.8 / wide)); view.x = 0; view.y = -Math.max(0, below * view.zoom - r.height * 0.14); draw();
}
function zoomAt(k, cx, cy) {
  const r = stage.getBoundingClientRect(), [ox, oy] = origin(r), z = Math.max(0.25, Math.min(24, view.zoom * k)), f = z / view.zoom;
  view.x += (cx - ox) * (1 - f); view.y += (cy - oy) * (1 - f); view.zoom = z; draw();
}

// ---------- cut and erase ----------
// Copy a layer's own pixels onto a canvas of the layer's size.
async function bitmap(l) {
  await loadImage(srcUrl(l.src));
  const cv = el('canvas', { width: l.w, height: l.h });
  blit(cv.getContext('2d'), l.src, 0, 0, l.w, l.h);
  return cv;
}
const localPx = (l, [wx, wy]) => { const [x, y] = toLocal(l, wx, wy); return [x + l.w / 2, y + l.h / 2]; };
const trace = (c, pts) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); };

async function cutOut(l, points) {
  const src = await bitmap(l), pts = points.map((p) => localPx(l, p));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const w = Math.min(l.w, Math.ceil(Math.max(...xs))) - x0, h = Math.min(l.h, Math.ceil(Math.max(...ys))) - y0;
  if (w < 2 || h < 2) return toast('Draw around part of the selected layer.');
  const part = el('canvas', { width: w, height: h }), p = part.getContext('2d');
  p.translate(-x0, -y0); trace(p, pts); p.closePath(); p.clip(); p.drawImage(src, 0, 0);
  if (!part.getContext('2d').getImageData(0, 0, w, h).data.some((v, i) => i % 4 === 3 && v > 8)) return toast('Nothing to cut there.');
  const rest = el('canvas', { width: l.w, height: l.h }), q = rest.getContext('2d');
  q.drawImage(src, 0, 0); q.globalCompositeOperation = 'destination-out'; trace(q, pts); q.closePath(); q.fill();
  const [cx, cy] = toWorld(l, x0 + w / 2 - l.w / 2, y0 + h / 2 - l.h / 2);
  const piece = { ...l, id: uid(), name: `Cut piece ${layers().filter((x) => x.name.startsWith('Cut')).length + 1}`, base: false,
                  part: undefined, src: { data: part.toDataURL() }, w, h, x: cx, y: cy };
  const data = rest.toDataURL();
  await Promise.all([loadImage(piece.src.data), loadImage(data)]);
  change(() => { l.src = { data }; layers().splice(layers().indexOf(l) + 1, 0, piece); selected = piece.id; });
  setTool('move');
}

const PAD = 600;   // room to paint beyond a drawing layer's edges; trimmed off again afterwards
function rub(to) {
  const { layer, canvas, last, paint } = stroke, c = canvas.getContext('2d');
  c.globalCompositeOperation = paint ? 'source-over' : 'destination-out';
  c.strokeStyle = colour;
  c.lineCap = c.lineJoin = 'round'; c.lineWidth = (Number($('#brush').value) * 2) / layer.scale;
  trace(c, [localPx(layer, last), localPx(layer, [to[0] + 0.01, to[1]])]); c.stroke();
  stroke.moved += Math.hypot(to[0] - last[0], to[1] - last[1]) * view.zoom;
  stroke.last = to;
}
const newDrawing = (at) => {
  const n = layers().filter((x) => x.paint).length + 1;
  return { id: uid(), name: `Drawing ${n}`, base: false, paint: true, src: {}, w: 0, h: 0, x: Math.round(at[0]), y: Math.round(at[1]), scale: 1, rot: 0, flip: false, visible: true, opacity: 1 };
};
async function startStroke(l, at, paint) {
  const snap = snapshot();
  let added = false;
  if (paint && !(l?.paint && l.visible)) { l = newDrawing(at); layers().push(l); added = true; }
  selected = l.id;
  const mine = (stroke = { layer: l, last: at, snap, canvas: null, queue: [at], done: false, paint, added, moved: 0, was: { ...l } });
  const old = added ? null : await bitmap(l);
  if (stroke !== mine) return;
  if (paint) {
    l.w += PAD * 2; l.h += PAD * 2;
    mine.canvas = el('canvas', { width: l.w, height: l.h });
    if (old) mine.canvas.getContext('2d').drawImage(old, PAD, PAD);
  } else mine.canvas = old;
  mine.queue.forEach(rub);
  if (mine.done) finishStroke(); else draw();
}
function cancelStroke() {
  const { layer, added, was } = stroke;
  stroke = null;
  if (added) layers().splice(layers().indexOf(layer), 1);
  else Object.assign(layer, was);
}
// Cut a painted canvas down to what is on it, keeping every pixel where it was on screen.
function trim(l, canvas) {
  const { width: W, height: H } = canvas, a = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, cv = el('canvas', { width: w, height: h });
  cv.getContext('2d').drawImage(canvas, -x0, -y0);
  const [x, y] = toWorld(l, x0 + w / 2 - W / 2, y0 + h / 2 - H / 2);
  return { cv, x, y, w, h };
}
async function finishStroke() {
  const { layer, canvas, snap, paint } = stroke;
  const cut = paint ? trim(layer, canvas) : null;
  if (paint && !cut) { cancelStroke(); return refresh(); }
  const data = (cut?.cv || canvas).toDataURL();
  const mine = stroke;
  await loadImage(data);
  if (stroke !== mine) return;
  stroke = null;
  layer.src = { data };
  if (cut) Object.assign(layer, { x: cut.x, y: cut.y, w: cut.w, h: cut.h });
  remember(snap); save(); refresh();
}

// ---------- colour ----------
const SWATCHES = ['#000000', '#ffffff', '#3a2a1a', '#8a5a2b', '#f2c199', '#d62f2f', '#f08a24', '#ffd23f', '#3fae49', '#1f8a99', '#3466d6', '#7c4dd6', '#e36bb0', '#6b6b78', '#b8bcc8', '#2b1d45'];
let colour = '#7c4dd6', hsv = [262, 64, 84];
const hsvHex = (h, s, v) => {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(5)}${f(3)}${f(1)}`;
};
const hexHsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.round(max ? (d / max) * 100 : 0), Math.round(max * 100)];
};
function setColour(hex, fromSliders) {
  colour = hex;
  if (!fromSliders) hsv = hexHsv(hex);
  $('#colourNow').style.background = hex;
  if (document.activeElement !== $('#hex')) $('#hex').value = hex;
  ['#hue', '#sat', '#val'].forEach((id, i) => { $(id).value = hsv[i]; });
}
function pickAt(p) {
  const cv = el('canvas', { width: 1, height: 1 }), c = cv.getContext('2d', { willReadFrequently: true });
  c.translate(-p[0], -p[1]);
  layers().forEach((l) => drawLayer(c, l));
  const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
  if (a < 40) return toast('Tap on a colour in the picture.');
  setColour(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  setTool('draw'); save();
}

// ---------- touch and mouse ----------
const pointers = new Map();
let drag = null, pinch = null;
const world = (e) => { const r = stage.getBoundingClientRect(), [ox, oy] = origin(r); return [(e.clientX - r.left - ox) / view.zoom, (e.clientY - r.top - oy) / view.zoom]; };
const inside = (l, p) => { const [x, y] = toLocal(l, ...p); return Math.abs(x) <= l.w / 2 && Math.abs(y) <= l.h / 2; };

stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {   // two fingers always zoom and pan the view
    if (drag?.mode === 'layer' && drag.snap) Object.assign(drag.layer, drag.from);
    drag = null; lasso = null;
    if (stroke && stroke.moved < 12) cancelStroke();   // the first finger of a pinch, not a brush stroke
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    return;
  }
  if (playing) pause();
  const p = world(e);
  let l = sel();
  if (tool === 'pan') drag = { mode: 'pan', at: [e.clientX, e.clientY] };
  else if (tool === 'cut') { if (l) lasso = [p]; }
  else if (tool === 'erase') { if (l && !stroke && l.visible) startStroke(l, p, false); }
  else if (tool === 'draw') { if (!stroke) startStroke(l, p, true); }
  else if (tool === 'pick') pickAt(p);
  else {
    const handle = l && corners(l)[2];
    if (handle && Math.hypot(p[0] - handle[0], p[1] - handle[1]) * view.zoom < 22) {
      drag = { mode: 'layer', handle: true, layer: l, from: { ...l }, start: p, snap: snapshot() };
    } else {
      if (!l || !l.visible || !inside(l, p)) l = [...layers()].reverse().find((x) => x.visible && inside(x, p));
      if (l) { selected = l.id; drag = { mode: 'layer', layer: l, from: { ...l }, start: p, snap: snapshot() }; refresh(); }
      else drag = { mode: 'pan', at: [e.clientX, e.clientY] };
    }
  }
  draw();
});
stage.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const r = stage.getBoundingClientRect();
    view.x += m[0] - pinch.m[0]; view.y += m[1] - pinch.m[1];
    zoomAt(d / (pinch.d || d), m[0] - r.left, m[1] - r.top);
    pinch = { d, m };
    return;
  }
  const p = world(e);
  if (stroke) { if (stroke.canvas) rub(p); else stroke.queue.push(p); }
  else if (lasso) lasso.push(p);
  else if (drag?.mode === 'pan') { view.x += e.clientX - drag.at[0]; view.y += e.clientY - drag.at[1]; drag.at = [e.clientX, e.clientY]; }
  else if (drag) {
    const { layer: l, from: f, start } = drag;
    if (drag.handle) {
      const a0 = Math.atan2(start[1] - f.y, start[0] - f.x), a1 = Math.atan2(p[1] - f.y, p[0] - f.x);
      l.scale = Math.max(0.05, Math.min(20, f.scale * Math.hypot(p[0] - f.x, p[1] - f.y) / (Math.hypot(start[0] - f.x, start[1] - f.y) || 1)));
      l.rot = Math.round(((f.rot + ((a1 - a0) * 180) / Math.PI + 540) % 360) - 180);
    } else { l.x = f.x + p[0] - start[0]; l.y = f.y + p[1] - start[1]; }
    drag.moved = true;
    syncAdjust();
  }
  draw();
});
function release(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (stroke) { if (stroke.canvas) finishStroke(); else stroke.done = true; }
  if (lasso) { const pts = lasso; lasso = null; const l = sel(); if (l && pts.length > 2) cutOut(l, pts); }
  if (drag?.mode === 'layer' && drag.moved) { remember(drag.snap); save(); refresh(); }
  drag = null;
  draw();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });

// ---------- playback ----------
let last = 0, held = 0;
function tick(now) {
  if (!playing) return;
  held += (now - last) * speed; last = now;
  const steps = doc().steps;
  let moved = false;
  while (held >= steps[step].ms) {
    held -= steps[step].ms;
    if (step === steps.length - 1 && !loop) { pause(); return; }
    step = (step + 1) % steps.length; moved = true;
  }
  if (moved) { markFrame(); draw(); }
  requestAnimationFrame(tick);
}
function play() {
  if (!loop && step === doc().steps.length - 1) step = 0;
  playing = true; held = 0; last = performance.now(); $('#play').textContent = '⏸'; requestAnimationFrame(tick); draw();
}
function pause() { if (!playing) return; playing = false; $('#play').textContent = '▶'; refresh(); }
function go(i) { pause(); const n = doc().steps.length; step = ((i % n) + n) % n; selected = null; refresh(); }

// ---------- panels ----------
const thumb = (size, paint) => { const cv = el('canvas', { width: size, height: size }); paint(cv.getContext('2d')); return cv; };
function markFrame() { $$('#frames button').forEach((b, i) => b.classList.toggle('on', i === step)); }
function syncAdjust() {
  const l = sel();
  $('#selName').textContent = l ? `Editing: ${l.name}` : 'No layer on this frame. Add a sprite or undo.';
  $$('[data-panel=adjust] input, [data-panel=adjust] button').forEach((i) => { i.disabled = !l; });
  if (document.activeElement !== $('#layerName')) $('#layerName').value = l?.name ?? '';
  if (!l) return;
  $('#layerName').disabled = !!l.base;
  const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
  set('#scale', l.scale); set('#scaleN', +l.scale.toFixed(2)); set('#rot', l.rot); set('#rotN', l.rot);
  set('#opacity', l.opacity); set('#posX', Math.round(l.x)); set('#posY', Math.round(l.y));
}
function refresh() {
  const d = doc();
  step = Math.min(step, d.steps.length - 1);
  $$('#anims button').forEach((b) => b.classList.toggle('on', b.dataset.id === animId));
  const all = bounds(Object.values(d.frames).flat());
  const small = Math.min(0.55, all ? 96 / Math.max(1, Math.max(0, all.y1) - all.y0) : 0.55, all ? 50 / Math.max(-all.x0, all.x1, 1) : 0.55);
  $('#frames').replaceChildren(...d.steps.map((s, i) => el('button', { onclick: () => go(i) },
    thumb(104, (c) => { c.translate(52, 100 - (all ? Math.max(0, all.y1) * small : 0)); c.scale(small, small); d.frames[s.key].forEach((l) => drawLayer(c, l)); }), `${i + 1} · ${s.ms}ms`)));
  markFrame();
  const l = sel();
  const move = (x, by) => change(() => { const a = layers(), i = a.indexOf(x), j = i + by; if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]]; });
  $('#layers').replaceChildren(...[...layers()].reverse().map((x) => el('li', {},
    el('button', { textContent: x.visible ? '👁' : '—', title: 'Show or hide', onclick: () => change(() => { x.visible = !x.visible; }) }),
    el('button', { textContent: x.name, className: `pick${x === l ? ' on' : ''}`, onclick: () => { selected = x.id; refresh(); } }),
    el('button', { textContent: '▲', title: 'Bring forward', onclick: () => move(x, 1) }),
    el('button', { textContent: '▼', title: 'Send back', onclick: () => move(x, -1) }),
    el('button', { textContent: '⧉', title: 'Duplicate', onclick: () => change(() => { const copy = { ...x, id: uid(), base: false, name: `${x.name} copy`, x: x.x + 8 }; layers().splice(layers().indexOf(x) + 1, 0, copy); selected = copy.id; }) }),
    el('button', { textContent: '✕', title: 'Delete', onclick: () => change(() => { layers().splice(layers().indexOf(x), 1); }) }))));
  syncAdjust();
  $('#ms').value = curStep().ms;
  $('#delFrame').disabled = d.steps.length < 2;
  $('#undo').disabled = !undoStack.length; $('#redo').disabled = !redoStack.length;
  draw();
}

// ---------- body parts ----------
function showParts() {
  $('#parts').replaceChildren(...Object.entries(PARTS).map(([name, v]) => el('button', {
    textContent: `${name}: ${hidden.includes(v) ? 'hidden' : 'shown'}`, className: hidden.includes(v) ? '' : 'on',
    onclick: () => setParts(hidden.includes(v) ? hidden.filter((x) => x !== v) : [...hidden, v].sort()),
  })));
  $('#bodyNote').textContent = anim().group !== 'player' ? 'Body parts only apply to the player.' : ['morph', 'lich', 'lichRun', 'runOld'].includes(animId) ? 'The lich and old run frames are not split into parts, so nothing changes here.' : 'Uploads save the player as shown.';
}
function setParts(next) {
  const auto = $('#name').value === exportName(animId, hidden);
  hidden = next;
  if (auto) $('#name').value = exportName(animId, hidden);
  $('#sheet').replaceChildren(); showParts(); save(); refresh();
}
$('#allParts').onclick = () => setParts([]);

function selectAnim(id) {
  pause(); animId = id; step = 0; selected = null;
  $('#name').value = exportName(id, hidden); $('#sheet').replaceChildren(); showParts();
  showAnims(); refresh(); save();
}
// The row of animation buttons belongs to whoever is picked in the list in front of it.
function showAnims() {
  const group = anim().group;
  $('#group').value = group;
  if ($('#anims').dataset.group === group) return;   // keep the row's scroll position
  $('#anims').dataset.group = group;
  $('#anims').replaceChildren(...ANIMATIONS.filter((a) => a.group === group).map((a) => { const b = el('button', { textContent: a.name, onclick: () => selectAnim(a.id) }); b.dataset.id = a.id; return b; }));
}

// Adjust panel: one undo step per slider drag, not per tick.
let editing = false;
function edit(fn) {
  const l = sel();
  if (!l) return;
  pause();
  if (!editing) { remember(); editing = true; }
  fn(l); save(); syncAdjust(); draw();
}
const endEdit = () => { if (editing) { editing = false; refresh(); } };
for (const [id, key, min, max] of [['#scale', 'scale', 0.05, 20], ['#scaleN', 'scale', 0.05, 20], ['#rot', 'rot', -360, 360], ['#rotN', 'rot', -360, 360], ['#opacity', 'opacity', 0.1, 1], ['#posX', 'x', -4000, 4000], ['#posY', 'y', -4000, 4000]]) {
  $(id).addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) edit((l) => { l[key] = Math.max(min, Math.min(max, v)); }); });
  $(id).addEventListener('change', endEdit);
}
$$('[data-nudge]').forEach((b) => { b.onclick = () => { const [x, y] = b.dataset.nudge.split(',').map(Number); edit((l) => { l.x += x; l.y += y; }); endEdit(); }; });
// Renaming also renames the layer of the same name on the other frames, so one piece keeps one name.
$('#layerName').onchange = (e) => {
  const l = sel(), name = e.target.value.trim();
  if (!l || l.base || !name || name === l.name) return;
  const old = l.name;
  change(() => { for (const list of Object.values(doc().frames)) for (const x of list) if (!x.base && x.name === old) x.name = name; });
  toast(`Renamed to ${name} on every frame.`);
};
$('#flip').onclick = () => { const l = sel(); if (l) change(() => { l.flip = !l.flip; l.rot = -l.rot || 0; }); };   // the tilt mirrors too
$('#resetLayer').onclick = () => {
  const l = sel(); if (!l) return;
  change(() => {
    if (l.base) Object.assign(l, player(anim(), curStep().frame), { id: l.id });
    else Object.assign(l, { scale: 1, rot: 0, flip: false, opacity: 1 });
  });
};
// Give the same move / size / turn to the matching layer on every other frame (or a copy where there is none).
$('#toAll').onclick = () => {
  const l = sel(); if (!l) return;
  change(() => {
    for (const [key, list] of Object.entries(doc().frames)) {
      if (key === curStep().key) continue;
      const twin = list.find((x) => (l.base ? x.base : x.name === l.name));
      if (l.base) {
        const a = atlases[anim().atlas], at = (k) => a.frames[doc().steps.find((s) => s.key === k)?.frame];
        const mine = at(curStep().key), theirs = at(key);
        if (twin && mine && theirs) Object.assign(twin, { scale: l.scale, rot: l.rot, flip: l.flip, opacity: l.opacity, visible: l.visible,
          x: theirs.w / 2 - theirs.ax + (l.x - (mine.w / 2 - mine.ax)), y: theirs.h / 2 - theirs.ay + (l.y - (mine.h / 2 - mine.ay)) });
      } else if (twin) Object.assign(twin, { ...(l.paint && { src: l.src, w: l.w, h: l.h }), x: l.x, y: l.y, scale: l.scale, rot: l.rot, flip: l.flip, opacity: l.opacity, visible: l.visible });
      else list.push({ ...l, id: uid() });
    }
  });
  toast('Applied to all frames.');
};

// ---------- add sprites ----------
const LIBRARY = { hero_parts: 'Player body parts', hero: 'Player frames', hero_run: 'Run frames', armor_melee: 'Melee armour', armor_run: 'New armour, running', armor_styles: 'Ranger and mage armour', gloves: 'Gloves', weapons: 'Weapons, shields and orbs', capes: 'Capes', npcs: 'Townsfolk', summons: 'Summons', world: 'World art', fx: 'Effects', pix: 'Props and monsters', scenery: 'Scenery' };
function addSprite(name, src, w, h, scale) {
  const make = () => ({ id: uid(), name, base: false, src, ...((src.atlas === 'hero' || src.atlas === 'hero_run') && { part: `${src.atlas}/${src.frame}` }), w, h, x: 0, y: -h * scale / 2, scale, rot: 0, flip: false, visible: true, opacity: 1 });
  change(() => {
    let layer = make();
    const all = $('#allFrames').checked;
    for (const list of all ? Object.values(doc().frames) : [layers()]) {
      const l = make(); list.push(l);
      if (list === layers()) layer = l;
    }
    selected = layer.id;
  });
  setTool('move'); toast(`Added ${name}. Drag it into place.`);
}
// A running piece has its own drawing for each of the eight run frames: put them all on at once, where the game does.
const DEPTH = ['legs', 'boots', 'chest', 'gloves', 'helm'];   // back to front
const depth = (l) => (l.base ? -1 : DEPTH.findIndex((word) => l.name.includes(word)));
function addRun(piece) {
  if (animId !== 'run') selectAnim('run');
  const sheet = atlases.armor_run, scale = sheet.unit / atlases.hero_run.unit, slot = piece.split(' ')[1];
  change(() => {
    for (const s of doc().steps.filter((x, i, all) => all.findIndex((y) => y.key === x.key) === i)) {
      // one piece per slot: putting on another set swaps it
      const list = doc().frames[s.key].filter((l) => !(l.src.atlas === 'armor_run' && l.name.split(' ')[1] === slot));
      for (const part of sheet.pieces[piece][Number(s.frame.split('_')[1])]) {
        const { w, h } = sheet.frames[part.frame], above = list.findIndex((l) => depth(l) > DEPTH.indexOf(slot));
        const layer = { id: uid(), name: part.name, base: false, src: { atlas: 'armor_run', frame: part.frame }, w, h, x: part.x, y: part.y, scale, rot: part.rot, flip: false, visible: true, opacity: 1 };
        list.splice(above < 0 ? list.length : above, 0, layer);
        if (s.key === curStep().key) selected = layer.id;
      }
      doc().frames[s.key] = list;
    }
  });
  setTool('move'); toast(`Put ${piece} on all run frames. Press play to see it.`);
}
function showLibrary() {
  const key = $('#library').value, box = $('#sprites');
  const tile = (name, src, w, h, scale) => {
    const k = Math.min(112 / w, 112 / h, 2);
    const paint = (c) => blit(c, src, (112 - w * k) / 2, (112 - h * k) / 2, w * k, h * k);
    const cv = thumb(112, paint);
    loadImage(srcUrl(src)).then(() => { const c = cv.getContext('2d'); c.clearRect(0, 0, 112, 112); paint(c); });
    return el('button', { onclick: () => addSprite(name, src, w, h, scale) }, cv, name);
  };
  // tiles of one sheet's drawings, each added at the size it has in the game
  const from = (atlas, keep = () => true) => Object.entries(atlases[atlas].frames).filter(([n]) => keep(n))
    .map(([n, f]) => tile(n, { atlas, frame: n }, f.w, f.h, atlases[atlas].unit / atlases[anim().atlas].unit));
  // The redrawn melee sets (bronze2, iron2 ...) are stored with the ranged and magic art but listed with the melee armour.
  const redrawn = (n) => /^(brood|bronze|iron|steel|mire|warcamp)2_/.test(n);
  if (key === 'armor_run') {
    box.replaceChildren(...Object.entries(atlases.armor_run.pieces).map(([name, steps]) => {
      const { frame } = steps[0].at(-1), f = atlases.armor_run.frames[frame], b = tile(name, { atlas: key, frame }, f.w, f.h, 1);
      b.onclick = () => addRun(name);
      return b;
    }));
  } else if (key === 'armor_melee') box.replaceChildren(...from('armor_styles', redrawn), ...from(key));
  else if (atlases[key]) box.replaceChildren(...from(key, (n) => !redrawn(n)));
  else {
    const names = key === 'pix' ? PIX : SCENERY;
    box.replaceChildren();
    for (const n of names) {
      const url = `game/${key}/${key === 'scenery' ? 'isle_' : ''}${n}.png`;
      loadImage(url).then((img) => { if ($('#library').value === key) box.append(tile(n, { url }, img.naturalWidth, img.naturalHeight, 1)); });
    }
  }
}
$('#file').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
    const img = await loadImage(data), k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    addSprite(file.name.replace(/\.\w+$/, ''), { data }, w, h, Math.min(1, 170 / Math.max(w, h)));
  } catch { toast('That file could not be read as an image.'); }
};

// ---------- frames ----------
$('#ms').onchange = (e) => { const v = Math.round(Number(e.target.value)); if (v >= 10) change(() => { curStep().ms = v; }); };
$('#dupFrame').onclick = () => change(() => {
  const s = curStep(), key = `${s.frame}_${uid()}`;
  doc().frames[key] = doc().frames[s.key].map((l) => ({ ...l, id: uid() }));
  doc().steps.splice(step + 1, 0, { ...s, key }); step++;
});
$('#delFrame').onclick = () => { if (doc().steps.length > 1) change(() => {
  const [s] = doc().steps.splice(step, 1);
  if (!doc().steps.some((x) => x.key === s.key)) delete doc().frames[s.key];
  step = Math.max(0, step - 1);
}); };
const shift = (by) => { const j = step + by; if (j >= 0 && j < doc().steps.length) change(() => { const a = doc().steps; [a[step], a[j]] = [a[j], a[step]]; step = j; }); };
$('#moveLeft').onclick = () => shift(-1);
$('#moveRight').onclick = () => shift(1);
$('#resetFrame').onclick = () => change(() => {
  const s = curStep(), a = anim();
  doc().frames[s.key] = [player(a, s.frame)];
});
$('#resetAnim').onclick = () => change(() => { delete docs[animId]; doc(); step = 0; });
$('#onion').onchange = draw;

// ---------- export ----------
async function buildSheet() {
  const d = doc(), a = anim(), keys = [...new Set(d.steps.map((s) => s.key))];
  const lists = keys.map((k) => d.frames[k]);
  await Promise.all(lists.flat().map((l) => loadImage(srcUrl(l.src))));
  const layout = sheetLayout(lists);
  if (!layout) throw new Error('Every layer is hidden or deleted, so there is nothing to export.');
  if (layout.width > 4096 || layout.height > 4096) throw new Error('The sheet would be over 4096 pixels. Shrink or move the large layers.');
  const cv = el('canvas', { width: layout.width, height: layout.height }), c = cv.getContext('2d'), frames = [];
  c.imageSmoothingQuality = 'high';
  lists.forEach((list, i) => {
    const cell = el('canvas', { width: layout.w, height: layout.h }), f = cell.getContext('2d');
    f.imageSmoothingQuality = 'high'; f.translate(layout.ax, layout.ay);
    list.forEach((l) => drawLayer(f, l));
    frames.push(cell);
    c.drawImage(cell, layout.cells[i].x, layout.cells[i].y);
  });
  const name = safeName($('#name').value || `player_${animId}`);
  const sources = keys.map((k) => atlases[a.atlas].frames[d.steps.find((s) => s.key === k).frame]);
  const json = atlasJson(name, atlases[a.atlas].unit, a.id, d.steps, layout, lists, sources);
  return { name, cv, frames, keys, json, pieces: layerData(d.steps, lists, hidden) };
}
const b64 = (cv) => cv.toDataURL('image/png').split(',')[1];
const b64text = (s) => { let out = ''; for (const byte of new TextEncoder().encode(s)) out += String.fromCharCode(byte); return btoa(out); };
const status = (t) => { $('#status').textContent = t; };
$('#preview').onclick = async () => {
  try { const s = await buildSheet(); $('#sheet').replaceChildren(s.cv); status(`${s.keys.length} frames, ${s.cv.width}×${s.cv.height} px.`); }
  catch (e) { status(e.message); }
};
$('#send').onclick = async () => {
  const token = store.get('ghToken');
  if (!token) { $('[data-panel=export] details').open = true; return status('Save a GitHub access token below first.'); }
  $('#send').disabled = true;
  try {
    const s = await buildSheet(), dir = `exports/${s.name}`;
    $('#sheet').replaceChildren(s.cv); status('Uploading…');
    const files = [
      { path: `${dir}/${s.name}.png`, base64: b64(s.cv) },
      { path: `${dir}/${s.name}.json`, base64: b64text(JSON.stringify(s.json, null, 1)) },
      { path: `${dir}/layers.json`, base64: b64text(JSON.stringify(s.pieces.json, null, 1)) },
      ...s.pieces.images.map((p) => ({ path: `${dir}/${p.file}`, base64: p.data.split(',')[1] })),
      ...s.frames.map((cell, i) => ({ path: `${dir}/frames/${String(i).padStart(2, '0')}_${s.keys[i]}.png`, base64: b64(cell) })),
    ];
    await upload(token, files, `Export ${s.name} from the animation editor`);
    status(`Uploaded to ${dir}/. Tell Claude when you want it added to Aethergrind.`);
  } catch (e) { status(e.message === 'Failed to fetch' ? 'No connection to GitHub. Try again when online.' : e.message); }
  $('#send').disabled = false;
};
$('#saveToken').onclick = () => { const t = $('#token').value.trim(); if (!t) return; store.set('ghToken', t); $('#token').value = ''; status(store.get('ghToken') ? 'Token saved on this device.' : 'This device would not keep the token.'); };
$('#forgetToken').onclick = () => { store.set('ghToken', null); status('Token removed.'); };

// ---------- updates ----------
async function checkUpdate(asked) {
  if (!updater.isApp()) { if (asked) toast('Updates work in the installed Android app.'); return; }
  try {
    const rel = await updater.latestRelease();
    if (!updater.isNewer(rel)) { if (asked) toast('You have the newest build.'); return; }
    $('#update').hidden = false; $('#updateText').textContent = `Build ${rel.build} is ready.`;
    $('#updateGo').onclick = async () => {
      try {
        if (!(await updater.canInstall())) { toast('Allow installs for this app, then tap Update again.'); return updater.openInstallSettings(); }
        $('#updateGo').disabled = true;
        await writeSave();
        await updater.downloadAndInstall(rel.url, (got, total) => { $('#updateText').textContent = `Downloading ${total > 0 ? Math.round(got / total * 100) + '%' : ''}`; });
        $('#updateText').textContent = `Build ${rel.build} is ready.`;
      } catch (e) { toast(e.message || 'Update failed.'); }
      $('#updateGo').disabled = false;
    };
  } catch { if (asked) toast('Could not check for updates. Try again later.'); }
}

// ---------- wiring ----------
let toastTimer = 0;
function toast(text) { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600); }
function setTool(name) {
  tool = name; lasso = null;
  $$('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === name));
  $('#brushBox').hidden = name !== 'erase' && name !== 'draw';
  draw();
}
$$('#tools button').forEach((b) => { b.onclick = () => {
  setTool(b.dataset.tool);
  if (tool === 'cut') toast(`Draw around the part of "${sel()?.name ?? 'a layer'}" to split off.`);
  if (tool === 'draw') { showTab('draw'); toast('Paint on the canvas. Two fingers still zoom.'); }
  if (tool === 'erase') toast(`Rub out parts of "${sel()?.name ?? 'a layer'}".`);
}; });
function showTab(name) {
  $$('#tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === name));
  $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  if (name === 'add') showLibrary();
}
$$('#tabs button').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });

$('#swatches').replaceChildren(...SWATCHES.map((hex) => { const b = el('button', { title: hex, onclick: () => { setColour(hex); save(); } }); b.style.background = hex; return b; }));
['#hue', '#sat', '#val'].forEach((id, i) => { $(id).oninput = (e) => { hsv[i] = Number(e.target.value); setColour(hsvHex(...hsv), true); save(); }; });
$('#hex').oninput = (e) => { const v = e.target.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{6}$/i.test(v)) { setColour(v.toLowerCase()); save(); } };
$('#hex').onchange = () => { $('#hex').value = colour; };
$('#pickColour').onclick = () => { setTool('pick'); toast('Tap a colour in the picture.'); };
$('#newDrawing').onclick = () => { change(() => { const l = newDrawing([0, -80]); layers().push(l); selected = l.id; }); setTool('draw'); toast('New drawing layer ready.'); };

// ---------- typing with the on-screen keyboard ----------
const TYPED = 'input[type=text], input[type=password], input[type=number]';
let lifted = null, gap = null;   // gap holds the box's old place so nothing below it moves
const drop = () => { lifted?.classList.remove('lift'); gap?.remove(); lifted = gap = null; };
document.addEventListener('focusin', (e) => {
  if (!e.target.matches?.(TYPED)) return;
  drop();
  lifted = e.target.closest('label') || e.target;
  const r = lifted.getBoundingClientRect(), css = getComputedStyle(lifted);
  gap = el('span'); Object.assign(gap.style, { display: 'block', flex: 'none', width: `${r.width}px`, height: `${r.height}px`, margin: css.margin });
  lifted.before(gap); lifted.classList.add('lift');
});
document.addEventListener('focusout', drop);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.(TYPED)) e.target.blur(); });
// Closing the keyboard with the back button leaves the box focused, so watch for the screen growing again.
let lowest = Infinity;
window.visualViewport?.addEventListener('resize', () => {
  const h = window.visualViewport.height;
  if (!lifted) { lowest = Infinity; return; }
  if (h > lowest + 120) { document.activeElement.blur(); lowest = Infinity; } else lowest = Math.min(lowest, h);
});
$('#prev').onclick = () => go(step - 1);
$('#next').onclick = () => go(step + 1);
$('#play').onclick = () => (playing ? pause() : play());
$('#speed').oninput = (e) => { speed = Number(e.target.value); $('#speedOut').textContent = `${speed.toFixed(2)}×`; };
$('#loop').onclick = () => { loop = !loop; $('#loop').classList.toggle('on', loop); };
$('#undo').onclick = () => { pause(); travel(undoStack, redoStack); };
$('#redo').onclick = () => { pause(); travel(redoStack, undoStack); };
$('#zoomIn').onclick = () => { const r = stage.getBoundingClientRect(); zoomAt(1.3, r.width / 2, r.height / 2); };
$('#zoomOut').onclick = () => { const r = stage.getBoundingClientRect(); zoomAt(1 / 1.3, r.width / 2, r.height / 2); };
$('#zoomFit').onclick = fit;
$('#checkUpdate').onclick = () => checkUpdate(true);
new ResizeObserver(() => draw()).observe(stage);
document.addEventListener('visibilitychange', () => { if (document.hidden) writeSave(); });

async function start() {
  for (const name of ATLASES) {
    const d = await (await fetch(`game/sprites/${name}.json`)).json();
    atlases[name] = d;
    await loadImage(`game/sprites/${d.image}`);
  }
  for (const name of ['hero', 'hero_run']) masks[name] = await loadImage(`game/sprites/${name}_parts_mask.png`);
  const saved = await readSave();
  ready = true;
  if (saved?.docs) docs = saved.docs;
  hidden = saved?.hidden || [];
  if (saved?.runArt !== RUN_ART) delete docs.run;
  setColour(saved?.colour || colour);
  for (const [id, d] of Object.entries(docs)) {   // saves from before body parts existed
    const a = ANIMATIONS.find((x) => x.id === id);
    for (const s of d.steps) for (const l of d.frames[s.key]) if (l.base && !l.part) l.part = `${a.atlas}/${s.frame}`;
  }
  $('#group').replaceChildren(...Object.entries(GROUPS).map(([value, textContent]) => el('option', { value, textContent })));
  $('#group').onchange = (e) => { selectAnim(ANIMATIONS.find((a) => a.group === e.target.value).id); fit(); };
  $('#library').replaceChildren(...Object.entries(LIBRARY).map(([value, textContent]) => el('option', { value, textContent })));
  $('#library').onchange = showLibrary;
  $('#build').textContent = updater.BUILD ? `build ${updater.BUILD}` : 'dev';
  selectAnim(ANIMATIONS.some((a) => a.id === saved?.animId) ? saved.animId : 'idle');
  fit();
  checkUpdate(false);
}
start().catch((e) => toast(`Could not start: ${e.message}`));
