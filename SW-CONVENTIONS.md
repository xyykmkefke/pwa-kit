# 五仓 Service Worker 约定（规范，非强制替换）

> 五仓 SW 结构差异较大（cs2 `CORE+SHELL`、galgame `CORE+DATA`、bangumi `SHELL`、light `SHELL`+按需分片、cyber 走 Vite/VitePWA 生成无手写 SW），且离线策略各不相同。
> **结论：不强行统一为一份代码**（强并会破坏离线策略，风险 > 收益）；此处只固化「应遵循的约定」，各仓 SW 自查、以各自门禁为准。

## 约定
1. **壳资源进预缓存**：HTML / manifest / icon / 字体 / 关键 CSS（如 `styles.css` / `fontfaces.css`）。
2. **按需/懒加载分片不进首屏预缓存**（如 light 的 pyf/rpy/au 索引包），避免首装多下体积。
3. **缓存名带版本号**（`yuc-*-vNN` / `cs2-*-vX` 之类），发版随版本递增；`bump` 或发版脚本负责递增。
4. **offline fallback**：导航请求失败时返回缓存的 `index.html`。
5. **activate 只清本项目缓存**（带 key 前缀守卫，勿清其它站/其它版本无关缓存）。
6. **新增运行时文件必须同步进预缓存清单**——否则离线首开缺文件（light 的 `check-deploy` 已把此设为硬门禁，值得其余仓借鉴）。
7. **跨域大图（封面）必须有上限回收**（LRU / 张数上限），不得无限缓存。
8. 版本/预缓存/图标引用的一致性，以各仓既有门禁（check-version / check-deploy / verify）为准，不强求 SW 代码同构。