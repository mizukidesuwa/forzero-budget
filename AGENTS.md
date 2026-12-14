# FORZERO 开发指导

本文件是仓库内唯一的强制开发指导。FORZERO-WORK-GUIDE.md 只提供源码索引和命令速查。

## 开始任务

1. 先阅读本文件。
2. 按任务范围查阅 FORZERO-WORK-GUIDE.md。
3. 只看 CHANGELOG.md 顶部条目，了解最近改动和已完成的验证。
4. 需要了解玩家功能时再看 README.md。
5. 涉及地图制作或地图资产时，按指南核对 `src/world/assets/index.js` 的当前导出和相关分类模块的参数、依赖。 [地图制作指南](src/world/maps/README.md)
6. 涉及渲染管线、色彩光照、林木/微地景、路面着色或骑手/载具视觉改动时，先查阅 [美术与渲染指南](src/render/README.md)。

除非用户明确要求追溯历史，不要读取 HISTORY.md。

做模型先在仓库根目录用 `node scripts/assets.mjs search 长椅` 和 `node scripts/assets.mjs describe park-bench --json` 查现有实现、调用与测试。只有 `public` ID 能写入地图包。`example <ID> --map` 输出完整示例，`check <ID或地图.json> --json` 实测网格和足迹，`preview <ID或发射器名>` 生成离线三维预览。内部示例和局部变换见[地图制作指南](src/world/maps/README.md#查找和接入地图资产)。

## 当前代码入口

- src/ 保存当前生效源码。
- src/data/ 保存玩法参数、价格、车辆、路面、赛事、车流和环境数据。
- src/runtime/ 装配活动、内容依赖、跨图切换和骑行帧。6.0 的[未来计划](src/runtime/PLAN.md)待维护者审核。
- src/simulation/ 保存共享固定步进与脱离浏览器运行的单车模拟。
- src/ride/ 保存物理、车辆和驾驶状态机。
- src/race/ 保存赛事、AI、幽灵、赛道变体和成绩逻辑。
- src/world/ 保存地图、路网、碰撞查询和场景构建。
- src/world/assets/ 保存可复用的程序化 3D 资产。
- src/render/ 保存 WebGL2 渲染和天气效果。
- src/ui/ 保存 DOM、HUD、设置、车库和存档同步。
- src/online/ 保存客户端联机逻辑，server/ 保存本地服务端、房间/路线规则与启动器模板。
- scripts/ 保存构建、打包、自动驾驶辅助（scripts/lib/drive-path.js）和持续验证脚本。

## 搜索和阅读边界

- 使用 rg，只搜索与任务直接相关的 src/、server/ 或 scripts/ 文件。
- 源码搜索优先限定 *.js、*.py、*.css 和 *-dialog.html。package.json、fixture 和 Markdown 仅在任务需要时定点读取。
- 需要复现历史交付时才查阅 szu-litchi-dev/ride-update/ 或旧地图层。
- 不搜索或整读发行产物和历史文件，包括 game.js、szu-litchi-loop.html、forzero-budget-mobile-*.html、release/、forzero-budget-*、szu-litchi-loop/dist/ 和 HISTORY.md。
- 必须确认产物时，先搜索定位行号，再局部读取不超过 120 行。ride-update/build.py 也遵循此限制。

## 修改原则

- 新增参数和规则放在 src/data/，不要把魔法数字散落在物理、地图或 UI 中。
- 新增可复用的围挡、栏杆、树、街具、路灯、车辆或场景网格时，在 src/world/assets/ 对应分类模块（`trees.js`、`rail-fence.js`、`street-furniture.js`、`lamps.js`、`barriers.js`、`traffic-vehicles.js`、`campus-v220.js`）创建或扩展 emitXxx(spec, dependencies) 形式的纯函数，并在 `src/world/assets/index.js` 统一重导出，不要把同类小件建模再内联堆入地图主文件。资产模块不得读取全局 worldState、消费全局随机流或操作 DOM。
- 新增资产分类或改变共享资产的接入方式时，在同一次改动中核对受影响的地图调用和资产验证，并同步地图制作指南中的相关用法。
- 地图特有逻辑通过地图注册和查询接口接入。独立子系统放在对应模块，由地图主文件或 `src/ui/app.js` 等入口装配。`app.js` 还负责帧循环调度。修改 `app.js` 时，随相关改动增量抽取能通过清晰接口独立维护的逻辑，并运行浏览器验收。
- 已稳定的地图主文件和 src/online/client.js 不做没有收益的强行拆分。
- 客户端与服务端共用的配件、价格、预算、皮肤规范哈希与 `R1` 路线编解码规则集中在 `src/data/tuning-190.cjs` 与 `src/data/shared-rules.cjs`（并由 `verify-hygiene.mjs` 核对双端一致性）；违禁配件成绩不得进入正式存档、勋章或官方影子。
- 维持 `src/` 静态依赖图无强连通循环（由 `verify-hygiene.mjs` Tarjan SCC 检查强约束）。
- 浏览器端和联机服务端保持零第三方运行时依赖。非用户明确要求，不在一级菜单或顶栏新增按钮，新开关放在发车区或二级设置。
- **渐进式 JSDoc 类型检查（`// @ts-check`）**：保持 `jsconfig.json` 中 `"checkJs": false`，不将 `.js` 源码迁移为 `.ts`，也不对旧 WebGL 渲染器、地图主文件或 `src/ui/app.js` 强行开启全局 `checkJs`。
- 新增或大幅修改纯逻辑与契约模块（如 `src/data/`、`src/race/`、`src/ride/` 纯规则、路线/皮肤校验、状态机或协议桥接）时，在文件首行添加 `// @ts-check` 并用 JSDoc（`@typedef` / `@param` / `@returns`）声明公开数据结构与函数签名；修改已开启 `// @ts-check` 的文件时，禁止通过移除 `// @ts-check` 或添加 `@ts-ignore` 绕过类型错误。
- 2.2.0 地图资产优先使用 src/world/assets/campus-v220.js 和 src/data/map-assets.js。旧资产保留为 legacy，纯视觉细节不新增碰撞体。
- 不得通过删除、注释或弱化断言来绕过验证。合法的地图、资产或版本变化要同步检查对应基线，并在更新日志说明原因。

## 运行时开发规范

- **模拟**　实骑和批量模拟共用 `src/simulation/step.js` 与 `PHYSICS_STEP`。离线实例显式传入地图修订对应的查询、载具、配装和冻结环境。单独保存骑手、时间余量和车流。模拟模块不读取 DOM、玩家存档、系统时钟或联机房间，不通过切换全局地图推进另一场模拟。
- **玩法**　独立活动通过 `GameplaySession.register` 登记，先校验再替换，暂停、结果和清理按 `attemptId` 归属。迟到或重复的回调不得影响新局。共享发车规则放在 `src/race/ride-launch.js`。运动阶段和玩法身份分别判断。成绩资格走 `result-policy.js`，个人成绩证据、勋章和写入走 `record-settlement.js`，回放核对尝试编号。保留违禁、挑战、练习、AI、联机和剧情试演隔离。
- **内容与世界**　通过 `src/runtime/content-catalog.js` 解析地图修订、路线和地标。区分已安装与当前选中的修订，异步等待后在使用前重验。地图包沿用既有格式、哈希和安装所有权。旅行在新场景校验、构建和上传成功后释放旧资源。失败恢复旧索引与本地修订，回收已创建的资源。
- **表现**　帧循环保持输入采样、固定物理步、玩法时钟和表现刷新之间的先后顺序。画质、HUD、音效和小地图刷新不得改变计时及成绩。入口负责绑定具体控制器与平台能力。新增跨模块调用优先传入受限接口，不向 `worldState.hooks` 堆入业务规则。
- **验收**　改动以上契约运行 `node scripts/verify-runtime-architecture.mjs`。按影响补充地图、浏览器、存档、联机和性能验收。新玩法需覆盖拒绝、重试、暂停、结束、取消及切换活动。模拟需对拍同一输入下的独立与交错执行。不得用重采基线掩盖重构差异。

## 游戏手机与剧情模式

- 内容作者先读 [剧情包标准](src/world/maps/UGC.md#制作配套剧情) 和 [可导入示例](scripts/fixtures/phone-story.json)。文件格式、作品版本和地图修订分别校验。新行为用 schema 2 的能力声明。外部 JSON 只含数据，文案按纯文本渲染。内置任务由本地注册方校验，作品名称或 ID 不授予权限。
- 手机容器只负责注册、挂载、返回、焦点和清理。新 App 单独写工厂，在装配处注入只读快照或具体操作，返回清理函数。禁止持有完整比赛、世界或存档对象。App 间通过页面导航通信，手机不接管活动或新增物理计时。普通骑行不自动显示日程，只有节点声明 status 时才显示对应提示，收起不改剧情。
- 沿用 career-runner、career-store、GameplaySession 和 content-catalog。现场台词、手机即时选项和可延后邀约区分处理。回复、到达、读档与异步回调核对档案、作品、viewId、attemptId、时限和当前地图修订。读消息、收起、看地点、改道和接任务是相互独立的操作。正式、试演和外部同名包保持隔离。
- 内容特有的日程、联系人、地名、事件和中英文案留在内容模块。工坊只列出注册作品。改动剧情包或手机后，至少用一个非内置包覆盖导入、续档、失效回复和结果分支，并检查桌面与手机离线触屏。涉及开放日程时还要验证全程不开手机的路径和改道取消。验收命令见工程索引。

## 构建和验证

- 按交付物和实际差异划定验收。独立地图包优先使用现有导入格式和标准资产，验本包的导入、资产引用和约定赛线的实际完赛。仅文档、工作流或版本标识变化时，做对应静态检查。
- 模块与检查的对应关系由 scripts/verification-modules.mjs 和 scripts/verification-catalog.mjs 维护。改一个模块时，验其行为、受影响的调用入口与共享契约。修改生效源码后运行 npm run build。可用 `npm run verify:all -- --daily` / `--release-all` / `--hardware` 选择验收档位，或用 `--module=<模块>` / `--check=<检查>` 直达模块或单项。共享构建链或影响无法界定时才扩大到整版回归。
- 复用受测输入和验证条件一致的通过记录。失败先复现和定位，修复后复验失败项及实际受影响的检查。以导入、完赛、协议、预算等可核对的结果记录验收。
- 静态检查与类型门禁运行 `npm run lint` 与 `npm run typecheck`（`tsc -p jsconfig.json --noEmit`）。
- `npm run verify:hygiene` 报告 `src/ui/app.js` 的行数。超过 1700 行时提示复核改动的职责边界，校验继续执行。
- 数据变更用 `node scripts/verify-data.mjs`，共享资产用 `node scripts/verify-assets.mjs`，内置地图用 `node scripts/verify-maps.mjs [szu|ucl|shunde]` 选择受影响的地图。独立地图包使用 `node scripts/verify-map-packages.mjs` 的格式与导入校验，并按本包的赛线验证实跑结果。
- 物理、竞速和确定性改动按需运行 `node scripts/verify-drafting-ai.mjs`、`node scripts/verify-deterministic-race.mjs` 和 `node scripts/verify-esm-parity.mjs`。
- 日常运行时回归读取 `scripts/fixtures/runtime-baseline.json` 中 v2.6.0 发布源码生成的固定快照。`npm test` 与 `npm run verify:all` 均执行 ESM 对拍。刷新基线时，从当时最近一次正式发布标签的干净检出采集快照，审阅差异并在更新日志记录原因。
- 浏览器、存档和联机改动按需运行 `node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs`、`node server/verify.mjs` 和 `node scripts/verify-four-player.mjs`。
- 帧时、输入延迟及浏览器运行内存预算由有代表性的本机或真机验收，记录设备、渲染器和报告。GitHub 托管 CI 的浏览器任务只验功能。地图导入、完赛、存档、触屏和静态几何预算照常检查。
- 性能对照固定优化前的实际工作树、画质、天气和路线。用骑行 rAF 间隔计算 FPS 与尾帧，分开记录主线程回调、GPU 查询、跨图同步采样和进程工作集。静态场景的剔除或上传变更可用 `verify-render-visibility.mjs` 和 `verify-map-assets-perf.mjs --uploads` 核对顺序与资源归属。
- 地图资产改动还要运行 npm run verify:map-assets-perf，并检查 scripts/fixtures/map-assets-2.1.2.json、scripts/fixtures/map-regression.json 与硬件性能基线。
- 正式发行保留 `npm run build:release`、发行归档校验和桌面启动。生效源码的静态检查与类型检查可复用已通过的 PR 结果。标签与包的版本以 package.json、scripts/build.mjs 和 src/index.html 的一致状态为准。

## 发行和存档

- 发行同步时跳过 save/、player-data.json、dist-v2/ 临时内容和旧链调试产物，不覆盖玩家存档。
- 准备公开仓库上传包 `github-upload-<version>/` 时，必须拆分为互不混杂的两部分（优先直接执行 `npm run release:github`）：
  - `github-upload-<version>/repo/`：仅保留推送到 GitHub 主干的纯净工程与文档（根目录 `.editorconfig`、`.gitattributes`、`.gitignore`、`AGENTS.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`FORZERO-ROUTE-SKIN-DESIGN.md`、`FORZERO-WORK-GUIDE.md`、`HISTORY.md`、`LICENSE`、`README.md`、`SECURITY.md`、`eslint.config.mjs`、`jsconfig.json`、`package.json`、`package-lock.json` 与 `.github/`、`src/`、`server/`、`scripts/`）；严格排除 1.x 归档大文件目录（`szu-litchi-dev/` 等）、构建分发包（`forzero-budget-*`、`*.zip`、`forzero-budget-mobile-*.html`、`szu-litchi-loop/dist/`、`dist-v2/`）、`node_modules/`、`legacy/`、`save/`、`player-data.json`、`.openai/`、`__pycache__/`、`chrome-*` 与临时调试产物，且须在 `repo/` 目录内通过 `node scripts/verify-hygiene.mjs` 与 `npm test`。
  - `github-upload-<version>/release-assets/`：仅放挂到 GitHub Releases（`v<version>`）的玩家下载产物与校验清单（`forzero-budget-<version>.zip`、`forzero-budget-windows-x64-<version>.zip`、`forzero-budget-mobile-<version>.html`、`forzero-map-author-kit-<version>.zip`、`scripts/build-manifest.mjs` 登记的地图包 JSON、`SHA256SUMS.txt`、`MANIFEST.json`、`RELEASE-NOTES.md`），确保压缩包不含 `save/` 或 `player-data.json`，并核对 SHA-256 与 `SHA256SUMS.txt` 一致。
- 升级版本号并生成上传包时，同步保持 `README.md` 顶部的「直接下载游玩（玩家入口）」指向 GitHub Releases（`v<version>`）。
- 旧版 szu-litchi-dev/ride-update/build.py 仅用于明确要求的 1.x 历史交付复现。
- 维护旧链时保留 rounds/drive-path.js，不在 ride-update/ 残留手机单文件、截图或调试脚本。阶段产物验收后清理失效的 dist-v2/ 临时内容。
- 向公开仓库同步前检查 remote 和暂存清单。

## 收尾

- 完成代码修改并通过验证后，在 CHANGELOG.md 顶部的 Unreleased 或当前版本条目记录改动、核心路径、验证命令以及是否更新基线。
- 新增源码目录、玩法模块或验证脚本时，同步更新 FORZERO-WORK-GUIDE.md 的索引。
- 记录结论和实际验证，不写失败日志、临时调试过程或大段命令输出。

## 栖霭湖山道同步

华南的栖霭湖山道在 `v2.6.6`（`031cf5e`）基线上接入。同步时保留地图及其挂接。

- 地图源码位于 `src/world/maps/shunde2.js`、`src/world/maps/shunde2/` 和 `src/data/shunde2-road.js`，虚构地名和双语文案集中在 `src/data/shunde2-places.js`。门楼、湖心雕塑、远景和双塔发射器位于 `src/world/assets/{park-gate,lake-sculpture,park-backdrop,pagodas}.js`，从资产索引导出。地图键为 `shunde2`，四条赛线沿用 `shunde2-loop-3:` 成绩前缀。原版 `shunde` 使用自己的地图和成绩键。
- 核对世界注册、场景上传、碰撞与高程、碎石物理、风场、计时与闪送、导览与旅行、勋章与好友影子、中英文、联机和测试导出。联机和路线代码共用客户端与服务端的地图资料。栖霭湖山道的局域网房间使用固定赛道。
- `scripts/fixtures/runtime-baseline.json` 的课程快照共 **24 条**。上游的 20 条来自 v2.6.0 的发布快照，另外 4 条来自 fork 的 b5 基线。同步后按目标版验证并记录合法差异。
- 栖霭湖山道随主线正式版交付。3.0.0 已完成合流。后续随主线版本更新，保持地图修订、成绩前缀和存档迁移入口兼容。桌面、手机、服务端说明和包名从同一正式版本生成。
- 必需门禁包括 `npm run lint`、`npm run typecheck`、`npm run build` 和 `node scripts/verify-shunde2.mjs`。改动面较大时运行 `npm run verify:all`，并用 `node scripts/verify-four-player.mjs --shunde2` 验证新图联机。
- 本地归档 `szu-litchi-dev/`、构建目录 `dist-v2/` 和玩家存档 `save/` 留在本机。
