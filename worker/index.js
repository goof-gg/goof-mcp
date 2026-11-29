// mcp.goof.gg: the hosted GOOF MCP server (Cloudflare Worker), for assistants that connect to a web address.
//   POST /mcp     the MCP endpoint (Streamable HTTP, stateless, JSON answers). Needs "Authorization: Bearer gk_...":
//                 either a developer API key pasted by the user, or the token from the sign-in below.
//   POST /guide   the same server with only goof_guide and goof_check_game; no sign-in.
// Sign-in (OAuth 2.1 with PKCE and dynamic client registration, as MCP clients expect):
//   /.well-known/oauth-protected-resource, /.well-known/oauth-authorization-server, POST /register,
//   GET /authorize -> the Allow page on developer.goof.gg/connect -> POST /oauth/approve -> back to the client
//   -> POST /token.
// Nothing is stored here. Client ids, pending requests and codes are sealed (AES-GCM) with the secret MCP_SECRET.
// On Allow, the portal page creates an API key in the user's account (named after the assistant, revocable under
// Account > API keys); that key is the access token.
import { createServer, VERSION } from '../src/core.js';

const PORTAL = 'https://developer.goof.gg';
const REQUEST_TTL = 15 * 60; // the user has this long to sign in and press Allow
const CODE_TTL = 120;
const KEY_RE = /^gk_[0-9a-f]{40}$/;

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64u(s) {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const now = () => Math.floor(Date.now() / 1000);

async function aesKey(env) {
  if (!env.MCP_SECRET || env.MCP_SECRET.length < 32) throw new Error('MCP_SECRET is not set');
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.MCP_SECRET));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// kind is bound into the box, so a sealed client id can never be used as a code and so on.
async function seal(env, kind, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(obj));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(kind) }, await aesKey(env), data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64u(out);
}

async function open(env, kind, box) {
  try {
    const raw = unb64u(box);
    if (raw.length < 29) return null;
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: new TextEncoder().encode(kind) }, await aesKey(env), raw.slice(12));
    const obj = JSON.parse(new TextDecoder().decode(pt));
    if (obj.exp && obj.exp < now()) return null;
    return obj;
  } catch {
    return null;
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, accept',
  'access-control-max-age': '86400',
};
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra } });
const oauthError = (error, description, status = 400) => json({ error, error_description: description }, status);

// https anywhere, http on this computer only, or an app's own scheme (cursor://, vscode://...).
function redirectOk(uri) {
  let u;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:'].includes(u.protocol);
}

function redirectHost(uri) {
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.host : u.protocol + '//';
  } catch {
    return '';
  }
}

function withParams(uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}

