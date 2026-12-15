# FORZERO: BUDGET（有限竞速：地贫线）开发速查

本文档是源码、构建和验证的按需索引，不是第二份开发规则。规则只看仓库根目录的 AGENTS.md。

### 触屏旅行与资源回收 · 5.7.1

- `src/core/sign-source.js` 保存路牌绘制参数，`src/render/mesh-resources.js` 按来源管理纹理。触屏宽度上限在 `src/data/display-resolution.js`。旅行目的地预加载见 `src/ui/medal-travel.js`。切图顺序和失败回滚见 `src/runtime/world-lifecycle.js`。
- 运行 `node scripts/verify-whut-browser.mjs --build=dist-v2 --platform=mobile --memory` 或 `npm run verify:all -- --check=touch-travel`，覆盖三倍像素密度的竖屏出发、深大与武理往返、横竖屏切入广工和郑大、大地图缩放定位和栖霭湖按需加载。检查画布复用、纹理释放和 WebGL 错误。浏览器报告的堆和缓冲区采样不能代替 iPhone 真机进程测量。

### 游戏手机与剧情工坊 · 5.7.0

- [剧情包作者指南](src/world/maps/UGC.md#制作配套剧情) 与 [深大示例](scripts/fixtures/phone-story.json)。src/ui/phone/shell.js 管页面和清理，install.js 装配受限接口，ride-apps.js、story-apps.js 实现仪表、地图、消息及日程。src/ui/ride-status.js 显示节点声明的提示。样式见 src/styles/phone.css。
- src/race/story-package.js、story-mail.js、career-runner.js、career-store.js 校验内容、投递消息和结算。src/ui/story-workshop.js、story-presentation.js、story-visit.js 接入内置作品、外部文件、双界面与到达任务。武理时间与来信见 src/data/whut-agenda.js，手机投影和回复见 src/ui/whut-phone.js。
- 执行 node scripts/verify-phone.mjs 和 node scripts/verify-phone-browser.mjs --build=dist-v2，后者追加 --story 验实际导入或 --ucl 验更换地图。--platform=mobile 使用触屏模拟。node scripts/verify-whut-browser.mjs --build=dist-v2 --paths 验不看手机骑到、错过、改道、跨日和工坊隔离，--changed 验原地点、群消息和课表同时变更。

### 武汉理工大学 · 武理的一天

- [勘图、取景和上下层](src/world/maps/campus-plan/WHUT.md) 对应 `src/data/whut.js`、`src/world/maps/whut.js`、`src/world/maps/campuses/underpass.js` 及 `src/world/assets/{whut-landmarks,underpass}.js`。常规多人、挑战和工坊共用 `src/data/maps.cjs`。车群与临时事件沿用 `commute.js` 和 `traffic-sites.js`。
- `src/data/whut-day.js` 维护剧情包、游戏周、站点与作息，`whut-english.js` 维护英文消息。`src/ui/whut-day.js` 和 `src/styles/whut.css` 负责入口、到点、暂停与续玩。`src/world/school-shuttle.js` 采样运营线路，`school-directions.js` 从工坊路网计算引导。
- `node scripts/verify-whut.mjs` 验四周排程、12 对有向站点以及 25 处减速带的网格、双向与四车型响应。`node scripts/verify-campuses.mjs --whut` 验双层实骑、全校往返与六赛，可分开追加 `--activities`、`--generated`、`--opponents`。浏览器另加 `--browser --build=dist-v2/whut2-preview`，按目的选 `--exchange`、`--views`、`--transfer` 或 `--platform=mobile`。
- `node scripts/verify-whut-browser.mjs` 默认读取隔离预览。可选 `--platform=mobile` 测触屏，`--day` 跑至次日，`--skip` 跳过首程校车，`--branches` 验取消、读档、迟到、自习、换图与替换活动，`--english` 验英文，`--memory` 验连续换图。用 `--build` 与 `--out` 指定构建和证据目录。
- `FORZERO_RELEASE_DIR` 指向预览内 desktop，运行 `node scripts/verify-four-player.mjs --campus=whut --course=morning --drive --rush --network-only`。性能入口 `node scripts/verify-player-performance.mjs --map=whut --traffic=rush --hardware --section=morning,924`，用 `FORZERO_BUILD_DIR` 指向预览。

- 第二轮用 `npm run build -- --pages --out=dist-v2/whut2-preview` 隔离出包。`whut-grounds.js` 布置停车、街具、林荫和城市远景，发射器在 `src/world/assets/whut-street.js`。彩蛋的定向车流用 `src/data/commute.js` 的 schoolRush 和 schoolFlow。事件前置条件与日记在 `src/data/whut-events.js`。`src/data/whut-messages.js` 负责按里程、时段和地点投递，保存本日已见消息，处理闲聊和邀约。`src/ui/whut-board.js` 提供路上事件的规则提示和现场回复。街机对应 `src/{data,render,ui,world/assets}/whut-arcade.js`，站姿在 `src/ride/models.js` 的 standingRider。
- `verify-whut-browser.mjs` 追加 `--moving` 实测行驶中打开课表、近站上车和变更行程，`--bump` 实测博学楼前路低速起伏与高速落地，`--chat` 实测骑行中收到闲聊、直接回复及消退，`--parcel` 核对邀请、未读续玩、拒绝、直接骑远及到站揭晓，`--open` 实测跨日及跨周，`--arcade` 测过场和恢复，`--public` 验公共照明。指定测试用 `WHUT_ENCODER` 为本地 FFmpeg 路径后，`--arcade` 同步输出画面，`--film` 录南湖到西院两段校车。运行游戏不依赖编码器。`node scripts/verify-whut-motion.mjs` 采集双洞运动，`--before` 指向旧试玩，`--matrix` 加双向、晴雨夜和镜头，另加 `--mobile` 验触屏视口。
- 5.6.2 的自由骑行和彩蛋共用 `src/world/school-shuttle.js` 的站亭、停靠点判定与线路采样，以及 `src/ui/whut-day.js` 的上车按钮和乘车流程。自由乘车由 `campus-shuttle` 管理暂停、退出和切换活动。剧情乘车沿用原任务。
- 运行 `node scripts/verify-whut-browser.mjs --free-shuttle --build=dist-v2/whut-5.6.2 --out=dist-v2/whut-5.6.2-checks` 验证默认关彩蛋时的四站换乘、站亭侧上车、暂停、退出及存档隔离。加 `--platform=mobile` 验触屏。
- 第二轮验收记录在 `dist-v2/whut2-evidence`。完成对应测试并归档各平台的原始 JSON、截图、灯光采样及本机运行日志后，`node scripts/build-whut-preview.mjs` 用 `scripts/fixtures/whut-play.html` 整理本地交付。`node scripts/verify-whut-browser.mjs --play` 核对页面、链接、地图入口及彩蛋，追加 `--platform=mobile` 核对手机。

### 地图制作与渲染

- [场景内存和实骑对照](src/render/scene-performance.md) 记录 5.7.1 工作树对照、硬件口径和复测命令。用 `node scripts/compare-scene-queries.mjs --baseline=<包含 src 的对照源码根目录>` 交错测试深大、栖霭湖的镜头和高程，核对几何与采样摘要。浏览器两版对拍另用 `scripts/compare-ride-rendering.mjs`，可选武理和 `--uncapped` 压力测试。
- `src/core/mesh-channels.js` 负责只读网格的分属性存储和展开。`src/world/mesh-surface.js` 索引原始位置，`src/render/bounds.js` 接手独占的场景缓冲，`src/render/static-vertices.js` 按 GPU 实际读取的属性合并顶点。`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 分开统计原布局和实际顶点字节，并按近远景索引逐项核对。

新地图的场景、危险区、固定赛道、路线码和验收步骤见 [地图制作指南](src/world/maps/README.md)。每周挑战的路网输入、通用引擎边界和复验步骤见 [每周挑战接入规范](src/world/maps/README.md#每周挑战接入规范)。WebGL2 渲染管线、风格化色彩光照与核显预算见 [美术与渲染指南](src/render/README.md)。

郑州大学主校区与广东工业大学大学城校区的[分阶段制作计划](src/world/maps/campus-plan/README.md)、[任务交接](src/world/maps/campus-plan/TASKS.md)和[验收清单](src/world/maps/campus-plan/VERIFY.md)供新地图开发使用。详见[本地交付记录与复验命令](src/world/maps/campus-plan/DELIVERY.md)。

- [实景依据与校准](src/world/maps/campus-plan/SURVEY.md)关联底图和代码节点。`src/data/{gdut,zzu,campus-survey}.js` 维护校区数据，`src/data/campus-english.js` 维护译名，`src/world/maps/{gdut,zzu}.js` 从 `campuses/` 装配路面、查询和赛道。
- [双校林坡](src/world/maps/campuses/upland.js) 负责网格高程、双向计时和爬升。碎石面与林木在 `campuses/grounds.js`，叠瀑在 `src/world/assets/water-basin.js`。用 `node scripts/verify-four-player.mjs --campus=zzu --course=houshan-trail --drive --network-only` 实跑指定固定赛，广工换成 `--campus=gdut --course=grove-crossing`。
- 执行 `node scripts/verify-campuses.mjs` 及构建后的 `node scripts/verify-campuses.mjs --browser`，报告默认写入 `dist-v2/campus-evidence/`。同脚本 `--generated` 检查工坊与种子，`--opponents` 跑四车与 AI，`--activities` 经 `scripts/lib/campus-activities.mjs` 测活动、场景恢复和成绩。
- `scripts/lib/campus-browser.mjs` 辅助三端验收，`--browser --exchange` 另验两校上传失败恢复、好友对战、双车复盘和闪送标记，`--browser --transfer` 用独立浏览器档将三类反向路线从桌面版导入手机离线版，`--browser --views` 按分区截图。`--browser --platform=mobile` 验离线版，`--platform=pages` 使用 `npm run build -- --pages` 生成的页面。
- 四人实跑用 `node scripts/verify-four-player.mjs --campus=gdut --route-kind=network --drive --network-only`，学校可换 `zzu`，来源另有 `fixed`、`seed`。`node scripts/verify-budget-browser.mjs --campus=gdut` 实测独立存档预算挑战，`node scripts/verify-player-performance.mjs --map=zzu --section=meihu,59 --hardware --desktop-only --require-target` 复验指定路段。两者都能切换为另一校。

## 查找、建模与验收

| 任务 | 入口 | 命令 |
| --- | --- | --- |
| 按中文、英文、功能找已有代码 | [命令行](scripts/assets.mjs)、[从源码索引](scripts/lib/asset-index.mjs)、[内部示例](scripts/lib/asset-examples.mjs) | `node scripts/assets.mjs search 接地`、`node scripts/assets.mjs describe emitLeapingCarp --json` |
| 生成一个可导入的示例地图 | [初始化](src/data/asset-examples.js)、[包内资产装配](src/world/map-package-scene.js)、[作者指南](src/world/maps/UGC.md) | `node scripts/assets.mjs example campus-portal --map` |
| 组合、碰撞与曲面 | [局部坐标](src/world/assets/local-model.js)、[截面与缓存](src/world/assets/sections.js)、[用法](src/world/maps/README.md#查找和接入地图资产) | `node scripts/assets.mjs example localModel`、`node scripts/assets.mjs example loftRings` |
| 生成可离线打开的单模型页面 | [生成器](scripts/lib/asset-preview.mjs)、[作者预览](src/ui/asset-preview.js)、[共享 WebGL2 网格](src/render/preview-mesh.js) | `node scripts/assets.mjs preview emitLeapingCarp`、`node scripts/verify-map-author-editor.mjs` |
| 无画面检查几何、接地、通行 | [几何报告](src/ui/asset-inspection.js)、[结构诊断](src/ui/asset-structure.js)、[测试场景](scripts/lib/asset-probes.mjs)、[目录回归](scripts/verify-asset-authoring.mjs) | `node scripts/assets.mjs check all --json`、`node scripts/verify-asset-authoring.mjs` |

## 5.5.0 动态校园

- 入口为 src/world/traffic.js。src/data/traffic-session.js 分隔种子与成绩，src/world/environment.js 捕获预览，src/race/ride-launch.js 在校验发车后抽取随机号。房间由 server/room-rules.cjs 统一时段和种子，协议 v6。无版本前缀的原局沿用原时刻表。已记录的环境与成绩证据保留完整种子。
- src/data/campus-events.js 配置预告、互斥、让行、占道和可通行宽度。src/world/maps/campuses/traffic-sites.js 声明道路和可选转向。src/world/traffic-timetable.js、campus-events.js、traffic-priority.js 建立可直接查询的停车、绕行、车群和让行时间表。src/render/traffic.js 只预测来车提示，不参与物理判定。
- node scripts/verify-dynamic-campus.mjs 验两校七个时段、时刻表、索引、关闭、重开与四条开碰撞赛线。构建后用 node scripts/verify-traffic-sight.mjs 检查桌面及离线触屏输入，保存晴、雨、夜各交会时刻的画面。对比脚本增加 --traffic=rush --traffic-seed=dc1-1-77，可配合 --course=yuanhe --start=255 或 --course=outer-ring --start=1570。旧构建把相同输入读为普通种子。
- 联机按 node scripts/verify-four-player.mjs --campus=zzu --route-kind=network --long --drive --rush --network-only 核对四端在相同比赛时刻的车辆空间位置。回归包括 verify-data、verify-ride-controls、verify-deterministic-race、verify-personal-results、verify-replay-record、verify-campuses 和 verify-map-assets-perf --uploads。

## 生效源码索引

### 5.2 运行时与模拟

| 任务 | 入口 | 定向验证 |
| --- | --- | --- |
| 发车与追捕 | `src/race/{ride-launch,chase-activity,gameplay-session}.js` 分别负责发车快照、影子追捕和本局生命周期 | `node scripts/verify-chase-blind.mjs`、`node scripts/verify-browser.mjs` |
| 成绩与回放 | `src/race/{result-policy,record-settlement,time-trial}.js`、`src/replay/timed-replay.js` | `node scripts/verify-personal-results.mjs`、`node scripts/verify-replay-record.mjs` |
| 独立模拟 | `src/world/simulation-world.js` 保留当前修订查询，`src/simulation/{step,ride}.js` 提供 120 Hz 步进和单车实例。`scripts/compare-loadouts.mjs` 使用此接口 | `node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-esm-parity.mjs` |
| 内容与旅行 | `src/core/content-identity.js`、`src/runtime/{content-catalog,travel-activity,world-lifecycle}.js` 负责修订键、玩法依赖与切图回退 | `npm run verify:all -- --module=content-catalog` |
| 帧调度 | `src/data/frame-timing.js`、`src/runtime/ride-frame.js`、`src/ui/presentation-updates.js` 分开推进模拟和刷新视图 | `npm run verify:all -- --module=runtime-architecture` |

[6.0 未来计划](src/runtime/PLAN.md)待审核。当前版本保留驾驶规则 v6、已有地图包和持久化格式。

### 其他生效入口

| 入口 | 依赖 | 定向测试 |
| --- | --- | --- |
| `src/entry.js`、`src/debug-bridge.js`、`src/test-exports.js` | `src/ride/`、`src/world/`、`src/data/`、`scripts/lib/drive-path.js` | `npm test`、`node scripts/verify-esm-parity.mjs` |
| `src/ui/language.js`、`src/ui/presentation-text.js`、`src/data/english-text.js` | 设置语言选择、界面词条和动态文案。翻译应用于界面与俯视地图文字。路线身份、记录键及场景招牌沿用原数据 | `npm run verify:hygiene`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --drive` |
| [界面开发](src/ui/README.md)、`src/ui/control-groups.js`、`src/ui/course-trace.js`、`src/ui/projected-labels.js`、`src/styles/{launch,results,route-map}.css` | 发车、赛道概要、结算和路线图，中英文及触屏布局 | `node scripts/verify-ui.mjs --screenshots` |
| [骑手皮肤](FORZERO-ROUTE-SKIN-DESIGN.md)、`src/data/rider-skin-prompt.js`、`scripts/lib/rider-skin-{authoring,previews}.mjs`、`scripts/fixtures/rider-skin-reference.mjs` | 提示词、参考模型、预算和关节验证。预览需先构建，可追加多个 `--sample=<回复文件>` 检查四肢绑定 | `node scripts/verify-rider-skins.mjs --desktop=dist-v2/desktop --previews=dist-v2/skin-previews` |
| `src/ui/app.js`、`friend-duel.js`、`medal-travel.js`、`workshop-ui.js`、`workshop-loadouts.js`、`race-review-ui.js`、`settings-dialog.js` | 主舞台、模块装配与帧循环调度、友人对战弹窗、勋章/站点旅行与海拔图、车库/预算/四载具自定义配装槽/皮肤导入 UI、赛段复盘与单练控制、二级设置面板 | `npm run build`、`npm run verify:hygiene`、`node scripts/verify-browser.mjs` |
| `src/data/interface.js`、`src/ui/hud-controls.js`、`src/render/ride-camera.js` | 共用驾驶仪表（车速、路况、坡度、抓地、技能与状态）、HUD / 触屏按钮缩放、全屏视角控制与三档镜头 | `node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs` |
| `src/ui/drive-input.js`、`src/ride/control-state.js`、`src/data/ride-controls.js` | 键盘两段转向、原生标准手柄与触屏 120 Hz 转向轴、四车型底盘配置（`vehicleHandling`）、过弯与雨战摩擦圆物理及切向擦墙。当前驾驶规则为 `ride-controls-v6` | `node scripts/verify-ride-controls.mjs`、`node scripts/verify-browser.mjs` |
| `scripts/compare-loadouts.mjs` | 两条走线使用相同预算，分别模拟外侧入弯和晚刹切弯。比较各槽位换件后能达到的最快用时，统计完赛数和压草距离。只使用内存存档，不提交成绩。 | `node scripts/compare-loadouts.mjs shenbu-climb ebike 400 day`，依次传入赛道 ID、车型、预算、天气。用 `--keyboard` 对比键盘转向并在轮椅直道使用爆发，可加 `--json` 查看全部配装及未完赛检查点。 |
| `src/data/surfaces.js`、`src/ride/physics.js`、`src/data/parts.js`、`src/ride/vehicles.js` | 压草缓冲按驱动轮此前的铺装或碎石限速过渡。`grassSlowdownScale` 在连续压草 2～8 米之间逐步增加超速阻力，轮胎和避震影响实际减速。四车合规配装逐一核对草地、碎石和铺装极速 | `node scripts/verify-ride-controls.mjs`、`node scripts/verify-data.mjs`、`node scripts/generate-tai-tam-tuk.mjs --check` |
| `src/ride/ride-feedback.js`、`src/ride/models.js`、`src/ui/audio.js` | 车辆与骑手姿态、路面细振、路面声和擦胎声读取骑行状态 | `node scripts/verify-ride-controls.mjs`、`node scripts/verify-ride-audio.mjs` |
| `src/ui/scene-hud.js`、`src/ui/race-hud.js`、`src/ui/mode-hud.js`、`src/styles/hud-compact.css` | 骑行时的计时与任务、导航与警告、阶段提示共用布局与渲染入口。玩法模块提供显示状态 | `node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs` |
| `src/data/vehicles.js`、`parts.js`、`surfaces.js`、`src/ride/loadouts.js` | `src/ride/vehicles.js`、`physics.js` 组装四车型五槽调校，并维护四载具 4 槽自定义配装契约与存档持久化（`loadouts.js` 已启用 `// @ts-check`）。动力车技能槽只作用于原车技能，火箭沿用独立短爆发 | `npm run typecheck`、`node scripts/verify-data.mjs`、`node scripts/verify-browser.mjs` |
| `src/data/shared-rules.cjs`、`server/shared-rules.cjs` | 联机捉人、路线规则/R1 编解码、路网快照与皮肤校验/规范哈希单源真源（双端复用） | `npm run lint`、`node scripts/verify-data.mjs`、`node server/verify.mjs` |
| `src/data/maps.cjs`、`src/world/registry.js`、`src/world/scene-builder.js`、`src/data/courier-sites.js` | 双端共用地图目录、修订绑定的底图与高程、稳定闪送地标和旧发现进度映射 | `node scripts/verify-map-registration.mjs --browser`、`node scripts/verify-maps.mjs harbor`、`node scripts/verify-map-assets-perf.mjs --harbor` |
| `scripts/generate-tai-tam-tuk.mjs`、`src/world/maps/packs/tai-tam-tuk.json` | 香港随游戏默认注册，`src/entry.js` 载入同一份地图，由 `src/world/map-packages.js` 区分随附与玩家安装的修订。检查四线双向完赛。去掉 `--check` 重新生成地图包。发行附件与作者套件共用 `scripts/build-manifest.mjs` | `node scripts/generate-tai-tam-tuk.mjs --check`、`node scripts/verify-map-packages.mjs --browser-case=published` |
| `src/data/map-authoring.js`、`src/world/map-package-format.js`、`src/world/map-package-scene.js`、`src/world/map-packages.js`、`src/ui/map-package-controls.js` | 地图内容包、公开资产目录、同修订保存恢复、两步确认删除与延迟卸载、导入后的旅行和骑行 | `node scripts/build-map-author-kit.mjs`、`node scripts/verify-map-packages.mjs --browser` |
| `src/ui/map-workshop-editor.js`、`src/ui/map-author-editor.js`、`scripts/build-map-author-kit.mjs` | 游戏内工坊与作者套件共用离线摆放器。地图数据在页面加载后传入。保存走地图包校验和安装流程，导出与删除按本机地图 ID 和修订号执行 | `node scripts/verify-map-packages.mjs --browser-case=published`、`node scripts/verify-map-author-editor.mjs` |
| `src/ui/map-author-editor.{html,js}`、`server/map-packages.mjs`、`src/online/map-package-transfer.js` | 单文件 2D 作者摆放器，房主地图下发、客机临时登记和 SHA-256 核对 | `node scripts/verify-map-author-editor.mjs`、`node scripts/verify-map-packages.mjs` |
| `src/ui/workshop-skin-{import,preview}.js`、`src/render/workshop-preview.js` | SkinModelSpec 字段定位、车库动作预览与保存应用 | `node scripts/verify-rider-skins.mjs`、`node scripts/verify-browser.mjs` |
| `src/data/map-authoring.js`、`src/world/assets/{quarry-block,industry}.js` | 作者套件目录、切石料块、岩壁、工业与水工构件。`scripts/fixtures/deck-contract.mjs` 只用于双层道路与剧情回归。 | `node scripts/verify-map-packages.mjs --browser`、`node scripts/verify-map-author-editor.mjs`、`node scripts/verify-release-staging.mjs` |
| `src/ui/story-workshop.js`、`src/ui/career-runtime.js`、`src/race/story-package.js` | 外部剧情导入、依赖校验、计时任务预算、正式和试演进度 | `node scripts/verify-career.mjs`、`node scripts/verify-career-browser.mjs` |
| `src/data/routes.js`、`src/race/seed-code.js`、`src/race/route-code.js`、`src/race/route-key.js`、`src/race/route-validation.js` | 版本化 fixed/seed/network RouteRef、R1 编码、网络 revision/边链校验、canonical key、路线几何指纹和环境键（`seed-code`/`route-code`/`route-key` 已启用 `// @ts-check` + JSDoc 契约） | `npm run typecheck`、`node scripts/verify-data.mjs`、路线编码回环和网络重建探针 |
| `src/world/route-resolver.js`、`src/world/route-builder.js`、`src/world/road-network.js`、`src/world/seed-courses.js`、`src/ui/map-controls.js`、`src/ui/seed-dialog.js`、`src/ui/app.js` | fixed/seed/network `R1...` 路线导入、地图点选道路建线、道路边路线重建、方向/圈数变体和联机身份 | `npm run build`、`node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-browser.mjs` |
| `src/data/rider-skins.js`、`src/ride/rider-skin.js`、`src/ride/models.js` | shared-rider-v1 SkinModelSpec、AI JSON/ModelFile 导入、比例/挂点/图元白名单、完整非人类模型发射（`rider-skin.js` 已启用 `// @ts-check` + JSDoc 契约） | `npm run typecheck`、`node scripts/verify-data.mjs`、SkinModelSpec 导入和网格探针 |
| `src/data/rider-skin-prompt.js`、`src/ui/settings-dialog.js`、`src/data/shared-rules.cjs`、`src/core/shape.js` | 三档双语提示词、倒角盒网格、导入与联机共用的图元成本和面数上限 | `node scripts/verify-data.mjs`、`node scripts/verify-browser.mjs`、`node server/verify.mjs` |
| `src/ride/vehicles.js`、`src/ride/models.js`、`src/ride/skin-animation.js`、`src/data/vehicles.js`、`src/replay/ghost.js`、`src/online/client.js`、`server/server.mjs` | 独立骑手皮肤缓存、动态四肢踩踏/转向联动（`skin-animation.js` 已启用 `// @ts-check` + JSDoc）、四载具座椅挂点适配、本地/Ghost/联机 profile 与规范哈希 | `npm run typecheck`、`node scripts/verify-data.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-four-player.mjs --drive`、`node server/verify.mjs` |
| `src/ui/map-navigation.js`、`src/ui/map-viewport.js`、`src/data/map-navigation.js`、`src/ui/minimap.js` | 大地图和回放的手势、缩放中心、点击逆投影与工坊面板 | `node scripts/verify-campuses.mjs --browser --platform=mobile --exchange` |
| `src/data/commute.js`、`src/world/commute.js`、`src/world/assets/traffic-vehicles.js` | 六图分时密度、路段、停靠表、动态骑手模型和高峰车流 | `node scripts/verify-campuses.mjs --activities`、`node scripts/verify-four-player.mjs --campus=zzu --route-kind=network --long --drive --rush --network-only` |
| `src/ride/traffic-impact.js`、`src/data/traffic.js` | 车流接触处的相对速度、车型质量、水平冲量与抬升 | `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-deterministic-race.mjs` |
| `src/world/traffic.js`、`src/render/traffic.js`、`src/ride/physics.js` | 车流空间索引与姿态缓存，渲染点与碰撞姿态隔离 | `node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs` |
| `src/world/ride-environment.js`、`src/world/environment.js`、`src/race/environment-key.js`、`src/race/time-trial.js`、`src/race/records.js` | 发车时冻结天气、风场、交通和碰撞。好友影子可在匹配设置下复现房间车流与阵风种子，成绩按完整环境标识比较。旧环境元数据按档案处理 | `node scripts/verify-deterministic-race.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs` |
| `src/world/ground-paving.js`、`src/world/maps/szu/entrances.js`、`src/world/assets/campus-entrances.js`、`src/data/map-assets.js` | 深大校门、道路分隔带、两校路口铺装裁切与 UCL 庭院参数，见[地图指南](src/world/maps/README.md) | `node scripts/verify-maps.mjs szu ucl`、`node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf` |
| `src/world/geometry.js`、`src/world/spatial-grid.js`、`src/world/scene-builder.js`、`src/world/collision-index.js`、`src/world/mesh-surface.js`、`src/world/query.js` | `emitTerrain()` 地形入口、无环道路空间网格（`spatial-grid.js`）、共享网格索引、`surfaceKindAt()` 的路面查询和 `flyoverAt()` 的多层支撑 | `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs` |
| `src/ride/terrain-transition.js`、`src/ride/physics.js`、`src/render/ride-camera.js` | 移动、滑移和碰撞推挤的落点判定，镜头地形避让 | `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-maps.mjs` |
| `src/ride/terrain-contact.js`、`src/data/surfaces.js` | 按车型采样前后轴，计算车身垂直速度、俯仰、离地和落地冲击。驱动按后轴路面，转向按前轴路面，轮胎反馈读取接触状态 | `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-replay-record.mjs` |
| `src/render/webgl-renderer.js`、`src/render/range-drawer.js`、`src/render/post-process.js`、`src/render/shaders.js`、`src/render/atmosphere.js` | HDR + AgX + 半分辨率 SSAO + Bloom + FXAA 合成、2 级动态 CSM 与全天候单车 `uRiderPos` 接地阴影、宏观半硬折面地形、清澈水体与天气光照 | `npm run lint`、`npm run typecheck`、`node scripts/verify-browser-startup.mjs`、`node scripts/compare-ride-rendering.mjs` |
| `src/data/ride-presentation.js`、`src/render/{tire-effects,tire-particles,tire-tracks,bicycle-presentation,local-lights}.js` | 读取路面、抓地、制动和坡度。GPU 推进轮胎粒子（70% 贴地细雾 + 30% 低抛水珠 + 压坑水花），按轮迹留刹车印，水坑半透明反光通道，黄昏和夜间从场景灯位选取近灯 | `node scripts/verify-ride-presentation.mjs`、`node scripts/compare-ride-rendering.mjs` |
| `src/render/{static-vertices,ground-cover,frontage-material}.js`、`src/data/map-assets.js` | 分块顶点原地压缩、树下和路肩覆盖、立面进深、夜窗与抗锯齿 | `node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf -- --uploads --harbor` |
| `src/world/assets/{campus-architecture,canal-bridge}.js`、`src/world/maps/shunde2/shore.js`、`scripts/lib/verify-lake-architecture.mjs` | 两校建筑和滨水景观、石拱桥、湖渠并集与浅岸、地标净空 | `node scripts/verify-assets.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-maps.mjs` |
| `scripts/{compare-ride-rendering,verify-ride-stages}.mjs`、`scripts/lib/{ride-comparison,draw-audit}.mjs`、`scripts/fixtures/next-generation-control.json` | [5.0 同机对照与换机流程](src/render/next-performance.md) | `npm run verify:all -- --hardware`、下文的 `--gate` |
| `src/render/foliage-sculpt.js`、`src/render/roadside-props.js`、`src/render/scene-upload.js`、`src/render/README.md` | 上传期重塑五档色相云团林木与连贯弯折棕榈羽叶、96m 分块弯道/树根组团微地景、网格即时释放与美术渲染规范（两者均启用 `// @ts-check`） | `npm run typecheck`、`node scripts/verify-assets.mjs`、`node scripts/compare-ride-rendering.mjs` |
| `src/data/tuning-190.cjs`、`server/tuning-190.cjs` | 客户端及 `server/` 房间服务 | `node scripts/verify-data.mjs`、`node server/verify.mjs` |
| `src/world/assets/`（`index.js`、`trees.js`、`rail-fence.js`、`street-furniture.js`、`lamps.js`、`barriers.js`、`traffic-vehicles.js`、`masonry-arch.js`、`mountain-scenery.js`、`campus-v220.js`）、`src/world/maps/ucl/gardens.js` 的 `extraGardenFences` | 统一纯函数小件/街具/车辆/精修资产库（除 `campus-v220.js` 外均已启用 `// @ts-check` + JSDoc），供 `geometry.js`、五张官方地图与自制地图包复用 | `npm run typecheck`、`node scripts/verify-assets.mjs` |
| `src/world/maps/{szu,ucl,shunde}/` 中的 `courses.js` 检查点与地图数据 | `src/world/query.js`、`src/world/scene-builder.js` | `node scripts/verify-maps.mjs [szu|ucl|shunde]` |
| `src/world/maps/shunde2.js`、`src/world/maps/shunde2/`、`src/data/shunde2-road.js`、`src/data/shunde2-places.js` | 栖霭湖山道的地图注册、四条固定赛道、碎石和小地图。`shunde2/workshop.js` 按稳定边序号组装工坊路网，`shunde2/road-mesh.js` 输出道路覆盖与着色器标线 UV | `node scripts/verify-shunde2.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-browser.mjs` |
| `src/world/assets/{park-gate,lake-sculpture,park-backdrop,pagodas}.js` | 栖霭湖山道的门楼、湖心雕塑、远山、沿街低层建筑和双塔，由资产索引导出 | `node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf` |
| `src/data/modes.js`、`src/race/chase.js`、`src/race/chase-evade.js`、`src/race/chase-contact.js`、`src/race/online-chase.js`、`src/ui/mode-hud.js` | 单人路网动态逃逸与影子追捕、联机 1 追 N（「静默滑行」反制）与多图街区捉人。 | `npm run typecheck`、`node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-chase-blind.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-browser.mjs` |
| `src/data/district-rules.cjs`、`src/data/district-scenes.cjs`、`src/race/district-chase.js`、`server/district-chase.cjs`、`src/online/client.js` | 街区捉人按版本选择规则与场景，指定地图修订提供出生点标高与遮挡查询。房间确认各轮角色、事件、用时与终局。 | `node scripts/verify-district-chase.mjs`、`node server/verify.mjs`、`node scripts/verify-four-player.mjs --network-only` |
| `src/data/district-replay.js`、`src/replay/district-replay.js`、`src/online/district-replay-session.js` | 街区捉人按对局和轮次采集本机位置及首尾校时，双方确认正常终局后交换走线，交给共用播放器。 | `node scripts/verify-district-replay.mjs`、`node scripts/verify-four-player.mjs --network-only --district-clock` |
| `src/replay/ghost-replay.js`、`src/ui/friend-duel.js`、`src/ui/map-review.js` | 友人档案按原地图修订回放。旧格式按发布版布局复核，缺少地图修订时展示原始用时和分段。 | `node scripts/verify-legacy-replay.mjs`、`node scripts/verify-map-registration.mjs --browser` |
| `src/ui/courier-activity.js`、`src/race/courier.js`、`src/replay/courier-replay.js` | 定点投递与生涯共用玩法会话，完成时按当前档案提供带送达标记的复盘。 | `node scripts/verify-legacy-replay.mjs`、`node scripts/verify-map-registration.mjs --browser` |
| `jsconfig.json`、`eslint.config.mjs`、`scripts/build.mjs`、`scripts/verify-hygiene.mjs`、`scripts/verify-all.mjs`、`scripts/stage-release.mjs` | 渐进式 JSDoc `@ts-check` 类型门禁、ESLint AST 检查（`no-undef` 等）、`src/` 无环导入图校验、esbuild 0.28.2、`metafile` 体积汇报、分层验收编排、完整 Windows 发行暂存与 GitHub 分包上传（`--github` / `--light`） | `npm run lint`、`npm run typecheck`、`npm test`、`npm run verify:e2e`、`npm run verify:all`、`npm run build:release`、`npm run release:stage`、`npm run release:github` |
| `server/server.mjs`、`server/room-rules.cjs`、`server/route-rules.cjs`、`src/online/client.js`、`src/online/desktop-host.js` | 桌面实例和存档迁移、桌面主机启停顺序、联机发车前复核参赛者与轮次身份、房规与 canonical 路线 profile | `node scripts/verify-save.mjs`、`node scripts/verify-desktop-start.mjs`、`node server/verify.mjs`、`node scripts/verify-four-player.mjs` |
| `src/online/room-rules-ui.js`、`src/data/tuning-190.cjs`、`server/room-rules.cjs` | 建房和大厅共用房规面板，服务端每轮抽预算、锁定配装，超时为未确认或不合规的玩家选用原厂件 | `node server/verify.mjs`、`node scripts/verify-four-player.mjs --network-only` |
| `src/ride/rider-contact.js`、`src/data/traffic.js`、`src/online/rider-contact-channel.js` | 分车型的联机碰撞轮廓、重叠后驶离与双向冲量，冲量消息绑定当轮 | `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-four-player.mjs --network-only` |
| `src/core/browser-storage.js`、`src/core/desktop-save-journal.js`、`src/ui/save-sync.js`、`server/server.mjs`、`src/race/time-trial.js`、`src/replay/ghost.js` | 桌面安装的存档隔离、启动器在 `save/player-data.pending.json` 持久化待写个人进度、跨端口与浏览器恢复、磁盘修订核对、个人最佳与影子布局校验 | `node scripts/verify-save.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-chase-blind.mjs`、`node scripts/verify-route-builder-chase.mjs` |
| `src/race/launch-options.js`、`src/race/race-review.js`、`src/ui/race-review-ui.js`、`src/ui/app.js` | 单机与房间发车选项、完赛复盘赛段和单练结果 | `npm run typecheck`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --network-only` |
| `src/race/workshop-advice.js`、`src/ui/race-review-ui.js` | 从完赛碎石和上坡用时选择配件，按共享价格计算换件预算并定位车库槽位 | `node scripts/verify-map-packages.mjs`、`node scripts/verify-career-browser.mjs` |
| `src/race/budget-challenge.js`、`src/race/score-group.js`、`src/race/environment-key.js` | 好友预算挑战文件、冻结环境复原、五槽准入、完赛文件及成绩分组契约 | `node scripts/verify-budget-challenge.mjs`、`node scripts/verify-budget-browser.mjs` |
| `src/race/personal-results.js`、`src/race/records.js`、`src/race/course-benchmarks.js`、`src/ui/save-sync.js`、`src/ui/medal-travel.js` | 复核个人成绩的发车证据、独立基准计算模块（`course-benchmarks.js`）、分开保存当前规则与历史最佳、原始分段及授牌门槛，并按档案合并浏览器和桌面备份 | `node scripts/verify-personal-results.mjs`、`node scripts/verify-browser.mjs` |
| `src/race/gameplay-session.js`、`src/race/time-trial.js`、`src/ui/ride-session.js` | 尝试登记、冻结发车事实、一次性结算、重试归属与进退房状态恢复。旅行在场景就绪后报告结果 | `node scripts/verify-chase-blind.mjs`、`node scripts/verify-deterministic-race.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs` |
| `src/race/night-results.js` | 合并已归档的夜骑盲区存档，保留原始分段、尝试编号和通关统计。 | `node scripts/verify-chase-blind.mjs` |
| `src/replay/replay-core.js`、`src/replay/replay-record.js`、`src/replay/replay-player.js`、`src/replay/timed-replay.js`、`src/ui/map-review.js` | 无环回放基础校验/采样（`replay-core.js`）、复盘契约、分段与本机时间定位、复原旧轨迹高度、按修订查看地图 | `node scripts/verify-replay-record.mjs`、`node scripts/verify-browser.mjs` |
| `src/replay/ride-clip.js`、`src/ui/ride-clip-controls.js`、`src/render/ride-camera.js` | 本机最近八秒骑姿的定频采样、路边机位、自由骑行与完赛回看 | `node scripts/verify-replay-record.mjs`、`node scripts/verify-browser.mjs` |
| `src/online/{chase-replay-state,district-replay-session}.js` | 联机捉人本机和对端走线按对局与服务端抓捕时刻归档 | `node scripts/verify-district-replay.mjs`、`node scripts/verify-four-player.mjs --network-only` |
| `src/pages/`、`scripts/build-pages.mjs` | Pages 安装清单、离线缓存、同站点更新和旧缓存回收 | `npm run build -- --pages`、`node scripts/verify-pages-pwa.mjs --prebuilt` |
| `src/data/career-actions.js`、`src/race/{story-package,career-runner,career-store}.js`、`src/core/gameplay-profiles.js`、`src/ui/career-runtime.js` | 校验章节、分支与玩法引用，按尝试编号恢复节点和奖励，分开保存正式及试演进度。占位剧情验证跨图旅行、计时和定点闪送 | `node scripts/verify-career.mjs`、`node scripts/verify-career-browser.mjs` |
| `scripts/build-manifest.mjs`、`scripts/stage-release.mjs`、`scripts/publish-release.mjs`、`scripts/verify-release-staging.mjs` | 正式版标识、源提交、附件哈希、同一候选的浏览器发行门禁与 GitHub 草稿发布 | `npm test`、`node scripts/verify-release-staging.mjs` |
| `scripts/verify-player-performance.mjs`、`scripts/verify-performance.mjs`、`scripts/lib/performance-budget.mjs`、`src/render/bounds.js`、`src/render/scene-upload.js` | 键盘与触屏实跑帧间隔、输入延迟及切图暂态/稳态内存口径与软件渲染统一识别。高面数地形按分块裁剪。 | `npm run verify:e2e`、`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` |
| `src/render/cloud-texture.js`、`distant-detail.js`、`pose-stream.js`、`src/runtime.js`、`src/world/maps/shunde2/surface-worker.js` | 云密度纹理、远景地形与树冠索引、骑手动态顶点流、离线地形预生成。完整几何供碰撞和近景使用 | `node scripts/verify-assets.mjs`、`node scripts/verify-rider-skins.mjs`、`node scripts/verify-shunde2.mjs` |
| `scripts/compare-ride-rendering.mjs` | 两份桌面构建按同天气、镜头和轨迹交错采样，输出帧时间、GPU 时间和三组原尺寸 PNG、像素差。晴雨采栖霭湖岸路，黄昏和夜间采雾楹门灯区。单人和四车分别指定输出目录 | `node scripts/compare-ride-rendering.mjs --baseline=<旧版桌面目录> --riders=4 --out=<报告目录>` |
| `src/data/weather.js`、`src/world/weather.js`、`src/ride/live-physics-context.js`、`src/ui/ride-location.js` | 抓地参数、当前天气的状态归属、每物理步的本局输入，以及通过地图提供者查询驾驶位置。 | `node scripts/verify-deterministic-race.mjs`、`node scripts/verify-map-packages.mjs --browser`、`node scripts/verify-browser.mjs` |

`npm run verify:hygiene` 的摘要包含 `src/ui/app.js` 行数。超过 1700 行时会提示审阅职责边界，随后继续校验。

> 历史交付与早期架构见 [HISTORY.md](HISTORY.md)；版本流水见 [CHANGELOG.md](CHANGELOG.md)；1.8.6 车流见本地归档 `szu-litchi-dev/ride-update/1.8.6-traffic.md`。巨型 `perf-*.json`、截图与旧包已在本地归档。

## 1. 当前构建产物与本地版

发车主菜单位于 `src/ui/launch-menus.js`，四种载具的整车部件图位于 `src/ui/workshop-vehicle-view.js`，共用配件对比与安装界面位于 `src/ui/workshop-layout.js`。默认山地骑手沿用 `src/data/everyday-rider.cjs` 的公开身份。服装、比例与四肢挂点位于 `src/data/rider-skin-trail.js`，头盔、脸与上衣网格位于 `src/ride/everyday-rider-mesh.js`，装配入口为 `src/ride/models.js`。界面走 `node scripts/verify-browser.mjs`，模型走 `node scripts/verify-rider-skins.mjs`。

- 分辨率模式、短边档位、旧档预算和自动画质采样位于 `src/data/display-resolution.js`。选项联动在 `src/ui/settings-dialog.js`，实际尺寸取自 WebGL 绘制结果。`scripts/lib/display-resolution-check.mjs` 随浏览器专项覆盖桌面与手机离线版、旧设置、旋转和设备尺寸限制。
- 慢帧统计由 `src/runtime/frame-diagnostics.js` 按同一地图连续前台骑行的 rAF 时间戳计算。阈值见 `src/data/frame-timing.js`。在「设置 → 常规与画面 → 慢帧诊断」重新统计后返回骑行，复现后再打开该面板。记录设备、浏览器、地图、天气和画质。最长间隔对应前一次回调，模拟与场景绘制耗时属于该回调的子项，不能据此推算 GPU 耗时。切图、重载或手动重置会清空统计。
- `node scripts/verify-player-performance.mjs --touch-auto` 在 390 × 844、3 倍像素密度的触屏模拟下，使用自动分辨率和自动抗锯齿，进入栖霭湖雨天后预热一帧再采样。加 `--soak` 将 360 个间隔延长至 1800 个，覆盖加速、滑行与停车。报告分别记录画布尺寸和三维视口变化，并保留慢帧次数、最长连续慢帧与原始间隔。使用 `FORZERO_PLAYER_PERF_OUTPUT` 单独保存不同条件的报告。原有固定画质及桌面预算验收仍独立执行。
- 触屏过载时的降档和恢复规则见 [渲染指南](src/render/README.md)。`verify-runtime-architecture.mjs` 检查时间窗口与手动设置，`scripts/lib/display-resolution-check.mjs` 随浏览器验收模拟连续慢帧，核对画布、场景输出和 WebGL 错误。模拟时间戳仅用于功能验证。冷启动另测首帧前耗时、首帧至首次输入间隔和音频恢复，`verify-ride-audio.mjs` 检查输出上下文复用与实际 PCM。
- Windows 便携版构建需要同一个官方 Node.js 22 Windows x64 归档内的 `node.exe` 和完整的 `LICENSE`。将 `FORZERO_NODE_EXE` 指向解压后的二进制，再执行 `npm run build:release:win`。构建器默认从二进制同目录读取 `LICENSE`，也可通过 `FORZERO_NODE_LICENSE` 指定该归档里的许可文件。
- 性能检查默认只测当前构建，报告写入 `dist-v2/hardware-perf.verify.json`。当前预算区分两条独立口径：**稳态采样窗口**（预热 30 帧后的 300 帧 `sampledJsHeapPeak`）上限 **640 MiB**，**切图暂态窗口**（点选目的地至场景就绪的 `switchHeap.peak`）上限 **768 MiB**；硬件渲染 p95 ≤ 120 ms，软件渲染（含 `SwiftShader` / `llvmpipe` / `Microsoft Basic Render Driver`）p95 ≤ 250 ms，浏览器进程内存峰值 ≤ 3 GiB。切图报告还记录加载阶段观测到的 JS 堆峰值、场景稳定后的低水位与 P99。历史硬件对比可传 `--baseline=<目录>`，目录需含旧版桌面 `index.html`。对比 3.0.0 这类包含四张内置地图的版本时加 `--baseline-current-maps`。
- 玩家性能目标以可用的硬件 WebGL、1280×720、快渲染及 FXAA 为参照（保留 Radeon 610M 作为低端历史样本），在雨天栖霭湖山道以 60 Hz 预算统计。帧间隔 P95 ≤ 18.67 ms、P99 ≤ 35.33 ms，超过一帧预算加 2 ms 的比例 ≤ 5%，超过两帧预算加 2 ms 的比例 ≤ 1%。输入到物理响应和首次 WebGL 提交的 P95 分别 ≤ 50 ms 与 66.67 ms。
- Windows 上执行 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`，避免和其他负载同时运行。可加 `--baseline=<目录>` 进行同显卡对比。报告位于 `dist-v2/player-performance.verify.json`。
- 托管 CI 使用 Chrome 软件渲染检查键盘、手机布局、触屏、地图导入和完赛等功能。帧时、输入延迟和运行内存预算在本机或有代表性的真机上验证。手机真机按同地图、天气和画质采集性能轨迹，记录具体机型、浏览器、刷新率和屏幕分辨率。
- `npm run build:release` 生成 `dist-v2/desktop/`、桌面 ZIP、手机离线 HTML 和地图作者套件。游戏和套件文件名使用 `package.json` 的正式版本号。`npm run build` 的开发版手机文件为 `forzero-budget-mobile.html`。执行 `npm run build:release:win` 可生成内置 `runtime/node.exe` 的 Windows ZIP。
- 游戏随附五张官方地图，共 28 条固定赛道。四张原生地图的 24 条赛道由 `verify-esm-parity.mjs` 对照快照。香港通过 `src/entry.js` 注册，另四条赛道用 `node scripts/generate-tai-tam-tuk.mjs --check` 和 `node scripts/verify-map-packages.mjs --browser-case=published` 验收。独立下载与作者套件共用 `scripts/build-manifest.mjs` 登记的 `tai-tam-tuk.json`。
- `npm run build -- --pages` 生成 `dist-v2/pages/`。Pages 工作流上传此目录，内容哈希绑定离线入口、脚本和样式。Service Worker 在线时优先请求最新入口，网络不可用时使用同一构建的缓存。新缓存安装完成后立即生效，已打开的游戏页面继续运行。
- `npm run release:stage` 将归档和校验清单暂存到 `dist-v2/release/v<构建标识>/`。`npm run release:github` 默认按完整正式发布（含 Windows ZIP 与 Node 22 运行时）生成 `github-upload-<构建标识>/repo/` 和 `release-assets/`；仅生成无便携执行器的轻量对照包时显式传入 `--light`（`npm run release:github:light`）。
- GitHub 导出先校验候选源码，再在隔离副本中运行 `npm ci` 和 `npm test`。验证通过后才替换旧导出，测试生成的依赖和构建文件留在隔离目录。
- scripts/verification-catalog.mjs 列出检查入口与构建要求。scripts/verification-modules.mjs 将源码边界映射到源码检查、Windows 检查和正式产物上的浏览器检查，共享文件由受影响模块的检查并集覆盖。
- 本地用 `node scripts/ci-scope.mjs --base=origin/main` 查看当前工作树的检查计划。用 `npm run verify:all -- --list` 查入口，`--module=<模块>` 直接验模块，`--check=<检查>` 复现单项；支持 `--daily`（轻量日常回归）、`--release-all`（默认整版校验）与 `--hardware`（本机 GPU/玩家性能），也可加 `--dry-run` 或 `--skip-build`。npm test、verify:e2e 和 verify:all 整套入口继续可用。
- PR 按差异做静态、源码、Windows 和托管 `.github/workflows/browser-checks.yml` 专项。各 Chrome 检查从同一次构建下载产物，独立执行并汇总为 Required checks。`scripts/verify-reviewed-source.mjs` 核对合并源码树和通过记录，供 Pages 与发行复用。
- v<构建标识> 标签与最近可核对的正式发布提交比较，针对差异选择发行产物验收。正式发行仍做两种桌面 ZIP 启动及附件校验。计划中的 `localPerformance` 列出应在本机运行的性能检查，可用 `node scripts/verify-all.mjs --skip-build --checks=player-performance,performance` 验收已构建的候选。跨模块公共输入、未登记路径或缺少可核对基线时，计划中会显示扩大范围的原因。可以用 Re-run failed jobs 仅复验失败任务。
- 地图包浏览器验收可分别选 map-contract-browser、map-handoff-browser、map-lock-browser 或 map-published-browser。已有标签的补验可在 main 手动运行 CI 并传入 `release_tag`。
- `dist-v2/build-manifest.json` 指定本次构建的手机 HTML 和发行附件及其校验值。浏览器验收 `node scripts/verify-browser.mjs` 和手机预览 `node scripts/serve-phone.mjs` 从该清单选择手机文件。手动指定其他构建时使用 `FORZERO_BUILD_DIR`，或通过 `FORZERO_MOBILE_HTML` 提供明确文件。
- fork 工作区的 `szu-litchi-dev/` 是本地历史归档，发行产物沿用上游 2.x 构建链。
- 桌面启动器从 `server/server.mjs` 的 `desktopSaveVersions` 依次查找旧版存档。`scripts/sync-release-version.mjs` 升版时将上一正式版加到列表开头。浏览器与启动器的同步、手机单文件的备份导入和导出见 `src/ui/save-sync.js`。用 `node scripts/verify-save.mjs` 核对旧版优先级和原文件保护。

深大与外部地图共用的天桥模型和上下层查询在 `src/world/assets/cycle-footbridge.js`，与门架、花坛一起登记于 `src/data/map-authoring.js`。不随套件交付的回归输入为 `scripts/fixtures/cycle-crossing-ugc.json`。两端上桥、下桥、桥下通行与校门进出的实骑检查在 `scripts/lib/verify-cycle-crossing.mjs`，由深大地图和地图包验证调用。

### 栖霭湖山道迁移与验证

栖霭湖山道在上游 `v2.6.6`（`031cf5e`）上接入。版本历史见 [CHANGELOG.md](CHANGELOG.md)。合并到其他基线时，按以下项目验收地图接入。

1. 在独立检出固定目标上游标签和提交，先运行目标版构建与 `node scripts/verify-maps.mjs shunde`。在地图提供者中登记 `buildScene`，由 `emitTerrain()` 输出山体和路基，并用专项验收核对共享地形查询和切图。
2. 固定赛道 `shunde2-lake`、`shunde2-climb`、`shunde2-descent`、`shunde2-grand` 通过两端的 `R1` 路线校验。接入点在 `src/data/shared-rules.cjs`、`src/race/route-code.js`、`server/route-rules.cjs` 与 `src/online/client.js`。
3. 将 4 条新图快照与目标版的课程快照一起验证。赛线路面一致时保留 `shunde2-loop-3:`。运行 `node scripts/verify-shunde2.mjs` 与 `node scripts/verify-esm-parity.mjs`，并核对原版 `shunde` 地图及成绩键。
4. 验证桌面与手机的旅行、导览和发车，运行 `node scripts/verify-four-player.mjs --shunde2` 检查联机选图与发车。原版和新图的固定赛线都可以从各自的发车区进入。
5. 半山碎石位于参考里程 2459 至 2599 m。西岸 U 形旧步道与北岸苇园径也使用碎石。道路网格与 `surfaceKindAt` 共用覆盖数据。鳞影戏潮雕塑的 `x`、`z` 取底座中心，`y` 取水面基准，`yaw` 为弧度，`size` 为统一缩放。
6. 外围支路的节点在 `src/data/shunde2-road.js`，街区导览标注和民居尺寸在 `src/world/maps/shunde2/details.js`。合并后沿两端接入点来回试骑西岸枫埠里、南侧檐汀村和东侧松弦里，核对碎石支路、民居碰撞和切图后地形恢复。
7. 从雾楹门驶入枫埠街，沿枫埠外堤路、枫檐联络道进入檐汀村，由村东口回到环线。经南桥头穿过松弦里，沿苇汐桥和苇汐回湾骑回雾楹门。晴雨两种天气各走一遍，检查路牌能否在入弯前辨认，以及松弦里南口和雾楹门返程弯的铺装。

### 2.3.1 归档路径

- **桌面目录**：`forzero-budget-2.3.1/`（个人存档在 `save/player-data.json`），公开分发使用同名 ZIP。
- **手机单文件**：`forzero-budget-mobile-2.3.1.html`。
- **分发镜像**：`szu-litchi-loop/dist/` 与公开发布目录 `github-upload-2.3.1/`。

## 2. 旧链源码与地图索引（历史归档）

### 上游纯净地图源码层（自上而下重构建顺序）
`street-riding/szu-litchi-loop.html` → `campus-map` → `endurance` → `road-junctions` → `garage` → `architecture` → `bloomsbury` → `slopes` → `london` → `ride-update`

| 地图/基础层 | 保留源码职责 |
| --- | --- |
| `campus-map/` | 深大路网（`campus-plan.js`）、校门（`entrances.js`）、场地（`grounds.js`）、地标与沧海区域 |
| `endurance/` / `road-junctions/` | 校内耐力线、校外干道（`public-roads.js`）与立交桥梁（`bridges.js`） |
| `garage/` / `architecture/` | 载具基模、西门/南区/院系楼宇模型（`faculty.js`、`south.js`、`west-gate.js`） |
| `bloomsbury/` / `slopes/` | 伦敦街区/高街（`buildings.js`、`high-street.js`）、杜鹃山地形与立交赛（`terrain.js`、`courses.js`） |
| `london/` | 伦敦完整建筑、路网、商铺、公交与 7 条固定赛（`layout.js`、`races.js`、`shops.js`、`transport.js` 等） |
| `rounds/drive-path.js` | 多条 `verify*.mjs` 复用的自动跑圈驱动脚本（勿删） |

### 末端汇总与玩法模块（`szu-litchi-dev/ride-update/` 与 `online/`）

| 文件 | 职责 |
| --- | --- |
| `ride-update/build.py` | 读 `london/szu-litchi-loop.html`、注入模块并生成 `game.js`、`release/` 与根目录手机单文件 |
| `ride-update/traffic.js` | 局内车流阵型、发车 28m 保护区、确定性位置查询 |
| `ride-update/qingyun.js` / `shunde-mountain.js` | 顺峰山、青云湖、神步山爬坡/下坡、碎石路与落水/落崖判定（含通用 `nearestPathSpot`） |
| `ride-update/szu-boundaries.js` | 深大校门广场区、紧致围栏收口、外侧引道低缘绿篱与文山湖落水 AABB 遣返 |
| `ride-update/shenzhen-perimeter.js` / `shenzhen-courses.js` | 深大外围退界/道路、荔香公园与城景赛事 |
| `ride-update/gameplay-170.js` / `gameplay-170.css` | 实时差值、风场、紫牌与勋章、闪送（含 `nearestCourierLandmark`） |
| `ride-update/vehicle-skills.js` / `environment-190.js` | 载具技能、速度视野、积水几何和判定、种子阵风与两点遮挡 |
| `ride-update/ai-rivals.js` / `practice-review.js` | 从赛道基准推进 AI،复用碰撞与尾流、俯视回放与单练 |
| `online/tuning-190.cjs` | 客户端与服务端共用配件目录、价格和预算规则 |
| `ride-update/bike.js` / `bike-workshop.js` / `bike-models.js` / `bike-workshop.css` | 载具数值、5 槽调校、外观、HUD 与移动端触屏样式 |
| `ride-update/online-ui.js` / `online-rtc.js` / `online-dialog.html` / `online.css` | P2P 联机界面、WebRTC 同步、改车倒计时与尾流 |
| `ride-update/save-sync.js` / `sound.js` / `atmosphere.js` / `shortcuts.js` / `practice-review.js` / `station-travel.js` | 存档同步、音效、天气、近路、复盘单练、三站旅行 |
| `online/server.mjs` / `room-rules.cjs` / `start-game.bat` | 本地应用壳 `--app`、信令、房间状态机与轮次结算 |

### 历史交付复现命令

以下命令仅用于本地 1.x 归档的指定版本复现。已有旧版构建时，可手动运行 `node scripts/verify-runtime-parity.mjs` 检查旧包行为。

```powershell
python szu-litchi-dev/ride-update/build.py
node --check szu-litchi-dev/ride-update/game.js
node --check szu-litchi-dev/online/server.mjs

# 按改动面定向跑对应验证：
node szu-litchi-dev/ride-update/verify-190.mjs               # 车型技能、天气、闪送、AI、回放、预算与隔离
node szu-litchi-dev/ride-update/verify-map.mjs               # 深大边界、去捷径、落水遣返与 UCL 净空
node szu-litchi-dev/ride-update/verify-186-ui.mjs            # 四车型车库 / HUD / 触屏 / 二级说明 / freeRide
node szu-litchi-dev/ride-update/verify-traffic.mjs           # 车流阵型与时钟
node szu-litchi-dev/ride-update/verify-1.6.0.mjs --traffic   # Chrome 车流开关与碰撞
node szu-litchi-dev/ride-update/verify-1.6.0.mjs --mobile-save # 手机存档导入导出
node szu-litchi-dev/ride-update/verify-park.mjs              # 青云湖环线 / 湖心栈道双向通行 / 落水遣返
node szu-litchi-dev/ride-update/verify-mountain.mjs          # 神步山上下坡 / 动力载具碎石调校与雨天制动
node szu-litchi-dev/ride-update/verify.mjs                   # 核心物理、种子与 UCL 净空
node szu-litchi-dev/online/verify.mjs                        # 联机服务端 API 与房间状态机
```

## 3. 当前构建与运行时验证

- 渲染和运行时优化的实测、指标定义与复跑条件见 [4.0.0 工作树性能报告](src/render/performance-study.md)。`scripts/compare-ride-rendering.mjs` 可指定 `--map`、`--weather`、`--resolution`、`--riders` 和 `--reverse`。默认每版测三轮，加 `--gate` 后交错测六轮并检查组内中位数。用 `--course`、`--start` 与 `--quality` 固定赛道、起始米数和画质，每轮预热 60 帧后记录 360 帧。GPU 时间从游戏画布首个绘制调用计到回调结束，只汇总已返回且有效的硬件查询，`gpuSamples` 是实际样本数。另一次骑行在三个相同机位读取原尺寸画布。
- 要检查连续骑行的画面差异，运行 `node scripts/compare-ride-rendering.mjs --baseline=<优化前桌面目录> --candidate=<优化后桌面目录> --map=shunde2 --weather=day --resolution=sharp --riders=1 --images-only --motion --out=<动作对拍目录>`。按固定 60 Hz 模拟时钟每六帧保存一对 PNG，共 60 对，单张最大宽度 640 像素；像素差在该输出尺寸计算。省略 `--images-only` 可同时采性能，读回图片另跑一轮。`comparison.json` 记录源构建哈希、机位里程、源画布尺寸及浏览器。
- `node scripts/verify-render-visibility.mjs --benchmark` 对拍四图视锥、阴影和 LOD 范围。`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 核对静态实例缓冲和地图释放。`node scripts/verify-performance.mjs --cycles=32 --route --memory --travel-input` 逐轮切换含香港的五张地图，报告逐帧间隔、实例绘制与采样堆峰。指定历史基线时双方都跳过香港，保持原有测试顺序。

- 跨图对照使用 `node scripts/verify-performance.mjs --baseline=<3.1.10 桌面构建目录> --baseline-current-maps --repeat-maps --route --memory --travel-input`。调换 `FORZERO_PERF_ORDER` 的运行顺序，分别记录点选到切图完成、点选到油门响应、帧时 P95/P99、画布尺寸、浏览器进程内存与 JS 堆。`scripts/lib/drive-course.mjs` 复用对拍的原装车自动驾驶，与栖霭湖工坊和地图包的过门测试共用。
- 在 Windows 上为上述跨图命令追加 `--gpu-memory`，会同时启用 `--memory`。监测器从浏览器进程清单采样工作集，并从 Windows GPU Process Memory 计数器汇总这些进程的专用、共享和已提交字节。进程和驱动也会占用这些内存。每条记录保存采样时间，峰值取实际采到的最大值。
- 如需复核垃圾回收后的驻留量，另跑一轮 `node scripts/verify-performance.mjs --repeat-maps --route --retained-heap`，用 `FORZERO_PERF_OUTPUT` 指向单独的 JSON。每张图测完 300 帧后触发一次主页面 V8 垃圾回收，`scenes[].retainedHeap` 保存 CDP 返回的 `usedSize`、`totalSize` 及可用的后备存储等字段，单位为字节。这会影响下次切图的起始堆状态；自然 GC 下的切图峰值从单独的 `--memory` 运行读取。
- 真实输入专项用 `verify-player-performance.mjs` 在雨天发出八次键盘或触屏踏板输入。报告保留 360 个 rAF 帧间隔、每次输入到物理油门变化及随后首个索引绘制提交的延迟。`browserTaskMs` 是含八次输入的整个观测窗口内的 Chrome 主线程任务时间，可结合 `inputWindowMs` 理解。实际扫描视角的跨图脚本每帧调用 `gl.finish()`，其帧间隔包含 GPU 同步。

- 使用 `npm run build` 生成开发构建，用 `npm run build:release` 生成发行构建。依赖缺失时运行 `npm ci`。
- `node scripts/verify-esm-parity.mjs` 使用 `scripts/fixtures/runtime-baseline.json` 中公开 v2.6.0 发布源码生成的固定快照。`npm test` 和 `npm run verify:all` 均执行这项检查。
- 驾驶验收用 `scripts/fixtures/ride-controls-v2.6.6.json` 与四车底盘/雨战/平抛契约对照基准。ESM 继续核对发布版的地形、路线、`bike`/`chair` 直道加速段（`tick < 240`）轨迹和 9 条固定赛道的完赛与奖牌。v6 均衡胎在神步山两条含碎石的赛道上将自动完赛提高到紫牌，基准影子和各档门槛沿用原值。`scripts/fixtures/ride-controls-runtime-v6.json` 记录 `ride-controls-v6` 的完整轨迹和完赛用时。可用 `node scripts/verify-esm-parity.mjs --capture-current-physics` 输出当前规则的对照值，审阅差异后再写入夹具。
- 下次刷新基线时，使用当时最近一次正式发布标签的干净 Git 检出，通过 `node scripts/verify-esm-parity.mjs --capture-from=<检出目录>` 输出 JSON。与仓库中的快照比对并审阅差异后，再更新基线与更新日志。
- 2.1.2 地图资产与性能基线的入口见下方地图资产章节。

## 4. 模块化与资产化边界（接手必读）

> 本节说明当前源码的模块边界与持续验证入口，完整规则见仓库根目录的 AGENTS.md。

| 模块目录 | 职责边界 | 禁止事项 |
| --- | --- | --- |
| `src/data/` | 载具、配件、路面、赛事、技能与环境常量表（`tuning-190.cjs` 与服务端共用） | 不混入 DOM、渲染逻辑或运行时可变状态 |
| `src/world/assets/` | 纯函数程序化 3D 资产（`emitXxx(spec, { scenery, footprint, ... })`） | 不读 `worldState`、不消耗全局随机流、不耦合 UI |
| `src/world/maps/<campus>/` | 校区路网、赛道、地形与花园数据，主文件通过 `registerCampus()` 接入 `registry.js` / `query.js` | 不在地图主文件直接堆砌零散几何体或新业务系统 |
| `src/ride/` | 物理步进、车型实例化、预算/调校规则与独立驾驶状态机（导出至 `src/test-exports.js`） | 不在物理循环硬编码散落魔法数字或直接操作 DOM |
| `src/race/` | 计时赛、AI 对手、闪送、纪录、种子码与赛道变体派生 | 不突破违禁件隔离规则，不与特定校园实现强耦合 |
| `src/render/` | WebGL2 分块上传、着色器、天空/天气渲染与视锥剔除 | 不承载游戏规则判定或存档逻辑 |
| `src/ui/` | DOM 交互、HUD、小地图、音效与本地存档同步 | 不在 `app.js` 内混写物理/地图算法，不擅自扩充一级菜单按钮 |

- 正式版本以 `package.json` 为准。用 `npm version --no-git-tag-version patch`（或指定版本）更新包与锁文件。npm 的 version 钩子运行 `scripts/sync-release-version.mjs`，同步玩家下载入口，并将上一个正式版加入桌面存档兼容清单。构建使用同一版本生成页面、服务端说明、清单和文件名。几何或资产变化时核对对应基线，仅更新经审阅的合法差异。

### 2.1.0 历史特性在当前源码中的模块与验收

| 功能 | 模块 | 验收 |
| --- | --- | --- |
| 尾流蓄力和弹弓 | `src/ride/drafting.js`、`src/data/race.js`、`src/render/wake-lines.js`、`src/ui/draft-hud.js` | `node scripts/verify-drafting-ai.mjs` |
| AI 发车与侧撞 | `src/race/rivals.js` 按起点路面选发车位。`src/ride/rival-contact.js` 复用分车型碰撞轮廓，按接触方向处理双向冲量和速度损失 | `node scripts/verify-drafting-ai.mjs`、`node scripts/verify-ride-presentation.mjs` |
| 深大通行和伦敦车流 | `src/world/maps/szu/barriers.js`、`src/world/maps/ucl/traffic.js`、`src/data/traffic.js`、`src/world/assets/` | `node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs` |
| 反向、顺峰山闭环多圈与 AI 胜场 | `src/race/course-variants.js`、`rival-pace.js`、`ai-results.js`、`src/ui/race-options.js` | `node scripts/verify-drafting-ai.mjs`、`node scripts/verify-deterministic-race.mjs` |
| 四项全能与预算（当前服务端 / 旧归档） | `server/room-rules.cjs`（1.x 归档：`szu-litchi-dev/online/room-rules.cjs`） | `node server/verify.mjs` |
| 桌面与手机单文件、长按触控 | `src/styles/base.css`、`src/ui/app.js` | `node scripts/verify-browser.mjs` |

深大地图快照更新对应棕榈退界、可通行草地和新增围墙碰撞。UCL 静态场景快照继续对拍原有资产，新增动态车模单独校验随机流、面数和发车保护。

### 2.3.1 继承的车流与尾流入口

- 伦敦车流的道路、密度、发车视野、路端渐隐及空档由 `src/data/traffic.js`、`src/world/maps/ucl/traffic.js` 和 `src/world/traffic.js` 管理。运行 `node scripts/verify-maps.mjs ucl` 检查双向路端、闭环接缝和车流分布。
- `src/world/assets/traffic-vehicles.js` 生成两档车模，`src/render/traffic.js` 负责视锥裁剪和分批提交。运行 `node scripts/verify-browser.mjs` 检查 WebGL 实例绘制及手机单文件。
- `src/world/traffic.js` 以 actor 和物理时间缓存 `trafficPosition`，`src/render/traffic.js` 使用独立 `renderPoint`，避免渲染高程修正污染碰撞姿态。当前复用精确姿态，不额外改变 `drawScene` 时序，渲染 accumulator 插值留待独立 profiling。
- `src/ride/physics.js` 只对 AI 和联机骑手采样尾流。普通车流仍由碰撞开关控制。用 `node scripts/verify-drafting-ai.mjs` 和 `node scripts/verify-esm-parity.mjs` 检查蓄力、弹弓及对拍。
- 2.3.1 当时的安装和上传目录为 `forzero-budget-2.3.1/`、`github-upload-2.3.1/`。已迁移存档的旧发行文件放在本地 `legacy/`。

### 2.3.1 确定性竞速与复盘入口

- `src/world/traffic.js`、`src/race/environment-key.js` 和 Ghost 元数据为固定赛道、变体、车流、天气与风生成稳定环境标识，旧 Ghost 缺少该字段时按旧数据回退。
- `src/race/rival-pace.js`、`src/data/race.js` 和 `src/race/rivals.js` 为标准/强劲 AI 提供确定性的线路偏置、弯道配速、受控失误、跟车增益和技能延迟。
- `src/race/courier.js` 通过事件/会话种子注入随机源，`src/race/feedback.js` 与 `src/ui/app.js` 在完赛复盘显示尾流、车流、逆风、路面和弯道反馈。
- 定向验收使用 `node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-drafting-ai.mjs`、`node scripts/verify-deterministic-race.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-performance.mjs` 和 `node scripts/verify-four-player.mjs --drive`。

### UCL 街景与地图作者套件

- [UCL 街段建模](src/world/maps/ucl/streetscape.js) 包含罗素广场酒店和联排住宅、IOE 东西入口、医院前场和书店街角。IOE 西侧平台的网格和骑行高度共用 `src/data/map-assets.js` 中的平面范围和标高。
- [普通街坊](src/world/maps/ucl/block-fronts.js)统一构建沿街住宅、店面和街角立面。[UoL 内院](src/world/maps/ucl/university-precinct.js)负责 SOAS、Brunei Gallery、Birkbeck 和 North Quad。窗格的[网格坐标](src/world/assets/frontage-course.js)与[着色实现](src/render/frontage-material.js)共用 `frontageMaterial` 参数。
- [共享立面构件](src/world/assets/architectural-frontage.js) 由资产索引统一导出。作者套件目录 4 的放置方式见 [UGC 指南](src/world/maps/UGC.md#建筑立面构件)。用 `node scripts/verify-map-packages.mjs` 核对版本、朝向、高程与碰撞。

### 2.3.1 地图资产精修与性能入口

- src/world/assets/campus-v220.js 是三张地图共用的纯函数细节发射器，src/data/map-assets.js 保存版本标记、风格参数和性能预算。2.1.2 的旧地图函数与资产保留为 legacy 基础层。
- UCL 空地细节从 src/world/maps/ucl/gardens.js 的官方坐标轮廓接入，补充庭院轴线、树阵、花池和座椅。到达庭院门口花坛由 `src/data/map-assets.js` 提供单一床位数据，`src/world/assets/campus-v220.js` 同时接收视觉 sink 和既有 footprint sink，`src/world/maps/ucl.js` 只负责注入 `uclFixtures`。候选填充楼层按 legacy 街墙和现有前排建筑过滤，避免重复建模。
- 深大城市细节从现有 perimeterLots 接入，补充街区立面层和遮荫构件，不新增 citySolid。
- `src/world/maps/shunde/gardens.js` 管理桂海芳丛游廊与紫荆岛，路线及轮廓与导览图共用。
- `src/world/maps/shunde/overlook.js` 管理神步山观景平台地、铺装和入口。六角亭在 `src/world/assets/park-pavilion.js`，也是地图作者套件目录 6 的 `park-pavilion`。
- 顺峰山牌坊保留旧视觉模型，新增牌坊广场、石桥栏杆和屋檐细节。牌坊石柱使用独立的窄碰撞 footprint，中心门洞和内侧净空由 node scripts/verify-maps.mjs shunde 固化验收。
- 精细化性能预算以 2.1.2 为基线，运行 npm run verify:map-assets-perf 检查三角面与 mesh cell 增量。发行后运行 node scripts/verify-performance.mjs --repeat-maps --route --memory 检查浏览器帧时延、绘制调用、三角面和内存。
- 2.3.1 第一阶段性能优化保持碰撞语义和姿态包结构。UCL 定点花坛修复同步更新资产哈希、ESM 统计断言、运行时树摘要和性能统计，发行入口使用 npm run build:release，产物位于 dist-v2/desktop/、dist-v2/forzero-budget-mobile-2.3.1.html 和对应确定性 ZIP。同步版本目录时跳过 save/ 和 player-data.json。
