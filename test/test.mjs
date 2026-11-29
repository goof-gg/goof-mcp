// node test/test.mjs : checker, zip, MCP messages against a fake API, the Worker's sign-in flow. No network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { checkGame } from '../src/check.js';
import { zip } from '../src/zip.js';
import { createServer } from '../src/core.js';
import { GUIDE, TOPICS } from '../src/guide.gen.js';
import worker from '../worker/index.js';

let n = 0;
const ok = (label) => console.log(`ok ${++n} ${label}`);
const enc = new TextEncoder();
const F = (obj) => new Map(Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v]));
const codes = (r) => [...r.errors, ...r.warnings].map((x) => x.code);

// ---- the template in the guide passes its own rules ----
const template = /```html\n([\s\S]*?)```/.exec(GUIDE.template)[1];
let r = checkGame(F({ 'index.html': template }));
assert.deepEqual([r.ok, r.errors, r.warnings], [true, [], []], JSON.stringify(r, null, 1));
ok('guide template: no error, no warning');
assert.equal(TOPICS.length, 7);
for (const t of TOPICS) assert.ok(GUIDE[t].length > 500, t);
ok('7 guide topics');

// ---- checker ----
r = checkGame(F({ 'game.html': '<html></html>' }));
assert.deepEqual(codes(r), ['no_index']);
r = checkGame(F({ 'build/index.html': template, 'build/a.png': new Uint8Array(4) }));
assert.ok(r.ok && r.stats.files === 2);
r = checkGame(F({ 'index.html': '<html><head><script src="https://cdn.jsdelivr.net/npm/phaser@3/dist/phaser.min.js"></script><link rel="stylesheet" href="/css/a.css"><link href="https://fonts.googleapis.com/css?family=Inter" rel="stylesheet"></head><body><img src="hero.png"><script src="./js/game.js"></script><script>document.addEventListener("keydown",()=>{});alert(1);localStorage.x=1;setInterval(()=>{},16)</script></body></html>', 'js/game.js': 'fetch("https://api.example.net/x")' }));
assert.equal(r.ok, false);
const c = codes(r);
for (const want of ['no_viewport', 'outside_load', 'root_path', 'missing_file', 'outside_address', 'no_sdk', 'no_game_ready', 'no_pause', 'browser_storage', 'dialogs', 'keyboard_only', 'timer_loop']) assert.ok(c.includes(want), want + ' in ' + c);
assert.equal(r.errors.filter((e) => e.code === 'outside_load').length, 2);
assert.equal(r.errors.filter((e) => e.code === 'missing_file').length, 1); // hero.png; js/game.js is there
ok('checker: outside loads, root paths, missing files, viewport, SDK, storage, dialogs, keyboard only');
r = checkGame(F({ 'index.html': template, '../x.js': 'x' }));
assert.ok(codes(r).includes('bad_path'));
r = checkGame(F({ 'index.html': template.replace('</head>', '<!-- MIT licence https://opensource.org/licenses/MIT http://www.w3.org/2000/svg --></head>') }));
assert.deepEqual(codes(r), []);
ok('checker: bad path refused, licence and namespace addresses ignored');

// ---- zip ----
const dir = mkdtempSync(join(tmpdir(), 'goof-mcp-'));
const big = 'abc'.repeat(5000);
const z = await zip(F({ 'index.html': template, 'assets/data.txt': big, 'assets/é.bin': new Uint8Array([1, 2, 3]) }));
writeFileSync(join(dir, 'g.zip'), z);
assert.match(execFileSync('unzip', ['-t', join(dir, 'g.zip')]).toString(), /No errors detected/);
assert.equal(execFileSync('unzip', ['-p', join(dir, 'g.zip'), 'assets/data.txt']).toString(), big);
assert.ok(z.length < template.length);
ok('zip: read back by unzip, deflated');

