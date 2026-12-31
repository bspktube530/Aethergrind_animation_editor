// Pure logic (no DOM): the player's animations, layer maths and sprite sheet layout. Tested by tests/editor.test.js.

// Frame order and timing match aethergrind's render/herosprite.js (pickFrame) and the atlas "anims" tables.
const A = (id, name, atlas, steps, group = 'player') => ({ id, name, atlas, group, steps: steps.map(([frame, ms]) => ({ key: frame, frame, ms })) });
export const ANIMATIONS = [
  A('idle', 'Idle', 'hero', [['idle_0', 300], ['idle_1', 300], ['idle_2', 300], ['idle_1', 300]]),
  A('run', 'Run', 'hero_run', Array.from({ length: 8 }, (_, i) => [`sprint_${i}`, 70])),
  A('walk', 'Walk', 'hero', [['walk_0', 200], ['walk_1', 200]]),
  A('melee', 'Melee', 'hero', [['melee_ready', 162], ['melee_slash', 198]]),
  A('ranged', 'Ranged', 'hero', [['bow_draw', 54], ['bow_aim', 144], ['bow_draw', 162]]),
  A('staff', 'Staff', 'hero', [['staff_raise', 360]]),
  A('cast', 'Cast', 'hero', [['cast_palm', 360]]),
  A('chop', 'Chop', 'hero', [['chop_2', 101], ['chop_0', 259], ['chop_1', 274], ['chop_2', 86]]),
  A('mine', 'Mine', 'hero', [['mine_1', 126], ['mine_0', 234], ['mine_2', 405], ['mine_0', 90], ['mine_1', 45]]),
  A('fish', 'Fish', 'hero', [['fish_0', 2132], ['fish_1', 468]]),
  A('forage', 'Forage', 'hero', [['forage_0', 550], ['forage_1', 550]]),
  A('cook', 'Cook', 'hero', [['cook_0', 600]]),
  A('morph', 'Lich morph', 'hero', [['morph_0', 260], ['morph_1', 260]]),
  A('lich', 'Lich idle', 'hero', [['lich_0', 220], ['lich_1', 220], ['lich_2', 220], ['lich_3', 220]]),
  A('lichRun', 'Lich run', 'hero', [['lich_0', 120], ['lich_1', 120], ['lich_2', 120], ['lich_3', 120]]),
  A('runOld', 'Run (old)', 'hero', [['run_0', 75], ['run_1', 75], ['run_2', 75], ['run_3', 75], ['run_4', 75]]),
];

// Monsters, townsfolk and summons: four drawings each (aethergrind render/painted.js).
const four = (prefix, ms, n = 4) => Array.from({ length: n }, (_, i) => [`${prefix}_${i}`, ms]);
export const GROUPS = { player: 'Player' };
const creature = (group, label, moves) => { GROUPS[group] = label; for (const [id, name, atlas, prefix, ms] of moves) ANIMATIONS.push(A(id, name, atlas, four(prefix, ms), group)); };
const MOVES = [['idle', 'Idle', 260], ['walk', 'Walk', 140], ['attack', 'Attack', 105], ['death', 'Death', 170]];
for (const [id, label, sp1, sp2] of [
  ['forest_spider', 'Forest spider'], ['webland_spider', 'Webland spider'], ['broodkeeper', 'Broodkeeper'], ['broodmother', 'Broodmother', 'Web spit', 'Slam'],
  ['arena_champion', 'Arena champion', 'Web spit', 'Slam'], ['goblin', 'Goblin'], ['goblin_elite', 'Elite goblin'], ['hobgoblin', 'Hobgoblin'],
  ['goblin_king', 'Goblin king', 'Shield bash', 'Slam'], ['arena_warchief', 'Warchief', 'Shield bash', 'Slam']]) {
  const moves = sp1 ? [...MOVES, ['sp1', sp1, 140], ['sp2', sp2, 140]] : MOVES;
  creature(id, label, moves.map(([m, name, ms]) => [`${id}_${m}`, name, `mon_${id}`, m, ms]));
}
GROUPS.capes = 'Capes';
for (const [id, name] of [['brood_cape', 'Brood'], ['goblin_king_cape', 'King']]) {
  ANIMATIONS.push(A(`${id}_idle`, `${name} idle`, 'capes', four(`${id}_idle`, 450, 2), 'capes'), A(`${id}_run`, `${name} run`, 'capes', four(id, 90), 'capes'));
}
creature('townsfolk', 'Townsfolk', [['guide', 'Maren'], ['merchant', 'Tobbin'], ['crafter', 'Brannoc'], ['guide2', 'Veyra'], ['merchant2', 'Odo'], ['crafter2', 'Hildra']]
  .map(([id, name]) => [`npc_${id}`, name, 'npcs', id, 320]));
