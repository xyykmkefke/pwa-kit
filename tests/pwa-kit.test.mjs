// pwa-kit 自测：CSP 门禁与版本 bump 的行为契约。
// 只依赖 node 内置模块，不联网、不起浏览器，因此可在 CI 里稳定跑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkCsp } from "../check-csp.mjs";
import { bump } from "../bump.mjs";

function sandbox() {
  const dir = mkdtempSync(path.join(tmpdir(), "pwa-kit-test-"));
  return {
    dir,
    write(rel, text) {
      const p = path.join(dir, rel);
      writeFileSync(p, text, "utf8");
      return p;
    },
    read(rel) {
      return readFileSync(path.join(dir, rel), "utf8");
    },
    clean() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const html = (csp, body) =>
  `<!doctype html><html><head>` +
  (csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : ``) +
  `</head><body>${body}</body></html>`;

test("checkCsp：没有 CSP meta 时 fatal，不给假 OK", async () => {
  const s = sandbox();
  try {
    s.write("index.html", html(null, "<p>hi</p>"));
    const r = await checkCsp({ root: s.dir });
    assert.equal(r.ok, false);
    assert.match(r.fatal, /未找到 meta Content-Security-Policy/);
    assert.equal(r.inlineCount, 0);
  } finally {
    s.clean();
  }
});

test("checkCsp：内联脚本缺哈希时 ok=false 并报出缺失哈希", async () => {
  const s = sandbox();
  try {
    s.write("index.html", html("default-src 'self'; script-src 'self'", "<script>console.log(1)</script>"));
    const r = await checkCsp({ root: s.dir });
    assert.equal(r.ok, false);
    assert.equal(r.inlineCount, 1);
    assert.ok(r.fails.some((f) => f.includes("内联脚本缺哈希")), r.fails.join(" | "));
  } finally {
    s.clean();
  }
});

test("checkCsp：--write 回写哈希后复检转绿（往返一致）", async () => {
  const s = sandbox();
  try {
    s.write("index.html", html("default-src 'self'; script-src 'self'", "<script>console.log(1)</script><p>x</p>"));
    const first = await checkCsp({ root: s.dir, write: true });
    assert.equal(first.wrote, true);
    assert.equal(first.cspHashes.length, 0, "回写前 meta 里本来没有哈希");
    const second = await checkCsp({ root: s.dir });
    assert.equal(second.ok, true, second.fails.join(" | "));
    assert.equal(second.cspHashes.length, 1);
    assert.match(second.cspHashes[0], /^[A-Za-z0-9+/=]+$/, "回写后应留下 sha256 base64");
  } finally {
    s.clean();
  }
});

test("checkCsp：'unsafe-inline' 与缺 'self' 都算失败", async () => {
  const s = sandbox();
  try {
    s.write("index.html", html("script-src 'unsafe-inline'", "<script>1</script>"));
    const r = await checkCsp({ root: s.dir });
    assert.equal(r.ok, false);
    assert.ok(r.fails.some((f) => f.includes("unsafe-inline")), r.fails.join(" | "));
    assert.ok(r.fails.some((f) => f.includes("缺 'self'")), r.fails.join(" | "));
  } finally {
    s.clean();
  }
});

test("checkCsp：外链脚本不要求哈希，内联事件属性会被抓", async () => {
  const s = sandbox();
  try {
    s.write(
      "index.html",
      html(
        "default-src 'self'; script-src 'self'",
        `<script src="./app.js"></script><button onclick="go()">go</button>`,
      ),
    );
    const r = await checkCsp({ root: s.dir });
    assert.equal(r.inlineCount, 0, "外链脚本不该计入内联数量");
    assert.ok(r.fails.some((f) => f.includes("内联事件属性")), r.fails.join(" | "));
  } finally {
    s.clean();
  }
});

test("bump：dry 只报告不落盘", async () => {
  const s = sandbox();
  try {
    s.write("package.json", JSON.stringify({ name: "x", version: "1.0.0" }, null, 2) + "\n");
    const r = await bump(s.dir, "1.0.1", { dry: true });
    assert.equal(r.ok, true);
    assert.equal(r.dry, true);
    assert.equal(r.oldVersion, "1.0.0");
    assert.equal(r.newVersion, "1.0.1");
    assert.equal(r.report[0], "package.json: 精确替换 1 处");
    assert.match(s.read("package.json"), /"version": "1\.0\.0"/, "dry 模式不得改文件");
  } finally {
    s.clean();
  }
});

test("bump：非 dry 真正改写 version", async () => {
  const s = sandbox();
  try {
    s.write("package.json", JSON.stringify({ name: "x", version: "1.0.0" }, null, 2) + "\n");
    s.write("manifest.webmanifest", JSON.stringify({ name: "x", version: "1.0.0" }, null, 2));
    const r = await bump(s.dir, "1.1.0");
    assert.equal(r.ok, true);
    assert.equal(r.unchanged, false);
    assert.match(s.read("package.json"), /"version": "1\.1\.0"/);
    assert.match(s.read("manifest.webmanifest"), /"version": "1\.1\.0"/);
  } finally {
    s.clean();
  }
});

test("bump：{old}/{new} 占位符按版本替换", async () => {
  const s = sandbox();
  try {
    s.write("package.json", JSON.stringify({ name: "x", version: "2.0.0" }, null, 2) + "\n");
    s.write(
      ".pwabump.json",
      JSON.stringify({ rules: [{ file: "app.json", find: '"v": "{old}"', replace: '"v": "{new}"' }] }),
    );
    s.write("app.json", '{"v": "2.0.0"}');
    const r = await bump(s.dir, "2.1.0", { dry: true });
    assert.equal(r.report[0], "app.json: 精确替换 1 处");
  } finally {
    s.clean();
  }
});

test("bump：同版本直接 unchanged，不做任何替换", async () => {
  const s = sandbox();
  try {
    s.write("package.json", JSON.stringify({ name: "x", version: "3.0.0" }, null, 2) + "\n");
    const r = await bump(s.dir, "3.0.0");
    assert.equal(r.unchanged, true);
    assert.deepEqual(r.report, []);
  } finally {
    s.clean();
  }
});

test("bump：无 package.json 抛 NO_PKG", async () => {
  const s = sandbox();
  try {
    await assert.rejects(() => bump(s.dir, "1.0.0"), (err) => err.code === "NO_PKG" && err.exitCode === 1);
  } finally {
    s.clean();
  }
});

test("bump：规则指向 data/ 时硬拦截（防版本子串误伤数据文件）", async () => {
  const s = sandbox();
  try {
    s.write("package.json", JSON.stringify({ name: "x", version: "1.0.0" }, null, 2) + "\n");
    s.write(".pwabump.json", JSON.stringify({ rules: [{ file: "data/items.json", find: "1.0.0", replace: "1.0.1" }] }));
    await assert.rejects(() => bump(s.dir, "1.0.1"), (err) => err.code === "BLOCKED" && err.exitCode === 2);
  } finally {
    s.clean();
  }
});
