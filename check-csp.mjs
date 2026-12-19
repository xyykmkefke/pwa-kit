// 通用 CSP 内联脚本哈希门禁（pwa-kit）。
// 可作为库 import：import { checkCsp } from 'pwa-kit'（或 'pwa-kit/check-csp'）。
// CLI：node check-csp.mjs [--file index.html] [--write]
// 规则：meta http-equiv=Content-Security-Policy 的 script-src 必须为每个内联 <script> 配 'sha256-…'，
//       不得含 'unsafe-inline'、须含 'self'；不得有内联事件属性；--write 重算并写回 meta。
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HASH_RE = /^'(sha256)-([A-Za-z0-9+/=]+)'$/;

function analyze(html) {
  const meta = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i);
  if (!meta) return { fatal: '未找到 meta Content-Security-Policy' };
  const dirs = meta[1].split(';').map((d) => d.trim()).filter(Boolean);
  const si = dirs.findIndex((d) => /^script-src(\s|$)/i.test(d));
  if (si < 0) return { fatal: 'CSP 里没有 script-src 指令' };
  const tokens = dirs[si].split(/\s+/).slice(1);
  const cspHashes = tokens.filter((t) => HASH_RE.test(t)).map((t) => t.match(HASH_RE)[2]);
  const fails = [];
  if (tokens.includes("'unsafe-inline'")) fails.push("script-src 含 'unsafe-inline'");
  if (!tokens.includes("'self'")) fails.push("script-src 缺 'self'");
  if (tokens.some((t) => /^'sha(384|512)-/.test(t))) fails.push('script-src 含非 sha256 哈希');
  const inline = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (/\bsrc\s*=/.test(m[1])) continue; // 外链脚本由 'self' 放行，不需哈希
    const text = m[2].replace(/\r\n?/g, '\n');
    inline.push(createHash('sha256').update(text, 'utf8').digest('base64'));
  }
  const missing = inline.filter((h) => !cspHashes.includes(h));
  const stale = cspHashes.filter((h) => !inline.includes(h));
  if (missing.length) fails.push(`内联脚本缺哈希：${missing.map((h) => `'sha256-${h}'`).join(' ')}`);
  if (stale.length) fails.push(`CSP 哈希对不上脚本：${stale.map((h) => `'sha256-${h}'`).join(' ')}`);
  // 事件属性只在 HTML 标签上：去掉 <script> 块与 HTML 注释，避免 on*= 误报
  const htmlMarkup = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const handlers = [...htmlMarkup.matchAll(/\son[a-z]+\s*=\s*(?:["']|[^\s>])/g)];
  if (handlers.length) fails.push(`内联事件属性 ${handlers.length} 处`);
  return { meta, dirs, si, tokens, cspHashes, inline, fails };
}

// opts: { root?, file?, write? }
//   root  解析基准目录，默认脚本上一级（submodule 场景即宿主仓根）
//   file  相对 root 的 HTML 路径，默认 'index.html'
//   write 是否把重算后的 script-src 哈希写回 meta，默认 false
// 返回 { ok, fatal, fails, inlineCount, cspHashes }
export async function checkCsp(opts = {}) {
  const root = path.resolve(opts.root ?? path.resolve(import.meta.dirname, '..'));
  const file = opts.file ?? 'index.html';
  const write = !!opts.write;
  const filePath = path.resolve(root, file);
  const html = await readFile(filePath, 'utf8');
  const st = analyze(html);
  if (st.fatal) {
    return { ok: false, fatal: st.fatal, fails: [], inlineCount: 0, cspHashes: [] };
  }
  const result = {
    ok: st.fails.length === 0,
    fatal: null,
    fails: st.fails,
    inlineCount: st.inline.length,
    cspHashes: st.cspHashes,
  };
  if (write) {
    const fresh = st.inline.map((h) => `'sha256-${h}'`);
    const keep = st.tokens.filter((t) => !HASH_RE.test(t) && t !== "'unsafe-inline'");
    const selfIdx = keep.indexOf("'self'");
    const rebuilt = selfIdx >= 0
      ? [...keep.slice(0, selfIdx + 1), ...fresh, ...keep.slice(selfIdx + 1)]
      : [...fresh, ...keep];
    const nd = st.dirs.slice();
    nd[st.si] = ['script-src', ...rebuilt].join(' ');
    const newContent = nd.join('; ');
    const newTag = st.meta[0].replace(st.meta[1], () => newContent);
    await writeFile(filePath, html.replace(st.meta[0], newTag), 'utf8');
    result.wrote = true;
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const fileArgIdx = args.indexOf('--file');
  const FILE = fileArgIdx >= 0 ? args[fileArgIdx + 1] : 'index.html';
  const WRITE = args.includes('--write');
  const res = await checkCsp({ file: FILE, write: WRITE });
  if (res.fatal) { console.error('FAIL ' + res.fatal); process.exit(1); }
  if (res.fails.length) {
    console.error('FAIL ' + res.fails.join('；'));
    if (!WRITE) process.exit(1);
  }
  if (WRITE) {
    console.log('已写回 ' + FILE);
  } else {
    console.log(`OK 内联脚本 ${res.inlineCount} 个，CSP 哈希 ${res.cspHashes.length} 条`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}