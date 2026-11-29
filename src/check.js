// Static checks of a game before upload. Pure: no network, no browser.
//   checkGame(files) -> { ok, errors: [{code, file?, message}], warnings: [...], stats: {files, bytes, entry} }
//   files: Map<string path, Uint8Array>, paths relative to the game folder ("index.html", "assets/a.png").
// An error would make the upload fail or the game break in the GOOF apps; a warning is a likely review problem.

export const LIMITS = {
  html: 5 * 1024 * 1024, // one HTML file
  zip: 30 * 1024 * 1024, // packed
  unpacked: 80 * 1024 * 1024,
  files: 400,
};

const SDK_HOST = 'developer.goof.gg';
const TEXT_EXT = /\.(html?|js|mjs|css|json|svg|txt|xml|glsl|wgsl|vert|frag)$/i;
// addresses that are names, not loads
const HARMLESS = /^https?:\/\/(www\.w3\.org|schemas\.|json-schema\.org|ns\.adobe\.com|purl\.org|creativecommons\.org|opensource\.org|github\.com|www\.khronos\.org|localhost|127\.0\.0\.1|example\.(com|org))/i;

const dec = new TextDecoder('utf-8', { fatal: false });

function normalise(base, ref) {
  const parts = base.split('/').slice(0, -1);
  for (const seg of ref.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function checkGame(input) {
  const errors = [];
  const warnings = [];
  const err = (code, message, file) => errors.push(file ? { code, file, message } : { code, message });
  const warn = (code, message, file) => warnings.push(file ? { code, file, message } : { code, message });

  // paths
  let files = new Map();
  for (const [p, data] of input) {
    const path = String(p).replace(/^\.\//, '');
    if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) {
      err('bad_path', `"${p}" is not a relative path inside the game folder (no "..", no leading "/", no backslash).`);
      continue;
    }
    if (path.startsWith('__MACOSX/') || path.endsWith('.DS_Store')) continue;
    files.set(path, data);
  }

  // a single top folder is removed, as the server does
  if (!files.has('index.html')) {
    const tops = new Set([...files.keys()].map((p) => p.split('/')[0]));
    if (tops.size === 1) {
      const top = [...tops][0] + '/';
      if (files.has(top + 'index.html')) files = new Map([...files].map(([p, d]) => [p.slice(top.length), d]));
    }
  }
  const bytes = [...files.values()].reduce((n, d) => n + d.length, 0);
  const stats = { files: files.size, bytes, entry: 'index.html' };

  if (!files.size) {
    err('empty', 'There are no files.');
    return { ok: false, errors, warnings, stats };
  }
  if (!files.has('index.html')) {
    err('no_index', 'There is no index.html at the top of the game folder. The game starts from index.html.');
    return { ok: false, errors, warnings, stats };
  }
  if (files.size === 1 && bytes > LIMITS.html) err('too_large', `One HTML file can be up to 5 MB; this one is ${(bytes / 1048576).toFixed(1)} MB. Split it into files, or make it smaller.`);
  if (files.size > LIMITS.files) err('too_many_files', `${files.size} files; the limit is ${LIMITS.files}.`);
  if (bytes > LIMITS.unpacked) err('too_large', `The files are ${(bytes / 1048576).toFixed(1)} MB; the limit is 80 MB unpacked and 30 MB as a zip.`);
  else if (bytes > 8 * 1024 * 1024) warn('heavy', `The game is ${(bytes / 1048576).toFixed(1)} MB. Players download it on mobile data: aim for under 5 MB.`);

  const texts = new Map();
  for (const [p, d] of files) if (TEXT_EXT.test(p) && d.length <= 12 * 1024 * 1024) texts.set(p, dec.decode(d));
  const html = texts.get('index.html') || '';
  const all = [...texts.values()].join('\n');

  // ---- the page ----
  if (!/<meta[^>]+name\s*=\s*["']?viewport/i.test(html)) {
    err('no_viewport', 'index.html has no viewport tag. Add <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no"> or phones draw the page at desktop width.', 'index.html');
  }
  if (!/<script[\s>]/i.test(html)) warn('no_script', 'index.html has no <script>. Is this a game?', 'index.html');

  // ---- loads: tag attributes in HTML files ----
  const outside = new Set();
  let sdkTag = false;
  for (const [p, text] of texts) {
    if (!/\.html?$/i.test(p)) continue;
    const attr = /<(script|link|img|audio|video|source|iframe|embed|object|track|image|use)\b[^>]*?\s(?:src|href|data|xlink:href|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let m;
    while ((m = attr.exec(text))) {
      const tag = m[1].toLowerCase();
      const ref = (m[2] ?? m[3] ?? m[4] ?? '').trim();
      if (!ref || ref.startsWith('data:') || ref.startsWith('blob:') || ref.startsWith('#') || ref.startsWith('javascript:')) continue;
      // a template value filled in by script: cannot be checked here
      if (/[{}$+]|<%/.test(ref)) continue;
      const abs = /^(https?:)?\/\//i.exec(ref);
      if (abs) {
        let host = '';
        try {
          host = new URL(ref.startsWith('//') ? 'https:' + ref : ref).hostname.toLowerCase();
        } catch {
          // unreadable address: reported below as outside
        }
        if (host === SDK_HOST && tag === 'script') {
          sdkTag = true;
          continue;
        }
        if (!outside.has(ref)) {
          outside.add(ref);
          err('outside_load', `<${tag}> loads ${ref}. The GOOF apps refuse files from other sites, without an error message. Put the file in the game folder (or inline it) and use a relative path.`, p);
        }
        continue;
      }
      if (ref.startsWith('/')) {
        err('root_path', `<${tag}> uses "${ref}", a path from the domain root. Use a relative path ("./${ref.replace(/^\/+/, '')}").`, p);
        continue;
      }
      const clean = safeDecode(ref.split('#')[0].split('?')[0]);
      const target = normalise(p, clean);
      if (target === null || !files.has(target)) {
        err('missing_file', `<${tag}> refers to "${ref}", which is not in the upload.`, p);
      }
    }
  }

  // ---- loads: addresses written in code or styles ----
  const urlRe = /https?:\/\/[^\s"'`)<>\\]+/gi;
  const seen = new Set();
  for (const [p, text] of texts) {
    let m;
    while ((m = urlRe.exec(text))) {
      const u = m[0].replace(/[.,;]+$/, '');
      if (HARMLESS.test(u) || outside.has(u)) continue;
      let host = '';
      try {
        host = new URL(u).hostname.toLowerCase();
      } catch {
        continue;
      }
      if (!host.includes('.') || host === SDK_HOST || host.endsWith('.goof.gg') || host === 'goof.gg') continue;
      if (seen.has(host)) continue;
      seen.add(host);
      if (seen.size <= 12) {
        warn('outside_address', `Mentions ${u}. If the game loads or calls it (script, font, image, sound, fetch), it fails inside the GOOF apps: ship the file with the game. Ignore this if it is only text, such as a licence note.`, p);
      }
    }
  }
  if (/@import\s+(url\()?["']?https?:/i.test(all)) err('outside_load', 'A stylesheet imports from another site (@import). Ship the file with the game.');

  // ---- behaviour ----
  if (!sdkTag && !/developer\.goof\.gg\/sdk\//.test(all)) {
    warn('no_sdk', 'The GOOF SDK is not loaded. Add <script src="https://developer.goof.gg/sdk/v1/goof.js"></script> in <head>: it gives the ready signal, pause and resume, saved progress and scores.', 'index.html');
  }
  const usesSdk = /\bGOOF\b/.test(all);
  if (!/gameReady\s*\(/.test(all)) warn('no_game_ready', 'GOOF.game.gameReady() is never called. Call it when the first screen can be played.');
  if (!/onHide\s*\(/.test(all)) warn('no_pause', 'GOOF.game.onHide() is never used. Pause the loop and the sound there, and resume in GOOF.game.onShow(): the app hides a game when the player swipes away.');
  else if (!/onShow\s*\(/.test(all)) warn('no_resume', 'GOOF.game.onHide() is used but onShow() is not: the game would stay paused.');
  if (/\b(localStorage|sessionStorage|indexedDB)\b/.test(all) && !/(setStorage|setUserCloudStorage)\s*\(/.test(all)) {
    warn('browser_storage', 'Progress is kept in browser storage, which may be empty the next time the game opens in the app. Use GOOF.game.setStorage / getStorage.');
  }
  if (/(^|[^.\w$])(alert|confirm|prompt)\s*\(/m.test(all.replace(/window\.(alert|confirm|prompt)/g, ' $1'))) {
    warn('dialogs', 'alert(), confirm() or prompt() is called. They block the page or are ignored in the apps: draw the message in the game.');
  }
  const pointer = /(pointerdown|pointerup|touchstart|touchend|mousedown|onclick|['"`]click['"`]|\.on\(\s*['"`](pointer|touch)|input\.on|onPointer)/i.test(all);
  const keys = /(keydown|keyup|keypress|createCursorKeys|addKey)/.test(all);
  if (!pointer && keys) warn('keyboard_only', 'The game listens to the keyboard but not to touch. It must be fully playable by touch: use pointer events.');
  else if (!pointer) warn('no_touch', 'No touch or pointer handler was found. The game must be playable by touch.');
  if (!/requestAnimationFrame|setAnimationLoop/.test(all) && /setInterval\s*\(/.test(all)) {
    warn('timer_loop', 'The game seems to run on setInterval. Use requestAnimationFrame and move things by elapsed time.');
  }
  if (/<audio[^>]*\sautoplay/i.test(html)) warn('autoplay', 'An <audio autoplay> will not start on phones. Start sound on the first touch.', 'index.html');
  if (usesSdk && /show(Rewarded|Interstitial)|create(RewardedVideo|Interstitial)Ad/.test(all) && !/au_[0-9a-f]{12}/.test(all)) {
    warn('ad_unit_missing', 'Ads are called but no ad unit id (au_ + 12 hex characters) was found. Ad units are made on developer.goof.gg, in the game\'s Monetization tab.');
  }

  return { ok: errors.length === 0, errors, warnings, stats };
}

export function reportText(r) {
  const lines = [];
  lines.push(r.ok ? `Checks passed: ${r.stats.files} file(s), ${(r.stats.bytes / 1024).toFixed(0)} KB.` : `Checks failed: ${r.errors.length} error(s) to fix before upload.`);
  for (const e of r.errors) lines.push(`ERROR ${e.code}${e.file ? ' (' + e.file + ')' : ''}: ${e.message}`);
  for (const w of r.warnings) lines.push(`WARNING ${w.code}${w.file ? ' (' + w.file + ')' : ''}: ${w.message}`);
  if (r.ok && !r.warnings.length) lines.push('No warnings. Things only a player can judge are in the guide topic "checklist".');
  else lines.push('These checks read the files only. Play the test link on a phone and go through the guide topic "checklist".');
  return lines.join('\n');
}
