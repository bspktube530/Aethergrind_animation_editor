import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANIMATIONS, baseLayer, toWorld, toLocal, sheetLayout, atlasJson } from '../www/js/core.js';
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