async function s256(text) {
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

async function readBody(request) {
  const type = (request.headers.get('content-type') || '').toLowerCase();
  const text = await request.text();
  if (text.length > 64 * 1024) return {};
  if (type.includes('application/json')) {
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

function bearer(request) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  return m ? m[1] : '';
}

async function mcp(request, env, origin, { open: isOpen }) {
  if (request.method === 'GET' || request.method === 'DELETE') {
    // no server-to-client stream and no sessions
    return new Response(null, { status: 405, headers: { allow: 'POST', ...CORS } });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST', ...CORS } });
  const key = bearer(request);
  if (!isOpen && !KEY_RE.test(key)) {
    return json(
      { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in to GOOF, or send a developer API key as "Authorization: Bearer gk_...".' } },
      401,
      { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` },
    );
  }
  let body;
  try {
    const text = await request.text();
    if (text.length > 60 * 1024 * 1024) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  const server = createServer({
    apiBase: env.API_BASE,
    key: isOpen ? '' : key,
    only: isOpen ? ['goof_guide', 'goof_check_game'] : null,
    noKeyHelp: `This address only gives the guide and the checks. To publish, connect to ${origin}/mcp and sign in to GOOF.`,
  });
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => server.handle(m)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const res = await server.handle(body);
  return res ? json(res) : new Response(null, { status: 202, headers: CORS });
}

const HOME = (origin) => `GOOF MCP server ${VERSION}

Build small games with an AI assistant and publish them on GOOF (https://goof.gg).

  MCP address (sign in to GOOF when asked, or send "Authorization: Bearer <developer API key>"):
    ${origin}/mcp

  Guide and checks only, no sign-in:
    ${origin}/guide

Setup for Claude, ChatGPT, Grok and others, and the source: https://github.com/goof-gg/goof-mcp
Developer portal: ${PORTAL}
`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const portal = (env.PORTAL || PORTAL).replace(/\/+$/, '');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    try {
      if (path === '/mcp') return await mcp(request, env, origin, { open: false });
      if (path === '/guide') return await mcp(request, env, origin, { open: true });

      if (path === '/') return new Response(HOME(origin), { headers: { 'content-type': 'text/plain; charset=utf-8' } });

      if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') {
        return json({
          resource: origin + '/mcp',
          authorization_servers: [origin],
          bearer_methods_supported: ['header'],
          scopes_supported: ['games'],
          resource_name: 'GOOF games',
          resource_documentation: 'https://github.com/goof-gg/goof-mcp',
        });
      }
      if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/oauth-authorization-server/mcp' || path === '/.well-known/openid-configuration') {
        return json({
          issuer: origin,
          authorization_endpoint: origin + '/authorize',
          token_endpoint: origin + '/token',
          registration_endpoint: origin + '/register',
          response_types_supported: ['code'],
          response_modes_supported: ['query'],
          grant_types_supported: ['authorization_code'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none'],
          scopes_supported: ['games'],
          service_documentation: 'https://github.com/goof-gg/goof-mcp',
        });
      }

      if (path === '/register') {
        if (request.method !== 'POST') return oauthError('invalid_request', 'POST only', 405);
        const b = await readBody(request);
        const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u) => typeof u === 'string') : [];
        if (!uris.length || uris.length > 10 || uris.some((u) => u.length > 400 || !redirectOk(u))) {
          return oauthError('invalid_redirect_uri', 'redirect_uris must be 1 to 10 https addresses (http only on localhost).');
        }
        const name = (typeof b.client_name === 'string' ? b.client_name : '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 60) || 'An AI assistant';
        const client_id = await seal(env, 'client', { r: uris, n: name });
        return json(
          { client_id, client_id_issued_at: now(), client_name: name, redirect_uris: uris, grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none' },
          201,
        );
      }

      if (path === '/authorize') {
        const q = url.searchParams;
        const client = await open(env, 'client', q.get('client_id') || '');
        const redirect = q.get('redirect_uri') || '';
        // never redirect to an address the client did not register
        if (!client || !client.r.includes(redirect)) {
          return new Response('This sign-in link is not valid (unknown client or return address). Start again from your assistant.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
        }
        const state = q.get('state') || '';
        if (q.get('response_type') !== 'code') return Response.redirect(withParams(redirect, { error: 'unsupported_response_type', state }), 302);
        const challenge = q.get('code_challenge') || '';
        if ((q.get('code_challenge_method') || '') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
          return Response.redirect(withParams(redirect, { error: 'invalid_request', error_description: 'PKCE with S256 is required', state }), 302);
        }
        if (state.length > 1000) return Response.redirect(withParams(redirect, { error: 'invalid_request', error_description: 'state too long' }), 302);
        const req = await seal(env, 'request', { n: client.n, ru: redirect, ch: challenge, st: state, cid: await s256(q.get('client_id')), exp: now() + REQUEST_TTL });
        return Response.redirect(`${portal}/connect?req=${req}`, 302);
      }

      // Called by the Allow page on the portal.
      if (path === '/oauth/request') {
        const r = await open(env, 'request', url.searchParams.get('req') || '');
        if (!r) return json({ error: 'expired' }, 400);
        return json({ client_name: r.n, return_host: redirectHost(r.ru) });
      }
      if (path === '/oauth/approve' || path === '/oauth/deny') {
        if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
        const b = await readBody(request);
        const r = await open(env, 'request', b.req || '');
        if (!r) return json({ error: 'expired' }, 400);
        if (path === '/oauth/deny') return json({ redirect: withParams(r.ru, { error: 'access_denied', state: r.st }) });
        if (!KEY_RE.test(b.key || '')) return json({ error: 'bad_key' }, 400);
        const code = await seal(env, 'code', { k: b.key, ch: r.ch, ru: r.ru, cid: r.cid, exp: now() + CODE_TTL });
        return json({ redirect: withParams(r.ru, { code, state: r.st }) });
      }

      if (path === '/token') {
        if (request.method !== 'POST') return oauthError('invalid_request', 'POST only', 405);
        const b = await readBody(request);
        if (b.grant_type !== 'authorization_code') return oauthError('unsupported_grant_type', 'Only authorization_code is supported.');
        const c = await open(env, 'code', b.code || '');
        if (!c) return oauthError('invalid_grant', 'The code is wrong or expired. Start the sign-in again.');
        if (b.redirect_uri && b.redirect_uri !== c.ru) return oauthError('invalid_grant', 'redirect_uri does not match.');
        if (b.client_id && (await s256(b.client_id)) !== c.cid) return oauthError('invalid_grant', 'client_id does not match.');
        if (typeof b.code_verifier !== 'string' || (await s256(b.code_verifier)) !== c.ch) return oauthError('invalid_grant', 'The PKCE code_verifier does not match.');
        return json({ access_token: c.k, token_type: 'Bearer', scope: 'games' });
      }

      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    } catch (e) {
      return json({ error: 'server_error', error_description: String((e && e.message) || e) }, 500);
    }
  },
};
