# FORZERO 开发指导

本文件是唯一强制指导。6.0 沿用 JS 和自研 WebGL2，5.x 只作对照。先按任务查[工程索引](FORZERO-WORK-GUIDE.md)。玩家功能查 [README](README.md)，决策查[架构规划](src/runtime/PLAN.md)，回归、兼容和发行查 [CHANGELOG](CHANGELOG.md)。

## 阅读范围

用 rg 定向查 src/、server/、scripts/ 的 JS、Python、CSS 和 *-dialog.html，按需读配置、夹具和文档。未经明确要求不读 HISTORY.md、旧地图层和 szu-litchi-dev/。不搜索或整读 game.js、szu-litchi-loop.html、手机单文件、release/、forzero-budget-*、szu-litchi-loop/dist/ 和旧链 ride-update/build.py。确需确认产物先定位行号，最多读 120 行。

## 修改原则

- 新增或大改纯规则、状态机和协议时用 JSDoc 定义公开契约。未纳入 [lint](eslint.config.mjs) 的这类模块也要在首行写 `// @ts-check`。不得移除检查、压制类型错误、弱化断言或重采基线掩盖差异。
- 参数与两端共享规则放 src/data/。跨模块传受限接口。入口只装配和调度，业务不放 worldState.hooks。改 src/ui/app.js 按职责增量抽取并验浏览器。地图和联机大文件按收益拆分。界面按玩家路径验窗口、全屏和触屏。

## 按任务查阅

- 地图先读[地图指南](src/world/maps/README.md)和分类参数，建模、地图包与资产验收按[查找、建模与验收](FORZERO-WORK-GUIDE.md#查找建模与验收)。改渲染或外观先读[美术指南](src/render/README.md)。
- 模拟、玩法和跨图先查[运行时与模拟](FORZERO-WORK-GUIDE.md#52-运行时与模拟)，栖霭湖另查[挂接与验收](FORZERO-WORK-GUIDE.md#栖霭湖山道迁移与验证)。
- 手机与剧情先读[剧情标准](src/world/maps/UGC.md#制作配套剧情)，按[手机与工坊](FORZERO-WORK-GUIDE.md#游戏手机与剧情工坊)验桌面与离线触屏。

## 验收与收尾

- [按文件选测](FORZERO-WORK-GUIDE.md#按文件运行检查)，补验调用入口和共享契约。源码跑 lint、typecheck、build，运行时加 runtime-architecture。仅文档、工作流或版本标识做相应静态检查。共享构建链或影响不明时扩大回归。
- 按[验证摘要](FORZERO-WORK-GUIDE.md#验证摘要)取结果。性能和基线变更按[性能对照](FORZERO-WORK-GUIDE.md#性能对照)。验后在 CHANGELOG.md 顶部记路径、命令、结果及基线变化原因，不写调试过程。新增目录、玩法或验证脚本同步索引。
- [发行与存档](FORZERO-WORK-GUIDE.md#发行与存档)按白名单导出。公开同步前执行维护者流程，核对 remote 和暂存清单。不得覆盖或上传 save/、player-data.json、旧链归档、调试和临时构建。