creature('summons', 'Summons', [['wolf', 'Wolf'], ['skeleton', 'Skeleton']].flatMap(([id, name]) => [['walk', 'walk', 120], ['attack', 'attack', 75]]
  .map(([m, label, ms]) => [`summon_${id}_${m}`, `${name} ${label}`, 'summons', `${id}_${m}`, ms])));

const EFFECTS = [['arcane', 'Arcane'], ['fire', 'Fire'], ['ice', 'Ice'], ['lightning', 'Lightning'], ['venom', 'Venom'], ['shadow', 'Shadow'], ['holy', 'Holy'], ['arrow', 'Arrow'], ['slash', 'Slash'], ['spin', 'Spin'], ['crack', 'Ground crack'], ['aura', 'Aura'], ['pillar', 'Light pillar'],
  ['burst', 'Impact burst'], ['wave', 'Flame wave'], ['meteor', 'Meteor'], ['blizzard', 'Blizzard'], ['circle', 'Summon circle'], ['blood', 'Blood orbs', 6], ['spark', 'Hit spark', 4], ['dust', 'Dust puff', 4],
  ['chips', 'Wood chips', 2], ['sparks', 'Rock sparks', 2], ['splash', 'Water splash', 2], ['leaves', 'Leaves', 2], ['levelup', 'Level up', 4], ['beam', 'Loot beam', 4], ['web', 'Web ball, net, cocoon', 3]];
creature('effects', 'Effects', EFFECTS.map(([id, name]) => [`fx_${id}`, name, 'fx', id, 90]));
for (const a of ANIMATIONS) if (a.group === 'effects') {
  const id = a.id.slice(3), frames = EFFECTS.find((e) => e[0] === id)[2] || 8;
  a.steps = Array.from({ length: frames }, (_, i) => ({ key: `${id}_${i}`, frame: `${id}_${i}`, ms: 90 }));
}

creature('world', 'World', [['fishing', 'Fishing spot', 240], ['cookfire', 'Cookfire', 140]].map(([id, name, ms]) => [`world_${id}`, name, 'world', id, ms]));

let n = 0;
export const uid = () => `l${Date.now().toString(36)}${(n++).toString(36)}`;

// Body parts that can be hidden. The numbers match the parts masks (aethergrind tools/cut_parts.py).
export const PARTS = { Head: 1, Chest: 2, Legs: 3, Boots: 4, Hands: 5 };
export const exportName = (animId, hidden) => {
  const a = ANIMATIONS.find((x) => x.id === animId);
  if (a && a.group !== 'player') return safeName(animId);
  const out = Object.entries(PARTS).filter(([, v]) => hidden.includes(v)).map(([n]) => n);
  return safeName(`player_${animId}${out.length ? `_no_${out.join('_')}` : ''}`);
};

// A layer is a bitmap placed by its centre. Coordinates are sheet pixels with (0,0) at the character's feet.
export function baseLayer(atlasName, frameName, f) {
  return { id: uid(), name: 'Player', base: true, src: { atlas: atlasName, frame: frameName }, part: `${atlasName}/${frameName}`, w: f.w, h: f.h,
           x: f.w / 2 - f.ax, y: f.h / 2 - f.ay, scale: 1, rot: 0, flip: false, visible: true, opacity: 1 };
}

const rad = (d) => (d * Math.PI) / 180;
// A point in a layer's own pixels (measured from its centre) -> frame coordinates.
export function toWorld(l, px, py) {
  const x = px * l.scale * (l.flip ? -1 : 1), y = py * l.scale, c = Math.cos(rad(l.rot)), s = Math.sin(rad(l.rot));
  return [l.x + x * c - y * s, l.y + x * s + y * c];
}
export function toLocal(l, wx, wy) {
  const dx = wx - l.x, dy = wy - l.y, c = Math.cos(rad(l.rot)), s = Math.sin(rad(l.rot));
  return [(dx * c + dy * s) / l.scale * (l.flip ? -1 : 1), (-dx * s + dy * c) / l.scale];
}
export const corners = (l) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => toWorld(l, (a * l.w) / 2, (b * l.h) / 2));

