# FORZERO 开发指导

本文件是唯一强制指导。先读本文件、[工程索引](FORZERO-WORK-GUIDE.md)相关行和 CHANGELOG.md 顶部。涉及玩家功能再读 README.md。6.0 计划待审核。

## 阅读范围

用 rg 定向查 src/、server/、scripts/ 的 JS、Python、CSS 和 *-dialog.html，按需读配置、夹具和文档。未经明确要求不读 HISTORY.md、旧地图层和 szu-litchi-dev/。不搜索或整读 game.js、szu-litchi-loop.html、手机单文件、release/、forzero-budget-*、szu-litchi-loop/dist/ 和旧链 ride-update/build.py。确需确认产物先定位行号，最多读 120 行。

## 修改原则

- 保持 JS。新增或大改纯规则、状态机和协议时首行写 `// @ts-check`，用 JSDoc 定义公开契约。不得移除检查、压制类型错误、弱化断言或重采基线掩盖差异。
- 参数和两端共享规则放 src/data/。跨模块传受限接口。入口只装配和调度，不向 worldState.hooks 塞业务。改 src/ui/app.js 按职责增量抽取并验浏览器。稳定的地图和联机大文件按收益拆分。界面改动按玩家操作路径验收，覆盖窗口、全屏和触屏。

## 按任务查阅

- **地图与美术**　先读[地图指南](src/world/maps/README.md)和分类参数。建模先跑 `node scripts/assets.mjs search 长椅` 和 `node scripts/assets.mjs describe park-bench --json`。优先复用分类资产，保留 legacy。地图包只用 public ID，纯装饰不加碰撞。走注册和查询，改共享接入同步调用、测试与指南。改渲染或外观先读[美术指南](src/render/README.md)。
- **模拟与玩法**　查[运行时索引](FORZERO-WORK-GUIDE.md#52-运行时与模拟)。实骑与独立模拟共用步进，显式传修订查询、车、冻结环境，独立与交错执行对拍。活动用 GameplaySession.register，异步和清理核对 attemptId。新玩法覆盖拒绝、重试、暂停、结束、取消、切换和成绩隔离。
- **跨图**　区分已安装和已选修订，异步后重验。上传成功才释放旧场景，失败恢复索引和修订并回收临时资源。保留包格式、哈希、安装所有权、[栖霭湖挂接](FORZERO-WORK-GUIDE.md#栖霭湖山道迁移与验证)、成绩键与存档迁移。
- **手机与剧情**　先读[剧情标准](src/world/maps/UGC.md#制作配套剧情)与[外部示例](scripts/fixtures/phone-story.json)。外部包只含数据和纯文本，权限由本地授予。App 只收快照和操作。读消息、收起、看地点、改道、接任务互不代办。验[桌面与离线触屏](FORZERO-WORK-GUIDE.md#游戏手机与剧情工坊)的外部导入、续档、失效回复、分支和开放日程。

## 验收与收尾

- [按文件选测](FORZERO-WORK-GUIDE.md#按文件运行检查)，补验调用入口和共享契约。源码跑 lint、typecheck、build，运行时加 runtime-architecture。仅文档、工作流或版本标识做相应静态检查。共享构建链或影响不明时扩大回归。失败先定位再复验，仅复用同输入同条件的通过记录。
- 地图资产验 map-assets-perf 和几何、硬件基线。独立地图包验导入、资产与约定赛线完赛。栖霭湖同步跑 verify-shunde2，大改跑整版与 verify-four-player --shunde2。性能用同机同场景、优化前工作树和骑行 rAF 对照，分记主线程、GPU、切图和进程内存。托管浏览器只验功能。
- 刷新基线用最近正式标签的干净检出，审阅合法差异。验后在 CHANGELOG.md 顶部记路径、命令、结果和基线变化原因，不写调试过程。新增目录、玩法或验证脚本同步工程索引。

## 回归规则与执行机制

| 规则 | 执行机制 |
| --- | --- |
| 按文件选测时，验证入口和工作流也可能属于业务模块 | 在 `scripts/verification-modules.mjs` 声明归属，`planVerification` 合并检查，`node scripts/verify-ci-scope.mjs` 验源码与发行计划 |
| 无可比基线或路径未登记时，扩大检查范围 | `scripts/ci-scope.mjs` 汇总模块的 `source` 与 `windows`，`scripts/verification-catalog.mjs` 汇总 `release`，`node scripts/verify-ci-scope.mjs` 核对覆盖范围和执行平台 |
| 区分 AI 战术和车流干扰的测试条件 | `scripts/verify-drafting-ai.mjs` 的 `startTactics` 固定空路与碰撞，`measureWakeStep` 对照尾流内外，`node scripts/verify-all.mjs --skip-build --check=drafting-ai` 验证 |
| 触屏自动降档时区分渲染区域与画布尺寸 | `scripts/lib/display-resolution-check.mjs` 记录 WebGL 放大区域，`node scripts/verify-all.mjs --skip-build --check=browser` 核对实际分辨率及恢复 |

## 发行和存档

用 package.json 和 version 钩子同步下载与存档兼容。正式版保留 build:release、归档和桌面启动验收，可复用同源码 PR 静态检查。`npm run release:github` 按白名单导出 repo/ 与 release-assets/，核对隔离测试、SHA-256、附件与压缩包。不得覆盖或上传 save/、player-data.json、旧链归档、调试和临时构建。仅明确复现 1.x 时用旧链，保留 rounds/drive-path.js，验后清理阶段产物。公开同步前核对 remote 和暂存清单。
