# Template: a complete game page

A whole game in one file that follows every rule: starts at once, one thumb, pause and resume, saved best score,
sound made in code after the first touch, time-based loop, safe area, no outside files except the SDK.
Copy the frame (page, sizing, input, loop, SDK calls) and replace the game inside it.

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<title>Orb Catch</title>
<script src="https://developer.goof.gg/sdk/v1/goof.js"></script>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #12122a; }
  body { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
  canvas { display: block; width: 100vw; height: 100dvh; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
(() => {
  const G = (window.GOOF && window.GOOF.game) || null;       // the game must run without the SDK too
  const sdk = (fn) => { try { return G ? fn(G) : undefined; } catch (e) { return undefined; } };

  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, unit = 1;                        // unit: one design point, from a 390 wide design
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight; unit = Math.min(W / 390, H / 694);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize); resize();

  // ---- sound, made in code, started by the first touch ----
  let ac = null;
  function beep(freq, dur, type) {
    if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
  }

  // ---- game state ----
  let state = 'hint';            // hint (playing, hint shown) | play | over
  let score = 0, best = 0, lives = 3, time = 0, spawnIn = 0, shake = 0;
  const paddle = { x: 0.5, w: 84 };                           // x as a share of the width
  let orbs = [], sparks = [], pops = [];

  function reset() {
    score = 0; lives = 3; time = 0; spawnIn = 0.4; orbs = []; sparks = []; pops = []; state = 'hint';
  }
  reset();
  Promise.resolve(sdk((g) => g.getStorage('best'))).then((v) => { best = Number(v) || 0; }).catch(() => {});

  // ---- input: drag anywhere to move the paddle ----
  function move(e) { paddle.x = Math.max(0.08, Math.min(0.92, e.clientX / W)); }
  addEventListener('pointerdown', (e) => {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (err) {} }
    if (state === 'over') { if (time > 0.5) reset(); return; }  // one tap restarts
    if (state === 'hint') state = 'play';
    move(e);
  });
  addEventListener('pointermove', (e) => { if (state !== 'over' && (e.buttons || e.pointerType === 'touch')) move(e); });

  // ---- update ----
  function update(dt) {
    time += dt; shake = Math.max(0, shake - dt * 4);
    if (state === 'over') return;
    const level = Math.min(1, time / 60);                       // difficulty rises over one minute
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnIn = 0.9 - 0.55 * level;
      const bad = time > 8 && Math.random() < 0.18 + 0.12 * level; // red orbs only after the safe start
      orbs.push({ x: 0.1 + Math.random() * 0.8, y: -20, v: 190 + 230 * level, bad });
    }
    const py = H - 110 * unit, pw = paddle.w * unit;
    for (const o of orbs) {
      o.y += o.v * unit * dt;
      const hit = !o.dead && o.y > py - 14 * unit && o.y < py + 16 * unit && Math.abs(o.x * W - paddle.x * W) < pw / 2 + 12 * unit;
      if (hit) {
        o.dead = true;
        if (o.bad) { lives--; shake = 1; beep(120, 0.25, 'sawtooth'); sdk((g) => g.vibrateShort()); }
        else { score++; beep(520 + (score % 8) * 40, 0.08); pops.push({ x: o.x * W, y: py - 20 * unit, t: 0 }); }
        for (let i = 0; i < 8; i++) sparks.push({ x: o.x * W, y: py, vx: (Math.random() - 0.5) * 260, vy: -Math.random() * 260, t: 0, bad: o.bad });
      } else if (!o.dead && o.y > H + 20) {
        o.dead = true;
        if (!o.bad) { lives--; shake = 0.6; beep(160, 0.2, 'triangle'); }
      }
    }
    orbs = orbs.filter((o) => !o.dead);
    for (const s of sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 700 * dt; }
    sparks = sparks.filter((s) => s.t < 0.5);
    for (const p of pops) p.t += dt;
    pops = pops.filter((p) => p.t < 0.6);
    if (lives <= 0) {
      state = 'over'; time = 0;
      if (score > best) { best = score; sdk((g) => g.setStorage('best', best)); }
      sdk((g) => g.reportScore(score));
    }
  }

  // ---- draw ----
  function draw() {
    const sx = (Math.random() - 0.5) * 10 * shake, sy = (Math.random() - 0.5) * 10 * shake;
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = '#12122a'; ctx.fillRect(-20, -20, W + 40, H + 40);
    const py = H - 110 * unit, pw = paddle.w * unit;
    for (const o of orbs) {
      ctx.fillStyle = o.bad ? '#ff4d6d' : '#ffd166';
      ctx.beginPath(); ctx.arc(o.x * W, o.y, 12 * unit, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#4cc9f0';
    ctx.beginPath(); ctx.roundRect(paddle.x * W - pw / 2, py, pw, 16 * unit, 8 * unit); ctx.fill();
    for (const s of sparks) { ctx.globalAlpha = 1 - s.t * 2; ctx.fillStyle = s.bad ? '#ff4d6d' : '#ffd166'; ctx.fillRect(s.x, s.y, 4 * unit, 4 * unit); }
    ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    for (const p of pops) { ctx.globalAlpha = 1 - p.t / 0.6; ctx.font = `bold ${18 * unit}px system-ui`; ctx.fillText('+1', p.x, p.y - p.t * 60 * unit); }
    ctx.globalAlpha = 1;
    // score at the top left: the top right corner stays free for the app's button
    ctx.textAlign = 'left'; ctx.font = `bold ${30 * unit}px system-ui`;
    ctx.fillText(String(score), 20 * unit, 64 * unit);
    ctx.font = `${16 * unit}px system-ui`; ctx.fillStyle = '#ff4d6d';
    ctx.fillText('♥'.repeat(Math.max(0, lives)), 20 * unit, 90 * unit);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    if (state === 'hint') {                                    // teach by showing: a hand that slides
      const hx = W / 2 + Math.sin(performance.now() / 400) * 70 * unit;
      ctx.globalAlpha = 0.85; ctx.font = `${34 * unit}px system-ui`; ctx.fillText('☝', hx, py + 70 * unit);
      ctx.font = `${16 * unit}px system-ui`; ctx.fillText('Drag to catch the gold', W / 2, py - 60 * unit); ctx.globalAlpha = 1;
    }
    if (state === 'over') {
      ctx.fillStyle = 'rgba(10,10,30,.72)'; ctx.fillRect(-20, -20, W + 40, H + 40);
      ctx.fillStyle = '#fff'; ctx.font = `bold ${56 * unit}px system-ui`; ctx.fillText(String(score), W / 2, H * 0.4);
      ctx.font = `${18 * unit}px system-ui`;
      ctx.fillText(score >= best && score > 0 ? 'New best!' : `Best ${best} · ${best - score + 1} more to beat it`, W / 2, H * 0.4 + 40 * unit);
      ctx.font = `bold ${22 * unit}px system-ui`; ctx.fillStyle = '#ffd166'; ctx.fillText('Tap to play again', W / 2, H * 0.62);
    }
    ctx.restore();
  }

  // ---- loop: time-based, paused by the app ----
  let running = true, last = performance.now();
  function frame(now) {
    if (running) { const dt = Math.min((now - last) / 1000, 1 / 30); last = now; update(dt); draw(); }
    requestAnimationFrame(frame);
  }
  sdk((g) => g.onHide(() => { running = false; if (ac) ac.suspend(); }));
  sdk((g) => g.onShow(() => { running = true; last = performance.now(); if (ac) ac.resume(); }));
  requestAnimationFrame(frame);
  sdk((g) => g.gameReady());
})();
</script>
</body>
</html>
```

What to keep when you replace the game: the viewport tag and the style block, `resize()` with the capped pixel
ratio, the `sdk()` guard, audio created on the first touch, `pointerdown` restarting in one tap, the clamped time
step, `onHide` / `onShow`, `gameReady()`, saving and reporting the score.
