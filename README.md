# Aethergrind Animation Editor

Edit the player animations from Aethergrind on an Android phone, then upload sprite sheets back to GitHub.

## Install
Open **Releases** on this repository, download `aethergrind-animation-editor.apk` and open it.
Every push to `main` builds a new APK. The app offers the update when it starts.
The first update asks you to allow this app to install apps.

## Use
- **Top row:** pick an animation. **Transport:** previous, play/pause, next, speed, loop.
- **Canvas:** *Move* drags a layer (the yellow dot resizes and rotates). Two fingers zoom and pan.
- **Cut out:** draw around part of the selected layer to make it its own layer. **Erase:** rub pixels out.
- **Draw:** paint with any colour (Colour tab: swatches, sliders, colour code, or pick one from the canvas). Strokes go on a drawing layer.
- **Name:** rename a layer in the Adjust tab. Each upload also saves every layer's picture and placement (`layers.json`).
- **Body:** hide the head, chest, legs, boots or hands on every animation at once (32 combinations). Hidden parts are left out of exports.
- **Gloves:** Add sprite → Gloves has 6 sets × 15 poses (`www/game/sprites/gloves.png`). The same number is the same pose in every set.
- **Layers:** show, hide, reorder, duplicate, delete. **Adjust:** exact size, angle, position. **Frame:** timing and order.
- **Add sprite:** art from the game, or an image from your phone.
- **Export:** builds `exports/<name>/` (sheet PNG, atlas JSON, one PNG per frame) and commits it here.

Uploading needs a fine-grained GitHub token limited to this repository with **Contents: Read and write**.
Exports do not start an APK build and do not change the game.

## Art
`www/game/` is a copy of Aethergrind's `www/img/`. Weapons are drawn by the game's code, so there are no weapon sprite files.

## Develop
`npm start` serves the app in a browser. `npm test` runs the checks.
