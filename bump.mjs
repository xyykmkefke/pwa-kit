#!/usr/bin/env node
// 版本单一源 bump —— 配置驱动、安全优先。
// 只用仓库根 .pwabump.json 里显式声明的规则替换；默认仅改 package.json/manifest 的 version 字段；
// 硬拦截指向 data/ tests/ dist/ node_modules/ 的规则（防"数据文件里的版本子串"被误伤）。
// 可作为库 import：import { bump } from 'pwa-kit/bump'（或 './bump.mjs'）。
// CLI: node bump.mjs <repoDir> <newVersion> [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BLOCK = /(^|[\\/])(data|node_modules|dist|tests)([\\/]|$)/;

// bump(repoDir, newVer, { dry } = {}) -> { ok, unchanged, oldVersion, newVersion, dry, report }
// 失败时抛错：err.code = 'NO_PKG'(无 package.json) | 'BLOCKED'(安全拦截)，err.exitCode 对应
export async function bump(repoDir, newVer, { dry } = {}) {
  const REPO = path.resolve(repoDir);
  const pkgPath = path.join(REPO, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    const err = new Error('无 package.json: ' + REPO);
    err.code = 'NO_PKG';
    err.exitCode = 1;
    throw err;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const oldVer = pkg.version;
  if (oldVer === newVer) {
    return { ok: true, unchanged: true, oldVersion: oldVer, newVersion: newVer, dry: !!dry, report: [] };
  }

  const cfgPath = path.join(REPO, '.pwabump.json');
  let rules;
  if (fs.existsSync(cfgPath)) {
    rules = JSON.parse(fs.readFileSync(cfgPath, 'utf8')).rules || [];
  } else {
    rules = [
      { file: 'package.json', find: `"version": "${oldVer}"`, replace: `"version": "${newVer}"` },
      { file: 'manifest.webmanifest',
        find: `"version": "${oldVer}"`, replace: `"version": "${newVer}"`, optional: true },
    ];
  }

  // 支持配置里用 {old}/{new} 占位，配置一次即可长期复用（无需每次改死版本号）
  const subst = (s) => (typeof s === 'string' ? s.split('{old}').join(oldVer).split('{new}').join(newVer) : s);
  rules = rules.map((r) => ({ ...r, find: subst(r.find), replace: subst(r.replace), regex: subst(r.regex) }));

  const report = [];
  for (const r of rules) {
    if (BLOCK.test(r.file)) {
      const err = new Error('安全拦截：规则指向 data/tests/dist/node_modules，拒绝执行 -> ' + r.file);
      err.code = 'BLOCKED';
      err.exitCode = 2;
      throw err;
    }
    const fp = path.join(REPO, r.file);
    if (!fs.existsSync(fp)) { if (r.optional) continue; console.warn('缺失(跳过):', r.file); continue; }
    const before = fs.readFileSync(fp, 'utf8');
    let txt = before;
    if (typeof r.find === 'string') {
      const n = txt.split(r.find).length - 1;
      if (n === 0 && !r.optional) console.warn('未匹配:', r.file, '|', r.find);
      txt = txt.split(r.find).join(r.replace);
      report.push(`${r.file}: 精确替换 ${n} 处`);
    } else if (r.regex) {
      const re = new RegExp(r.regex, r.flags || 'g');
      const n = (txt.match(re) || []).length;
      txt = txt.replace(re, r.replace);
      report.push(`${r.file}: 正则替换 ${n} 处`);
    }
    if (!dry && txt !== before) fs.writeFileSync(fp, txt);
  }
  if (!rules.some((r) => r.file === 'package.json')) {
    pkg.version = newVer;
    if (!dry) fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    report.push('package.json: version 字段');
  }
  return { ok: true, unchanged: false, oldVersion: oldVer, newVersion: newVer, dry: !!dry, report };
}

async function main() {
  const [repoArg, newVer, ...flags] = process.argv.slice(2);
  if (!repoArg || !newVer) {
    console.error('用法: node bump.mjs <repoDir> <newVersion> [--dry]');
    process.exit(1);
  }
  const dry = flags.includes('--dry');
  let res;
  try {
    res = await bump(repoArg, newVer, { dry });
  } catch (err) {
    console.error(err.message);
    process.exit(err.exitCode || 1);
  }
  if (res.unchanged) { console.log('已是目标版本', newVer); process.exit(0); }
  const prefix = dry ? '[DRY] ' : '';
  console.log(`${prefix}bump ${res.oldVersion} -> ${res.newVersion}`);
  res.report.forEach((l) => console.log('  ' + l));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}