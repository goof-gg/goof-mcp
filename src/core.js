// The GOOF MCP server, transport-free: one JSON-RPC message in, one answer out (or null for a notification).
// Used by bin/goof-mcp.mjs (stdio) and worker/index.js (HTTP). No dependency; needs fetch.
//   createServer({ apiBase?, key?, local?, only?, noKeyHelp? }) -> { handle(message) }   only: tool names to offer
//   local: { readPath(path) -> Promise<Map<path, Uint8Array>> } on a computer, so tools accept a file or folder path.
import { GUIDE, TOPICS } from './guide.gen.js';
import { checkGame, reportText, LIMITS } from './check.js';
import { zip } from './zip.js';

export const VERSION = '1.0.0';
export const DEFAULT_API = 'https://minigames.appversestudio.com';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const KEY_RE = /^gk_[0-9a-f]{40}$/;
const ID_RE = /^[A-Za-z0-9_-]{3,40}$/;

const INSTRUCTIONS = `GOOF is a phone app with a swipe feed of small HTML games. This server lets you build a game that fits it and publish it to the user's GOOF developer account.
Start with goof_guide (topic "overview"), and read "design" and "technical" before writing game code. Check files with goof_check_game, upload with goof_upload_version, and give the user the test link to play on their phone. Submit for review only when the user asks, and set declare_content_rights only after the user has clearly confirmed they own the rights to everything in the game.`;

const MESSAGES = {
  unauthorized: 'Not signed in: the API key is missing or wrong.',
  invalid_api_key: 'The API key is wrong or was revoked. Make a new one on developer.goof.gg (Account > API keys).',
  api_key_not_allowed: 'An API key cannot do this. It is done on developer.goof.gg, signed in.',
  business_verification_required: 'API access works once the business verification of the developer account is approved (developer.goof.gg > Account > Business verification).',
  account_required: 'This person has no developer account yet. They create it on developer.goof.gg and accept the terms.',
  account_suspended: 'This developer account is suspended.',
  not_found: 'Not found: check the game id and the version number.',
  forbidden: 'The role of this account on this game does not allow this.',
  too_many_apps: 'This account already has the maximum number of games (20). Reuse a draft game or delete one on developer.goof.gg.',
  too_large: 'Too large: one HTML file up to 5 MB, or files up to 30 MB as a zip and 80 MB unpacked. A cover up to 5 MB.',
  too_many_files: 'Too many files (400 at most).',
  bad_type: 'The upload must be one HTML page or a zip of the game folder.',
  bad_zip: 'The zip cannot be read.',
  bad_path: 'A file has a bad path ("..", absolute, or a backslash).',
  no_index: 'There is no index.html at the top of the game folder.',
  empty: 'The upload is empty.',
  review_pending: 'A version of this game is already in review. Wait for the decision (goof_game_status).',
  bad_state: 'This version cannot be submitted: it is already in review, approved or live.',
  content_declaration_required: 'The content declaration is missing. Ask the user to confirm they own the rights to everything in the game and that it follows the policies; after a clear yes, call goof_update_game with declare_content_rights: true, then submit again.',
  suspended: 'This game is suspended.',
  rate_limited: 'Too many uploads with this key today (60 a day). Try again tomorrow.',
  not_configured: 'Test links are not available on this server right now.',
  bad_name: 'The name must be 1 to 60 characters.',
  name_required: 'The name cannot be empty.',
  bad_category: 'The category must be a short lower-case word, like "arcade" or "puzzle".',
  bad_image_type: 'The cover must be a PNG or JPEG picture.',
  bad_image_size: 'The cover must be portrait 3:4 (for example 900 x 1200), between 390 and 2160 pixels wide.',
  own_game_builds_from_pipeline: 'This game is one of GOOF\'s own; its builds do not come from uploads.',
};

class ToolError extends Error {}

const CATEGORIES = ['arcade', 'puzzle', 'action', 'casual', 'racing', 'sports', 'strategy', 'adventure', 'simulation', 'word', 'card', 'music'];

