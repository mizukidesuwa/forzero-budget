# Contributing to FORZERO: BUDGET

从 `main` 建功能分支。先读 [AGENTS.md](AGENTS.md)，按任务查[源码索引和检查入口](FORZERO-WORK-GUIDE.md#按文件运行检查)。

## 本地检查

使用 Node.js 22，在仓库根目录运行。把示例路径替换为改动的文件，可重复传入 `--file`。

```powershell
npm ci
npm run verify:all -- --file=src/ride/drafting.js --dry-run
npm run verify:all -- --file=src/ride/drafting.js
```

日常回归用 `npm test`。完整发行验收用 `npm run verify:all`，浏览器项目需要 Chrome 或 Edge。硬件预算在有代表性的设备上用 `npm run verify:all -- --hardware` 复验。

## 提交 PR

- 在 CHANGELOG.md 顶部记录实际验证和基线变化。等 Required checks 通过。
- 排除存档、player-data.json、dist-v2/、归档包和调试截图。
