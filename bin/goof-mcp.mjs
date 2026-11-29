#!/usr/bin/env node
// goof-mcp over stdio, for assistants that run MCP servers on your computer (Claude Code, Claude Desktop,
// Codex CLI, Cursor...). Node 18+, no dependency.
//   GOOF_API_KEY    your developer API key (gk_...), from developer.goof.gg > Account > API keys
//   GOOF_API_BASE   optional, another API address (for local testing)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import process from 'node:process';
import { createServer, VERSION } from '../src/core.js';

if (process.argv.includes('--version') || process.argv.includes('-v')) {
  console.log(VERSION);
  process.exit(0);
}
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(`goof-mcp ${VERSION}: MCP server to build and publish games on GOOF (https://developer.goof.gg).
It speaks MCP on stdin/stdout; an AI assistant starts it. Set GOOF_API_KEY to your developer API key.
Setup for each assistant: https://github.com/goof-gg/goof-mcp#readme`);
  process.exit(0);
}

const SKIP = new Set(['node_modules', '.git', '.DS_Store', '__MACOSX', 'Thumbs.db']);
const MAX_TOTAL = 80 * 1024 * 1024;

function walk(dir, base, out, state) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    const rel = base ? base + '/' + name : name;
    if (st.isDirectory()) walk(full, rel, out, state);
    else if (st.isFile()) {
      state.bytes += st.size;
      if (out.size >= 400 || state.bytes > MAX_TOTAL) throw new Error('The folder is over the limits (400 files, 80 MB). Point "path" at the built game only.');
      out.set(rel, new Uint8Array(readFileSync(full)));
    }
  }
}

// A file or folder on this computer -> Map<path, bytes>. A .zip is passed through under the key "\0zip".
async function readPath(path, { rawFile = false } = {}) {
  const full = resolve(path);
  let st;
  try {
    st = statSync(full);
  } catch {
    throw new Error(`No file or folder at ${full}.`);
  }
  const out = new Map();
  if (st.isDirectory()) {
    if (rawFile) throw new Error(`${full} is a folder; a picture file is needed.`);
    walk(full, '', out, { bytes: 0 });
    return out;
  }
  const bytes = new Uint8Array(readFileSync(full));
  if (rawFile) out.set('file', bytes);
  else if (extname(full).toLowerCase() === '.zip') out.set('\0zip', bytes);
  else if (/\.html?$/i.test(full)) out.set('index.html', bytes);
  else throw new Error('"path" must be an .html file, a .zip, or the game folder.');
  return out;
}

const server = createServer({
  apiBase: process.env.GOOF_API_BASE,
  key: (process.env.GOOF_API_KEY || '').trim(),
  local: {
    readPath: async (p, o) => {
      try {
        return await readPath(p, o);
      } catch (e) {
        // shown to the assistant as the tool's error text
        throw Object.assign(new Error(e.message), { name: 'ToolError' });
      }
    },
  },
});

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
let pending = 0;
let closed = false;
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  pending++;
  try {
    for (const m of Array.isArray(msg) ? msg : [msg]) {
      const res = await server.handle(m);
      if (res) send(res);
    }
  } finally {
    pending--;
    if (closed && !pending) process.exit(0);
  }
});
rl.on('close', () => {
  closed = true;
  if (!pending) process.exit(0);
});