const filesSchema = (local) => ({
  html: { type: 'string', description: 'The whole game as one HTML page (everything inlined). Use this for a single-file game.' },
  files: {
    type: 'array',
    description: 'The game as several files. One entry must be index.html at the top. Give text files as "text", binary files (images, sounds, models) as "base64".',
    items: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path, like "index.html" or "assets/hero.png".' },
        text: { type: 'string' },
        base64: { type: 'string' },
      },
      required: ['path'],
    },
  },
  ...(local
    ? { path: { type: 'string', description: 'A path on this computer: an .html file, a .zip, or the game folder (it must hold index.html). Preferred when the game is on disk.' } }
    : {}),
});

function toolList(local) {
  const gameId = { type: 'string', description: 'The game id (d + 14 hex characters), from goof_create_game or goof_list_games.' };
  const ro = { readOnlyHint: true, openWorldHint: false };
  return [
    {
      name: 'goof_guide',
      title: 'GOOF game guide',
      description: 'How to build a game that works in the GOOF swipe feed and passes review. Read "overview" first, then "design" and "technical" before writing game code. "template" is a complete working game page. No key needed.',
      inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: TOPICS, description: 'Default: overview.' } } },
      annotations: ro,
    },
    {
      name: 'goof_check_game',
      title: 'Check a game',
      description: 'Checks game files against the GOOF rules without uploading: index.html, sizes, viewport, files loaded from other sites (refused by the apps), missing files, SDK calls, touch input. Returns errors (must fix) and warnings. No key needed.',
      inputSchema: { type: 'object', properties: filesSchema(local) },
      annotations: ro,
    },
    {
      name: 'goof_account',
      title: 'Developer account',
      description: 'The GOOF developer account this connection acts for: name, verification state.',
      inputSchema: { type: 'object', properties: {} },
      annotations: ro,
    },
    {
      name: 'goof_list_games',
      title: 'List games',
      description: 'The games of the developer account: id, name, status, live version, players in the last 7 days.',
      inputSchema: { type: 'object', properties: {} },
      annotations: ro,
    },
    {
      name: 'goof_create_game',
      title: 'Create a game',
      description: 'Creates a new game (draft) in the developer account and returns its id. Do this once per game; later builds are new versions of the same game. Check goof_list_games first so you do not create a duplicate.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The game\'s name, up to 60 characters. Original: not the name of an existing game.' },
          description: { type: 'string', description: 'One or two sentences a player reads in the feed. Up to 2000 characters.' },
          category: { type: 'string', description: `One lower-case word. Common: ${CATEGORIES.join(', ')}. Default casual.` },
          orientation: { type: 'string', enum: ['portrait', 'landscape'], description: 'Default portrait, which is what the feed is made for.' },
          engine: { type: 'string', enum: ['html5', 'threejs', 'unity', 'cocos', 'other'], description: 'Default html5.' },
        },
        required: ['name'],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    {
      name: 'goof_update_game',
      title: 'Update game information',
      description: 'Changes a game\'s name, description, category, orientation, support email or links, and records the content declaration needed before review. Set declare_content_rights to true ONLY after the user has clearly confirmed, in this conversation, that they own or have licensed everything in the game and that it follows the GOOF policies.',
      inputSchema: {
        type: 'object',
        properties: {
          game_id: gameId,
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          orientation: { type: 'string', enum: ['portrait', 'landscape'] },
          support_email: { type: 'string' },
          privacy_url: { type: 'string', description: 'https address' },
          terms_url: { type: 'string', description: 'https address' },
          declare_content_rights: { type: 'boolean', description: 'The user\'s own declaration; never set it without their clear yes.' },
        },
        required: ['game_id'],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    {
      name: 'goof_upload_version',
      title: 'Upload a version',
      description: 'Checks the game files, uploads them as a new version of a game and returns a test link (valid 2 hours, opens on any phone). Nothing goes public: a version is only played by others after goof_submit_for_review and a human review. If the checks find errors the upload is refused and the errors are returned.',
      inputSchema: {
        type: 'object',
        properties: {
          game_id: gameId,
          ...filesSchema(local),
          notes: { type: 'string', description: 'What changed in this version, for the reviewer. Up to 500 characters.' },
        },
        required: ['game_id'],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    {
      name: 'goof_preview_link',
      title: 'Test link',
      description: 'A fresh test link for an uploaded version: valid 2 hours, no sign-in, works on a phone.',
      inputSchema: { type: 'object', properties: { game_id: gameId, version: { type: 'integer', minimum: 1 } }, required: ['game_id', 'version'] },
      annotations: ro,
    },
    {
      name: 'goof_submit_for_review',
      title: 'Submit for review',
      description: 'Sends a version to GOOF\'s human review; once approved it is played by the public. Call it only when the user asks to publish, after they played the test link. Needs the content declaration (goof_update_game).',
      inputSchema: { type: 'object', properties: { game_id: gameId, version: { type: 'integer', minimum: 1 } }, required: ['game_id', 'version'] },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    {
      name: 'goof_game_status',
      title: 'Game status',
      description: 'One game in detail: status, information, every version with its state and the reviewer\'s note, ad unit ids.',
      inputSchema: { type: 'object', properties: { game_id: gameId }, required: ['game_id'] },
      annotations: ro,
    },
    {
      name: 'goof_analytics',
      title: 'Game analytics',
      description: 'Players, sessions, play time, retention and reactions of a live game over 7, 28 or 90 days.',
      inputSchema: { type: 'object', properties: { game_id: gameId, days: { type: 'integer', enum: [7, 28, 90], description: 'Default 7.' } }, required: ['game_id'] },
      annotations: ro,
    },
    {
      name: 'goof_upload_cover',
      title: 'Upload a cover',
      description: 'Sets the game\'s cover picture shown in the feed and in search: PNG or JPEG, portrait 3:4 (for example 900 x 1200), 390 to 2160 pixels wide, up to 5 MB. It goes public with the next approved version.',
      inputSchema: {
        type: 'object',
        properties: {
          game_id: gameId,
          base64: { type: 'string', description: 'The picture, base64.' },
          ...(local ? { path: { type: 'string', description: 'A .png or .jpg file on this computer.' } } : {}),
        },
        required: ['game_id'],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
  ];
}

function fromBase64(s) {
  const clean = String(s).replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  let bin;
  try {
    bin = atob(clean);
  } catch {
    throw new ToolError('A "base64" value is not valid base64.');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function createServer(opts = {}) {
  const apiBase = String(opts.apiBase || DEFAULT_API).replace(/\/+$/, '');
  const key = opts.key || '';
  const local = opts.local || null;
  const noKeyHelp = opts.noKeyHelp || 'No GOOF API key is set. The account owner makes one on https://developer.goof.gg (signed in: Account > API keys) and sets it as GOOF_API_KEY.';
  const only = Array.isArray(opts.only) ? opts.only : null;
  const tools = toolList(!!local).filter((t) => !only || only.includes(t.name));
  const enc = new TextEncoder();

  async function api(method, path, { body, raw, type } = {}) {
    if (!key) throw new ToolError(noKeyHelp);
    if (!KEY_RE.test(key)) throw new ToolError(MESSAGES.invalid_api_key);
    const headers = { authorization: 'Bearer ' + key, 'user-agent': 'goof-mcp/' + VERSION };
    let payload;
    if (raw) {
      headers['content-type'] = type;
      payload = raw;
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(apiBase + path, { method, headers, body: payload });
    } catch (e) {
      throw new ToolError('GOOF could not be reached: ' + ((e && e.message) || e));
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      // not JSON
    }
    if (!res.ok) {
      const code = (data && data.error) || `http_${res.status}`;
      const extra = data && data.width ? ` (the picture is ${data.width} x ${data.height})` : '';
      throw new ToolError(`${MESSAGES[code] || 'GOOF refused the request.'}${extra} [${code}]`);
    }
    return data || {};
  }

  const gid = (a) => {
    const id = String(a.game_id || '').trim();
    if (!ID_RE.test(id)) throw new ToolError('game_id is missing or malformed. Get it from goof_list_games or goof_create_game.');
    return id;
  };
  const ver = (a) => {
    const v = Number(a.version);
    if (!Number.isInteger(v) || v < 1) throw new ToolError('version must be a whole number from 1.');
    return v;
  };

  async function filesOf(a) {
    const given = ['html', 'files', 'path'].filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== '');
    if (given.length !== 1) throw new ToolError(`Give the game one way: ${local ? '"path", ' : ''}"html" or "files".`);
    if (a.path !== undefined && given[0] === 'path') {
      if (!local) throw new ToolError('"path" works only when this server runs on your computer. Send "html" or "files".');
      return await local.readPath(String(a.path));
    }
    const files = new Map();
    if (given[0] === 'html') {
      if (typeof a.html !== 'string') throw new ToolError('"html" must be text.');
      files.set('index.html', enc.encode(a.html));
      return files;
    }
    if (!Array.isArray(a.files) || !a.files.length) throw new ToolError('"files" must be a list of {path, text or base64}.');
    for (const f of a.files) {
      if (!f || typeof f.path !== 'string') throw new ToolError('Each file needs a "path".');
      if (typeof f.text === 'string') files.set(f.path, enc.encode(f.text));
      else if (typeof f.base64 === 'string') files.set(f.path, fromBase64(f.base64));
      else throw new ToolError(`File "${f.path}" needs "text" or "base64".`);
    }
    return files;
  }

  const appView = (a) => ({
    id: a.id, name: a.name, status: a.status, category: a.category, orientation: a.orientation, engine: a.engine,
    description: a.description, live_version: a.live_version || 0, cover: a.cover || a.thumbnail || '',
    content_declared: !!a.content_declared_at, support_email: a.support_email || '', stats: a.stats,
  });
  const versionView = (v) => ({ version: v.version, state: v.state, files: v.files, bytes: v.bytes, notes: v.notes || '', review_note: v.review_note || '', created_at: v.created_at, reviewed_at: v.reviewed_at || null });

  const run = {
    async goof_guide(a) {
      const topic = a.topic || 'overview';
      if (!GUIDE[topic]) throw new ToolError(`Unknown topic. Topics: ${TOPICS.join(', ')}.`);
      return GUIDE[topic];
    },
    async goof_check_game(a) {
      return reportText(checkGame(await filesOf(a)));
    },
    async goof_account() {
      const { account } = await api('GET', '/v1/dev/me');
      if (!account) return 'This person has no developer account yet. They create it on https://developer.goof.gg.';
      return { name: account.name, company: account.company || '', country: account.country || '', status: account.status, business_verification: account.verified, portal: 'https://developer.goof.gg' };
    },
    async goof_list_games() {
      const { apps = [] } = await api('GET', '/v1/dev/apps');
      return { games: apps.map((x) => ({ id: x.id, name: x.name, status: x.status, live_version: x.live_version || 0, category: x.category, my_role: x.my_role, players_7d: x.stats ? x.stats.players_7d : 0 })) };
    },
    async goof_create_game(a) {
      const body = { name: a.name };
      for (const k of ['description', 'category', 'orientation', 'engine']) if (a[k] !== undefined) body[k] = a[k];
      const r = await api('POST', '/v1/dev/apps', { body });
      return {
        game: appView(r.app),
        server_secret: r.server_secret,
        note: 'The game is a draft. Show the server_secret to the user once and tell them to store it: it is only needed to check purchases from their own server, and GOOF cannot show it again (a new one can be made on developer.goof.gg). Next: goof_upload_version.',
      };
    },
    async goof_update_game(a) {
      const id = gid(a);
      const body = {};
      for (const k of ['name', 'description', 'category', 'orientation', 'support_email', 'privacy_url', 'terms_url']) if (a[k] !== undefined) body[k] = a[k];
      if (a.declare_content_rights !== undefined) body.content_declared = !!a.declare_content_rights;
      if (!Object.keys(body).length) throw new ToolError('Nothing to change.');
      const r = await api('PATCH', `/v1/dev/apps/${id}`, { body });
      return { game: appView(r.app) };
    },
    async goof_upload_version(a) {
      const id = gid(a);
      const files = await filesOf(a);
      // a zip given by path is sent as it is: the server checks it
      const prebuilt = files.size === 1 && files.has('\0zip');
      let report = null;
      if (!prebuilt) {
        report = checkGame(files);
        if (!report.ok) throw new ToolError('Not uploaded.\n' + reportText(report));
      }
      let raw;
      let type;
      if (prebuilt) {
        raw = files.get('\0zip');
        type = 'application/zip';
      } else if (files.size === 1) {
        raw = files.get('index.html') || [...files.values()][0];
        type = 'text/html';
      } else {
        raw = await zip(files);
        type = 'application/zip';
        if (raw.length > LIMITS.zip) throw new ToolError(`Not uploaded: the zip is ${(raw.length / 1048576).toFixed(1)} MB; the limit is 30 MB.`);
      }
      const notes = typeof a.notes === 'string' ? a.notes.slice(0, 500) : '';
      const r = await api('POST', `/v1/dev/apps/${id}/versions${notes ? '?notes=' + encodeURIComponent(notes) : ''}`, { raw, type });
      const v = r.version;
      let link = null;
      try {
        link = await api('GET', `/v1/dev/apps/${id}/versions/${v.version}/preview-token`);
      } catch {
        // the upload worked; the link can be asked again
      }
      return {
        version: versionView(v),
        test_link: link ? link.url : null,
        test_link_valid_until: link && link.expires ? new Date(link.expires * 1000).toISOString() : null,
        warnings: report ? report.warnings : [],
        next: 'Give the test link to the user and ask them to play it on their phone. The version is not public. When they want to publish: content declaration (goof_update_game), then goof_submit_for_review.',
      };
    },
    async goof_preview_link(a) {
      const r = await api('GET', `/v1/dev/apps/${gid(a)}/versions/${ver(a)}/preview-token`);
      return { test_link: r.url, valid_until: r.expires ? new Date(r.expires * 1000).toISOString() : null };
    },
    async goof_submit_for_review(a) {
      const r = await api('POST', `/v1/dev/apps/${gid(a)}/versions/${ver(a)}/submit`);
      return { version: versionView(r.version), game_status: r.app_status, note: 'In review by a person at GOOF. Check goof_game_status later for the decision.' };
    },
    async goof_game_status(a) {
      const r = await api('GET', `/v1/dev/apps/${gid(a)}`);
      return {
        game: appView(r.app),
        versions: (r.versions || []).map(versionView),
        ad_units: (r.ad_units || []).map((u) => ({ id: u.id, name: u.name, type: u.type, status: u.status })),
      };
    },
    async goof_analytics(a) {
      const days = [7, 28, 90].includes(Number(a.days)) ? Number(a.days) : 7;
      const r = await api('GET', `/v1/dev/apps/${gid(a)}/analytics?days=${days}`);
      const { series, ...rest } = r;
      return rest;
    },
    async goof_upload_cover(a) {
      const id = gid(a);
      let bytes;
      if (a.path && local) {
        const m = await local.readPath(String(a.path), { rawFile: true });
        bytes = [...m.values()][0];
      } else if (typeof a.base64 === 'string' && a.base64) bytes = fromBase64(a.base64);
      else throw new ToolError(`Give the picture as ${local ? '"path" or ' : ''}"base64".`);
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      const r = await api('POST', `/v1/dev/apps/${id}/cover`, { raw: bytes, type: png ? 'image/png' : 'image/jpeg' });
      return { cover: (r.app && r.app.cover) || r.cover || r.url || 'saved', note: 'The cover goes public with the next approved version.' };
    },
  };

  const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  async function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      // an answer to something we never asked, or noise
      if (msg && typeof msg === 'object' && ('result' in msg || 'error' in msg)) return null;
      return fail(msg && msg.id, -32600, 'Invalid request');
    }
    const { id, method, params = {} } = msg;
    if (id === undefined || id === null) return null; // notification
    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        return ok(id, {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'goof', title: 'GOOF games', version: VERSION, websiteUrl: 'https://developer.goof.gg' },
          instructions: INSTRUCTIONS,
        });
      }
      case 'ping':
        return ok(id, {});
      case 'tools/list':
        return ok(id, { tools });
      case 'resources/list':
        return ok(id, { resources: [] });
      case 'prompts/list':
        return ok(id, { prompts: [] });
      case 'tools/call': {
        const fn = tools.some((t) => t.name === params.name) ? run[params.name] : null;
        if (!fn) return fail(id, -32602, `Unknown tool: ${params.name}`);
        try {
          const out = await fn(params.arguments && typeof params.arguments === 'object' ? params.arguments : {});
          const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
          return ok(id, { content: [{ type: 'text', text }], isError: false });
        } catch (e) {
          const text = e instanceof ToolError || (e && e.name === 'ToolError') ? e.message : 'Unexpected error: ' + ((e && e.message) || e);
          return ok(id, { content: [{ type: 'text', text }], isError: true });
        }
      }
      default:
        return fail(id, -32601, `Method not found: ${method}`);
    }
  }

  return { handle, tools };
}
