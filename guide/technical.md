# Technical rules

## What you upload

Either:

- **One HTML file**, up to 5 MB, everything inlined (script, style, images as data URLs). Best for small games.
- **A set of files** (sent as a zip): up to 30 MB packed, 80 MB unpacked, 400 files. `index.html` at the top.
  Use relative paths (`./assets/hero.png`), never paths from the domain root (`/assets/hero.png`).

Smaller is better: the game is downloaded on mobile data while the player waits. Aim for under 1 MB for a simple
game and under 5 MB for a rich one.

## Everything ships inside the game

The GOOF apps only let a game load files from its own folder and from GOOF. A request to any other site is refused
without an error message: the script or picture is just missing, and it still works in your desktop browser, so you
will not notice.

- No CDN links: put the library file (Phaser, three.js, PixiJS, a font...) in the game's folder, or inline it.
- No web fonts from other sites, no remote images or sounds, no analytics scripts, no calls to your own server
  unless GOOF agreed to it.
- The one outside script is the SDK: `<script src="https://developer.goof.gg/sdk/v1/goof.js"></script>`.

`goof_check_game` reports every outside address it finds.

## The page

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<title>My game</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #101018; }
  body { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
  canvas { display: block; width: 100vw; height: 100dvh; }
</style>
```

- The viewport tag is required. Without it the phone draws the page at desktop width.
- `touch-action: none` stops the page from scrolling or zooming under the player's finger.
- Fill the whole screen. Read the size from `innerWidth` / `innerHeight`, and handle `resize` (rotation, split
  screen, tablets). Do not hard-code 390 x 694: scale your world to the real screen and keep the play area centred.
- Respect the safe area: `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` in CSS, or
  `GOOF.game.getSystemInfoSync().safeArea`.
- Keep the top right 64 x 64 points free.

## Input

- Use pointer events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`). They cover touch and mouse.
- Always handle `pointercancel` like `pointerup`.
- Do not depend on hover, right click, the mouse wheel or the keyboard.
- No `alert`, `confirm` or `prompt`: draw your own dialogs in the game.

## The loop

- Drive the game with `requestAnimationFrame`, and move things by elapsed time, not by frame count: phones run at
  60, 90 or 120 frames per second. Clamp the time step (for example to 1/30 s) so a hitch does not teleport things.
- Stop the loop and the sound in `GOOF.game.onHide` and restart them in `GOOF.game.onShow` (see `sdk`). The app
  hides a game when the player swipes away; a hidden game that keeps running drains the battery and gets removed.

## Sound

- Browsers start audio only after a touch. Create or resume the `AudioContext` inside the first `pointerdown`.
- Keep files short and small (mono, 96 kbps is enough for effects). Short effects can be made in code with the
  Web Audio API and need no file at all.
- Mute everything in `onHide`.

## Performance

- Target 60 frames per second on a three year old mid-range phone.
- Cap the canvas resolution: `const dpr = Math.min(devicePixelRatio, 2)`.
- Reuse objects in the loop; do not create arrays, closures or canvases every frame.
- Draw calls matter more than triangles. Batch sprites; keep full-screen transparent layers to a minimum.
- 3D: under about 100k triangles on screen, one shadow-casting light at most, textures at 1024 or less, compressed
  models. Compile shaders during loading, not at the first explosion.
- Show the first playable frame within 2 seconds. Load large assets after the first screen if you can.

## Saving

Use the SDK storage calls (`GOOF.game.setStorage` / `getStorage`). The app keeps them with the player's account
of your game. Plain `localStorage` may be empty the next time the game opens.

## Errors

A game that throws on load shows a blank screen and is rejected. Wrap optional features (sound, vibration, ads)
so that their failure never stops the game. Test with the SDK script blocked: the game must still run.