// ---- MCP messages against a fake API ----
const KEY = 'gk_' + 'a'.repeat(40);
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  calls.push({ method: init.method, path: u.pathname + u.search, type: init.headers['content-type'], auth: init.headers.authorization, size: init.body ? init.body.length : 0 });
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (init.headers.authorization !== 'Bearer ' + KEY) return J({ error: 'invalid_api_key' }, 401);
  if (u.pathname === '/v1/dev/me') return J({ account: { name: 'Ada', status: 'active', verified: 'verified' } });
  if (u.pathname === '/v1/dev/apps' && init.method === 'POST') return J({ app: { id: 'd0123456789abcd', name: JSON.parse(init.body).name, status: 'draft' }, server_secret: 's3' }, 201);
  if (u.pathname.endsWith('/versions') && init.method === 'POST') return J({ version: { version: 3, state: 'uploaded', files: 1, bytes: init.body.length } }, 201);
  if (u.pathname.endsWith('/preview-token')) return J({ token: 't', url: 'https://x/preview/t/index.html', expires: 1900000000 });
  if (u.pathname.endsWith('/submit')) return J({ error: 'content_declaration_required' }, 409);
  if (init.method === 'PATCH') return J({ app: { id: 'd0123456789abcd', name: 'N', content_declared_at: 5 } });
  return J({ error: 'not_found' }, 404);
};
let id = 0;
const rpc = (server, method, params) => server.handle({ jsonrpc: '2.0', id: ++id, method, params });
const call = async (server, name, args) => (await rpc(server, 'tools/call', { name, arguments: args })).result;
const srv = createServer({ key: KEY, apiBase: 'https://api.test' });
let res = await rpc(srv, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
assert.equal(res.result.protocolVersion, '2025-06-18');
assert.equal((await rpc(srv, 'initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
assert.equal(await srv.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
res = await rpc(srv, 'tools/list');
assert.equal(res.result.tools.length, 12);
for (const t of res.result.tools) assert.ok(t.name.startsWith('goof_') && t.description.length > 40 && t.inputSchema.type === 'object', t.name);
assert.ok(!JSON.stringify(res.result.tools).includes('"path":{"type":"string","description":"A path on this computer'));
ok('initialize, notifications, tools/list (12 tools, no "path" input off a computer)');

res = await call(srv, 'goof_guide', {});
assert.ok(res.content[0].text.startsWith('# Making a game for GOOF') && !res.isError);
res = await call(srv, 'goof_check_game', { html: '<html></html>' });
assert.match(res.content[0].text, /ERROR no_viewport/);
res = await call(srv, 'goof_account', {});
assert.match(res.content[0].text, /"business_verification": "verified"/);
res = await call(srv, 'goof_create_game', { name: 'Orb Catch' });
assert.match(res.content[0].text, /d0123456789abcd/);
calls.length = 0;
res = await call(srv, 'goof_upload_version', { game_id: 'd0123456789abcd', html: '<html><body>hi</body></html>' });
assert.ok(res.isError && /Not uploaded/.test(res.content[0].text) && calls.length === 0);
res = await call(srv, 'goof_upload_version', { game_id: 'd0123456789abcd', html: template, notes: 'first & best' });
assert.ok(!res.isError, res.content[0].text);
assert.match(res.content[0].text, /"test_link": "https:\/\/x\/preview\/t\/index.html"/);
assert.deepEqual([calls[0].method, calls[0].path, calls[0].type], ['POST', '/v1/dev/apps/d0123456789abcd/versions?notes=first%20%26%20best', 'text/html']);
calls.length = 0;
res = await call(srv, 'goof_upload_version', { game_id: 'd0123456789abcd', files: [{ path: 'index.html', text: template.replace('</body>', '<img src="a.png"></body>') }, { path: 'a.png', base64: 'iVBORw0KGgo=' }] });
assert.ok(!res.isError, res.content[0].text);
assert.equal(calls[0].type, 'application/zip');
res = await call(srv, 'goof_submit_for_review', { game_id: 'd0123456789abcd', version: 3 });
assert.ok(res.isError && /declare_content_rights/.test(res.content[0].text) && /\[content_declaration_required\]/.test(res.content[0].text));
res = await call(srv, 'goof_update_game', { game_id: 'd0123456789abcd', declare_content_rights: true });
assert.match(res.content[0].text, /"content_declared": true/);
res = await call(srv, 'goof_game_status', { game_id: '../me' });
assert.ok(res.isError && /game_id/.test(res.content[0].text));
res = await call(createServer({}), 'goof_list_games', {});
assert.ok(res.isError && /API key/.test(res.content[0].text));
res = await rpc(srv, 'tools/call', { name: 'nope' });
assert.equal(res.error.code, -32602);
ok('tools: guide, check, account, create, upload (refused on errors; html; zip), submit error text, update, bad id, no key');

// ---- the hosted Worker: MCP over HTTP and the sign-in flow ----
const env = { MCP_SECRET: 'x'.repeat(40), API_BASE: 'https://api.test', PORTAL: 'https://portal.test' };
const W = (path, init) => worker.fetch(new Request('https://mcp.test' + path, init), env);
const post = (path, body, headers = {}) => W(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
res = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
assert.equal(res.status, 401);
assert.match(res.headers.get('www-authenticate'), /resource_metadata="https:\/\/mcp\.test\/\.well-known\/oauth-protected-resource"/);
res = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer ' + KEY });
assert.equal((await res.json()).result.tools.length, 12);
res = await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, { authorization: 'Bearer ' + KEY });
assert.equal(res.status, 202);
res = await post('/guide', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
assert.deepEqual((await res.json()).result.tools.map((t) => t.name), ['goof_guide', 'goof_check_game']);
res = await post('/guide', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'goof_list_games', arguments: {} } });
assert.equal((await res.json()).error.code, -32602);
assert.equal((await W('/mcp')).status, 405);
ok('worker: 401 with sign-in pointer, key works, notification 202, /guide has 2 tools only, GET 405');

const meta = await (await W('/.well-known/oauth-authorization-server')).json();
assert.equal(meta.registration_endpoint, 'https://mcp.test/register');
assert.equal((await (await W('/.well-known/oauth-protected-resource/mcp')).json()).resource, 'https://mcp.test/mcp');
res = await post('/register', { client_name: 'TestBot', redirect_uris: ['http://evil.example/cb'] });
assert.equal(res.status, 400);
res = await post('/register', { client_name: 'TestBot', redirect_uris: ['https://bot.example/cb'] });
assert.equal(res.status, 201);
const { client_id } = await res.json();
const verifier = 'v'.repeat(50);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const auth = (o) => '/authorize?' + new URLSearchParams({ response_type: 'code', client_id, redirect_uri: 'https://bot.example/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 'st1', ...o });
assert.equal((await W(auth({ redirect_uri: 'https://other.example/cb' }))).status, 400);
assert.equal((await W(auth({ client_id: 'forged' }))).status, 400);
res = await W(auth({ code_challenge_method: 'plain' }));
assert.match(res.headers.get('location'), /^https:\/\/bot\.example\/cb\?error=invalid_request/);
res = await W(auth({}));
assert.equal(res.status, 302);
const loc = new URL(res.headers.get('location'));
assert.equal(loc.origin + loc.pathname, 'https://portal.test/connect');
const req = loc.searchParams.get('req');
assert.deepEqual(await (await W('/oauth/request?req=' + req)).json(), { client_name: 'TestBot', return_host: 'bot.example' });
assert.equal((await post('/oauth/approve', { req, key: 'nope' })).status, 400);
assert.equal((await post('/oauth/approve', { req: client_id, key: KEY })).status, 400); // a client id is not a request
const denied = new URL((await (await post('/oauth/deny', { req })).json()).redirect);
assert.deepEqual([denied.searchParams.get('error'), denied.searchParams.get('state')], ['access_denied', 'st1']);
const back = new URL((await (await post('/oauth/approve', { req, key: KEY })).json()).redirect);
assert.equal(back.searchParams.get('state'), 'st1');
const code = back.searchParams.get('code');
assert.ok(!code.includes(KEY));
const token = (o) => W('/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: 'https://bot.example/cb', client_id, ...o }) });
assert.equal((await token({ code_verifier: 'w'.repeat(50) })).status, 400);
assert.equal((await token({ redirect_uri: 'https://other.example/cb' })).status, 400);
assert.equal((await token({ code: req })).status, 400); // a request is not a code
res = await token({});
assert.deepEqual(await res.json(), { access_token: KEY, token_type: 'Bearer', scope: 'games' });
const realNow = Date.now;
Date.now = () => realNow() + 200 * 1000;
assert.equal((await token({})).status, 400);
Date.now = realNow;
ok('sign-in: metadata, register, authorize checks, request info, deny, approve, token with PKCE, expiry');

globalThis.fetch = realFetch;
console.log(`all ${n} passed`);
