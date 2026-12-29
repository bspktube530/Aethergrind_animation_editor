import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANIMATIONS, baseLayer, toWorld, toLocal, sheetLayout, atlasJson, exportName, layerData } from '../www/js/core.js';
import { parseRelease, isNewer } from '../www/js/updater.js';
import { upload } from '../www/js/github.js';

const atlas = (n) => JSON.parse(readFileSync(new URL(`../www/game/sprites/${n}.json`, import.meta.url)));

test('every animation frame exists in the game sprites', () => {
  for (const a of ANIMATIONS) for (const s of a.steps) assert.ok(atlas(a.atlas).frames[s.frame], `${a.id}/${s.frame}`);
});
test('layer transforms round trip', () => {
  const l = { x: 5, y: -20, scale: 1.7, rot: 33, flip: true };
  const [x, y] = toLocal(l, ...toWorld(l, 9, -4));
  assert.ok(Math.abs(x - 9) < 1e-9 && Math.abs(y + 4) < 1e-9);
});
test('an untouched export keeps each frame hand point and feet', () => {
  const a = ANIMATIONS[0], d = atlas(a.atlas), keys = [...new Set(a.steps.map((s) => s.key))];
  const lists = keys.map((k) => [baseLayer(a.atlas, k, d.frames[k])]);
  const layout = sheetLayout(lists);
  const json = atlasJson('t', d.unit, a.id, a.steps, layout, lists, keys.map((k) => d.frames[k]));
  for (const k of keys) {
    assert.ok(Math.abs(json.frames[k].hand[0] - d.frames[k].hand[0]) < 0.02);
    assert.ok(Math.abs(json.frames[k].hand[1] - d.frames[k].hand[1]) < 0.02);
  }
  assert.equal(json.anims.idle.frames.length, 4);
});
test('updater only accepts this app releases', () => {
  const r = parseRelease({ tag_name: 'build-7', assets: [{ name: 'aethergrind-animation-editor.apk', browser_download_url: 'https://x/a.apk' }] });
  assert.equal(r.build, 7);
  assert.ok(isNewer(r, 6) && !isNewer(r, 7));
  assert.equal(parseRelease({ tag_name: 'build-7', assets: [{ name: 'aethergrind.apk', browser_download_url: 'https://x' }] }), null);
});
test('upload makes one commit and retries if main moved', async () => {
  const calls = []; let patches = 0;
  const fake = async (url, o) => {
    const path = url.split('Aethergrind_animation_editor/')[1]; calls.push(`${o.method} ${path}`);
    if (o.method === 'PATCH' && !patches++) return { ok: false, status: 422 };
    return { ok: true, status: 200, json: async () => ({ sha: 's', object: { sha: 'h' }, tree: { sha: 't' } }) };
  };
  await upload('tok', [{ path: 'exports/a/a.png', base64: 'AA==' }], 'm', fake);
  assert.equal(patches, 2);
  assert.equal(calls.filter((c) => c === 'POST git/blobs').length, 1);
});
test('gear-only exports keep the hand points, and export names say what is hidden', () => {
  const d = atlas('hero'), f = d.frames.idle_0, gear = [{ ...baseLayer('hero', 'idle_0', f), base: false }];
  const json = atlasJson('t', d.unit, 'idle', [{ key: 'idle_0', ms: 300 }], sheetLayout([gear]), [gear], [f]);
  assert.deepEqual(json.frames.idle_0.hand, f.hand);
  assert.equal(exportName('idle', [5, 1]), 'player_idle_no_head_hands');
  assert.equal(exportName('broodmother_walk', [1]), 'broodmother_walk');
});
test('layer data keeps each visible piece and saves a shared picture once', () => {
  const piece = { name: 'Head', src: { data: 'data:image/png;base64,AA==' }, x: 1, y: -90, w: 4, h: 4, scale: 2, rot: 15, flip: false, visible: true, opacity: 1 };
  const out = layerData([{ key: 'a', frame: 'idle_0' }, { key: 'b', frame: 'idle_1' }], [[piece], [{ ...piece, rot: -5 }, { ...piece, visible: false }]], [1]);
  assert.equal(out.images.length, 1);
  assert.equal(out.json.frames.b.layers.length, 1);
  assert.equal(out.json.frames.b.layers[0].rot, -5);
  assert.equal(out.json.frames.a.layers[0].file, out.images[0].file);
});