export function bounds(layers) {
  const pts = layers.filter((l) => l.visible).flatMap(corners);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// One cell size for every frame, so the feet sit at the same spot in each cell.
export function sheetLayout(framesLayers, pad = 2, maxWidth = 2048) {
  const all = framesLayers.map(bounds).filter(Boolean);
  if (!all.length) return null;
  const x0 = Math.floor(Math.min(...all.map((b) => b.x0))) - pad, y0 = Math.floor(Math.min(...all.map((b) => b.y0))) - pad;
  const w = Math.ceil(Math.max(...all.map((b) => b.x1))) + pad - x0, h = Math.ceil(Math.max(...all.map((b) => b.y1))) + pad - y0;
  const cols = Math.max(1, Math.min(framesLayers.length, Math.floor(maxWidth / w)));
  const rows = Math.ceil(framesLayers.length / cols);
  return { w, h, ax: -x0, ay: -y0, cols, rows, width: cols * w, height: rows * h,
           cells: framesLayers.map((_, i) => ({ x: (i % cols) * w, y: Math.floor(i / cols) * h })) };
}

// Carry a source frame's attach points (hand, head ...) along with however its Player layer was moved.
export function movePoint(layer, f, point) {
  return toWorld(layer, point[0] + f.ax - f.w / 2, point[1] + f.ay - f.h / 2).map((v) => Math.round(v * 100) / 100);
}

// Atlas JSON in the same shape tools/slice_sheet.py writes, so aethergrind's loadAtlas can read it.
export function atlasJson(name, unit, animId, steps, layout, framesLayers, sources) {
  const frames = {}, order = [];
  const keys = [...new Set(steps.map((s) => s.key))];
  keys.forEach((key, i) => {
    const f = sources[i], m = { ...layout.cells[i], w: layout.w, h: layout.h, ax: layout.ax, ay: layout.ay };
    // Without a Player layer (a gear-only export) the attach points stay where the game has them.
    const base = framesLayers[i].find((l) => l.base) || (f && { x: f.w / 2 - f.ax, y: f.h / 2 - f.ay, scale: 1, rot: 0, flip: false });
    if (f) {
      for (const p of ['hand', 'hand2', 'tip']) if (f[p]) m[p] = movePoint(base, f, f[p]);
      if (f.head) m.head = [...movePoint(base, f, f.head), f.head[2] * base.scale, f.head[3] * base.scale];
    }
    frames[key] = m;
  });
  for (const s of steps) order.push(s.key);
  const ms = Math.round(steps.reduce((t, s) => t + s.ms, 0) / steps.length);
  return { image: `${name}.png`, unit, frames, anims: { [animId]: { frames: order, ms, durations: steps.map((s) => s.ms) } } };
}

// Where every visible piece sat on every frame, so the same placement can be given to other gear.
// x and y are the piece's centre, in sheet pixels from the feet. Layers are listed back to front.
export function layerData(steps, framesLayers, hidden) {
  const frames = {}, images = new Map();
  [...new Set(steps.map((s) => s.key))].forEach((key, i) => {
    frames[key] = { source: steps.find((s) => s.key === key).frame, layers: framesLayers[i].filter((l) => l.visible).map((l) => {
      let art = l.src;
      if (l.src.data) {   // drawn, cut, erased or imported pixels: saved once as their own picture
        if (!images.has(l.src.data)) images.set(l.src.data, `layers/${String(images.size).padStart(2, '0')}_${safeName(l.name)}.png`);
        art = { file: images.get(l.src.data) };
      }
      const { name, x, y, w, h, scale, rot, flip, opacity } = l;
      return { name, player: !!l.base, ...art, x, y, w, h, scale, rot, flip, opacity };
    }) };
  });
  return { json: { hiddenParts: hidden, frames }, images: [...images].map(([data, file]) => ({ file, data })) };
}

export const safeName = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'animation';
