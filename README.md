# pwa-kit · 五仓共享基建（维护减负）

一份跨 cs2 / galgame / bangumi / light-novel / cyber-egg 复用的基建，消除「5 份重复脚本 + 版本多处手改」。

## 组成
- `check-csp.mjs` —— CSP 内联脚本哈希门禁（库函数 `checkCsp` + CLI）。
- `bump.mjs` —— 版本单一源：以 `package.json.version` 为源，按 `.pwabump.json` 白名单规则同步（库函数 `bump` + CLI）。
- `index.mjs` —— 统一入口，re-export `checkCsp` 与 `bump`。
- `templates/ci.yml` —— GitHub Actions 模板（跑各仓 `check`，重 verify 另设 nightly）。
- `templates/README.tpl.md`、`templates/HANDOVER.tpl.md` —— 文档收敛模板。

## 作为库 / submodule 引用（推荐）
本仓含 `package.json`（`type: module`），可整仓作为 git submodule 挂到各前端仓根下 `pwa-kit/`，消除多仓复制漂移。程序内直接 import：
```js
import { checkCsp, bump } from './pwa-kit/index.mjs';   // 或包名 'pwa-kit'
import { bump } from './pwa-kit/bump.mjs';              // 子路径 'pwa-kit/bump'
```
接口签名：
- `checkCsp(opts)` → `{ ok, fatal, fails, inlineCount, cspHashes }`；`opts = { root?, file?, write? }`
  - `root` 解析基准，默认脚本上一级（submodule 场景即宿主仓根）；`file` 默认 `'index.html'`；`write` 是否回写 meta。
- `bump(repoDir, newVer, { dry } = {})` → `{ ok, unchanged, oldVersion, newVersion, dry, report }`；失败抛错，`err.code` 为 `'NO_PKG'`/`'BLOCKED'`。
CLI 用法不变：`node pwa-kit/check-csp.mjs [--file index.html] [--write]`、`node pwa-kit/bump.mjs <repoDir> <newVer> [--dry]`。

## ⚠️ 安全铁律（重要）
**版本号在 `data/*` 文件里大量"巧合出现"（评分/ID 子串）。禁止全仓 `rg`/字符串替换！**
`bump.mjs` 只按 `.pwabump.json` 显式 `rules` 替换，并**硬拦截**指向 `data/ tests/ dist/ node_modules/` 的规则。
接入新仓时，务必先生成精确规则，再 `--dry` 看差异，确认只动了版本字段。

## 接入方法（每仓）
1. 在仓根建 `.pwabump.json`，列出"确实含版本号"的文件与精确匹配串，例如：
   ```json
   { "rules": [
     { "file": "package.json", "find": "\"version\": \"1.9.1\"", "replace": "\"version\": \"1.9.2\"" },
     { "file": "README.md", "regex": "(?m)^(> 版本[:：]\\s*)1\\.9\\.1", "replace": "$11.9.2" },
     { "file": "manifest.webmanifest", "find": "\"version\": \"1.9.1\"", "replace": "\"version\": \"1.9.2\"", "optional": true }
   ] }
   ```
   注：`find`/`replace` 里的版本需随目标版本调整；建议由脚本按 `oldVer→newVer` 生成模板后人工确认。
2. 仓 `package.json` 加：`"bump": "node ../pwa-kit/bump.mjs . "`（或路径指向本 kit）。
3. 先 `node ../pwa-kit/bump.mjs . <newVer> --dry` 核对，再实跑。
4. 跑该仓 `check-version` 验证一致。

## 后续 DRY 化建议
- check-csp / contrast-audit / SW 模板：各仓规则有差异，收敛需逐仓适配验证；建议先抽「公共骨架 + 各仓差异化参数」，灰度替换（一次一仓、跑门禁确认等价）。