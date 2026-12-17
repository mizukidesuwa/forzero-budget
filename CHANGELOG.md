# 更新日志（CHANGELOG）

## 6.0.5 · 香港赛道与漂移

- 香港大潭山海综合耐力赛、海滨公路竞速、柏架山林道速降分别增加 10、3、3 道检查门，重点覆盖盘山折返、林道和南岬。仍可压草切弯、漂移出弯。抽水站跨线天桥、原有门位、奖牌门槛与八个闪送站位置不变。内置香港地图更新至修订 5，成绩按修订区分。
- 进阶与专业驾驶降低了大角度漂移的速度损失。轻点 S 或触屏刹车踏板仍能细调刹力，持续按住时制动力建立更快。制动请求提高 6%，受轮胎抓地与抱死约束。标准驾驶、发动机动力和限速保持不变。
- 香港单人和三对手比赛四线双向均完赛。此前能整段绕过山路的四条走线均漏门，另测三条长赛道的 12 组双向压草切弯，均按序过门且无复位。原厂摩托在五条赛道做 18 组晴雨键盘模拟，每档 1120 次试跑，进阶和专业各组最快成绩均优于标准。另 8 组天桥补测中，专业有两组雨天最快用时比标准多 0.0014 和 0.0379 秒。
- 地图源与检查见 `scripts/{generate-tai-tam-tuk,verify-map-packages}.mjs`、`src/world/maps/packs/tai-tam-tuk.json`、`src/render/ridgelines.js`。保留原道路、旧门和闪送位置的校验摘要，排除新门后按旧序号核对。驾驶改动见 `src/data/{ride-controls,dynamics}.js`、`src/ride/{physics,dynamics}.js`，未修改驾驶基线。
- `node scripts/verify-all.mjs --file=src/data/ride-controls.js --file=src/data/dynamics.js --file=src/ride/dynamics.js --file=src/ride/physics.js --summary` 9 项通过，含 lint、typecheck、build。`node scripts/verify-all.mjs --checks=map-packages,phone,career,tai-tam-tuk,ride-controls,runtime-architecture,runtime-parity,terrain-transition,deterministic-race,replay-record,save,data,online --summary` 13 项通过。`node scripts/verify-all.mjs --skip-build --checks=six-art,assets,map-assets-perf,render-visibility,rider-skins --summary` 5 项通过。`node scripts/verify-all.mjs --skip-build --check=player-performance --summary` 独立复测通过。

## 6.0.4 · 漂移与反打

- 进阶和专业驾驶中，轻带刹车转向时后轮更容易甩出。反打时前轮更早改变实际走线，草地也会拖慢横滑。入弯过快或持续猛给油仍可能滑出弯道。四种车沿用原有动力与限速。
- 移除过弯累计的额外制动、抓地、转向和出弯动力倍率。按前后轮载荷分配抓地，减少带刹转弯时重复扣除的轮胎余量。标准驾驶保持原轨迹。涉及 `src/data/dynamics.js`、`src/ride/{dynamics,physics}.js`、`src/ui/settings-dialog.js` 和 `src/data/english-text.js`。
- 原厂越野小摩托晴天、无风无车流，按 120 Hz 模拟。每档每条赛道试 24 组相同范围的走线和操作参数，按顺序过门取最快完赛。标准、进阶、专业在南坡林径分别为 14.979、14.057、13.939 秒，在伯乐山起伏为 17.540、17.067、16.429 秒，在香港抽水站跨线天桥为 12.264、11.658、11.586 秒。伯乐山起伏的专业组有 16 次完赛。试跑只作调校参考。
- `node scripts/verify-all.mjs --file=src/ride/physics.js --file=src/ride/dynamics.js --file=src/data/dynamics.js --summary` 的 8 项检查通过，含 lint、typecheck、build、驾驶、地形过渡、轨迹对拍和确定性比赛。另跑 `node scripts/verify-all.mjs --skip-build --checks=runtime-architecture,save,replay-record,data,online --summary`，5 项通过。未新增断言或更新基线。

## 6.0.3 · 骑行与联机大厅

- 自行车倒车时双脚交替蹬地，操作和速度不变。专业驾驶的两轮车放宽侧滑摔车判定，减少漂移中突然回正的情况（`src/render/{bicycle-presentation,pose-stream}.js`、`src/ride/models.js`、`src/{data,ride}/dynamics.js`）。
- 联机分为创建、加入两个页签，比赛规则和环境设置可展开。建房和大厅都能选图或导入 R1 路线码。大厅显示成员、车型和准备进度，换线时提醒重新准备（`src/online/{room-dialog,room-session,room-rules-ui}.js`、`src/index.html`、`src/styles/online.css`）。
- 房主地址可切换网络或手填，支持分别复制 IP、地址和邀请链接。打开邀请链接后直接显示加入页并填好房间信息（`src/online/{client,room-invite}.js`、`src/ui/app.js`、`src/data/english-text.js`）。
- 本地通过 `npm run lint`、`npm run typecheck`、`npm run build` 和驾驶、骑手皮肤、运行时架构检查。临时验证了专业模式左右直角弯及双人联机换图发车，未更新基线。

## 6.0.2 · QSS 2 骑手皮肤与触屏加载优化

- 打开「车库 → 骑手皮肤」，从人形、Q 版、动物、毛绒、机器人和异形六种基础模型中选一款，点「生成草稿」就能试穿。极低自由度只需填写外观参数，低、中、高仍可自由建模。旧版皮肤和提示词继续可用。
- QSS 2 支持曲面、图案、局部材质和关节动作。想只改一处时，先点「记住原稿」，锁定要保留的零件，再复制局部精修提示词。导入改稿后可以对照两版，或导出六视图。
- 车库和联机服务都会校验模型。你可以隐藏指定玩家或所有人的自定义皮肤。联机沿用协议 v9，建议房主和加入者都升级到 6.0.2，以便看到新皮肤。桌面版可从 6.0.1 迁移存档。
- 触屏单人旅行分批加载场景，减少切换地图时的长时间停顿，降低伦敦和粤海加载建筑时的临时内存占用。在「设置 → 常规与画面」可选自动、固定或不限帧率。
- 在线打开新版后，网页版会更新离线缓存。已打开的骑行可以继续，下一次离线启动会使用更新后的内容。

## 2026-12-17 · 6.0.2 发行验收

- `scripts/build-pages.mjs` 按页面、样式、游戏脚本和 Service Worker 源码生成注册版本。用 `node scripts/verify-pages-pwa.mjs --prebuilt` 验证新旧注册地址、缓存切换、离线重开与存档保留，Chrome 软件渲染和硬件加速通过。另用 6.0.1 和 6.0.2 两份实际页面验证离线升级。没有变更性能或画面基线。
- `npm run release:github` 白名单导出的隔离副本通过 35 项检查。解压两种桌面包后运行 `node scripts/verify-desktop-start.mjs` 与 `--portable`，核对 5 份附件 SHA-256。硬件加速下 `node scripts/verify-all.mjs --skip-build --check=yuehai-interactions` 与 `--check=multiplayer-host` 通过。
- `scripts/verify-browser.mjs` 在横屏切换后确认比赛恢复并连续运行，再发送双指输入。`scripts/verify-yuehai-life.mjs` 在送达提示收起前后检查候车键，等位置稳定后再点击。保留原有断言、超时和自动暂停规则。`node scripts/verify-all.mjs --skip-build --check=browser --part=mobile`、`--check=yuehai-interactions` 与 `--checks=player-performance,performance` 通过。

## 2026-12-17 · 6.0.2 本地测试版 · QSS 2 骑手皮肤

- 基于 6.0.1 第二轮触屏与跨图优化后的工作树。车库新增极低自由度和六种自动基础款，低、中、高均可自由建模，保留 v1 导入、提示词、存档、影子和转换副本。支持任意零件锁定、局部精修、固定动作对照、六视图导出和隐藏联机皮肤。入口见 [创作规范](FORZERO-ROUTE-SKIN-DESIGN.md#qss-2-骑手皮肤)、`src/ui/{settings-dialog,workshop-skin-import,workshop-skin-preview}.js`、`src/data/rider-skin-prompt.js` 与 `scripts/skin-studio.mjs`。
- `src/data/skin-{v2,bases,surfaces}.cjs`、`shared-rules.cjs`、`src/ride/{rider-skin,skin-studio,skin-animation,models}.js`、`src/render/{workshop-preview,preview-mesh,shaders,pose-stream,ride-models}.js` 与 `server/server.mjs` 接入连续截面、曲线、网格、调色板图案、局部材质、关节和远景简化。新规范上限 192 件、64 色、128 KiB、6,000 面，动态部分至多 1,800 面。维持 v1 原预算。发光按总面积限亮，玻璃限制覆盖。跨端重算几何与规范哈希。未更改物理、成绩、地图快照或历史性能基线。
- 六道文字题 × 三档模型 × 两代高自由度提示词共 36 份独立创作，首轮旧版通过 12/18，新版 11/18。修正发光和躯干判断后重放原始回复，新版通过 15/18。修正后在同一候选渲染器定格并随机分行，三位独立评委按多数票选出新版 12 胜 6 负，弱、中、强档各 2、4、6 胜。极低档另验 6/6。弱档新增三题，修订提示词首稿 3/3，原提示词 0/3，补正原稿后匿名复评三题均选修订版。仅反映本地样本。原稿、修改记录和报告留在 `dist-v2/skin-602/`。
- `npm version --no-git-tag-version 6.0.2` 同步版本和存档兼容清单。`npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-all.mjs --skip-build --fast --summary`（34 项）、`node scripts/verify-rider-skins.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-ride-presentation.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-release-staging.mjs` 和 `node server/verify.mjs` 通过。设置 `FORZERO_BROWSER_GPU=hardware` 后执行 `node scripts/verify-four-player.mjs`，四端 v2 互验、切回 v1、断线重连、WebRTC 比赛与离房清理通过。
- `node scripts/skin-studio.mjs views <文件> --all` 输出四车合图。`node scripts/verify-skin-studio.mjs` 传四个 `--sample`，桌面窗口、全屏与 `--mobile=dist-v2/forzero-budget-mobile.html` 离线触屏模拟分别通过。实骑四份作品共 21,682 面，另测四份各 6,000 面、活动部分各 1,792–1,796 面的合成负载，第一和第三人称均正常。8,000 面仅作独立几何比较。未做手机真机帧率或长期内存结论。

## 2026-12-17 · 6.0.1 本地测试版 · 伦敦与粤海建筑加载峰值

- [运行时计划](src/runtime/PLAN.md#ios-骑行与跨图性能计划)更新 P0-B、P1-B，并区分 P2 独立分区。[建筑内存对照](src/render/solid-memory-6.0.1.md)记录八图、各步前后数据、代价及复测命令。本轮以首轮完成后的工作树为原版，保留 `dist-v2/solid-peak-617/before`、分项报告和最终 `checked`。测试断言和历史基线未改。
- `src/world/scene-builder.js`、`src/world/maps/{bloomsbury*,yuehai*,campuses/*}.js`、`src/runtime/world-lifecycle.js`、`src/ui/riding-scenes.js`、`src/render/{solid-pages,bounds,distant-detail,scene-upload,webgl-renderer}.js` 在五图触屏单人标准和节能档分帧建图，按完整模型写入同一顶点缓冲，保留原近远景、遮挡、原生尺寸和模拟。粤海复用原高程格。`src/core/shape.js` 和 `src/world/foliage-layer.js` 复用独占树木、道路存储。固定预分配试验增加三图建筑峰值，未采用。
- `node scripts/measure-scene-transfer.mjs --baseline=dist-v2/solid-peak-617/before --touch-standard --overlap --pages` 实测首访建筑阶段几何暂存采样峰值，伦敦 56.65 → 21.02 MiB，粤海 104.45 → 51.78 MiB。模拟无数组转移能力时粤海首访建筑峰值保留约 52.1%。正常路径八图树木打包均下降。粤海重访全程 98.25 → 50.01 MiB。用 `scripts/measure-touch-travel.mjs` 分开测时间和 `--working-set --upload-memory`。Chrome 首访建筑阶段 JS 峰值伦敦 184.38 → 145.17、粤海 263.26 → 199.10 MiB。最长回调间隔分别 228.7 → 126.7、321.5 → 251.7 ms。伦敦首帧提交晚 85.5 ms，冷启动及提交后堆有上升，进程工作集未证实稳定下降。
- `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-all.mjs --skip-build --fast --summary`（34 项）、15 项定向回归及 touch-travel、mobile-lifecycle 通过。新增 [solid-pages](scripts/verify-solid-pages.mjs) 对拍五图逐索引属性。另过 `scripts/compare-scene-queries.mjs --uploads --active --lighting-cycle` 八图及缓冲转移不可用路径、`scripts/verify-map-assets-perf.mjs --uploads --harbor`。用 `scripts/compare-ride-rendering.mjs` 固定标准车流，伦敦晴与粤海雨共六帧逐像素一致。
- `scripts/verify-mobile-lifecycle.mjs` 通过首块与分批中途失败回滚、取消、重试、十轮 80 次旅行和 3 次 WebGL 恢复。手机和平板视口各跑八图原生骑行，手机 P99 提交间隔 18.2 → 20.2 ms，平板 18.3 → 18.3 ms。未证实持续帧率提升。以上为 Windows Chrome 与 Node，iPhone 13 Pro、iPad Pro M1 的 Safari 和 Chrome 仍待验证实际内存、白屏或重载、长骑和恢复。

## 2026-12-17 · 6.0.1 本地测试版 · 八图触屏加载和骑行

- [性能计划](src/runtime/PLAN.md#ios-骑行与跨图性能计划)更新 P0、P1、P2 进度。[分项报告](src/render/ios-performance-6.0.1.md)列出逐图数据、构建身份、未采用的试验和复测命令。原工作树、客户端、JSON、日志和对拍图保存在 `dist-v2/ios-plan-617/`，原测试断言和基线保持不变。
- `src/data/display-resolution.js`、`src/render/{scene-upload,bounds,webgl-renderer}.js` 和 `src/ui/riding-scenes.js` 让触屏标准和所有节能档跳过体素，升档重建光照，降档回收。八图首访、重访、跳过与补建对拍通过。用 `scripts/measure-scene-transfer.mjs` 记录分层暂存、释放和失败回滚。粤海与伦敦最大暂存仍在建筑打包时。
- `src/runtime/world-lifecycle.js` 和 `src/ui/app.js` 按批上传触屏单人旅行场景，批间保留旧图查询和车流。`node scripts/measure-touch-travel.mjs` 同机三轮对照，手机视口标准原生，香港直达伦敦首帧提交 902 → 744 ms，粤海首次 1197 → 1025 ms。两段最长回调间隔分别 860 → 302、1173 → 402 ms。启动堆中位数上升，进程工作集峰值未证实下降。
- `src/render/frame-plan.js` 和渲染器分别判断触屏标准档镜头平移与转向。`scripts/measure-touch-passes.mjs` 测得香港晴雨反射 GPU 用时下降，手机八图提交间隔 P95 17.5 → 17.4 ms、P99 均 18.1 ms，最长 19.4 → 21.2 ms。`scripts/compare-ride-rendering.mjs` 晴雨桌面弯道六帧一致，触屏运动 120 帧差异见报告。
- `scripts/build.mjs --lazy-surveys` 仅用于开发验证，启动堆下降但伦敦重访变慢。`node lab/measure-partitions.mjs` 对拍三图植被，验证哈希、修订回退和独立释放。香港近景仍有迟到，正式包不加预编译分片。保留原画质、原生像素、完整几何和模拟时钟。
- `npm run lint`、`npm run typecheck`、`npm run build`、`node node_modules/typescript/bin/tsc -p lab/jsconfig.json --noEmit`、`node scripts/verify-all.mjs --skip-build --fast --summary`（34 项）和 13 项定向回归通过，含 runtime-architecture、six、six-hlod、地图和渲染。另过 touch-travel、mobile-lifecycle、伦敦和粤海 ride、browser 的 desktop、mobile 和 display-mobile。`scripts/verify-mobile-lifecycle.mjs` 通过香港至伦敦失败回滚、取消和重试、手机与平板八图实骑、十轮 80 次旅行和 3 次上下文恢复。
- 以上为 Windows Chrome 与 Node。iPhone 13 Pro、iPad Pro M1 的 Safari 和 Chrome 均待实测，尤其是实际可控、白屏或重载、长时帧率、系统内存与前后台恢复。

## 2026-12-17 · 6.0.1 · iOS 骑行与跨图性能计划

- [架构计划](src/runtime/PLAN.md#ios-骑行与跨图性能计划)新增七项待办，分别覆盖进图计算与内存、持续骑行、静态资源预编译和分区加载。[工程索引](FORZERO-WORK-GUIDE.md#触屏旅行与资源回收)增加接手入口。仅更新文档，未改变游戏行为、默认画质或性能基线。
- `node scripts/verify-all.mjs --file=src/runtime/PLAN.md --file=FORZERO-WORK-GUIDE.md --file=CHANGELOG.md --summary` 通过 `ci-scope` 和 `hygiene` 两项检查。三份文档的 `git diff --check` 通过。

## 2026-12-17 · 6.0.1 本地测试版 · 触屏切图复测 2

- `src/ui/render-loop.js`、`src/ui/app.js`、`src/runtime/world-lifecycle.js` 和 `src/render/webgl-renderer.js` 在触屏旅行时收缩画布。单人旅行复核成功后先归还旧图可重建的大网格缓冲，保留原索引和车流，目的地上传成功后再提交场景，下一帧恢复绘制。上传失败重建原图。`src/render/radiance-grid.js` 将体素临时颜色改为按行分配。
- `src/runtime/ride-journal.js` 和 `src/render/scene-upload.js` 在测试设备本地记录目的地、建图和分层上传进度、首帧绘制及提交。`scripts/serve-ios.mjs` 测试页标记为「切图复测 2」。香港前往伦敦途中白屏的真机原因尚未确认。
- `node scripts/verify-mobile-lifecycle.mjs --london --resolution=auto --ride-seconds=6 --fail-upload` 验证失败后香港画面、骑手、静态顶点缓冲和再次出发。`--london --resolution=auto --ride-seconds=5 --all-maps`、`--london --tablet --ride-seconds=7` 和 `--rounds=10` 通过，含 80 次切图和 3 次 WebGL 恢复。另过 `--check=touch-travel` 和 `--check=bloomsbury-browser --part=ride`。
- 同机触屏模拟首次上传伦敦大顶点缓冲时，香港同类缓冲从 5.1 MiB 降为零。伦敦体素临时数组从 15.3 降至 7.2 MiB。两项统计独立，不能相加估算 iOS 内存。`node scripts/compare-scene-queries.mjs --baseline=dist-v2/ucl-switch/before --uploads --active` 通过，禁用 WeakRef 和 ArrayBuffer 扩容与转移接口复验一致。见 [八图对照](src/render/memory-6.0.1.md)。未重采基线。
- `npm run build`、`npm run lint`、`npm run typecheck`、`node scripts/verify-runtime-architecture.mjs` 和 `node scripts/verify-all.mjs --skip-build --file=<改动路径> --summary` 的 19 项检查通过，含地图资源、触屏旅行、桌面与触屏浏览器、骑行表现及联机回归。

## 2026-12-17 · 6.0.1 本地测试版 · 八图触屏骑行与异常记录

- `src/render/webgl-renderer.js` 在触屏初始化时准备路灯和车流程序，首遇灯光时复用。原生档的自动抗锯齿使用 FXAA，超 95 万像素的触屏画布也不自动升到 MSAA。标准档使用较小的近影和精简后处理，过载时降低远景和特效负担，保留路面积水涟漪。原生和指定尺寸仍按玩家设置，自动分辨率上限从 168 万提高到 260 万像素。见 `src/data/display-resolution.js`。
- `src/runtime/frame-pacing.js`、`src/data/frame-timing.js`、`src/ui/app.js`、`src/ui/settings-dialog.js` 和 `src/index.html` 增加自动、30、60 和不限制四项触屏帧率上限。输入和模拟沿用原有时钟。旅行分帧释放渲染目标和准备目的地，保留旧图至上传成功。开启续骑后定期保存安全停车位置。`src/runtime/ride-journal.js` 记录近期帧间隔、地图、画质、暂停、恢复和上下文事件，保留最近两次运行的摘要，不参与成绩和存档导出。
- 运行 `npm run build` 后用 `node scripts/serve-ios.mjs` 提供同一局域网真机测试入口。回环地址测试通过原生与自动入口、30 FPS、重载后查看暂停记录及非游戏路径拒绝。见 [真机步骤与专项入口](FORZERO-WORK-GUIDE.md#触屏旅行与资源回收)。
- 同机 Chrome 159、RTX 5070 Ti Laptop 触屏模拟，`node scripts/verify-mobile-lifecycle.mjs --ride-seconds=12`，平板加 `--tablet`，对照加 `--build=dist-v2/ios601/before --measure-only`。从香港到粤海南馆，标准、原生、自动抗锯齿，从落点直骑并人为暂停后继续。1170 × 2532 最长 WebGL 提交间隔从 1898.8 降到 20.2 ms，2388 × 1668 从 1908.9 降到 25.6 ms。所跟踪的纹理与渲染缓冲峰值分别从 141.2 到 46.9 MiB、124.5 到 59.4 MiB。指标不含全部驱动或进程内存。
- `node scripts/verify-mobile-lifecycle.mjs --ride-seconds=8 --all-maps` 手机与平板共 16 组通过。`--rounds=10` 完成 80 次跨图、80 次前后台和 3 次 WebGL 恢复。报告保留在 `dist-v2/ios601/after`。`node scripts/verify-player-performance.mjs --hardware --touch-auto --soak --map=yuehai --weather=rain` 的 1800 个有效绘制间隔平均 16.67 ms，最长 20 ms。桌面 `--hardware --desktop-only --require-target` 和 `node scripts/verify-performance.mjs --hardware --route --cycles=2` 通过。
- 运行 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-runtime-architecture.mjs` 和 `node scripts/verify-all.mjs --skip-build --file=<改动路径> --summary` 的选测，分批通过浏览器、画质、骑行表现、资源回收、界面、联机及规则检查。限帧后的图像与特效测试按实际提交帧取样，未重采基线。未连接 iOS 真机，自动暂停和白屏重启的原因、30 分钟持续游玩仍待实机确认。未公开发布。

## 6.0.1 · 自选时间与天气、平板摇杆和跨图内存优化

- 在「设置 → 骑行环境」中按分钟选择出发时刻，支持定格天色或让时间流动。六种天气可以与任意时刻组合，伦敦自由骑行还能跟随当地时间。
- 平板和手机可以单独调整摇杆大小与触控范围，调节范围为 50% 至 300%。原有左右手设置和踏板布局继续可用。
- 房主可以在大厅设置起始时刻、时间流速和天气。**联机协议已更新至 v9，房主和加入者都需要升级到 6.0.1。** 桌面版支持从 6.0.0 迁移存档。
- 减少了地图加载时的大块内存复制，离开伦敦后可释放闲置的街道和建筑索引。再次进入伦敦时可能多等约 0.1 秒。Windows 独立窗口八图连骑的进程总工作集峰值中位数约为 1.20 GB，仍高于 1 GB。

## 2026-12-17 · 6.0.1 本地测试版 · 场景上传与独立窗口内存峰值

- `src/core/shape.js`、`src/data/map-assets.js`、`src/world/scene-builder.js` 和 `src/render/bounds.js` 共用只写实体顶点缓冲，延后分配铺面，越界时独立扩容。`src/world/maps/bloomsbury.js` 允许回收离图后闲置的布局。`server/server.mjs` 让本地和房主服务共用压缩快照，按请求流式解压。
- 压缩版独立窗口八图两圈交错各三次，常驻中位数由 1,059.93 到 1,054.24 MB，进程总工作集峰值中位数由 1,200.01 到 1,202.66 MB，**未达 1 GB**。切图 JS 峰值由 254.55 到 244.16 MB，再进伦敦由 600.2 到 711.3 ms。原始样本和逐图曲线保留在本机 `dist-v2/peak-601`。另跑 `node scripts/verify-performance.mjs --hardware --route --cycles=2`，分开加 `--gpu-memory --travel-input` 和 `--retained-heap`。[测量方法和完整对照](src/render/memory-6.0.1.md)列出开发版结果。
- `node scripts/compare-scene-queries.mjs --baseline=dist-v2/peak-601/before --uploads --active` 首访与再访共 16 组摘要一致，禁用 WeakRef 与 ArrayBuffer 扩容、转移接口后重验一致。`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 通过，增加共用底层缓冲的收拢、扩容及释放检查。未重采基线。
- `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build --summary` 34 项和 `node scripts/verify-all.mjs --skip-build --file=<改动路径> --summary` 25 项通过，含运行时架构、运行时一致性、四人联机和浏览器骑行。
- `scripts/verify-whut-browser.mjs` 分别校验武理 97 块牌面与 76 层纹理、广工和郑大各 13 块牌面与 12 层纹理，逐块核对文字、颜色、层号和三角形索引。`node scripts/verify-all.mjs --skip-build --file=scripts/verify-whut-browser.mjs --summary` 8 项通过，含触屏旅行与剧情。确定性比赛和 `--check=browser` 的桌面与手机两部分通过。
- `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target --baseline=dist-v2/peak-601/before/desktop` 和 `node scripts/compare-ride-rendering.mjs` 的栖霭湖四骑雨天性能检查通过。粤海晴天、伦敦夜间和栖霭湖雨天九对画面 RGB 一致。
- `npm run build:release:win -- --out=dist-v2/peak-601/local` 的五项清单哈希、`node scripts/verify-desktop-start.mjs` 两种解压包的启动与传输编码校验通过。`node scripts/verify-mobile-lifecycle.mjs --build=dist-v2/peak-601/local --rounds=2` 完成 16 次旅行和 3 次 WebGL 恢复。版本保留 6.0.1，未发布。

## 2026-12-17 · 6.0.1 本地测试版 · 场景内存与八图对照

- `src/world/{mesh-surface,collision-index,registry,geometry,scene-builder,foliage-layer}.js`、`src/core/shape.js`、`src/data/map-assets.js` 和 `src/world/maps/{yuehai,bloomsbury}*.js` 复用规则地形角点，按需建立查询索引与铺面网格，推迟展开树冠并复用相同路牌。非规则地形保留原三角形顺序和双精度坐标。`src/render/{radiance-grid,scene-upload}.js` 压紧光照体素并释放中间缓冲。
- `node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input` 同机交错各三次。骑行 JS 中位数从 215.34 降至 174.03 MiB，切图 JS 采样峰值从 525.04 降至 309.84 MiB。Chrome 全进程工作集中位数增加 0.46%，峰值下降 0.47%，均在轮次波动内。帧间隔 P95 中位数持平，切图中位数增加 5.7 ms。未达到原占用 10% 的目标。[八图实测与复测](src/render/memory-6.0.1.md)另列回收后留存、压缩包和画面对照。
- `node scripts/compare-scene-queries.mjs --baseline=<对照源码目录> --uploads --active` 的八图首访与再访共 16 组摘要一致。旧上传范围、地表高程和跟车相机对照、`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 通过。`scripts/verify-six.mjs`、`scripts/verify-terrain-transition.mjs` 扩充光照与地形边界用例，`scripts/verify-browser-startup.mjs` 分别核对六种天气和四个时段的中英文选项。未修改回归基线。
- `npm run lint`、`npm run typecheck`、`npm run build` 和 `npm test -- --skip-build --summary` 的 34 项快速回归通过。`node scripts/verify-all.mjs --file=<改动路径> --summary` 通过 31 项，含运行时架构、运行时一致性和确定性比赛。其余两项用 `--skip-build --check=browser-startup` 与 `--skip-build --check=ride-presentation` 分别复验通过。
- `npm run build:release:win -- --out=dist-v2/optimized-6.0.1` 单独输出本地包。五项清单校验、`node scripts/verify-desktop-start.mjs` 两种桌面包、`node scripts/verify-all.mjs --skip-build --check=browser --part=desktop --summary` 和 `--part=mobile` 通过。`node scripts/verify-mobile-lifecycle.mjs --rounds=2` 在离线触屏模拟中完成 16 次旅行与 3 次上下文恢复。版本仍为 6.0.1，未公开发布。

## 2026-12-17 · 6.0.1 本地测试版 · 平板摇杆与骑行环境

- `src/data/interface.js`、`src/ui/{drive-input,hud-controls,settings-dialog}.js`、`src/styles/hud-compact.css` 增加独立的 50% 至 300% 摇杆和触摸区域缩放。保留旧尺寸偏好、推满行程、左右手互换和双键踏板，平板小地图避开手机按钮。
- `src/index.html`、`src/data/{weather,english-text}.js`、`src/world/{traffic,ride-environment}.js`、`src/render/{atmosphere,webgl-renderer}.js`、`src/runtime/resume-ride.js` 将骑行时刻与降雨分开。全天可按分钟设置，支持固定、流动、四个快捷时段和六种天气。自选天色不改变车辆、比赛或剧情任务计时。
- `src/data/{shared-rules,district-rules,tuning-190}.cjs`、`src/online/`、`server/server.mjs` 通过联机协议 v9 同步房主的起始时刻、流速和天气。发车时锁定，街区捉人两轮共用。`src/race/environment-key.js` 沿用旧预设的成绩标识，自定义环境单独匹配影子。桌面启动器兼容 6.0.0 存档。公开下载仍指向 6.0.0。
- `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build --summary` 通过，快速回归 34 项。`node scripts/verify-all.mjs --skip-build --checks=six,deterministic-race,runtime-architecture --summary` 通过，含 1,440 个时分值、跨日、动态晴雨和旧成绩兼容。未修改回归基线。
- Chrome 159 下 `node scripts/verify-all.mjs --skip-build` 的 `--check=browser --part=desktop`、`--check=browser --part=mobile`、`--check=bloomsbury-browser --part=ride` 和 `--checks=ui,phone-browser` 通过。覆盖窗口、全屏、横竖屏触控模拟、300% 摇杆、固定夜雨与离线续档。`node scripts/verify-phone-browser.mjs --build=dist-v2 --story` 通过。`--check=multiplayer-network` 与 `FORZERO_BROWSER_GPU=hardware` 下的 `node scripts/verify-four-player.mjs` 均通过，四端同步时分和天气，验证发车、排名、重连及捉人换边。
- `npm run build:release:win -- --out=dist-v2/local-6.0.1` 完成本地打包。清单 5 项 SHA-256 一致，两个 ZIP 解压后分别使用 `node scripts/verify-desktop-start.mjs` 和 `--portable` 验证启动、存档隔离及旧版迁移。未发布。

## 2026-12-17 · CI 并行验收与发行候选保护

- `scripts/verify-mobile-lifecycle.mjs` 读取构建目录与浏览器通信时限，按地图输出切换、像素读取、冻结、唤醒和 WebGL 恢复进度。托管软件渲染单次通信上限 120 秒，任务上限 30 分钟。对 Windows 发行构建执行 `node scripts/verify-all.mjs --skip-build --check=mobile-lifecycle --summary` 通过，8 次旅行、3 次上下文恢复，隐藏页的目标缓冲区均已释放。保留原分辨率和全部断言。
- `.github/workflows/{ci,browser-checks,release}.yml`、`scripts/{ci-scope,verification-modules,verify-ci-scope,verify-hygiene}.mjs` 让源码和浏览器共用一次 Linux 构建，所有选中分组仍须通过。按 6.0 候选与主分支的差异核对，50 个 Node 检查分为 4 组，28 个浏览器专项分为 36 个任务。普通、全量与发行耗时分别按 5、15、20 分钟提醒。
- `scripts/lib/{ci-browser,display-resolution-check,verification-summary}.mjs`、`scripts/verify-{all,browser,yuehai-browser,bloomsbury-browser,pages-pwa}.mjs` 支持独立复现触屏、桌面、存档、画质和校园场景，Pages 构建隔离。新增 `scripts/stage-release.mjs --candidate=<完整提交号>`，更新 `scripts/verify-release-staging.mjs` 和 `FORZERO-WORK-GUIDE.md`。
- 本地 `npm run lint`、`npm run typecheck`、`npm run build -- --out=dist-v2/ci-checks-8d7abf8/final`、`node scripts/verify-ci-scope.mjs` 与 actionlint 通过。`node scripts/verify-all.mjs --skip-build --fast --summary` 通过 34 项，另验 `verification-summary,release-staging,runtime-architecture`、`pages-pwa` 和 11 个 `--check=… --part=…` 分组。Chrome 159 覆盖窗口、全屏和横竖屏触控，粤海 71 项与伦敦 38 项采样名和原完整报告一致。隔离检出验证候选暂存与复用成功，拒绝错误提交和工作树漂移。未更改游戏或回归基线。

## 6.0.0 · 伦敦 UCL 与深圳大学粤海校区

- 从香港大潭笃水塘出发，通过「站点旅行」前往伦敦 UCL 主庭院、13 个车站入口或深圳大学图书馆南馆。桌面版和手机离线版均内置两座校园，八张官方地图共 50 条固定赛道。
- 伦敦有 12 条赛线，支持街边投递与英镑账单。粤海校区有 8 条赛线，可乘荔园小巴、沿文山湖骑行，或挑战 4.76 公里的荔园环城耐力赛。
- 路线工坊按弯道和里程设置检查点，支持最长 20 公里的单圈路线。旧路线码仍可使用。恢复自由骑行后，车辆会停在存档位置，踩油门或刹车即可出发。
- 进阶和专业驾驶支持弯前制动、入弯松刹和出弯补油。键盘和触屏踏板按住越久，制动力越强。摇杆和扳机按行程控制。骑手会自动调整姿态，已移除手动重心操作。

## 2026-12-16 · 6.0.0 发行检查

- `package.json`、`src/data/maps.cjs` 与下载入口核对为 6.0.0、粤海 P6 和伦敦 P6。`npm run build:release:win`、`npm run lint`、`npm run typecheck`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-route-builder-chase.mjs` 通过，包含广工三圈 57.59 公里模拟完赛。未修改基线。
- 12 月 17 日复测通过 `node scripts/verify-browser.mjs --mobile-only` 和 `node scripts/verify-bloomsbury-browser.mjs`。横竖屏分别从同一上车点验证直线冲刺、制动与轮载。伦敦关闭设置后核对手机按钮可点击。粤海专项输出各机位进度，保留全部场景和检查条件。

## 2026-12-16 · 6.0.0 进阶与专业驾驶的制动和过弯

- 急弯前稳住刹力，入弯逐步松刹，沿出口回正补油。进阶和专业按轮载分配制动力，结合转向、侧滑、锁轮和实际转角调整弯中抓地与出弯动力。锁轮和严重侧滑会失去优势。标准驾驶、平路极速、预算分组和驾驶规则 v8 保持不变。涉及 `src/data/{dynamics,ride-controls}.js`、`src/ride/{control-state,dynamics,physics}.js`。
- `src/ui/drive-input.js` 和 `src/simulation/step.js` 区分按键与模拟刹车。键盘与触屏踏板按住逐渐加深，摇杆和扳机随行程控制。同步 `src/ui/settings-dialog.js`、`src/data/english-text.js`、`README.md` 与 `FORZERO-WORK-GUIDE.md`。未新增按键。
- 原装自行车在香港抽水站跨线天桥按 120 Hz 模拟，无风、无车流、无冲刺。取各组同范围试跑中按序过门且未碰墙的最快用时。晴天模拟键盘转向与刹车，标准、进阶、专业分别为 14.397、13.904、13.654 秒，雨天分别为 15.206、14.975、14.848 秒。仅作本地调校参考，未新增断言或改动回归基线。
- `npm run build -- --out=dist-v2/ride-cornering/final` 后以该目录为 `FORZERO_BUILD_DIR`。对上述源码和文档执行 `node scripts/verify-all.mjs --skip-build --file=… --summary` 通过 16 项，含 lint、typecheck、ride-controls 和 runtime-architecture。追加 `--checks=browser,ride-presentation` 及 `--checks=data,replay-record,drafting-ai,save,multiplayer-network` 两组共 7 项通过。Chrome 159 验证窗口、全屏、离线触屏和中英文设置提示。

## 2026-12-16 · 6.0.0 移除手动重心控制

- 三种驾驶模式均移除前倾和后移操作。I、K 可重新绑定，手柄右摇杆不参与驾驶。触屏摇杆模式保留独立冲刺或技能键，与摇杆中心等高，支持左右互换。轮载表仅在详细 HUD 显示。同步 `src/index.html`、`src/ui/{drive-input,settings-dialog}.js`、`src/data/{key-bindings,english-text}.js`、`src/styles/{hud-compact,ride-instruments}.css`、`README.md` 和 `FORZERO-WORK-GUIDE.md`。
- `src/simulation/step.js`、`src/data/{dynamics,ride-presentation}.js`、`src/ride/{physics,dynamics,ride-feedback,suspension-pose,models}.js`、`src/render/{bicycle-presentation,pose-stream,ride-camera,rider-view}.js`、`src/ui/app.js` 与 `src/replay/ride-clip.js` 删除手动重心输入及姿态通道。保留加减速载荷转移、悬挂、自动伏身与站姿踩踏、起跳调姿和空中特技。沿用驾驶规则 v8，未变更成绩分组或回归基线。
- `npm run lint`、`npm run typecheck`、`npm run build -- --out=dist-v2/ride-no-shift/current`、`node scripts/verify-ci-scope.mjs` 通过。按文件选测后分组运行 `node scripts/verify-all.mjs --skip-build --checks=… --summary`，驾驶、运行时、画面、回放、地图、赛事、浏览器、联机等 42 项通过。另跑 `node scripts/verify-ui.mjs --screenshots`、`node scripts/verify-browser.mjs --mobile-only` 和 `node scripts/verify-campuses.mjs --browser --platform=mobile --build=dist-v2/ride-no-shift/current --out=dist-v2/ride-no-shift/campus` 通过。Chrome 159 模拟触屏，覆盖横竖屏、150% 缩放、换手、双指取消、双键踏板及加速与制动时的轮载变化。

## 2026-12-16 · 6.0.0 开发脚本与旧实验清理

- 移除 `scripts/build-whut-preview.mjs`、`scripts/fixtures/whut-play.html`、`lab/report.mjs`、`scripts/lib/verification-experiment.mjs` 和 `src/world/maps/campus-plan/TASKS.md`。校园交付依据保留在 `DELIVERY.md`。更新同目录指南、`FORZERO-WORK-GUIDE.md`、`src/runtime/PLAN.md` 和 `src/render/README.md`，由 `scripts/verify-hygiene.mjs` 校验校园文档链接和锚点。
- `scripts/verification-catalog.mjs` 直接调用美术、物理和移动端检查。`scripts/capture-six.mjs` 与 `lab/gallery.mjs` 共用场景清单，5 组常规对照与 12 组香港对照分目录保存。`lab/verify-geometry.mjs` 覆盖 8 张地图。武理与手机浏览器检查默认读取当前构建，`mobile/ride.mjs` 验证摇杆、冲刺、悬挂和松手复位。
- `npm run lint`、`npm run typecheck`、`npm run build` 通过。`node scripts/verify-all.mjs` 按文件检查通过 `ci-scope` 和 `hygiene`，隔离构建通过其余 33 项快速检查及 `--skip-build --checks=six,six-art,six-physics,six-mobile,six-preview,six-hlod --summary`。另跑 `node lab/verify-geometry.mjs`、`node scripts/capture-six.mjs`、`node lab/gallery.mjs` 和桌面、触屏两端的 `verify-whut-motion.mjs --quick`、`verify-whut-browser.mjs --bump`、`verify-phone-browser.mjs`（含 `--story`），均通过。未变更性能基线。

## 2026-12-16 · 6.0.0 路线工坊检查点与长距离比赛

- **选线与过弯**　`src/data/routes.js`、`src/world/{workshop-course,route-builder,seed-courses}.js` 和 `src/race/course-variants.js` 按赛线里程、弯道与绕行距离选门。六图工坊的中途门至少相隔 45 米，正反向分别选出弯位置，首尾各留 40 米。伦敦 Whitfield Street 至 Montague Place 的 34 段道路由 33 个中途门减为 6 个。固定赛、种子赛及周赛保留原布局。旧 R1 可重建原路，门位变化的成绩和影子按布局区分。
- **工坊地图**　`src/index.html`、`src/ui/{map-controls,map-navigation,minimap,course-preview,seed-dialog,app}.js`、`src/styles/route-map.css` 及中英文词条按缩放显示路口，区分选点、实际门位和起终线。可核对比赛里程、检查点数、分享码与发车时限。使用「看选线」后转屏可重新取景。
- **长距离**　`src/data/shared-rules.cjs`、`src/online/room-session.js`、`server/{server.mjs,room-rules.cjs}`、`src/race/{time-trial,records,personal-results,record-settlement,budget-challenge}.js`、`src/replay/{replay-core,ghost}.js`、`src/ui/{race-hud,save-sync-engine}.js` 支持 20 公里、1024 段和 12288 字符。整场按时速 18 公里计算时限，最少 60 分钟，三圈最长 200 分钟。长录像优先保留转弯和复位，联机支持超过 50 公里的行程和位置序号回绕。栖霭湖仍限单机工坊。
- **验证**　`npm run lint`、`npm run typecheck`、`npm run build -- --out=dist-v2/workshop-check/final` 通过。指定该构建为 `FORZERO_BUILD_DIR` 后，`node scripts/verify-all.mjs --skip-build --checks=runtime-architecture,route-builder-chase,budget-challenge,personal-results,replay-record,save,online,campuses,whut,maps-shunde2,yuehai-routes,bloomsbury,deterministic-race,runtime-parity --summary` 通过 14 项。另验 `--checks=route-builder-chase,properties,mutations`、`--checks=multiplayer-network,desktop-start`、`--checks=campus-browser`、`node scripts/verify-ui.mjs --screenshots` 和 `node scripts/verify-campuses.mjs --browser --platform=mobile` 通过。广工三圈约 57.59 公里模拟完赛，成绩及影子回读通过。Chrome 159 窗口、全屏和离线触屏模拟核对伦敦选线、门位与转屏。未测手机真机，未更新性能或固定赛道基线。

## 2026-12-16 · 6.0.0 开发指引与离线触屏验收

- 修复 `AGENTS.md`、`FORZERO-WORK-GUIDE.md`、`src/runtime/PLAN.md`、`src/render/README.md` 的 9 处失效链接，历史记录中停用的文件改用原名标注。`scripts/lib/source-contracts.mjs` 与 `scripts/verify-hygiene.mjs` 检查本地文件和标题锚点。`eslint.config.mjs` 与 `scripts/verify-lint.mjs` 补验类型错误压制指令。
- `.dsh/skills/verify-forzero/` 合并三份操作说明。`verify.mjs` 从默认摇杆切换到双键，分开启动各组转向手势。`frames.mjs` 核对采样间隔、菜单时钟、发车、按键高亮与实际输入。9 次隔离对照中，完整、领域、最小指引的 17 项探针中位数分别为 17、17、14。回收 7 份临时开发构建及 65 个缓存目录，保留候选包、原始证据和基线。
- `node scripts/verify-all.mjs --file=eslint.config.mjs --file=scripts/lib/source-contracts.mjs --file=scripts/verify-lint.mjs --file=scripts/verify-hygiene.mjs --file=AGENTS.md --file=FORZERO-WORK-GUIDE.md --file=src/runtime/PLAN.md --file=src/render/README.md --summary` 通过 4 项。`npm run build -- --out=dist-v2/ride-work/build` 后以该目录为 `FORZERO_BUILD_DIR`，`node scripts/verify-all.mjs --skip-build --checks=release-staging,runtime-architecture,ride-controls,ui,browser --summary` 通过 5 项。Chrome 159 下 `node .dsh/skills/verify-forzero/verify.mjs` 的 `doctor`、`menu`、`trial`、`steering` 和 `steering --portrait` 通过，核对 38 张截图，拒绝 32 个实录变异样本。未改游戏逻辑或性能基线。

## 2026-12-16 · 两校打包与离线验收

- `node scripts/verify-ride-audio.mjs` 与 `node scripts/verify-four-player.mjs --host-render-only` 通过。落地音效在渲染提交后采满观察窗口，四人碰撞按新接收的对手位置推进固定步并核对前车收到的冲量消息。
- 从香港大潭笃水塘出发，通过「站点旅行」前往伦敦 UCL 主庭院、13 个车站入口或深圳大学图书馆南馆。两座校园均内置于桌面版和手机离线版，共新增 20 条固定赛线。
- 伦敦支持街边投递与英镑账单。粤海校区可乘荔园小巴，沿文山湖骑行或挑战 4.76 公里的荔园环城耐力赛。
- 恢复自由骑行时，车辆停在存档位置，踩油门或刹车后解除驻车。`src/runtime/resume-ride.js`、`src/race/time-trial.js` 经 `node scripts/verify-runtime-architecture.mjs` 验证，连续 240 步静止后可起步。`node scripts/verify-yuehai-browser.mjs` 和 `node scripts/verify-browser.mjs --mobile-only` 通过，覆盖横屏切换、右转加速、反打与恢复存档。
- `src/data/lighting-field.js` 将按需分配的间接光数据上限调至 16 MiB，覆盖粤海的 7,989 块和 UCL 的 7,781 块。`node lab/verify-hlod.mjs` 和 `node scripts/verify-six.mjs` 通过，八图光照数据有效，近景几何一致。
- `scripts/verify-map-author-editor.mjs` 逐项核对八张内置地图，`lab/browser.mjs` 在页面切换后核对目标地址。编辑器、`node lab/smoke.mjs`、`node scripts/verify-ride-presentation.mjs`、`node scripts/verify-bloomsbury-release.mjs --all-stations`、本机两项性能检查及隔离导出 35 项检查通过。
- `scripts/stage-release.mjs` 按白名单导出 6.0 验证工具，`.github/workflows/` 安装对应依赖。`npm run build:release:win`、`npm run lint`、`npm run typecheck` 与 `node scripts/verify-runtime-architecture.mjs` 通过。两校 `verify-bloomsbury.mjs`、`verify-yuehai.mjs` 和 `verify-yuehai-races.mjs` 通过，发行打包未改基线。

## 2026-12-16 · 6.0.0 伦敦 UCL P2 至 P6 和路灯碰撞

- [重制与试骑](src/world/maps/campus-plan/BLOOMSBURY.md)从独立版进入常规桌面和离线手机版。`src/data/maps.cjs`、`src/world/scene-builder.js` 注册 `bloomsbury-p6`，旧 `ucl` 保持退役。`node scripts/build-bloomsbury.mjs` 生成独立存储的主庭院直达版和双线导览。常规版从香港出发，`src/ui/travel-stops.js` 与 `medal-travel.js` 支持选择主庭院或 [13 个车站地面入口](src/world/maps/campus-plan/BLOOMSBURY-STATIONS.md)，按游戏档案记住站点。
- `src/data/bloomsbury*`、`src/world/maps/bloomsbury*.js` 完成 Wilkins 主庭院、Gordon Street、学生中心、剧院、考古研究所、Chenies Mews、工程学院沿街正门和车站外景。撤销试骑版穿楼线，`malet` 从铁门进入露天街道。门柱、玻璃门、站口护栏和灯柱参与碰撞。建筑高度、门窗、街具和车流班次含估配。[底图](src/world/maps/campus-plan/BLOOMSBURY-SURVEY.md)覆盖约 4.625 平方公里。`lab/art/bloomsbury/prepare.py` 以 2026-12-15 的 Greater London 摘录执行 `--compare src/data/bloomsbury-survey.json` 逐字节一致。
- 12 条固定赛、工坊、种子赛、街区追捕、12 处街边互动和闪送接入新图。常规导航只走普通道路，伦敦单人自由骑行动态天气默认 48 分钟一昼夜。`src/world/campus-events.js` 支持靠左临停、施工和骑手让行，390 路双层巴士沿 Euston Road 进出站。`src/race/rivals.js` 通过可选地图回调按车体、墙柱净距和湿度收窄走线。
- `scripts/fixtures/map-registration.json`、`map-registered-regression.json`、`bloomsbury-courses.json` 及 `scripts/verify-esm-parity.mjs` 追加新地图首次登记，既有地图基线不变。本次 740,639 个三角形、4,703 个网格单元。地面高度使用与缓存一致的单精度。复测 4,454 段道路、212,850 个地形与碰撞采样和幽灵通过。
- `npm run build -- --out=dist-v2/bloomsbury-standard` 后指定该构建目录。`node scripts/verify-all.mjs --file=src/world/maps/bloomsbury.js --file=scripts/lib/bloomsbury-routes.mjs --file=scripts/lib/bloomsbury-rivals.mjs --file=scripts/verify-bloomsbury-release.mjs --file=lab/art/bloomsbury/prepare.py --skip-build --summary` 八项通过，含 lint、typecheck、美术、运行时架构和两种客户端。伦敦专项覆盖 500 根灯柱和骑手正撞、156,992 个路面点、24 趟正反固定赛、13 组双向种子、6 处临停与施工、15 条转向路径、84 组高峰发车和 4 车型车队赛。独立版 Chrome 检查 38 个离线画面与操作状态。
- `node scripts/verify-all.mjs --checks=dynamic-campus,drafting-ai,runtime-parity,deterministic-race,map-assets-perf,maps,render-visibility --skip-build --summary` 七项通过，另验 `--checks=traffic-sight,ui`、`--checks=map-registration,map-packages,terrain-transition`、`--checks=mobile-lifecycle` 通过。全局 browser 通过。`node scripts/verify-ui.mjs --screenshots` 复核桌面、横竖触屏、中英文和 150% 控件，568 × 320 另验从广工选站。

- 默认 `npm run build` 与 `node scripts/verify-bloomsbury-release.mjs --all-stations` 通过。桌面和离线手机入口各完成 30 次切图，未发生 WebGL 错误、上下文丢失或外部资源请求。`node scripts/verify-four-player.mjs --campus=bloomsbury --course=russell --drive --network-only` 及替换为 `--route-kind=network`、`--route-kind=seed --rush` 的两次实跑通过。本机四客户端完成固定、工坊和种子赛，高峰车流对拍、重连、重赛、追捕和退房回放通过。
- `node scripts/verify-bloomsbury-browser.mjs --measure` 在 RTX 5070 Ti Laptop、1280 × 720、标准画质和稀疏车流下测四段各 300 帧。主庭院、高尔街雨骑、后巷、Malet Place 夜骑帧间隔 P95 依次为 4.2、4.5、4.0、4.1 毫秒，采样 JS 堆峰值 271.9 MiB。未修改性能预算。触屏测试使用 Chrome 模拟，手机真机、核显及异机外网尚待验证，未公开发布。

## 2026-12-16 · 6.0.0 深圳大学粤海校区 P3 至 P6

- [粤海校区](src/world/maps/campus-plan/YUEHAI.md)沿用 P2 的米制范围和南馆、杜鹃山、文山湖美术标准。`src/data/yuehai*.js` 和 `src/world/maps/yuehai*.js` 加入 11 座校门、21 处楼前入口、运动场地、宿舍区、南区、荔香公园、虚拟大学园和软件产业基地。南海大道两幅主桥和西侧两条匝道可骑，东侧支路按地面概化。局部标高、立面及班次为游戏估配。
- `src/data/maps.cjs`、`src/world/scene-builder.js` 注册 `yuehai-p6`，从站点旅行抵达图书馆南馆站。`src/world/road-network.js`、`src/race/chase-evade.js` 按实际道路连接拆分短边，追逃导航避开断开的院内支路。`src/ui/roadside-shuttle.js`、`src/ui/minimap.js` 和手机入口接入荔园小巴、23 处互动地点、闪送和导航。`node scripts/build-yuehai.mjs` 输出独立存档的 `dist-v2/yuehai-p6/index.html`，`node scripts/lib/yuehai-atlas.mjs --browser` 生成并验证同目录的交互图册。
- `scripts/fixtures/map-registration.json` 和 `map-registered-regression.json` 首次登记独立地图 ID 的地形、碰撞与资源摘要，`scripts/fixtures/yuehai-courses.json` 记录八赛及门位。旧图快照不变。完成匝道和护栏后测得 1,330,246 个三角形和 4,964 个网格单元，保留初次登记的 1,323,772 个三角形预算参照。`node scripts/verify-maps.mjs yuehai` 对拍 906 条路段线、194,400 个地形与碰撞采样和幽灵通过。`node scripts/verify-all.mjs --module=yuehai --skip-build --summary` 八项通过。`node scripts/verify-yuehai.mjs` 另验 11 座校门 32 趟双向通行及 67 处设施碰撞。专项覆盖固定赛双向 16 趟、种子 24 趟、四载具 32 组计时及车队赛、96 个 AI 完赛、42 种站间行程、桌面和触屏浏览器、图册与运行时架构。
- `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-six.mjs`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-map-assets-perf.mjs --uploads` 通过。`node scripts/verify-four-player.mjs --campus=yuehai --course=first-ride --drive --rush --network-only` 四客户端完赛、同步、重连与重赛通过。`node scripts/verify-four-player.mjs --campus=yuehai --route-kind=network --drive --network-only` 四端还原同一条 18 门工坊赛道并完赛，退赛回放与街区追逃通过。`node lab/smoke.mjs` 的跨图、全屏、触屏、抗锯齿和恢复通过。`node scripts/verify-mobile-lifecycle.mjs --rounds=1` 八次跨图，切后台受测渲染目标释放，三次上下文恢复通过。
- `src/ride/terrain-contact.js`、`src/data/surfaces.js` 在持续制动、车轮静止且支撑层不变时抑制一微米以内的接地高度漂移。`scripts/verify-terrain-transition.mjs` 验弯坡停车、真实支撑面变化和再次按下倒车。粤海 83 道门逐处刹停，连续 240 步三轴位置不变。`node scripts/verify-all.mjs --checks=runtime-parity,terrain-transition,ride-controls,deterministic-race,runtime-architecture --skip-build --summary` 五项通过，既有轨迹基线不变。`node scripts/verify-browser.mjs --mobile-only` 和 `node scripts/verify-all.mjs --checks=browser --skip-build --summary` 通过桌面、触屏制动、暂停、恢复和存档回归。
- `node scripts/verify-all.mjs --checks=maps,runtime-parity,map-registration,map-assets-perf --skip-build --summary`、`--checks=terrain-transition,data,assets,runtime-architecture` 和 `--checks=phone-browser,ride-presentation,browser-startup` 分组通过。
- `src/render/webgl-renderer.js` 进入带路灯的雨天场景时提前提交实体和地面两个着色程序的链接，在首盏灯实际进入范围时再取状态和 uniform。`scripts/verify-player-performance.mjs` 支持 `--map=yuehai`，按键测试在下一次按下前确认油门已释放。`node scripts/verify-player-performance.mjs --map=yuehai --weather=rain --hardware` 桌面与触屏模拟 360 帧的 P95 为 3.5 和 3.4 毫秒，输入响应 P95 为 9.8 和 22.3 毫秒。追加 `--touch-auto --soak` 后 1,800 帧最长间隔由 763.3 降至 13.3 毫秒，保留两次报告 `ride-touch-soak.json` 与 `ride-rain-warm.json`。`--map=yuehai --weather=rain --desktop-only` 强制 SwiftShader 的 360 帧 P95 从 253.2 降到 193.4 毫秒，低于原 250 毫秒冒烟阈值，平均仅 6.2 FPS。渲染调整后 `node scripts/verify-all.mjs --checks=yuehai-browser,yuehai-interactions,yuehai-atlas,runtime-architecture --skip-build --summary` 四项通过，设置 `FORZERO_BROWSER_GPU=hardware` 复验 `--checks=assets,map-assets-perf,rider-skins,browser-startup,ride-presentation,render-visibility,mobile-lifecycle` 七项通过。
- `node scripts/measure-yuehai.mjs --baseline=dist-v2/yuehai-p2/index.html` 在 RTX 5070 Ti Laptop 标准画质、1280 × 720 各测八段，每段 300 帧。帧间隔 P95 由 3.8–4.3 毫秒变为 3.9–4.6 毫秒，完整客户端 JS 堆采样峰值由 113.3 MiB 升至 253.3 MiB。两版包含的地图和玩法不同，未更改性能预算。详细报告见 `dist-v2/yuehai-p6/render-traces.json`。

## 2026-12-16 · 6.0.0 伦敦 · UCL 独立试骑

- [重制方案与验收](src/world/maps/campus-plan/BLOOMSBURY.md)记录主校园、街巷穿楼、交通旅行、正式赛事及全图自由竞速的范围与阶段。[勘图记录](src/world/maps/campus-plan/BLOOMSBURY-SURVEY.md)标明误差和重建方式。`lab/art/bloomsbury/prepare.py` 用 2026-12-15 的 Greater London PBF 独立重建，`--compare src/data/bloomsbury-survey.json` 逐字节一致。约 4.625 平方公里、4,473 段道路及 6,227 块楼体。
- `src/data/bloomsbury*`、`src/world/maps/bloomsbury*.js` 新增米制地形、街景、Wilkins 主庭、工程学院首层穿行、左行公交出租车和两条计时样线。首层连接为游戏改编。`node scripts/build-bloomsbury.mjs` 输出 `dist-v2/bloomsbury/index.html` 和 `guide.svg`。独立注册 `bloomsbury-p1`，使用 `lab-6-bloomsbury-p1` 存储空间。旧 `ucl` 仍退役，常规构建未接入伦敦。
- `scripts/verify-bloomsbury.mjs` 检查 157,727 个路网采样点、5 条车流的左右偏移和停靠时序。高尔街与戈登广场 937 米 9 门、后巷与工程走廊 653 米 7 门，正反向均完赛。主庭中轴 54.3 米、工程通廊 71.9 米、Roberts 横向步道 23.9 米通过双向骑行。Chrome 159 离线复验 17 个画面状态，覆盖键盘、全屏、第一和第三人称、晴雨昼夜、触屏模拟、香港往返、R1 导入、完赛及存档隔离。
- `node scripts/verify-bloomsbury-browser.mjs --measure` 在 RTX 5070 Ti Laptop、1280×720 标准画质、稀疏交通下，每段采 300 帧。主庭、高尔街雨骑、后巷、工程楼夜骑帧间隔 P95 依次为 4.3、4.4、4.0、3.9 毫秒，JS 堆采样峰值 187.2 MiB，见 `dist-v2/bloomsbury/render-traces.json`。未测手机真机，未改性能预算或基线。
- `npm run build -- --out=dist-v2/bloomsbury-main-check`、`npm run typecheck`、`node scripts/verify-ci-scope.mjs`、伦敦相关文件 ESLint 通过。`node scripts/verify-all.mjs --checks=bloomsbury,six-art,runtime-architecture,bloomsbury-browser --skip-build --summary` 通过 4 项，报告 `dist-v2/verification/1797450426842-LgYvwn/report.json`。按文件选测受全仓 `npm run lint` 阻塞，`src/world/maps/yuehai-campus.js` 有未使用的 `faceNormal` 导入。

## 2026-12-16 · 6.0.0 深圳大学粤海校区 P2 湖山试骑

- `src/data/yuehai.js` 与 `src/world/maps/yuehai*.js` 保留 P1 的米制范围、路网和地形网格。新增汇智楼及前场、杜鹃山林下步道、上下文山湖与岛岸、道路设施和沿线建筑立面。树干参与通行判定，入口和亲水平台按铺装处理。登记 588 处树干或竹丛、176 个灯位。`src/render/webgl-renderer.js`、`src/render/shaders.js` 按最近可见水面标高调整镜像，未提供分层水位的地图沿用原水位。
- `node scripts/build-yuehai.mjs` 生成 `dist-v2/yuehai-p2/index.html`，默认从图书馆南馆站自由出发，独立存档 `lab-6-yuehai-p2`。P1 导出和常规版地图清单保留。`scripts/lib/yuehai-guide.mjs` 输出 `lake-guide.svg` 和 `loop.svg`。建模资料、估配项和复验入口见 `src/world/maps/campus-plan/YUEHAI.md`、`FORZERO-WORK-GUIDE.md` 和 `scripts/verification-modules.mjs`。
- `npm run build -- --out=dist-v2/yuehai-p2-main-check` 通过。以该目录为 `FORZERO_BUILD_DIR`，`node scripts/verify-all.mjs --checks=assets,runtime-architecture,map-assets-perf,render-visibility,rider-skins,mobile-lifecycle,browser-startup,ride-presentation --skip-build --summary` 通过 8 项，报告 `dist-v2/verification/1797449342848-AoUYvg/report.json`。按文件选测 `node scripts/verify-all.mjs --file=src/world/maps/yuehai.js --file=scripts/measure-yuehai.mjs --skip-build --summary` 的 ci-scope、lint、typecheck、runtime-architecture、yuehai、yuehai-browser 共 6 项通过，完整输入及报告见 `dist-v2/verification/1797449669263-9VPxky/report.json`。
- `scripts/verify-yuehai.mjs` 复验 53,409 个道路中心点、四段山湖支路双向、四个倒影机位、落水复位和双桥环校。「文山湖畔」1,254 米正反各 10 门，「荔园初见」正反各 6 门。`scripts/verify-yuehai-browser.mjs` 在 Chrome 159 离线检查 46 个画面状态，覆盖晴雨昼夜、第一和第三人称、窗口、全屏、键盘、触屏模拟、跨图、R1 回导、完赛、续骑和存档隔离。未测手机真机。
- `node scripts/measure-yuehai.mjs --baseline=dist-v2/yuehai/index.html` 对照同机 RTX 5070 Ti Laptop、1280×720 标准画质。南馆、山脚、湖岸、雨骑各采 300 帧，P1 帧间隔 P95 依次为 4.1、4.0、3.9、4.3 毫秒，P2 为 4.2、4.1、3.9、4.1 毫秒。JS 堆采样峰值从 104.2 增至 170.3 MiB。见 `dist-v2/yuehai-p2/render-traces.json`。未调整性能预算或基线。

## 2026-12-16 · 6.0.0 深圳大学粤海校区 P0 勘图与 P1 白模试骑

- [勘图和验收说明](src/world/maps/campus-plan/YUEHAI.md)记录米制坐标、公开资料、校图对照和待核区域。底图在 `src/data/yuehai-survey.json`，参数在 `src/data/yuehai.js`。由 `src/world/maps/yuehai.js` 装配同目录的 `yuehai-layout.js`、`yuehai-terrain.js`、`yuehai-bridge.js` 和 `yuehai-scene.js`。覆盖粤海、南区和周边，含 902 条道路及步道分段、563 块建筑体量、上下文山湖和跨白石路双桥。局部标高、桥头和楼高有估算。
- `node scripts/build-yuehai.mjs` 生成独立离线试骑页 `dist-v2/yuehai/index.html`。新图修订 `yuehai-p1` 使用单独的试骑存档，常规六图、历史地图和既有基线保持不变。`scripts/verify-yuehai.mjs` 与 `scripts/lib/yuehai-guide.mjs` 生成双桥路线图；`scripts/lib/verify-cycle-crossing.mjs` 补充逐步采样回调类型。检查登记在 `scripts/verification-modules.mjs` 和 `scripts/verification-catalog.mjs`，`eslint.config.mjs` 沿用现有 JSON 导入语法配置。
- `npm run build -- --out=dist-v2/yuehai-main-check` 通过。按文件选测 ci-scope、lint、typecheck、lint-rules、runtime-architecture、yuehai 和 yuehai-browser 共 7 项通过。完整输入见 `dist-v2/verification/1797448338242-So6HCV/report.json`，可用 `node scripts/verify-all.mjs --file=src/world/maps/yuehai.js --file=eslint.config.mjs --skip-build --summary` 复验同组检查。校验主路与支路中心线 53,409 点、立德门往返南海大道 709.7 米、双桥环校双向各约 3.28 公里、桥下 8 趟、护栏与湖面复位。「荔园初见」约 793 米，正反各通过 6 道门。
- `node scripts/verify-yuehai-browser.mjs` 自动重建试骑页。Chrome 159 通过离线窗口、全屏、键盘、跨图、计时、R1 回导、触屏模拟、续骑和存档隔离，17 处采样未见 WebGL 错误或网络资源加载。未测手机真机和硬件性能基线。P1 等待玩家试骑，精修与完整赛事在后续阶段。

## 2026-12-16 · 6.0.0 清理停用的画面实验

- 从 `dist-v2/six/` 和 `dist-v2/six-evidence/pre-solar/` 移出旧版画廊、重复快照与停用的试验构建，共 3,574 个文件、3.33 GiB。更新 `SIX-HANDOFF.md` 的分屏入口。用 `scripts/start-six.mjs` 的 `serve(0)` 对比清理前后的开发台、双客户端入口、报告、分屏页和 12 个场景的 300 张 PNG，内容一致。保留候选包、性能基线及验收记录。

## 2026-12-16 · 6.0.0 开发指引与验证文件清理

- `AGENTS.md` 改为按任务查阅。专项约束见 `FORZERO-WORK-GUIDE.md`，开发与交接见 `SIX.md`、`SIX-HANDOFF.md`。发行夹具 `scripts/verify-release-staging.mjs` 验证本地指引不会进入公开包。
- `scripts/verify-summary.mjs` 自测全通过后只回收本次夹具。`lab/gallery.mjs` 默认生成轻量对照页，`--standalone` 另打包内嵌图。已清理旧自测夹具、重复的 Android 工具压缩包和两份临时输出。历史画廊、候选包、性能基线及原始报告未变。
- `node scripts/verify-all.mjs --file=scripts/verify-summary.mjs --file=scripts/verify-six.mjs --file=lab/gallery.mjs --file=scripts/verify-release-staging.mjs --summary` 连同上述文档选测，7 项通过。用 `FORZERO_SIX_TRIAL` 隔离构建。`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`、`node scripts/verify-performance.mjs --hardware --repeat-maps --route --memory` 通过，报告见 `dist-v2/verification/1797446029755-wdUqmM/`。

## 2026-12-16 · 6.0.0 操控、仪表、侧面跟拍与菜单返回

- **操控与信息量**　`src/ui/{drive-input,hud-controls,settings-dialog,keyboard-settings}.js`、`src/data/{key-bindings,ride-controls,interface,english-text}.js`、`src/index.html` 和 `src/styles/{hud-compact,ride-instruments,dialogs-and-travel}.css`。默认摇杆上推加速、下拉刹车、左右转向。圆环保留原触摸范围，斜推只限制圆点的显示位置。独立的重心条与轮载表均为左后右前。支持左右手互换、切回双键、单独设置 HUD 信息量与缩放。键盘有 16 项操作，可交换冲突键或恢复默认。重心默认 I / K。
- **菜单**　`src/ui/{launch-menus,settings-dialog,app}.js` 按入口返回。设置内打开玩法说明会保留原分区、编辑和滚动位置。Esc 直接收起设置与主菜单，改键时优先取消本次输入。车库和赛事预览保留各自的返回路径。
- **镜头**　`src/render/ride-camera.js` 与 `src/data/interface.js` 新增 SIDE，支持触屏、键盘与开发台。进入弯道时保持跟拍并提前避让遮挡。香港横、竖屏各采样 11,522 个位置，见 `dist-v2/six/side-test/after-frames.json`。
- **回归**　`node scripts/verify-ci-scope.mjs`、`npm run lint`、`npm run typecheck`、`npm run build` 和 `git diff --check` 通过。按文件选测，操控与镜头阶段分组通过 28 项。设置返回改动后重新执行 `node scripts/verify-all.mjs --skip-build --checks=save,deterministic-race,mobile-lifecycle,runtime-architecture,ride-controls,six-mobile,browser,ui,multiplayer-network --summary` 对应的 4 组共 9 项，报告位于 `dist-v2/verification/1797444785919-*/report.json`。另通过 `node scripts/verify-six.mjs`、`node lab/smoke.mjs`，以原 `trials/mist3/native` 为对照重新运行 `scripts/capture-six.mjs`、`lab/gallery.mjs` 的香港 12 场景，未更换基线。
- **成品**　`npm run build:release:win -- --out=dist-v2/RC6 --pages`、`node mobile/build.mjs --apk`、APK v2 签名核验、桌面普通与便携启动和 `node scripts/verify-pages-pwa.mjs --prebuilt` 通过。七项成品校验值见 `dist-v2/RC6/SHA256SUMS.txt`。在离线手机成品上用 Chrome 触屏模拟测试两种朝向和两种手位，原地从后移到前倾时前轮载荷由 33% 升到 55%，直线加速过程中单独调整重心的四组航向偏差均为 0°。窗口和全屏验证设置焦点与滚动恢复，见 `dist-v2/six/integration-nav-{probe,full}.log`。运行 `node scripts/verify-player-performance.mjs --touch-auto --hardware --map=tai-tam-tuk --weather=rain --traffic=off` 和 `node scripts/verify-all.mjs --hardware --skip-build --summary` 通过。结果来自本机显卡，未在实体手机上测帧率。
- **手机倒回**　使用 Chrome 触屏事件在离线手机成品中从菜单进入设置，点底部的倒回按钮。横屏自由骑行恢复 5.00 秒，竖屏短记录恢复 2.68 秒，区间单练恢复 4.99 秒并标记不计最佳，正式计时赛隐藏入口。见 `dist-v2/six/integration-nav-rewind.log`。

## 2026-12-16 · 6.0.0 本地候选版

- **开局与地图**　`src/world/bundled-maps.js`、`src/data/{maps.cjs,retired-maps.js}` 和客户端、服务器注册入口统一为香港开局，六图 30 条固定赛道。SZU、UCL 退出产品，保留标识与隔离的历史回归。途中离开后可选在原地点续骑，`src/runtime/resume-ride.js` 校验地图修订、安全落点和活动状态，恢复时停车。
- **驾驶**　`src/data/{dynamics,ride-controls}.js`、`src/ride/{dynamics,models,suspension-pose}.js`、`src/render/rider-view.js` 接入双轴载荷与行程、重心、抓地和骑手动作，动力车有第一人称机械仪表。三种模式都能参赛，协议 v8 默认各人自选，房主可指定。自由骑行与区间单练能倒回五秒，`src/race/ride-rewind.js` 和结算逻辑隔离已倒回的练习。
- **预算竞速**　`src/data/solo-budget.js`、`src/ride/budget.js`、`src/race/{score-group,record-keys,records,personal-results}.js` 与车库按 ¥400、¥700、不限预算分别记录成绩、勋章和幽灵。可比较零件价格、保留试装件并回退其他槽位、还原最佳成绩的配装。旧的未分档纪录归入不限预算。
- **动态环境与制作**　`src/data/{weather,display-resolution}.js`、`src/simulation/step.js`、`src/render/atmosphere.js` 和渲染路径共用天气时间线。阵雨、路面湿度与抓地分别变化，加入日落、夜间与极致画质。香港山脊、树冠与侧枝改善远近辨识。开发台 F4 可在骑行中调光和存取预设。运行 `node lab/art/scenery.mjs --trial=<名称>` 和 `node lab/art/verify-scenery.mjs --trial=<名称>` 编译、试骑、回退路灯、长椅与标牌。香港 114 处替换只进试验页。
- **剧情与平台**　移除摄影社外部示例、作者套件条目及指南引用。`scripts/fixtures/visit-contract.mjs` 仅供临时导入测试，武理原有剧情保留。Windows、网页、手机单文件与 Android 使用同一游戏客户端，6.x 存档独立。版本号和公开下载版本分开管理。

### 本地验收

- `node scripts/verify-all.mjs --changed --summary` 通过 67 项。运行期间更新了验收脚本、开发工具与文档，报告标记为非稳定输入，无缓存复用。另以 `--skip-build --checks=touch-travel,whut-browser,career-browser,pages-pwa,map-author-editor,six-preview --summary` 通过 6 项。复核最终选测清单，去重合计 72 项，覆盖栖霭湖、地图资产、运行时架构、正反向赛线、剧情、预算、车库和联机。日志在 `dist-v2/verification/{1797441512149-8h8VZs,1797442258366-bJH6Yl}/report.json`。另跑 `npm run lint`、`npm run typecheck`、实验台类型检查、`node scripts/verify-ci-scope.mjs` 与 `git diff --check` 通过。
- `node scripts/verify-four-player.mjs --shunde2 --six` 和 Windows 成品包的四人模式、`--drive --network-only` 通过。协议 v8 的 12 条 WebRTC 连接、回港时重新提交地图、断线恢复、重赛限定专业、追捕和回放均验证。加速实骑四人各过 10 门，未复位。成品包 `node scripts/verify-map-packages.mjs --browser` 与 `node scripts/verify-pages-pwa.mjs --prebuilt` 通过。
- `node lab/verify-geometry.mjs` 验六图 1,585,746 个三角形与 16,074 个网格单元，近景对拍通过。`node scripts/capture-six.mjs --hk` 与 `node lab/gallery.mjs --hk` 使用 `trials/mist3/native` 对照，12 组晴雨昼夜共 150 对画面在开发台和独立分屏页逐帧解码通过。开发工具的验证不进入产品包。
- `node scripts/verify-all.mjs --skip-build --hardware --summary` 在 Windows 成品包通过两项，见 `dist-v2/verification/1797442408224-lvCIxB/report.json`。Chrome 159、RTX 5070 Ti Laptop，栖霭湖雨天标准档 1280 × 720 视窗、960 × 540 画布，360 个帧间隔的 P95 为 3.5 ms，八次输入响应的 P95 为 8.2 ms。六图四轮切换中首次进顺峰山耗时约 701 ms，再次进入为 68–86 ms。此结果仅限本机。
- 香港晴雨输入见 `dist-v2/six/rc-{day,rain}.json`。同机武理至香港雨天实骑交错六轮，`scripts/compare-ride-rendering.mjs --gate --bend` 九项通过，见 `rc-wet-transfer/comparison.json`。1600 × 900 下帧回调中位 1.267 → 1.195 ms，GPU 0.492 → 0.490 ms。六图单轮 `rc-travel.json` 浏览器进程工作集采样峰值 1321 → 1234 MiB，专用显存采样峰值 195 → 215 MiB。未认定稳定提速，未刷新基线。
- `npm run build:release:win -- --out=dist-v2/RC6 --pages` 独立构建两次，五项发行文件 SHA-256 一致。`node scripts/verify-desktop-start.mjs` 验普通包及解压便携包，`node mobile/verify.mjs --all`、`node mobile/build.mjs --apk` 与 `apksigner verify --verbose` 通过。核对 APK 内网页资源与 52 个作者套件条目。交付文件见 `dist-v2/RC6/SHA256SUMS.txt`。未在 Android 真机、iOS 和核显上验收，未公开发布。

## 未发布 — 6.0 香港晴雨试骑与轮载反馈

- `src/render/{atmosphere,shaders,frontage-material,webgl-renderer,post-process,render-graph}.js` 和 `src/data/lighting-field.js` 在原生光照路径保留低多边形切面和原场景摆放。晴天调整天光、近影与远景柔化。雨天移除道路细碎高光、草坡和树冠斑点，按材质区分泥地湿痕与沥青倒影，减弱远处反光和路灯亮斑。`src/render/{tire-particles,tire-effects}.js` 缩短水雾可见的距离。
- `src/data/ride-controls.js`、`src/ride/{ride-feedback,models}.js`、`src/render/rider-view.js`、`src/ui/app.js` 读取模拟已有的前轮载荷并校正坡度。制动和驱动影响骑姿，减少动态效果时关闭此反馈。保留物理步进、赛道、地图修订、存档及发行基线。
- `lab/{hong-kong,ride,dashboard}.js`、`lab/index.html`、`scripts/{build-six,start-six,capture-six,compare-ride-rendering,verify-player-performance}.mjs` 及 `lab/gallery.mjs` 共用香港试骑起点。详情见[香港晴雨对照](FORZERO-WORK-GUIDE.md#60-开发台与晴雨对照)。`node scripts/build-six.mjs` 生成晴雨两个独立试骑页，F2 切换四段。运行 `node scripts/capture-six.mjs --hk` 和 `node lab/gallery.mjs --hk` 时传入本轮改动前的原生对照 `--baseline=dist-v2/six/solar/reference/native`。已核验七组香港画面、独立雨景页的拖动和逐帧操作。
- `scripts/{verification-modules,verify-ride-controls,verify-six}.mjs` 和 `lab/smoke.mjs` 扩展检查。`node scripts/verify-all.mjs --summary --file=…` 首轮 20 项通过，雨景及独立入口改动后重新选测 13 项通过。完整报告在 `dist-v2/verification/` 下的 `1797436761599-P5yujR`、`1797437541003-ETuWYg`。`node scripts/verify-runtime-architecture.mjs` 通过。覆盖八图、四车型、全屏、离线触屏模拟及 WebGL 恢复。两个独立页实测键盘加速、转向和制动通过。手机真机未测。
- 香港柏架山 290 米起，关闭车流。RTX 5070 Ti Laptop，Chrome 159。晴雨分别运行 `node scripts/compare-ride-rendering.mjs --gate`，1600 × 900 每版各六轮，九项回归检查均通过。雨天 GPU 0.533 → 0.531 ms，晴天 0.588 → 0.618 ms。两版绘制次数及三角形数一致。`node scripts/verify-player-performance.mjs --six --hardware --desktop-only --require-target` 在 1280 × 720 视窗、960 × 540 画布通过，雨天输入响应 P95 为 7.9 ms，晴天 8.4 ms。各测 360 帧及八次输入。原始结果在 `dist-v2/six/{hk-ridge,hk-rain,solar/input-day.json,solar/input-rain.json}`。
- `node scripts/score-six.mjs` 的同版校准未通过。对照版 `solar/cal-rain` 三帧中分别有 2、1、0 个像素不同，最大单通道差 1。晴天 `solar/cal-day` 分别为 419、26、0 个，最大差 8。保留逐像素一致的判定，未据此宣称提速。雨天 `--motion` 的 60 帧采样及局部亮度统计在 `dist-v2/six/solar/hk-moving-rain/`。仅用于检查近处路面颗粒和运动变化。

- `node scripts/verify-performance.mjs --six --hardware --route --memory --gpu-memory --baseline=dist-v2/six/solar/reference/native --baseline-current-maps` 在默认顺序和 `FORZERO_PERF_ORDER=reverse` 对调两个版本顺序后均通过。八图无 WebGL 错误。两版的顶点等缓冲区峰值均为 44,188,406 字节。两次运行的浏览器进程工作集采样峰值为改动前 1368.9、1371.7 MiB，改动后 1373.9、1369.1 MiB。独占显存采样峰值为改动前 201.4、243.4 MiB，改动后 257.1、216.2 MiB。两轮方向不一致，不能据此判断显存增减。完整数据在 `dist-v2/six/solar/{travel,travel-reverse}.json`。

## 未发布 — 6.0 帧图、混合光照与地图远景

当时的本地交接记录 `SIX-HANDOFF.md` 汇总交付范围、部分实现与待验证项、实测边界和已停止的优化方向。

- `src/render/{render-graph,frame-plan,webgl-renderer,post-process}.js` 按依赖调度主相机和后处理。标准雨天复用局部遮蔽和单级泛光，SwiftShader 的多采样回写改走 FXAA。独显保留 MSAA。双上下文切换未观测到 WebGL 错误。
- `src/render/{lighting-field,radiance-grid,radiance-volume,shaders,atmosphere,frontage-material,local-lights}.js`、`src/data/lighting-field.js` 与 `lab/ride.js` 接入稀疏体素、两次间接光传播、湿路窗光和 F3 数据。`src/render/{scene-upload,bounds,distant-detail,hlod}.js` 为建筑、树冠与规则地形共用近景顶点，八图近景对拍通过。未改模拟、地图修订、发行标识或正式基线。
- `node scripts/verify-all.mjs --file=…` 按文件选测 14 项通过，含 lint、typecheck、build、six-hlod、six-preview、map-assets-perf 和 mobile-lifecycle。另通过 `node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-shunde2.mjs`、`node lab/verify-geometry.mjs`、硬件及软件 `node lab/transfers.mjs`、`node scripts/capture-six.mjs` 与 `node lab/gallery.mjs`。`FORZERO_BROWSER_GPU=hardware` 下 `node scripts/verify-four-player.mjs --shunde2 --six` 通过四客户端模拟完赛和回放。触屏为浏览器模拟。
- 当时的硬件复测记录对应 `dist-v2/six/{repeat,rain2,g6test,g6reverse}`、`player.json`、`memory.json` 与 `performance.md`。RTX 5070 Ti Laptop、Chrome 159、约 300 Hz，深大雨天 1600 × 900，固定帧同版逐像素一致。对冻结的上一版，GPU 正序 0.415 → 0.419 ms，反序 0.423 → 0.402 ms，两次回归通过，未证实稳定提速。相对经典版绘制调用减少 29.25%，三角形减少 24.74%。八图单次旅行切图中位数 181 → 290 ms，浏览器 GPU 已提交峰值 245 → 322 MiB。保留既有门槛与历史报告。

## 未发布 — 6.0 原生光照可玩验证

- 在独立开发树 `D:\FORZERO-6` 通过 `FORZERO-6.cmd` 试骑。`src/render/{lighting-field,wet-view,frame-plan,webgl-renderer,shaders,atmosphere,post-process}.js` 与 `src/data/lighting-field.js` 增加局部高度及颜色缓存、雨天湿路取景、漫射遮蔽、分档调度与抗锯齿解析目标绑定。F3 显示实际路径。保留经典开发对照与 5.x 主工程，不切换正式默认值。
- 移除 Three.js 候选及共享依赖，模型工坊与两轮试车场复用 `lab/preview.js`。`lab/art/` 离线编解码静态 glTF/GLB，`lab/verify-geometry.mjs` 通过原生绘制范围核对八图，保留旧对照报告。`scripts/lib/runtime-packages.mjs`、ESLint 与 hygiene 用锁定包和导入边界检查替代全局零依赖断言。未新增正式运行时包。
- 按文件运行 `node scripts/verify-all.mjs --file=…`，渲染、实验、验证及导入规则共 18 项通过，含 lint、typecheck、build、six-preview、map-assets-perf、mobile-lifecycle、ride-presentation、multiplayer-network 和 multiplayer-host。另通过 `node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-shunde2.mjs`、`node lab/verify-geometry.mjs`、`node lab/art/verify.mjs` 和 `node lab/physics/verify-browser.mjs`。`node scripts/verify-four-player.mjs --shunde2 --six` 以 FORZERO_BROWSER_GPU=hardware 通过四客户端模拟完赛和回放。软件渲染全开时片区三米锁定超时，额外插桩的多采样复制仍观测到 WebGL 1282。触屏由浏览器模拟，移动真机与核显未验。
- 当时的 `SIX.md` 记录 `scripts/compare-ride-rendering.mjs --gate --bend --start=160`、`scripts/verify-player-performance.mjs --six --hardware --desktop-only --require-target`、`scripts/verify-performance.mjs --six --hardware --route --memory --gpu-memory` 及 `scripts/score-six.mjs`。RTX 5070 Ti Laptop、Chrome 159，栖霭湖雨天 720p 帧间隔 P95 为 16.8 ms、键盘输入响应 P95 为 16.6 ms，八图旅行及内存通过。深大雨天 1600×900 交错六轮，绘制调用从 27.275 降到 22.281，首次回归未通过，反序通过，无法证明 GPU 提速。同版自对照弯心画面 RGB 绝对差之和为 1，严格校准及挑战判定返回非零。未修改现有门槛、基线与发行版本。
- `node scripts/capture-six.mjs`、`node lab/gallery.mjs` 生成五组固定画面与 60 帧动态分屏。`node lab/report.mjs` 保存未通过校准的实测报告并保留失败状态。结果位于 `dist-v2/six/`。

## 未发布 — 6.0 技术调查与架构规划

- [6.0 规划](src/runtime/PLAN.md)记录 5.10.4 依赖与选测调查，明确 5.x 转入不活跃状态、6.0 的兼容起点和共用游戏核心。分开验证渲染、两轮驾驶与应用封装。更新 `AGENTS.md` 和 [工程索引](FORZERO-WORK-GUIDE.md#验证摘要)，由程序判定，调用方只收摘要。
- 运行 `node scripts/verify-all.mjs --file=src/runtime/PLAN.md --file=AGENTS.md --file=FORZERO-WORK-GUIDE.md --file=CHANGELOG.md`，通过 ci-scope、hygiene。复跑规划附录统计与索引示例，确认 377 个文件、1,669 条本地静态依赖，错误路径返回非零状态、原因和复现参数。通过本地链接、检查名称及 `git diff --check` 校验。仅改文档和指导，未改运行代码、发行版本或基线。

## 5.10.4 — 手机方向键与踏板滑动

- 修复按住方向键时拇指稍微偏移就可能反向的问题。滑到两键之间逐渐回正，滑入另一键后换向。左右同时按住时优先响应后按的方向，松开后恢复仍按住的方向。
- 扩大触屏按键的有效范围，加快连续过弯时的反打响应。右手从加速滑到冲刺或刹车时，经过按键间隙仍保留原操作。车辆物理和成绩规则保持不变。
- 从 5.10.2 更新的玩家还可体验武理地点与消费账单、手机地图导航和旅行选线改进。桌面版保留旧版存档兼容。

## 5.10.4 验收记录

- `npm version patch --no-git-tag-version` 同步下载链接和桌面存档版本。通过 `npm run build:release -- --bundle-node`、`npm run release:stage -- --skip-build` 和 `node scripts/verify-release-staging.mjs`。两份桌面 ZIP 解压后均通过 `node scripts/verify-desktop-start.mjs`（完整版加 `--portable`），正式手机 HTML 通过横竖屏转向验收。

- `src/ui/drive-input.js`、`src/data/ride-controls.js`、`src/styles/hud-compact.css` 扩大触摸范围。按住方向键时轻微偏移或滑出外侧保留转向，横滑到两键之间逐渐回正，滑入对侧再换向。重叠按键以后按的方向为准，松开恢复仍按住的方向。普通按键用 155 毫秒达到最大输入，重叠反打或松手后 100 毫秒内反打用 70 毫秒，按触摸事件时间判定。滑过踏板间隙保留原操作。同步 `README.md`。
- `scripts/verify-browser.mjs` 按实际按钮边界核对比例转向、按键缩放、触点取消、延迟送达和踏板切换。新增本地 `.dsh/skills/verify-forzero/` 与 `FORZERO-WORK-GUIDE.md` 入口。Chrome 159 下 `node .dsh/skills/verify-forzero/verify.mjs` 的 `doctor`、`steering`、`steering --portrait`、`menu`、`trial` 均通过，另验持续加速中连续横滑换向 12 次和菜单中断恢复。
- 通过 `npm run build`、`node scripts/verify-runtime-architecture.mjs` 和 `node scripts/verify-all.mjs --skip-build --file=src/ui/drive-input.js --file=src/data/ride-controls.js --file=src/styles/hud-compact.css --file=scripts/verify-browser.mjs` 的 9 项检查，含 lint、typecheck、驾驶轨迹、浏览器和界面。未改车辆物理与基线。触屏为浏览器模拟，真机手感待验。

## 未发布 — 触屏自动分辨率验证

- `scripts/lib/display-resolution-check.mjs` 通过 WebGL 的屏幕输出核对设置中显示的渲染尺寸。只允许触屏双自动模式将半宽半高的场景放大至完整画布。全尺寸绘制时清除上次的放大记录，保留原生、固定和设备上限检查。同步 `AGENTS.md`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs`。Chrome 159 下用 `node scripts/verify-all.mjs --skip-build --check=<id>` 通过 `browser` 和 `multiplayer-network`，当前工作树全量源码计划的 39 项 Node、8 项浏览器及 1 项 Windows 检查均通过。未改渲染代码与基线。

## 未发布 — AI 尾流对照验证

- `scripts/verify-drafting-ai.mjs` 将精英组起步与改装对拍也放到空路，保持骑手碰撞。固定前车纵向距离、速度和朝向，横向移出尾流时要求零蓄力和正常配速，进入尾流后要求蓄力且加速。更新 `AGENTS.md`。
- `node scripts/verify-all.mjs --file=scripts/verify-drafting-ai.mjs` 与固定随机输入 `dc1-0-34` 复验通过。独立副本的内存变异让首步在尾流外也加速，新增对照正确检出。未改驾驶规则与基线。

## 未发布 — 补齐源码全量检查

- `scripts/ci-scope.mjs` 的按文件与全量计划共用模块的源码和 Windows 检查。未登记路径与无基线均补齐栖霭湖、车流视距、触屏生命周期、界面、骑行音效、骑行表现及已发布地图。`scripts/verify-ci-scope.mjs` 按模块核对源码、Windows 和发行覆盖范围，更新 `AGENTS.md`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs` 和 `node scripts/ci-scope.mjs --full`。按当前工作树计划用 `node scripts/verify-all.mjs --skip-build --checks=<清单>` 通过 39 项 Node 检查、Windows 桌面启动和新增的 6 项浏览器检查。未改基线。

## 未发布 — 隔离 AI 战术验证的车流条件

- `scripts/verify-drafting-ai.mjs` 用 `startTactics` 为尾流、主动侧撞与窄路防守统一准备空路和骑手碰撞，发车后恢复偏好并检查实际环境。保留原加速、碰撞和配速断言。`AGENTS.md` 登记测试入口。
- 原失败种子 `dc1-0-34` 复验通过。通过 `node scripts/verify-all.mjs --file=scripts/verify-drafting-ai.mjs`、`node scripts/verify-all.mjs --skip-build --checks=drafting-ai,deterministic-race`、`npm run lint`、`npm run typecheck`、`npm run build` 和 `npm test -- --skip-build`（当前工作树 33 项）。未改运行时和基线。

## 未发布 — 全量发行验收

- `scripts/{verification-catalog,ci-scope}.mjs` 共用模块声明的发行浏览器检查。无基线和未登记路径均覆盖已发布地图、Pages 离线更新和骑行表现，保留托管环境只跑四人房主视角、硬件性能单验的分工。`scripts/verify-ci-scope.mjs` 按检查名称对照两端计划，`AGENTS.md` 同步执行机制。
- 通过 `node scripts/verify-ci-scope.mjs`、`npm run lint`、`npm run typecheck`、`npm run build`。Chrome 159 下用 `node scripts/verify-all.mjs --skip-build --check=<id>` 分别通过 `ride-presentation`、`map-published-browser`、`pages-pwa`。未改基线。

## 未发布 — 按文件合并验证范围

- `scripts/ci-scope.mjs` 合并验证入口与所属模块的检查，保留 Pages 工作流和地图生成脚本登记的发行验收。`scripts/verify-ci-scope.mjs` 覆盖跟骑、校园、Pages 和地图生成路径，`AGENTS.md` 记录执行机制。
- 通过 `node scripts/verify-ci-scope.mjs`、`npm run lint`、`npm run typecheck`、`npm run build` 和 `node scripts/verify-all.mjs --skip-build --check=deterministic-race`。未改基线。

## 未发布 — 手机地图热键与旅行选线

- 修复游戏手机查看地图时按 `Shift+R` 误发车、`Shift+P` 解除暂停和 `Shift+M` 退出手机的问题。普通 `M` 和 `Esc` 仍返回手机，正常骑行保留 Shift 冲刺。修改 `src/ui/{stage-modal-router,app}.js`。
- `src/runtime/travel-activity.js` 与 `src/ui/app.js` 统一同图和跨图旅行的选线与结算。指定赛道时实际选线、选线器与回执一致。跨图预加载后复核修订及目标，上传成功才选线，取消后的旧回调不能改动新活动。
- `scripts/{verification-modules,verify-ci-scope,verify-runtime-architecture,verify-ui}.mjs` 补齐舞台热键按文件选测、同图与跨图选线、取消重试、组合键、车库重开及地图返回焦点的回归验证。同步 `FORZERO-WORK-GUIDE.md`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs` 和 `node scripts/verify-all.mjs --skip-build --checks=budget-challenge,personal-results,map-packages,runtime-architecture,chase-blind,career,save,online,runtime-parity,deterministic-race,phone`。单改热键路由的 `--file=src/ui/stage-modal-router.js --dry-run` 已包含运行时架构、界面和启动验证。
- 通过 `node scripts/verify-ui.mjs`、`node scripts/verify-browser-startup.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-career-browser.mjs`、`node scripts/verify-mobile-lifecycle.mjs --rounds=1`、`node scripts/verify-four-player.mjs --network-only` 和 `node scripts/verify-phone-browser.mjs --build=dist-v2`（桌面与离线触屏分别运行默认路径及 `--story`）。Chrome 159 另验全屏手机地图组合键、深大与 UCL 指定赛道及往返记忆。未修改版本号或基线。

## 5.10.3 — 地图路边交互点、消费账单与佰港城外场碰撞

- 新增**地图级标准可交互地点玩法**，在**武汉理工大学**试点落地 **15 处路边交互点**（佰港城滴蜡DX、智苑/慧苑/越苑/韵苑/恬苑/莘子苑六座食堂、佰港城商业街、智园服务站、东院生活服务点、南湖/西院/东院三座图书馆、智园宿舍、飞马广场）与 **4 座校车站地图标点**。
- 建筑模型原地保留，所有进入标识、分类配色 **3D 路边低浮标地环**与触发圈均位于道路外侧，不影响正常骑行与固定赛道；计时赛、车队赛、追捕和联机模式自动隐藏 3D 标记。
- 自由骑行和《武理的一天》均可在路边停稳后点击按钮或按 **E** 进入地点并购买餐食饮品（选项 A 轻量账单，不引入体力或车速加成）；游戏手机新增「地点与消费」应用查看账单与地图预览，全屏地图支持点选地点一键开启转向导航；《武理的一天》内消费汇总到今日小结，在地点或滴蜡DX 内按 **Esc** 回到路面或继续选项、不再误退整个剧情。
- 维佳佰港城北侧外广场补齐花坛、樱花树、悬铃木、长椅、自行车架、快递柜、花池与底层檐口的碰撞箱，修补台阶与亭子脚下的石砖地坪断层，并新增带碰撞箱的阻车石柱、花箱、户外桌椅、垃圾桶与非机动车架。

### 工程与验证

- 新增 `src/data/map-venues.js`（首行 `// @ts-check`）、`src/render/venue-markers.js`（首行 `// @ts-check`）、`src/ui/map-venues.js`（首行 `// @ts-check`）与 `src/ui/phone/venue-apps.js`（首行 `// @ts-check`），并接入 `src/index.html`、`src/styles/whut.css`、`src/ui/{app,minimap,map-controls,whut-day,whut-phone,phone/install}.js`、`src/data/{whut,whut-day,whut-events,whut-english}.js`、`src/world/assets/whut-landmarks.js`、`src/world/maps/campuses/{avenues,whut-grounds}.js` 与 `scripts/{verification-modules,verify-whut,verify-whut-browser}.mjs`；通过 `npm version 5.10.3 --no-git-tag-version` 同步 `package.json`、`package-lock.json`、`README.md` 与 `server/server.mjs`（保留 `5.10.2` 存档兼容），并更新 `FORZERO-WORK-GUIDE.md`。
- 静态与规则校验：`npm run lint`（含 `verify-hygiene.mjs`，`app.js` 1467 行、0 环形依赖、0 漏译标签）、`npm run typecheck`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-runtime-architecture.mjs` 全部通过。
- 地图、资产与玩法校验：`node scripts/verify-maps.mjs whut`（6 条固定赛道、58 条道路、32,165 处地形与碰撞采样完全一致）、`node scripts/verify-map-assets-perf.mjs --uploads`（武理 194,138 三角形 / 1,764 网格单元，未超预算）、`node scripts/verify-campuses.mjs --whut`、`node scripts/verify-whut.mjs`、`node scripts/verify-phone.mjs` 全部通过。未修改任何地图、性能或成绩基线。
- 浏览器与性能实测：`node scripts/verify-whut-browser.mjs --build=dist-v2` 的 `--mall`（桌面与 `--platform=mobile` 均已对 `5.10.3` 正式包复验，覆盖路中不触发、路边 `E` 键与触屏进入、食堂消费、手机导航与剧情 `Esc` 返回）、`--arcade`、`--branches`、`--moving`、`--open`、`--memory`（97 块场景标牌一致）及 `verify-phone-browser.mjs`、`verify-ui.mjs --screenshots`、`verify-browser-startup.mjs` 通过；`node scripts/verify-player-performance.mjs --map=whut --traffic=rush --hardware --section=morning,924 --desktop-only --require-target` 通过（Chrome 159 / RTX 5070 Ti Laptop，360 帧，P95 帧间隔 3.4 ms、输入响应 P95 为 9.2 ms、慢帧 0）。
- 本地发行构建与桌面启动：`npm run build:release`、`node scripts/verify-desktop-start.mjs` 与 `npm run build:release:win`（使用 `dist-v2/node-v22.23.5-win-x64` 官方便携 Node 运行时）通过，生成 `forzero-budget-5.10.3.zip`（944,726 B）、`forzero-budget-windows-x64-5.10.3.zip`（35,334,023 B）、`forzero-budget-mobile-5.10.3.html`（2,272,785 B）与 `forzero-map-author-kit-5.10.3.zip`（239,439 B）。
- 架构解耦重构（零玩家行为与基线变更）：
  - 统一路网规划与四源引导仲裁：新增 `src/data/navigation.js`（首行 `// @ts-check`）与 `src/world/road-guidance.js`（首行 `// @ts-check`，修复路名街道同步并合并 `upcomingTurn`），简化 `src/world/{school-directions,courier-directions}.js` 并收口 `src/ui/{ride-status,phone/install,app}.js`。
  - 解耦路边交互点与武理剧情循环桥接：新增 `src/ui/venue-controller.js`（首行 `// @ts-check`、无 DOM，校验 `session.mapId !== mapId`），将 `#schoolBoard` 收归一元至 `src/ui/map-venues.js`，经 `src/ui/whut-day.js` 与 `src/ui/app.js` 解环接入。
  - 抽取无 DOM 武理剧情状态机：新增 `src/ui/whut-session.js`（首行 `// @ts-check`、零 `store.transact`），将事件回复规则并入 `src/data/whut-events.js` 并删除 `src/ui/whut-board.js`，补充 `src/race/career-runner.js`（`commitVariables`/`rewind`）、`src/ui/career-runtime.js`（`storeFor`/`peekRun`/`resetRun`）与 `src/ui/whut-phone.js`（`minute`）。
  - 收拢桌面两阶段存档同步引擎：新增 `src/ui/save-sync-engine.js`（首行 `// @ts-check`、合并原 `src/core/desktop-save-journal.js` 并删除该文件），在 `src/core/browser-storage.js` 提供 `installStoragePrefix`/`createPrefixedStorage`，简化 `src/ui/save-sync.js` 并改由 `subscribeSaveRestored` 通知 `src/ui/{map-package-controls,story-workshop}.js`。
  - 分离联机房间会话与弹窗视图：新增 `src/online/room-session.js`（首行 `// @ts-check`、无 DOM，保留 `__FORZERO__.onlineRoom` 契约）与 `src/online/room-dialog.js`，瘦身 `src/online/client.js`，消除 `server/verify.mjs` 中的源码 `registerHooks` 注入。
  - 显式化舞台锁矩阵与热键/弹窗路由：新增 `src/ui/stage-modal-router.js`（首行 `// @ts-check`，提供 `evaluateStageLocks`、`routeHotkey`、`createModalStack`），移除 `src/ui/launch-menus.js` 内部 `.click()` 代理与 `MutationObserver`，统一 `src/ui/{control-groups,settings-dialog,medal-travel,map-controls,story-workshop,whut-day,map-venues,phone/install,app}.js` 的跳转与按键分发。
- 重构后回归验收：同步更新 `scripts/verification-modules.mjs`、`FORZERO-WORK-GUIDE.md` 与 `scripts/verify-*.mjs` 单测；`npm run lint`（`app.js` 1566 行、377 运行时文件、0 环形依赖、0 漏译标签）、`npm run typecheck`、`npm run build`、`npm test`（`verify-all.mjs --fast` 共 34 项）、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-runtime-architecture.mjs`、`node server/verify.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-whut.mjs`、`node scripts/verify-phone.mjs`、`node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-browser-startup.mjs`、`node scripts/verify-ui.mjs --screenshots`、`node scripts/verify-browser.mjs`、`node scripts/verify-phone-browser.mjs --build=dist-v2 --story`、`node scripts/verify-whut-browser.mjs --build=dist-v2` 的 `--mall`（桌面与 `--platform=mobile`）、`--branches` 与 `--free-shuttle`，以及 `node scripts/verify-four-player.mjs --network-only` 全部通过；未修改版本号与任何地图、性能或成绩基线。

## 5.10.2 — 全屏菜单与闪送导航

- 菜单、车库和比赛提示更短了。发车只看倒计时，漏过检查点时会提示怎么回赛道。罚时、改装超支和存档失败仍会明确提醒。
- 《武理的一天》改写了室友、班群和项目组的消息。上车、停车和任务条件单独显示。英文版同步了晚自习、机厅和回寝室的消息。
- 载入地图即可自由骑行。窗口、全屏和触屏共用「菜单」，可直接打开车库、勋章、剧情和联机。单人打开菜单时暂停，返回上层保留选择。联机不中断比赛。
- 「赛事中心」集中显示赛道图、天气、预算和成绩。浏览固定赛道、方向或圈数时车辆留在原地，确认发车后才切换。完赛仍可直接重跑、复盘和改装。
- 横屏时，仪表和按键会避开刘海和底部手势区。闪送只用一条导航提示方向、距离和剩余时间。深大、UCL、广工、郑大、武理和栖霭湖会提前提示转弯，其他地图显示直线方向。
- 单人和普通联机建房默认开启车辆碰撞。已保存的开关和特殊赛制的固定规则保持不变。

### 工程与验证

- `scripts/verify-drafting-ai.mjs` 固定测试车流种子，分别检查空路、关闭碰撞和开启碰撞的单圈配速。两组无干扰完赛时间与扣除额外减速的有车流时间均通过原有 600 毫秒限制。未调整 AI、车辆参数或成绩基线。
- `src/index.html`、`src/ui/`、`src/online/`、`src/data/{interface,english-text,whut-*}.js` 和 `server/` 精简中英文提示，保留地图注册名和外部作者文本。新增翻译占位符、旅行页地名、失败条件与群聊分离检查。赛道名称和描述只在展示时精简，`node scripts/verify-maps.mjs` 按原基线通过。运行 `node scripts/verify-data.mjs`、`verify-whut.mjs`、`verify-ui.mjs --screenshots`、`verify-browser-startup.mjs`、`verify-career-browser.mjs`、`verify-budget-browser.mjs`、`verify-map-registration.mjs --browser` 均通过。未更新基线。
- `src/ui/{courier-activity,ride-status,mode-hud}.js` 和 `src/styles/whut.css` 合并闪送提示，地图保留订单标记。`node scripts/verify-ui.mjs --screenshots` 通过，覆盖单条导航、横屏安全区和 568×320 英文车队赛发车操作。
- `src/index.html`、`src/ui/{launch-menus,course-preview,app}.js` 和 `src/styles/` 共用舞台内菜单。`node scripts/verify-ui.mjs --screenshots`、`verify-browser.mjs`、`verify-browser-startup.mjs` 通过，覆盖全屏操作、键盘逐层返回、暂选不挪车、菜单停表、中英文、四种触屏尺寸、150% 缩放和 844×390 模拟安全区。实际设备仍需真机确认。
- `src/world/courier-directions.js`、`src/ui/{courier-activity,ride-status,whut-day}.js` 复用剧情转向逻辑。`verify-route-builder-chase.mjs`、`verify-whut.mjs`、`verify-whut-browser.mjs --build=dist-v2 --paths`、`verify-phone-browser.mjs --build=dist-v2 --story` 桌面与触屏通过，覆盖六图路径、转向、订单恢复和剧情隔离。
- `src/data/traffic.js` 统一初始碰撞设置，`verify-deterministic-race.mjs`、`verify-four-player.mjs --network-only`、`verify-save.mjs`、`verify-map-registration.mjs --browser`、`verify-mobile-lifecycle.mjs --rounds=1` 通过。`npm run lint`、`typecheck`、`build`、`build:release`、`build:release:win`、`node scripts/verify-runtime-architecture.mjs`、`verify-esm-parity.mjs`、`verify-desktop-start.mjs` 通过，未调整基线。

## 5.10.1 — 早八考勤、武理导航与佰港城滴蜡DX

- 08:05 点名结束后收起默认赶课提醒。可以主动导航或自行到教室迟到签到。09:00 下课后清除课程导航，未到课记缺勤，可以找同桌补笔记。停课不算缺勤，其他行程照常进行。
- 武理导航提前 52 至 135 米提示转向，车速越快，提示越早。距路口 12 米内再次提醒，连续转弯时会接着显示下一处转向。
- 佰港城的滴蜡DX标记常驻地图。在入口停稳就能打，打完还能再来一局。剧情里深夜也能去，自由骑行不改剧情进度。

### 工程与验证

- `src/data/story-calendar.js` 提供通用出勤时段判断，`src/data/whut-schedule.js`、`whut-agenda.js`、`whut-events.js` 和武理手机、骑行界面共用课表。`node scripts/verify-whut.mjs`、`verify-phone.mjs` 及 `verify-whut-browser.mjs` 的 --attendance（桌面和触屏）、--branches、--calendar、--paths、--open 通过，覆盖点名截止、迟到、连续停课、缺勤补笔记和读档，无基线变更。
- `npm run build:release`、`node scripts/verify-desktop-start.mjs`、`npm run build:release:win` 通过。5.10.1 正式构建已复验武理规则、桌面和触屏的佰港城连玩与深夜重玩。`server/server.mjs` 保留 5.10.0 存档兼容。
- `src/world/school-directions.js`、`src/data/whut-day.js` 和 `src/ui/whut-day.js` 按车速和沿路距离预告转向，跳过直行节点，临近路口再次提示。
- `src/ui/minimap.js`、`src/ui/whut-phone.js` 和 `src/ui/whut-day.js` 保留佰港城滴蜡DX标记，支持自由骑行反复开局及剧情深夜重玩。
- lint、typecheck、build、runtime-architecture、`node scripts/verify-whut.mjs`、`node scripts/verify-whut-browser.mjs` 的 --mall（桌面和触屏）、--calendar、--skip --day、--arcade 通过。verify-all 按导航、小地图及剧情入口选测 10 项通过。verify-player-performance 武理 morning,924 高峰桌面硬件检查通过，未更新基线。

## 5.10.0 — 武理的一天与剧情菜单

- build:release、verify-desktop-start、build:release:win 和 release:github -- --skip-build 通过。核对 34 项隔离检查、压缩包与 SHA-256，PR #74 合入后发布 Pages。

### 武理的一天

- 顶部新增「剧情」。通过「开启剧情」「继续剧情」进入武理，其他地图可打开旅行站选择武理。今日小结的「继续骑行」留在当晚，「进入明天」才会跨日。小结没有退出按钮，回到路面可点「退出剧情」。
- 首日仍去鉴湖主楼。此后有八种早八课程安排，远校区提前出发。掌上吾理可以看明早的课，当天临时换楼会同步班群、课表、地图和签到点。
- 增加 40 个日常事件、10 个稀有事件和 43 条闲聊。不同回复会带来不同的次日消息。保留原有 18 条路上支线，不增加现场拦停。
- 校车仍然直达。没有主动选择行程时，车站同色。玩家确认导航或接受任务后才高亮对应车站，显示各站到目标的直线距离。剧情框、行程条和手机消息沿用现有深灰和橙色界面，删除多余的模拟字样。
- 白天到图书馆只算到访。18:30 起可等座，19:10 开始，21:15 后可补自习，22:30 闭馆。自行选择学习时长，打机和自习可以同时记进小结。
- 佰港城滴蜡DX改为 21 秒双人演出。两台圆屏机各有八个环形按键，保留角色皮肤、暂停、跳过和续玩。

### 开发与验收

- `src/data/story-calendar.js` 抽出通用抽取、时间窗、分段时钟和选择记忆。`src/data/whut-{schedule,day,agenda,events,messages,life,chats,english}.js` 与 `src/ui/whut-{day,phone}.js` 接入内置作品修订 4，迁移 1 至 3 的进度。外部作品格式不变。
- `src/index.html`、`src/ui/launch-menus.js`、`src/styles/launch.css`、`src/data/english-text.js`、`src/styles/{whut,phone}.css`、`src/ui/{map-controls,story-workshop,story-presentation}.js`、`src/ui/phone/` 同步剧情界面和地图入口。`src/{data,render,ui,world/assets}/whut-arcade.js` 共用按键几何和演出时间。`scripts/verification-modules.mjs`、`README.md`、`FORZERO-WORK-GUIDE.md`、`src/world/maps/README.md` 同步选测及使用说明。
- 验收通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-runtime-architecture.mjs`。界面阶段 `node scripts/verify-all.mjs --skip-build --file=…` 22 项覆盖资产、几何、地图性能、浏览器、存档和四人联机。一级菜单接入后按文件复验武理、手机、工坊、运行时、触屏切图及 UI，`scripts/verify-browser-startup.mjs` 新增双语菜单和退出文案核对，`--check=browser-startup` 通过。未重采基线。
- `scripts/verify-whut.mjs` 验 2000 个日程、八种课程、双语回复及跨日记录。`node scripts/verify-whut-browser.mjs --build=dist-v2` 分别加 `--calendar`、`--evening`、`--branches`、`--paths`、`--moving`、`--changed`、`--arcade`、`--open`、`--free-shuttle`、`--english`、`--parcel`、`--chat`，桌面和离线触屏模拟通过。桌面另验 `--skip --day`。交付目录 `dist-v2/whut-day-preview` 与 `whut-final` 构建逐文件一致，复验顶栏进图、夜骑续档、跨日和 `node scripts/verify-desktop-start.mjs`。ZIP 完整性通过。
- `node scripts/verify-player-performance.mjs --map=whut --traffic=rush --hardware --section=morning,924 --desktop-only --require-target` 通过。Chrome 159、RTX 5070 Ti Laptop、武理雨天高峰 360 帧，帧间隔 P95 为 3.5 ms，输入响应 P95 为 9.2 ms。

## 5.9.0 — 校园赛道出弯检查点与独立游戏窗口

- 武理、广工和郑大的 18 条固定赛道有 62 个检查点移到出弯段，正反向都能先切弯再回线过门。原分享码仍可用，成绩和影子按赛道布局区分。
- Windows 安装 Chrome 后可运行 `.\启动游戏.bat --window` 打开独立游戏窗口。双击启动方式和存档位置保持不变。
- 优化远景绘制、树冠渲染和切图时的植被装配，减少重复提交。

## 5.9.0 开发与验收记录

- **发行**　通过 package.json 的 npm version 钩子同步版本，更新 README.md。npm run lint、npm run typecheck、npm run build:release 和 node scripts/verify-desktop-start.mjs 通过。发行环节未更改基线。

### 独立游戏窗口、植被装配与树冠绘制

- **桌面启动**　`server/server.mjs`、`server/start-game.bat` 增加 Windows 可选入口 `.\启动游戏.bat --window`，用已安装的 Chrome 和独立配置启动，沿用原本地服务、安装标识与存档。默认双击保持原行为。使用方法见 `README.md`、`server/README.md` 和 `FORZERO-WORK-GUIDE.md`。
- **场景与切图**　`src/world/{foliage-layer,geometry,scene-builder}.js`、`src/render/{scene-upload,prop-stream,roadside-props,static-visibility,webgl-renderer}.js` 在建筑上传后重放只写植被参数，直接写入原型上传数组，复用独占地形暂存，释放镜面列表。行道树仅对近裁面之外的闭合树冠剔除背面，枝干、阴影和远景保留双面。`src/ui/medal-travel.js` 在提示有机会显示后开始装配。`src/render/README.md` 与 `scripts/verification-modules.mjs` 同步入口。
- **同机实骑**　Chrome 159、RTX 5070 Ti Laptop。最初重构前工作树与本轮压缩版执行 `node scripts/compare-ride-rendering.mjs --gate`，武理晴天高峰和栖霭湖四人雨骑均通过，GPU 查询分别为 2.624 → 0.465、2.016 → 0.417 ms。不限帧武理 0.437 → 0.386 ms。对上轮，武理常规 GPU 查询缩短 12.0%，主线程回调增加 0.2%，不限帧回调增加 9.1%，每帧多约一次提交。两版 69 对图像逐字节一致。
- **工作集**　同机八图两轮密集采样，最初版本至本轮常规 Chrome 峰值 1.5024 → 1.4629 GB，独立窗口含本地服务 1.0243 → 0.9631 GB，离线触屏模拟 1.5081 → 1.4003 GB。独立窗口四轮峰值 0.9847 GB，Windows 原生窗口全进程树四轮另测 0.9646 GB。常规两轮切图中位数 273.6 → 167.6 ms。`node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input` 的 GPU 已提交峰值 245.33 → 293.61 MB，上轮同机复测 344.88 MB。抽样不能保证全平台硬上限。详见工作区「性能优化记录」同名报告与原始证据。
- **验收**　`npm run lint`、`npm run typecheck`、`npm run build`、`npm run build -- --minify`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-all.mjs --skip-build --file=…` 选定的 22 项均已通过。桌面启动首轮超时，单独复验与交付构建复验通过。补验五项地图检查、`verify-four-player.mjs --shunde2 --drive`、`verify-player-performance.mjs --hardware --desktop-only --require-target`、批处理实际启动及旧式缓冲回退通过。未重采基线。

### GPU 提交与跨图内存

- **提交与光照**　`src/render/{webgl-renderer,prop-stream,post-process}.js` 让主相机和两级阴影分别复用可见实例页，按真实眼位计算过渡。每帧画完进行一次非阻塞提交。后处理按配置链接所需程序，缩小画布时先归还可替换的色调和深度附件。保留远景、材质、特效、分辨率和缺少多绘制扩展时的路径。
- **装配与释放**　`src/core/{shape,mesh-channels}.js`、`src/render/{bounds,foliage-sculpt}.js`、`src/world/{scene-builder,ground-paving,geometry,map-package-scene,maps/campuses/provider}.js` 以二进制索引写入独占层，打包后归还暂存，复用裁剪和道路横截面。`src/world/maps/shunde2.js`、`src/world/maps/shunde2/surface-worker.js` 让地形直接写入无损通道字典，专用地表线程按需初始化赛道。编辑层、旧场景回滚、成绩与存档协议不变。
- **同机实骑**　Chrome 159、RTX 5070 Ti Laptop。最初改动前的工作树与本轮压缩版执行 `node scripts/compare-ride-rendering.mjs`，武理晴天高峰、栖霭湖四人雨骑的 `--gate` 均通过。GPU 计时分别为 2.721 → 0.588、1.972 → 0.385 ms。晴天单人湖道和深大分别下降 85.2% 和 33.0%。帧间隔均约 3.33 ms。主要变化来自排队等待缩短。武理不限帧辅助测试收齐查询后 GPU 0.427 → 0.445 ms，帧间隔 0.502 → 0.458 ms。`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` 通过。
- **内存**　`node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input` 完整复测各 34 个样本，切图中位数 303.7 → 245.7 ms，切图 JS 堆峰值 275.00 → 214.71 MiB，GPU 已提交峰值 268.88 → 284.38 MiB。另验八图四轮 sharp 档，进程组工作集峰值 1,501,880,320 → 1,454,338,048 字节。离线触屏模拟两轮峰值 1,522,110,464 → 1,413,398,528 字节。均为采样值，未在实体手机上验证。
- **兼容与回归**　`npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-all.mjs --skip-build --file=…`、runtime-architecture、`verify-map-assets-perf.mjs --uploads --harbor`、`verify-map-packages.mjs --browser`、`verify-shunde2.mjs`、`verify-four-player.mjs --shunde2 --drive` 通过。按 `node scripts/verify-all.mjs --release-all --skip-build --dry-run` 核对整版清单，复用相同输入下的通过项，分组补齐 59 项检查。八图打包、包围盒和地表摘要在原生与旧引擎回退中均与上轮一致。对照上轮留存的 9 张原尺寸图和 60 帧湖道画面，PNG 字节一致。重新抓取上轮画面时有一帧一个颜色通道相差一级。未重采正式基线，未新增固定性能门槛。

### 远景连续性与渲染批处理

- **景深与光影**　`src/data/map-assets.js` 和 `src/render/{ridgelines,ride-camera,scene-upload,shaders,atmosphere,roadside-props}.js` 将远裁面从 1,200 米扩至 12,800 米。六张内置地图在实景边界外增加两层固定山脊，伦敦及外部地图保留自身天际线。实骑地形与静态树冠不再在 130 米处更换网格。武理塔楼、商铺与行道树延伸至远景，树冠在旧可见范围之外过渡，街景进入两级阴影。小物件与车流仍有渐隐范围。
- **绘制与装配**　`src/render/{webgl-renderer,static-visibility,wall-visibility,bounds,static-vertices,range-drawer,prop-stream,label-layers,rig-batches,post-process}.js` 分开主视图、镜面与光源筛选，按材质边界压缩顶点和索引。合批提交路牌、骑手刚性部件和沿街实例，合并同尺寸的环境遮蔽与泛光滤波，保留扩展缺失时的回退。`src/core/{math,shape}.js`、`src/world/{scene-builder,mesh-surface,traffic,maps/shunde2}.js`、`src/render/{pose-stream,traffic}.js` 与 `src/ride/` 复用几何、采样及姿态存储。
- **剧情兼容**　`src/data/courier-sites.js`、`src/race/courier.js` 将武理剧情的鉴湖站收件点固定到站点，避免出弯检查点移位后人在站内仍无法交午饭。普通配送、回放、计分与存档键沿用原规则。
- **验收**　`npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-all.mjs --skip-build --file=…` 的选项分批验证，另验 runtime-architecture、存档、联机与回放。通过 `verify-map-assets-perf.mjs --uploads --harbor`、`verify-render-visibility.mjs --benchmark`、`verify-shunde2.mjs`、`verify-four-player.mjs --shunde2 --drive`、`verify-map-packages.mjs --browser`、`verify-whut-browser.mjs --day` 和桌面及离线触屏的 `verify-phone-browser.mjs --story`。更新 `scripts/lib/{draw-audit,display-resolution-check}.mjs` 和浏览器、资产探针，核算实例多绘制、纹理数组、上传与释放。未重采几何基线，未改性能门槛。
- **同机对照**　Windows、Chrome 159、RTX 5070 Ti Laptop，以本次改动前的工作树对比同配置压缩构建。`node scripts/compare-ride-rendering.mjs --gate` 武理晴天高峰和栖霭湖四人雨骑通过，主线程回调分别减少 7.2% 和 14.3%，GPU 计时分别增加 0.6% 和 2.5%，绘制调用减少 80.5% 和 51.9%。单人晴天湖道 GPU 计时增加 5.6%。`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` 通过。`node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input` 八图两轮每帧调用均值 52.71 → 21.17，索引段和实例计数 198.53 → 309.46，切图中位数 273.7 → 247.2 ms，GPU 已提交峰值 260.97 → 237.46 MiB，Chrome 进程组工作集采样峰值 1,361.83 → 1,389.29 MiB。进程内存和 GPU 帧耗时未降低。另用相同进程工作集口径密集采样 sharp 档，八图两轮峰值 1,479,741,440 → 1,495,695,360 字节，无法保证跨设备峰值。

### 校园赛道出弯检查点

- **弯内切草**　武汉理工、广工和郑大的 18 条固定赛道有 62 个编号检查点移向出弯段。正跑和反跑都可以先切过弯内草地再回线过门。三校路线工坊也采用这套布置。起终点、门宽、过门判定、种子赛和周赛保持原样。门位变动的路线沿用原分享码，成绩和影子按布局区分。
- **布置与基线**　`src/data/campus-survey.js`、`src/world/maps/campuses/{checkpoints,layout,upland}.js`、`src/world/{geometry,seed-courses}.js` 和 `src/race/course-variants.js` 按行驶方向选择门位，多圈复用对应方向的里程。以干净的 v5.8.1（18350dd）运行 `node scripts/verify-esm-parity.mjs --capture-from=<检出目录>`，逐门核对后更新 `scripts/fixtures/{campus-courses,whut-courses,map-registered-regression}.json` 中的门位、对应标高、摘要、影子布局及分段。原路网、地图修订、赛道长度、基准总用时和奖牌门槛不变。
- **实骑与回归**　`npm run build`、`node scripts/verify-all.mjs --skip-build --file=…` 选出的 18 项检查（含 lint、typecheck、地图、资产上传及浏览器）通过。三校固定赛正反向和多圈共 52 次完赛，无漏门或复位。`scripts/verify-campuses.mjs` 另验四个弯道在固定赛和工坊中的双向切草。武理追加 `--whut` 配合 `--generated`、`--opponents`、`--activities`、`--browser` 及 `--browser --platform=mobile` 分别通过。`node scripts/verify-four-player.mjs --campus=whut --course=morning --drive --rush --network-only` 四人通过全部八门并结算。
- **共享契约与硬件**　`node scripts/verify-all.mjs --skip-build --checks=runtime-architecture,personal-results,route-builder-chase,map-registration,map-packages,deterministic-race,career,whut-day,maps-shunde2` 及 `--checks=data,assets,save,online,properties,replay-record,ride-controls,district-chase` 通过。`node scripts/verify-player-performance.mjs --map=whut --section=morning,640 --desktop-only --hardware --require-target` 和 `node scripts/verify-performance.mjs --hardware --route --memory` 通过。

## 5.8.2 — 压弯碰撞与第一人称皮肤

- **压弯撞击后自然回正**　四种车在重撞、侧滑失控或落地失误时保留原来的倾角，随后逐渐回稳。车把继续跟手，停住时不会自动掉头。还在向前滑时，转向会在约 0.3 秒内逐渐恢复，重撞后最迟约半秒可继续驾驶。
- **第一人称使用当前皮肤的手**　手形、手套、腕饰和前臂取自所选皮肤，轮椅右手跟随摇杆。导入皮肤只有一侧手臂时，另一侧只显示车辆控件。换装后直接生效。
- **视线与回放**　第一人称侧滑视线平滑回中，地平线保持稳定。路边回放会录完停车后的回正动作。桌面版可接续 5.8.1 存档，保留 v7 成绩、影子与联机协议。建议联机双方更新到 5.8.2。

## 5.8.2 开发与验收记录

- `src/ride/{dynamics,physics}.js` 将重撞后的抓地恢复与真正的位置复位分开，保留倾角、抬轮和方向输入。沿用车型自身的压弯响应，在有前进速度时逐步恢复转向。`src/render/ride-camera.js` 平滑第一人称侧滑视线。`src/replay/ride-clip.js` 记录停车后的侧倾，包括轮椅。
- `src/ride/skin-animation.js`、`src/render/rider-view.js` 复用皮肤手部和前臂图元，按车型与皮肤缓存，轮椅摇杆独立。测试覆盖缺失部件、单臂、三档导入模型、换装及握点。未变更成绩分组、影子格式、网络包或物理基线。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node`、`node scripts/verify-ci-scope.mjs` 和 `node scripts/verify-all.mjs --skip-build --checks=personal-results,replay-record,legacy-replay,assets,terrain-transition,ride-controls,runtime-architecture,save,runtime-parity,deterministic-race,map-assets-perf,render-visibility,rider-skins`。小摩托双向满舵实骑模拟中，撞前侧倾 35.2°，撞击当步约 35.3°，半秒内收至 1° 以内。通过 `node scripts/verify-ride-presentation.mjs` 的桌面与触屏换装检查、浏览器启动和移动端生命周期检查。
- `npm run release:stage -- --skip-build --require-windows` 核对五个附件的 SHA-256。两种桌面 ZIP 解压后通过 `node scripts/verify-desktop-start.mjs` 和 `--portable`。版本钩子同步下载与 5.8.1 存档兼容。

## 5.8.1 — 碰撞恢复与飞坡操控

- **重撞不再自动翻圈**　四种车都保持原视角，骑手留在车上。正撞硬墙会停下，斜擦可以顺墙滑开。重撞只保留减速、碰撞声和轻微震动，约半秒后就能继续骑。持续刹车会保持停车，松开再按才倒车。
- **飞坡更稳，特技由你决定**　起飞前一直按着的加速、刹车和方向只会微调姿态。想在空中翻转，离地后再按相应按键。比如按着加速飞出后新按左转，车会向左转体，持续加速不会同时触发后空翻。落地没摆正会损失一部分速度，车头顺着行进方向回稳。
- **存档与联机**　桌面版可接续 5.8.0 存档，保留驾驶规则 v7 的成绩和影子。联机协议仍为 v7，建议房主与玩家一起更新到 5.8.1。

## 5.8.1 开发与验收记录

- `src/ride/{physics,dynamics,ride-feedback}.js` 在双轮离地时记录按键，分开处理持续输入和新动作。保留短跳响应，限制长按调姿。重撞时按方向处理速度，持续刹车不会误触倒车。`src/race/time-trial.js` 在复位当步清除空中姿态。`src/render/rider-view.js` 与 `src/ui/app.js` 取消事故翻滚、人车分离和强制切镜。
- `scripts/verify-ride-controls.mjs` 覆盖四车正撞硬墙与 1 米台阶、半秒恢复、持续制动、长落差与独立特技。`scripts/verify-ride-presentation.mjs` 增加重撞时第一人称控制模型绘制检查。固定路线和双图四车轨迹与 v7 一致，未改基线。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-all.mjs --skip-build --checks=personal-results,assets,terrain-transition,ride-controls,runtime-architecture,chase-blind,save,runtime-parity,deterministic-race,map-assets-perf,render-visibility,rider-skins`，以及 `ride-presentation`、`ride-audio`、`mobile-lifecycle`。通过 `npm run release:stage -- --skip-build --require-windows`，五个附件校验一致。两个桌面 ZIP 分别解压通过 `node scripts/verify-desktop-start.mjs` 与 `--portable`，存档兼容新增 5.8.0。

## 5.8.0 — 四车驾驶物理与第一人称重做

- **四种车，四种手感**　自行车更讲究保速，新国标电动车原厂平路驱动限速 25 km/h 且不支持超频，越野小摩托可以在碎石弯道利用增压甩尾，电动轮椅可以原地差速掉头。两轮车停稳后长按方向即可用脚挪车。
- **压弯与救车**　车轮分别感受路面。重刹会让重心前移，湿地和碎石上更容易侧滑。松油门、回正或反打方向可以帮助恢复抓地。想减少辅助，可以在「设置 → 操作与声效」开启「进阶驾驶」。正式比赛和联机统一使用标准辅助。
- **第一人称与飞坡**　按 V 或点视角按钮切至 1P，可看到双手、车把或轮椅摇杆。腾空后用加速、刹车和方向调整姿态，落到下层道路可继续驾驶。摔车后自动扶正，比赛仍须依次通过检查点。
- **手机与大地图**　减少横竖屏切换和场景加载时的内存占用，改善切回游戏和 WebGL 恢复后的场景重建。
- **存档与联机**　桌面版可接续 5.7.2 存档。旧成绩和影子保留，驾驶规则 v7 的成绩单独记录。联机协议升至 v7，房主与玩家请一起更新到 5.8.0。

## 5.8.0 开发与验收记录

- **定版**　`npm version 5.8.0 --no-git-tag-version` 通过 `scripts/sync-release-version.mjs` 更新下载链接和 `server/server.mjs` 的 5.7.2 存档迁移。通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node`、`npm run release:stage -- --skip-build --require-windows`。核对五个附件的 SHA-256，两种桌面 ZIP 解压后分别通过 `node scripts/verify-desktop-start.mjs` 与 `--portable` 启动检查。存档、移动端生命周期和桌面及手机启动检查通过，定版未修改物理基线。

### 驾驶规则 v7、逐轮接触与第一人称

- **动力与操控**　`src/data/dynamics.js`、`src/ride/{physics,dynamics,wheel-contact,vehicle-skills}.js` 在现有 120 Hz 公共步进中加入载荷转移、前后轮附着余量、横向运动、低速挪车、差速转向、腾空调姿和事故恢复。新国标电动车原厂电控平路驱动限速 25 km/h，不支持超频。调整胶水胎、无限电容和反重力件。保留键盘与触屏布局，非竞赛时可在「操作与声效」开启进阶驾驶。
- **地面与视角**　`src/world/query.js`、`map-package-scene.js` 及地图提供者区分基础路面、接触细类和地图边界。越过崖边时允许飞行并在下层道路着陆，落水、出界及无法恢复的落点触发复位。`src/render/rider-view.js` 和 `ride-models.js` 在本机第一人称绘制四车控件与双手，跟随转向和制动。竖屏留出触屏和仪表空间，缓存随 WebGL 上下文重建。
- **兼容性**　`src/data/ride-controls.js` 以 v7 分组新成绩，保留 v6 的历史记录、影子和夹具。影子追捕分组升至 v3。`src/data/tuning-190.cjs` 和 `server/server.mjs` 使用联机协议 v7，拒绝 v6 客户端混赛。地图包、车库槽位和存档 ID 沿用原格式。更新 README.md、FORZERO-WORK-GUIDE.md 及地图、渲染和联机说明。
- **轨迹核对**　改动前通过 `node scripts/verify-esm-parity.mjs`、`node scripts/verify-ride-controls.mjs` 和 `node scripts/verify-data.mjs`。用 `node scripts/verify-esm-parity.mjs --capture-current-physics` 审阅四车双图检查点和九条赛道差异。原厂电控取消超频、摩托换挡及车辆横移改变轨迹，单独新增 `scripts/fixtures/ride-controls-runtime-v7.json`。v6 和正式版基线未改。九条自动完赛路线的检查门、奖牌不变，用时增加 0.1% 至 4.2%。保留发布版自行车和轮椅制动前直线断言，增加 v6 全部奖牌和 5% 用时偏差上限检查。
- **验收**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（33 项）、`node scripts/verify-ci-scope.mjs`、`npm run verify:map-assets-perf -- --uploads`、`node scripts/verify-four-player.mjs --shunde2`。通过 `node scripts/verify-all.mjs --skip-build --checks=dynamic-campus,campus-rivals,drafting-ai,deterministic-race,map-assets-perf,render-visibility,tai-tam-tuk,maps-shunde2,rider-skins`。同入口分批通过 touch-travel、mobile-lifecycle、whut-browser、campus-browser、phone-browser、ui、budget-browser、harbor-browser、career-browser、map-package-browser、map-author-editor、map-published-browser、pages-pwa、ride-audio、player-performance、performance、browser-startup 和 runtime-architecture。另通过 `node scripts/verify-browser.mjs` 和 `node scripts/verify-ride-presentation.mjs --hardware --out=dist-v2/ride-v7-preview` 的桌面及离线触屏模拟。
- **本地试玩**　`npm run build:release:win -- --out=dist-v2/ride-v7` 输出带运行时和普通桌面 ZIP、手机离线版及地图附件。检查 SHA-256 并分别用 `scripts/verify-desktop-start.mjs` 验证解压启动。对打包版运行 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`。Chrome 159、RTX 5070 Ti Laptop、1280×720 视口、920×389 画布、标准画质、快渲染、FXAA、雨天栖霭湖、360 帧与 8 次键盘输入，帧间隔 P95 为 3.5 ms，输入到油门响应 P95 为 6.6 ms，到首帧提交 P95 为 7.0 ms。未做手机真机和手柄实测。以上数据来自 5.8.0 定版前的试玩构建。

### 移动端旋转、场景内存与 WebGL 恢复

- **横竖屏与前后台**　`src/core/canvas-size.js` 与 `src/render/viewport.js` 先缩后扩并合并触屏过渡尺寸。`src/ui/render-loop.js` 统一管理暂停与恢复。WebGL 恢复后在原页面重建场景和骑手，保留当前赛道、车流与碰撞索引。触屏隐藏时归还屏幕附件、阴影和地图画布。关闭大地图释放底图。
- **渲染**　`src/render/post-process.js` 和 `webgl-renderer.js` 释放停用的 MSAA 与色调缓存，跳过无用的深度解析。旅行前归还可重建的附件，目的地上传检查通过后再释放旧网格。`src/core/shape.js` 与 `src/render/bounds.js` 按层选择暂存格式。`foliage-sculpt.js` 原地置换树冠。`src/core/mesh-channels.js` 让栖霭湖 Worker 复用四组属性的工作区。
- **同机实测**　一次原生分辨率竖转横的最大画布请求面积减少 50.7%，MSAA 切回 FXAA 后记录的离屏附件减少 62.5%。八图两轮切图 JS 采样峰值降低 27.5%，浏览器工作集采样峰值降低 10.1%。栖霭湖固定机位切入时间增加，晴天单骑和雨天四骑六对画面像素一致。测试范围、代价和复测命令见[移动端稳定性实测](src/render/mobile-stability.md)。未取得 iPhone 真机退出日志。
- **验收**　以修改前工作树和本次补丁隔离构建。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-mobile-lifecycle.mjs --rounds=10` 及 Windows WebKit 两轮触屏模拟。另验 scripts 下的 verify-ci-scope、verify-runtime-architecture、verify-assets、verify-map-assets-perf --uploads --harbor、verify-shunde2、verify-render-visibility、verify-deterministic-race、verify-esm-parity、verify-browser-startup、verify-ride-presentation、verify-budget-browser、verify-whut-browser --platform=mobile --memory、verify-four-player --shunde2、compare-scene-queries、compare-ride-rendering、verify-performance --hardware --gpu-memory 和 verify-player-performance --hardware。新增 mobile-lifecycle 选测，完整发行浏览器检查由 13 项增至 14 项。未重采基线。

### 运行时边界与规则回归

- **依赖与类型**　`src/core/ride-services.js` 隔离实时数据和操作。竞赛、骑行、回放不再直接引用 worldState。`eslint.config.mjs` 和 `scripts/lib/source-contracts.mjs` 检查依赖方向、纯规则的间接依赖和阶段写入。拆出 `src/ride/vehicle-skills.js`、`src/race/course-rules.js`、`record-keys.js`。服务端房规、路线和地图包接入类型检查，`@types/node` 仅供开发。
- **状态与协议**　`src/race/gameplay-session.js` 在替换前准备快照，防止结束回调启动的新活动被覆盖。`src/data/race.js` 集中计时赛阶段转换。`src/data/shared-rules.cjs`、`server/room-rules.cjs` 和 `src/online/client.js` 共用 R1 字段校验、房间阶段和轮次身份，区分无效快照与协议不匹配。定版时联机协议随驾驶规则升级至 v7。
- **选测**　`scripts/verify-properties.mjs` 和 `scripts/verify-mutations.mjs` 已接入快速检查和 CI 选测。用 `node scripts/verify-all.mjs --module=rule-contracts` 单独复验。固定种子样本通过，11 处内存变异均由指定断言检出。精简 AGENTS.md，更新 FORZERO-WORK-GUIDE.md。
- **验收**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（33 项）、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-browser.mjs` 和 `node scripts/verify-four-player.mjs --shunde2`。另用 `node scripts/verify-all.mjs --skip-build --checks=deterministic-race,drafting-ai,maps-shunde2,dynamic-campus,map-assets-perf,render-visibility,campus-rivals,tai-tam-tuk,browser-startup,ride-presentation` 分批通过。运行轨迹和地图回归符合现有基线，本次未刷新基线。

### 按文件选测与开发规则检查

- **选测**　`node scripts/verify-all.mjs --file=src/ride/drafting.js --dry-run` 按 CI 映射列出计划，去掉 `--dry-run` 执行。可重复传入文件，合并共享检查。精简 AGENTS.md、贡献指南和工程索引。
- **规则**　`eslint.config.mjs` 检查运行时依赖、模拟与资产隔离、手机 App 的数据访问和剧情纯文本渲染。`scripts/verify-lint.mjs` 用正反例验规则。15 个模块补上 JSDoc 类型检查。补测路网修订与长度、旧设置、房间预算、尾流、模拟余量、资产导出与随机流隔离。
- **界面**　`scripts/verify-hygiene.mjs` 核对实际翻译键、无障碍名称和占位符。`src/data/english-text.js` 补齐手机、剧情与预算挑战词条，手机静态控件共用语言切换逻辑。
- **验收**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（31 项）、`node scripts/verify-ci-scope.mjs`、`npm run verify:map-assets-perf -- --uploads` 及按文件选测。另通过 drafting-ai、deterministic-race、maps-shunde2、dynamic-campus、ui、browser-startup、ride-audio、multiplayer-network 和 verify-phone-browser 的桌面与离线触屏外部剧情用例。未更新基线。

## 5.7.2 — 降低场景内存占用，加快栖霭湖加载

- **骑行与旅行**　在原有画质设置下减少路牌、地形和沿街景物的内存占用。桌面同机对照中，切入栖霭湖的用时中位数在晴天单骑时从 509 毫秒降至 399 毫秒，雨天四骑时从 572 毫秒降至 417 毫秒。实际收益随设备和地图变化。桌面版可接续 5.7.1 存档。

- **场景**　栖霭湖在 `src/core/mesh-channels.js` 按属性无损共享双精度数据，地形查询按索引读取原顶点，路面材质沿用裁切结果。校园路网共享候选列表，深大跟车镜头与栖霭湖高程查询提前排除无关路段。保留地图修订、赛线、计时与成绩规则。
- **渲染**　`src/render/bounds.js` 与 `static-vertices.js` 复用场景暂存区，在上传前合并着色属性相同的顶点。双色路牌改用单通道覆盖率，保留分辨率与缩小纹理。路边实例按镜头和投影范围筛选，保留原顺序、密度与风摆范围。
- **实测**　同机八图两轮，浏览器进程工作集采样峰值降低 5.9%，GPU 已提交峰值降低 33.4%，切图期间 JS 峰值降低 26.4%。跟车查询快 3.13 至 4.65 倍，限帧骑行约 200 FPS，武理不限帧压力测试整帧略慢。详见[对照条件、图像误差和复测命令](https://github.com/mizukidesuwa/forzero-budget/blob/v5.7.2/src/render/scene-performance.md)。
- **验收**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run verify:all -- --daily --skip-build`（30 项）、`npm run verify:map-assets-perf -- --uploads --harbor`，以及 scripts 下的 verify-assets、verify-terrain-transition、verify-shunde2、verify-render-visibility --benchmark、verify-runtime-architecture、verify-deterministic-race、verify-esm-parity、verify-browser-startup、verify-whut-browser --memory（桌面与触屏模拟）、verify-ride-presentation、verify-four-player --shunde2、verify-browser 和 verify-player-performance --hardware --desktop-only --require-target。compare-scene-queries 对拍镜头、网格、24 万处高程与材质，compare-ride-rendering 对比骑行与画面。未重采基线。

## 5.7.1 — 降低触屏启动与切换大地图时的内存需求

- **旅行**　触屏设备只在选定目的地后准备场景，启动或打开旅行列表时不提前生成其他地图。横竖屏共用同一策略。沿用原切图回滚和存档逻辑，桌面续接 5.7.0 存档。
- **渲染**　`src/core/sign-source.js` 让路牌共用一张临时画布，触屏端按最多 512 像素宽上传。武理 97 张路牌的首层纹理从 2088 万像素降至 497 万。树冠在 `SceneShape` 预留连续顶点，分块上传后及时释放独占缓冲区。保留原精度、碰撞、路网与玩法。
- **存档检查**　跨 20:00 后车流时段会改变预览成绩组。桌面恢复测试在固定时区内完成三次安装，新增重启前两组落盘时间断言，保留重启后当前和历史成绩断言。游戏计时和分组规则不变。
- **验收**　运行 lint、typecheck、build、build:release 和 scripts 下的 verify-assets、verify-map-assets-perf --uploads、verify-render-visibility、verify-runtime-architecture、verify-shunde2、verify-save、verify-ui、verify-browser-startup、verify-whut、verify-phone-browser --story、verify-whut-browser --paths 及 --memory。Windows WebKit 和 Chrome 触屏模拟覆盖横竖屏进入武理、郑大、广工，缩放定位、返回与换图。未取得 iPhone 崩溃日志，未做真机结论。七图树冠几何摘要一致，未重采基线。新增触屏旅行专项，完整发行浏览器检查从 12 项增至 13 项。

## 5.7.0 — 游戏手机、剧情工坊与《武理的一天》

- **随骑随查**　自由骑行按 T 或点触屏手机图标，查看仪表和原大地图。剧情按需提供消息、日程和路面提示，× 只收起当前提示。游戏手机在 `src/ui/phone/` 注册，阅读和地图切换保留本局暂停归属。现场对话使用画面下方的对话框。
- **剧情包**　`forzero-story` schema 2 支持联系人、会话、延后回复、到达任务与分支结算。沿用 `src/race/career-runner.js`、原个人与试演档案和地图修订查询。保留 schema 1。作者套件新增可导入的 「摄影社邀约」（当时的 `scripts/fixtures/phone-story.json`） 和接口示例，地图包验证同步核对新增文件内容。浏览器发行检查增加手机离线导入，专项总数由 11 增至 12。
- **武理的一天**　工坊与原彩蛋共用正式进度，作品修订 3 迁移修订 1、2。07:56 直接出发，08:00 鉴湖主楼上课，08:05 点名截止。无需打开手机。上课结束仍是早上，来信、换楼、帮带午饭、次日早餐与休息按日程和实际选择推进。保留四站校车、滴蜡 DX 和 23:00 宿舍断电。见 `src/data/whut-agenda.js` 和 `src/ui/whut-phone.js`。
- **桌面存档**　Windows 短时占用文件时，启动器在原写入队列内有限重试原子替换，保持上次存档与修订校验。
- **验证**　npm run lint、typecheck、build、build:release 通过。运行 scripts 下的 verify-phone、verify-phone-browser、verify-whut、verify-whut-browser、verify-career、verify-career-browser、verify-save、verify-runtime-architecture、verify-data、verify-shunde2、verify-four-player --shunde2、verify-ui、verify-map-packages、verify-release-staging、verify-ci-scope 和 verify-esm-parity。Chrome 桌面与手机离线触屏模拟完成深大及 UCL 两种结局，武理覆盖不开手机到课、错过、改道、乘车、跨日与旧档。未重采地图、渲染或物理基线。

## 5.6.2 — 自由骑行也能坐校车

- **靠站即用**　修复武理校车只在彩蛋开启后才可乘坐的问题。单人自由骑行靠近智园、鉴湖、西院或东院站，点画面上方的黄色「上车」即可选站。无需刹停或开启彩蛋，途中可以跳过行程，下车继续骑行。
- **站亭与停靠点**　`src/world/school-shuttle.js` 同时识别候车亭和路边停靠点 22 米内的位置，补上西院站亭旁的盲区。两种模式复用 `src/ui/whut-day.js` 的同一个按钮、选站窗口、行车与上下车流程。普通乘车独立于剧情存档。
- **定向验证**　`node scripts/verify-whut-browser.mjs --free-shuttle` 在 Chrome 桌面和手机触屏模拟通过。覆盖行驶中选站、取消、暂停、四站换乘、西院候车亭、下车续骑、开关彩蛋、存档隔离和切换旅行。原有剧情的 `--moving` 及 `node scripts/verify-runtime-architecture.mjs` 通过。未更改地图、物理或回归基线。

## 5.6.1 — 武理的减速带与校车

- **路面起伏**　武汉理工 25 处黄黑减速带改为两端封边的低拱，沿行进方向长 45 厘米，最高 5 厘米。`emitSpeedBump` 与 `src/ride/terrain-contact.js` 共用截面，前后轮依次压过。高速横穿时按垂直于减速带的速度小幅起跳，沿带骑行不会被弹起。仅武理启用。
- **行驶中操作**　开启校园彩蛋后，骑到四座校车站任一站的 22 米内即可点「上车」。可选目的地，也可继续骑行。「今日」和来信随时可点，读消息时车辆和剧情时钟一起暂停。校车途中能改行程，帮带午饭时乘车照常计时。调整集中在 `src/ui/whut-day.js` 和 `whut-board.js`。
- **定向验证**　`node scripts/verify-whut.mjs` 的 4 种车型、双向、两档速度共 400 次通过。另验绕行、斜穿、沿带骑行和高速上限。`node scripts/verify-maps.mjs whut` 通过 32,165 个探针，`node scripts/verify-campuses.mjs --whut` 的 16 次实跑均完赛，无漏门或救援。武理静态三角面从 188,288 增至 192,688，增量来自拱面和封边。资产、上传回收、地形过渡、确定性、ESM 对拍、运行时架构、栖霭湖、剧情与存档检查通过，未重采基线。
- **构建与试玩**　`npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release` 通过。用 `scripts/verify-whut-browser.mjs` 的 `--bump`、`--moving`、`--chat`、`--parcel`、`--open` 和 `--play` 分别验过 Chrome 桌面与手机触屏模拟。两份桌面包启动与存档迁移通过，五项构建文件均核对 SHA-256。

## 5.6.0 — 武汉理工大学特别篇《武理的一天》

- **新地图**　从南湖智园出发，穿过地下通道去鉴湖，沿校道骑到西院和东院，或绕上伯乐山。新增 6 条固定赛道，支持计时、AI、路线工坊、每周挑战、闪送、追捕和联机。全游戏现有 8 张内置地图、46 条固定赛道。
- **开启彩蛋**　在「地图与旅行」前往武汉理工大学。单人自由骑行时，点「设置 → 常规与画面 → 开启彩蛋」。赶早八可以在智园站刹停，乘校车穿过地下通道，到鉴湖站下车继续骑。彩蛋默认关闭。
- **今天自由安排**　去食堂、图书馆或佰港城走走，路上偶尔会收到室友或同学的消息。停稳后可以回复，也可以继续骑。54 条邀约、7 段闲聊，部分故事会延续到另一天。
- **从早到晚**　午饭、临时周会、晚自习和「滴蜡DX」都可以自己选择。游戏时间 23:00 宿舍窗灯熄灭，街道和公共区域仍有照明。校园布局和作息为游戏改编。
- **车速与计时**　武理的城市机动车流和往返佰港城的小汽车提速 15%，校车与两轮车保持原速。修复部分高架检查门重复计入地形高度、骑过桥面时可能漏判的问题。
- **手机横屏**　小屏旅行菜单的最后一个目的地独占一行，长站名和路线说明收进一行。在 568×320 视口可直接点到所有内置目的地。

## 《武理的一天》开发与验收记录

- `dialogs-and-travel.css` 调整低高度横屏下的单行站点说明与末行布局，`verify-ui.mjs` 将武理加入直接点击检查。通过桌面和 4 个触屏视口检查。中英文帮助从抵达武理后介绍彩蛋入口，避免暗示需要另选骑行模式。托管环境的武理功能测试允许软件渲染使用更长的实际等待时间，保留游戏内时限、骑行输入和到站断言。

- **发行验收**　`npm run release:github -- --skip-build` 在隔离工程中通过 30 项检查。正式构建通过武理桌面闲聊、手机触屏取件及桌面跳过首程乘车后至次日的剧情验收。新增 `whut-browser` 后完整发行浏览器检查由 10 项增至 11 项，`verify-ci-scope.mjs` 同时核对武理源码与发行检查的选择结果。

- `src/data/commute.js` 按地图设置机动车速度，城市道路共用同向车速，通勤小汽车按新速度生成行车表。相同输入下对照其他校园的车流，复核转弯降速和路口让行。`records.js` 与 `replay-core.js` 区分实骑路面高度和回放相对高度。`verify-terrain-transition.mjs` 增加地下道路与街面检查门交叉测试。通过地形、确定性竞速、动态校园、运行时架构和武理实骑检查，未重采历史基线。

- **5.6.0 发行准备**　同步安装包、下载说明和 5.5.0 桌面存档迁移入口。`scripts/lib/asset-examples.mjs` 补齐 12 个武理内部发射器的独立调用，地图包仍限 35 个公开资产。通过 `verify-asset-authoring.mjs` 的 65 个内部示例和 21 组专项，未改变公共目录或基线。通过 lint、类型检查、栖霭湖回归、`npm run build:release -- --bundle-node`、`verify-release-staging.mjs` 和两种桌面 ZIP 启动。正式构建抽查桌面闲聊与手机触屏来信。

- **路上来信**　「今日」保留行程与休息。原有 54 条邀约转为骑行中的单条来信，另有 7 段闲聊。地点、时段、行程与当日经历影响来信。停稳才展开对话，只有答应邀约才改道，不回也不计失败。`src/data/whut-messages.js` 处理投递与回复，`whut-events.js` 的日记兼容旧档，`src/ui/whut-day.js`、`whut-board.js` 和 `whut.css` 负责骑行提示与对话。更新本地试玩页及验收记录。通过隔离构建、lint、typecheck、`verify-runtime-architecture.mjs`、`verify-whut.mjs`、双端 `verify-whut-browser.mjs --chat`、`--parcel`、`--open` 及桌面 `--day`。未改地图、物理或基线。

- **消息与提示**　「今日」的 54 条中英文校园消息改为简短邀约。骑行中不再自动播报事件标题，取件等后续情节抵达后揭晓，试玩页折叠后续截图。断电提示只保留「宿舍已断电」。未改触发条件、存档与基线。通过隔离构建、lint、typecheck、`verify-whut.mjs` 及 `verify-whut-browser.mjs` 的 `--parcel`、`--open`、`--day`、`--arcade` 和 `--play` 定向检查。

- **第二轮 · 双洞与街面**　`underpass.js` 让坡道、顶板、边缘与墙带共用断面，修正墙面法线和重复路缘，保留分层碰撞与阴影。南湖至东院按勘图记录补楼群、树冠、车棚、沿街铺面和便道。135 个地块，新增 254 组架棚。远景单独剔除，常规网格 188288 面、1764 分区。沿用原几何、性能及路线基线。
- **第二轮 · 开放日程**　原剧情包 v2 兼容旧节点。「今日」支持自由骑行、拒绝、错过和跨日回访。54 个地点事件、18 条链，通勤方向随时段变化，仅在武理的单人彩蛋生效。23:00 宿舍断电，食堂和路灯保留。佰港城「滴蜡DX」使用玩家当前骑手的模型和服饰，三维演出可暂停和跳过。
- **第二轮 · 本地验收**　`npm run build -- --pages --out=dist-v2/whut2-preview`，`npm run lint`、`npm run typecheck`、`npm run verify:map-assets-perf -- --uploads` 和 `node scripts/verify-whut.mjs` 通过。`verify-whut-motion.mjs` 验双向及晴雨夜 48 组，`verify-whut-browser.mjs` 验乘车、午饭、跨周、迁移、过场、触屏模拟和换图。双向多圈 16 次完赛。另验工坊分享、四客户端房间、AI、校车、存档、运行时与动态交通，见 [工程索引](FORZERO-WORK-GUIDE.md#武汉理工大学--武理的一天)。本轮不更新正式标签。

- **南湖到马房山**　新增内置地图 `whut-1`，六条固定赛线串联南湖南院、北院、鉴湖、东西院、伯乐山与佰港城支线。双层道路按位置、方向和高度区分雄楚大道与工大路两条下穿，接入通勤、计时、工坊、追捕、闪送、勋章、复盘和联机。地块、校门、站台、调查与近似见 [武理勘图](src/world/maps/campus-plan/WHUT.md)。
- **校园生活**　本图「设置 → 常规与画面」提供默认关闭的单人彩蛋。沿用原剧情包、活动会话和存档，新增校内到点任务与按需载客的四站校车。早八、午饭差事、随机周会、晚自习、商场、返程和次日均可玩。23:00 降低宿舍窗光，保留公共照明。
- **新图基线**　首次登记地图几何和碰撞快照 `map-registration.json`、`map-registered-regression.json` 的 whut 项及六条 `whut-courses.json` 轨迹，原地图基线未刷新。`node scripts/verify-campuses.mjs --whut` 实跑 16 组正反向与多圈，零漏门零救援。另验活动、种子、AI、触屏、工坊导入、幽灵、换图与实景截图。四客户端 `verify-four-player.mjs --campus=whut --course=morning --drive --rush --network-only` 同房完赛。
- **本地验收**　通过 `npm run lint`、`npm run typecheck`、隔离 `npm run build -- --pages --out=dist-v2/whut-preview`、`npm run verify:map-assets-perf -- --uploads`，以及 data、assets、maps whut、shunde2、runtime-architecture、esm-parity、deterministic-race、dynamic-campus、personal-results、replay-record、career、career-browser、browser、save、desktop-start 和服务端检查。新增 `scripts/verify-whut.mjs` 与 `scripts/verify-whut-browser.mjs`，桌面及手机单文件触屏仿真均实走乘车首程，复验全天与分支。详见 [验证索引](FORZERO-WORK-GUIDE.md#武汉理工大学--武理的一天)。

## 5.5.0 — 动态校园与交通系统

- **越野小摩托**　修复储备用尽后长按 Shift 或触屏技能键反复增压的问题。松键并恢复到 25% 储备可再次触发。原厂平路 30 秒从 981 次变为 1 次，末速从 81.69 回到 76.00 km/h。快接合与长效配件同样只触发一次，保留独立火箭助推。
- **提前观察**　外围机动车和两轮统一使用远景轮廓、实例渐隐与端点保护。可选的来车提示按预计交会方向显示。计时关闭车流时一并关闭车群、临停和养护。仅关闭碰撞仍可观察交通。
- **两校骑行**　广工外环、生活区、广工通道和郑大天健大道、四园及外围道路接入分时车群、校门汇入、路口让行、接驳临停、借道超车与养护锥桶。新增站台、围栏、停车、街铺和远景楼群，保留真实路网、林坡标记与地图包修订。
- **联机与复现**　使用协议 v6，联机各端须升级。服务端统一发车种子与交通时段。重开普通比赛更换路况，好友影子保留精确环境，个人成绩按相同时段与规则比较。保留旧种子读取、历史成绩和无车流成绩，不迁移玩家存档。
- **开发与验证**　主要入口为 src/ride/physics.js、src/race/ride-launch.js、src/world/{traffic,campus-events,traffic-priority}.js、src/render/{traffic,roadside-props}.js 和 server/room-rules.cjs。验证命令见 FORZERO-WORK-GUIDE.md 的 5.5.0 节。原资产、性能、路线与模拟基线均未重采。桌面启动器优先识别相邻的 5.4.1 安装目录，旧目录只读。
- **本地验收**　verify-data、verify-ride-controls、verify-dynamic-campus、verify-personal-results、verify-replay-record、verify-campuses（含浏览器与双向林坡）、verify-map-assets-perf --uploads、server/verify、lint、typecheck、build:release -- --bundle-node 和 verify-desktop-start 通过。高峰开碰撞骑完大学城双环、东区早八、元和书香线与四园南行，35 个检查门全部通过，无救援。Chrome 158、RTX 5070 Ti Laptop、同机 1280×720 快速分辨率和 FXAA，对照两校各三轮，平均帧间隔均约 3.33 ms。七图四轮采样稳态堆峰值 413 MiB，切图峰值 469 MiB。触屏数据来自浏览器模拟。

## 5.4.1 — 双校越野赛道修复

- 修复郑大「厚山越野」和广工「南坡林径」的检查门、横幅、方向箭头和刹车线埋入山坡的问题。两校通过 `src/world/maps/campuses/provider.js` 按骑行地形放置赛道标记。保留原路网修订、赛道布局、计时、成绩和录像。
- `src/world/maps/campuses/{scene,grounds,layout}.js` 将平地与坡面拼接为一层，合并共面网格并裁掉被路口完全遮挡的碎石。全图静态三角面数在郑大由 373,134 降至 372,517，在广工由 348,959 降至 348,934。
- `node scripts/verify-campuses.mjs` 增加地面覆盖范围、三角面高度和正反向比赛标记检查。两校实跑、`--generated`、`node scripts/verify-map-assets-perf.mjs --uploads`、`node scripts/verify-esm-parity.mjs`、`npm run lint`、`npm run typecheck`、`npm run build` 均通过，未改验收基线。

## 5.4.0 — 校园车流与越野

- **大地图与手机工坊**　双指缩放、单指拖动、滚轮和按钮可把地图放大到 12 倍。点按路口吸附选线，支持定位、全图、收起面板、显示相邻路段和缩放复盘。坐标换算与手势入口为 `src/ui/{map-viewport,map-navigation,map-controls,minimap}.js`。
- **更长的自选路线**　工坊每圈最多 6000 米、96 段，继续使用 R1 码。自动闭环避开起终点急掉头。工坊成绩、回放与联机房间时限统一为 60 分钟，固定赛、种子赛和每周挑战保留原规则。上限集中在 `src/data/shared-rules.cjs`。
- **分时车流**　在车流密度中选择「跟随本地时间」，早、午、晚各有一段高峰。深大、UCL、顺峰山公园、栖霭湖山道、广工和郑大接入通勤自行车。两所新校园还有共享单车、电动车、接驳车、轿车和勤务车。按路段转弯、成组骑行和短暂停靠。默认稀疏，可手动改档或关闭。发车锁定密度和种子，建房由房主统一选择。联机协议升级到 v5。旧车流成绩保留为历史档案，关闭车流的成绩继续沿用。
- **车辆碰撞**　开启车辆碰撞后，擦碰、追尾与正面撞击按相对速度和车型推移骑手。重撞可短暂离地，落地后减速。同车持续接触只触发一次冲量。车流时刻、两档模型和区域查询见 `src/data/commute.js`、`src/world/{commute,traffic}.js`、`src/render/traffic.js`。冲量、腾空与地形接触由 `src/ride/{traffic-impact,physics,terrain-contact}.js` 处理。

- **南坡林径与厚山越野**　到广工大学城校区，从田径场东路转入文化活动中心南坡。到郑大主校区，从亭云路上厚山，经亭阁和叠瀑向天健大道下坡。两条碎石路可自由骑行或选择正反向计时。发车栏显示累计爬升。路线、材质和坡高为游戏估算，见[实景依据](src/world/maps/campus-plan/SURVEY.md#双校林坡复核)。
- **实现与兼容**　`src/data/{gdut,zzu,campus-survey}.js` 定义节点与坡高，`src/world/maps/campuses/{upland,layout,grounds,provider}.js` 让渲染、抓地力、坡度和救援共用地形。叠瀑由 `src/world/assets/water-basin.js` 生成。按原五条赛线逐校复算，旧十条课程、道路探针、种子和旧影子全部吻合。`campus-courses.json` 仅追加两条新赛线，`map-registered-regression.json` 仅更新两校固定赛数量与摘要。保留最初 24 条快照、路网修订和性能预算。
- **5.4.0 实跑**　`node scripts/verify-route-builder-chase.mjs` 验证 96 段边界及三圈长路线。广工 17.72 公里、郑大 13.36 公里均一次跑完并读回成绩与影子。`node scripts/verify-campuses.mjs --activities` 检查通勤线路两侧 74,710 个采样点。`node scripts/verify-terrain-transition.mjs` 检查追尾、侧撞、擦碰、离地落地、墙壁和桥层。`node scripts/verify-deterministic-race.mjs` 检查跨时段切换与比赛锁定。两校高峰相对原标准档的九项渲染对照均通过，未调高预算。
- **发行验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --pages --bundle-node`、`npm run verify:map-assets-perf`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-asset-authoring.mjs`，以及桌面、手机单文件、网页三端的 `node scripts/verify-campuses.mjs --browser --exchange`。广工与郑大均以 `node scripts/verify-four-player.mjs --campus=<校区> --route-kind=network --long --rush --drive --network-only` 复核四人高峰车流、房间时限和长路线完赛。手机测试使用 Chrome 触屏模拟。[实测数据](src/world/maps/campus-plan/DELIVERY.md#540-大地图长路线与分时车流)
- **林坡专项验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build -- --pages --out=dist-v2/next-hills`、`npm run verify:hygiene`、`npm run verify:map-assets-perf`，以及地图、资产、ESM、四车、AI、三端浏览器、存档、服务端和两校四人房实跑。[增补验收](src/world/maps/campus-plan/DELIVERY.md#双校山坡增补)列出范围、命令和测量条件。

## 5.3.0 — 广工与郑大双校园

- **从南门出发**　打开「地图与旅行」，到站后选择广东工业大学大学城校区或郑州大学主校区。两校各有 5 条固定赛道，支持四种载具、AI、反向赛和闭环多圈赛。沿知行大道去工一馆，也可以骑过眉湖四桥，找一条去钟楼与图书馆的路。
- **分享路线**　广工使用 `G1-*` 种子，郑大使用 `Z1-*`。两校支持每周挑战、工坊路线、多人竞速与街区捉人。联机请统一使用 5.3.0。
- **升级存档**　桌面启动器识别 5.2.2 的存档。完整解压到旧版本的同级新目录，首次启动时可自动迁移。

- **实景与路线**　两所校园依据校方地图和公开照片建模，楼体细节和坡度含估算。新增 26 个闪送点。广工通道与中环上跨分层计时，郑大可从四座桥跨越眉湖。
- **骑行与联机**　新增工学馆与元和广场两个街区捉人场景。修正部分路口的追逃方向、上下层路面提示和窄屏旅行菜单。
- **地图作者套件**　目录 9 新增校园连廊 `campus-arcade` 和单车棚 `cycle-shelter`，支持在离线编辑器里拖放和旋转。
- **兼容性与验收**　`src/data/{gdut,zzu}.js` 和 `src/world/maps/campuses/` 接入两校。注册基线仅新增两校，含天健大道 27 处路缘高程或坡度校正。`campus-courses.json` 单列 10 条新课程，原 24 条快照、旧图、存档与分享码保留。双校本地实测包括 32 场固定计时、22 场工坊和 6 场种子赛，六个四人房间共 24 人次完赛。手机使用 Chrome 触屏模拟。详见[双校制作及验收记录](https://github.com/mizukidesuwa/forzero-budget/blob/v5.3.0/src/world/maps/campus-plan/DELIVERY.md)。
- **发行检查**　`npm run lint`、`npm run typecheck`、`npm run build:release -- --pages --bundle-node`、`node scripts/verify-release-staging.mjs`、`node scripts/verify-desktop-start.mjs` 与 `node scripts/verify-campuses.mjs --browser --exchange`。桌面测试按带标题的版本条目选择上版存档，三端均验两校到站、计时、回放及失败恢复。预算挑战加载测试档时挂起其他空闲页面，双校测试按固定物理步核对发车倒计时。

## 5.2.2 — 触屏慢帧与冷启动优化

- **触屏慢帧**　`src/data/display-resolution.js` 的自动分辨率从接近屏幕逻辑尺寸起步，自动抗锯齿先用 FXAA，持续流畅后再逐步提高。单次卡顿不会立即重设画布，连续慢帧可直接降档。保留手动设置、物理步长和计时规则。`src/ui/app.js` 跳过早于上次更新的回调时间戳，避免把初始化时间带入下一次骑行。
- **持续过载**　触屏自动分辨率与自动抗锯齿已到常规最低档仍连续慢帧时，`src/render/webgl-renderer.js` 与 `post-process.js` 在原缓冲区内临时减半三维视口宽高，复用远景阴影并简化反射、雨幕和后处理。每帧仍绘制完整视野，持续流畅后自动恢复。手动选择分辨率或抗锯齿可退出这一状态。
- **冷启动**　`src/ui/audio.js` 在支持输出选择的浏览器中预备默认音频上下文，去掉首帧后切换输出设备的操作。触摸松手时可以重试解锁声音。设备初始化仍可能延长首帧前的等待。
- **真机排查**　「设置 → 常规与画面 → 慢帧诊断」显示当前地图的慢帧次数、最长连续慢帧、最长帧间隔、前一回调的模拟与绘制耗时以及自动降低场景分辨率的帧数。`src/runtime/frame-diagnostics.js` 使用原始帧间隔，切图或重置后清零，不写入存档。
- **浏览器验收**　`scripts/verify-browser.mjs` 在读取检查点标签前等待新场景的帧时间戳，旋转屏幕时在暂停状态下等待画布更新后再恢复触控。通过延迟帧和受限软件渲染的转向、加速专项验证。保留原有昼夜标签、触控断言和暂停规则。
- **验证**　通过 `npm run build`、`npm run lint`、`npm run typecheck`、`node scripts/verify-ci-scope.mjs`、运行时架构、确定性、ESM 对拍、存档、栖霭湖、渲染可见性、`node scripts/verify-ride-audio.mjs`、`node scripts/verify-ui.mjs` 和 `node scripts/verify-browser.mjs`。桌面硬件预算通过。`node scripts/verify-player-performance.mjs --touch-auto --soak` 在 Chrome 158 以 390 × 844、3 倍像素密度模拟栖霭湖雨天，SwiftShader 和独显各采样 1800 个间隔，均未出现 ≥100 ms 的帧。另对测试浏览器的软件渲染进程施加 12 秒受控负载，两轮最长连续慢帧均由 67 帧降至 4 帧。负载突增时的首次输入仍有延迟，系统性能大幅波动及 iPhone 真机表现待核对。未更新基线。

## 5.2.1 — 创意工坊地图编辑与管理

- **编辑地图**　在「设置 → 存档与内容 → 创意工坊 · 地图」选择已导入的地图，打开与作者套件共用的可视化摆放器。可以拖动道路节点、调整地形和资产、修改赛线。保存为新修订，原图与已有成绩保留。正在骑行时，离开地图再返回即可使用新修订。
- **导出与删除**　按地图 ID 和修订号导出可重新导入的 JSON。删除需要在 5 秒内再次确认，切换选择、编辑或导出都会取消确认。内置地图和联机房间临时地图不进入本机管理列表。当前地图删除后，离开前重新导入相同备份可继续使用原场景。
- **实现与兼容**　`src/world/map-packages.js` 校验修订与存储冲突，`src/ui/map-package-controls.js` 和 `src/ui/map-workshop-editor.js` 管理选择与编辑。桌面、手机离线版和网页由 `scripts/build.mjs` 内嵌同版编辑器。兼容 5.2.0 桌面存档，保留现有地图包格式、联机协议及回归基线。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release -- --bundle-node`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-map-packages.mjs` 及其 `--browser-case=published` 和 `--browser-case=lock` 专项。桌面浏览器和手机离线触屏模拟均完成编辑、冲突拦截、JSON 下载、单修订删除、重新导入与旅行。独立作者套件、发行归档、桌面启动和存档检查通过。

## 5.2.0 — 骑行模拟与玩法生命周期

- **影子追捕与计时**　每次追捕从发车到抓获、逃脱或退出都使用同一个对局编号。暂停、重开、切图和进房按对局处理。计时与追捕在 `src/race/ride-launch.js` 共享预算、配装和环境校验。`chase-activity.js` 负责追捕，`result-policy.js` 与 `record-settlement.js` 负责计时成绩资格、勋章与个人成绩写入。沿用原有追捕进度和正式成绩键。
- **实骑和配装实跑**　`src/simulation/` 提供共享的 120 Hz 物理步和独立模拟实例，`src/world/simulation-world.js` 保留各图的碰撞、地表和车流资料。`scripts/compare-loadouts.mjs` 用同一套步进比较走线。深大和 UCL 各 360 步交错运行与单独运行的骑手状态一致。`node scripts/compare-loadouts.mjs shenbu-climb ebike 400 day --keyboard --json` 的完整输出与改造前逐字节一致。
- **切图与显示**　`src/runtime/` 集中处理地图修订、赛线和地标依赖、旅行及骑行帧。新场景加载失败时恢复原场景索引，`src/render/scene-upload.js` 回收上传中断前创建的资源。`src/ui/presentation-updates.js` 独立安排仪表、主画面和地图更新。保留地图包、剧情包、预算挑战、回放和房间协议格式。
- **兼容与开发**　桌面存档迁移兼容 5.1.1。下载标题和香港地图附件链接随版本同步，公开指南与更新日志移除本机绝对路径。保留 `ride-controls-v6`、四张内置地图的 24 条课程快照、香港随附地图、旧版成绩和奖牌门槛。本次未更改物理、地图、资产或硬件性能基线。开发边界写入 `AGENTS.md` 与 `FORZERO-WORK-GUIDE.md`，[6.0 未来计划](src/runtime/PLAN.md)待审核。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-shunde2.mjs`、`npm run build:release -- --bundle-node` 以及 `node scripts/verify-all.mjs --skip-build` 的 30 项源码、桌面启动、发行归档、地图与静态渲染检查。新增追捕生命周期、32 种成绩资格组合、两图模拟、视图刷新、内容依赖与上传失败回收测试。通过 `node scripts/verify-browser.mjs` 和 `node scripts/verify-four-player.mjs --shunde2`，覆盖追捕暂停和退出、四端地图切换、12 条 WebRTC 通道、房间重连和完赛排名。中英文触屏、预算挑战、剧情、地图导入、作者工具、四人比赛和骑行音效专项通过。独立源码包通过 `npm test`。下载标题和附件链接通过下一补丁版本往返检查。

## 5.1.1 — 配装与走线

- **配件**　`src/data/parts.js`、`src/data/vehicles.js`、`src/data/surfaces.js`、`src/ride/vehicles.js` 和 `src/ride/physics.js` 让低齿比、轻量爬坡架、攀爬大牙盘、强扭电控和爬坡电机在铺装与碎石上坡减少限速损失，保留重力、草地缓冲和长切阻力。自行车长齿比平路加成从 8% 调至 5.5%，改善起步、爆发冲刺和车架收益。四种自行车轮胎独立设置碎石限速。电自标准输出保留 45 km/h，强扭爬坡和平顺控弯分别调至 44、44.5 km/h，同步调整低阻胎与两种温控。电动轮椅平路巡航支持与双电机分配组合，爆发限速为常速的 107%。价格、预算和违禁规则不变。
- **车库与成绩**　`src/ui/workshop-layout.js` 增加碎石极速与 8% 坡极速对比，配件说明同步中英文。`src/data/ride-controls.js` 使用 `ride-controls-v6`，保留旧规则成绩和分段。`src/data/race.js`、`src/race/course-benchmarks.js` 沿用原基准影子的碎石速度，奖牌门槛不变。版本、包名和桌面存档迁移同步 5.1.1。
- **回归基线**　通过 `node scripts/verify-esm-parity.mjs --capture-current-physics` 采集并审阅 `scripts/fixtures/ride-controls-runtime-v6.json`。原厂均衡胎的碎石提速使神步山爬坡与下坡的自动完赛分别从 50.593、43.293 秒提至 48.369、40.213 秒，两项从金牌提升至紫牌。同步校验两项提速与新奖牌。其余 7 条完赛和四车轨迹不变，未修改旧快照、发布版运行时、地图、几何及硬件预算基线。
- **配装实跑**　新增 `scripts/compare-loadouts.mjs`，按预算对外侧入弯与晚刹切弯分别计时，使用实际车轮接触和检查点。五图八条赛道、九种赛道天气组合，¥700 内 1,059 套合规配装共试跑 19,062 次，18,884 次完赛。178 次未完赛都来自叠岫岭下行赛同一处激进切弯，外侧走线全部完赛。¥400 组长齿比与低齿比各在 9 组领先，电自标准输出、强扭爬坡、平顺控弯分别在 8、6、4 组领先。另用键盘转向曲线在四个场景复核 ¥400 内 258 套配装。以上是无风无车流的模拟数据。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-four-player.mjs --shunde2`、`node scripts/verify-all.mjs --skip-build --checks=data,budget-challenge,personal-results,replay-record,legacy-replay,ride-controls,terrain-transition,deterministic-race,drafting-ai,runtime-parity,chase-blind,save,online,maps-shunde2,route-builder-chase,map-packages,tai-tam-tuk,maps`，以及 `node scripts/verify-all.mjs --skip-build` 的 `browser`、`ui`、`budget-browser`、`career-browser` 四项浏览器检查。用 `node scripts/compare-loadouts.mjs shenbu-climb ebike 400 day --keyboard --json` 和 `node scripts/compare-loadouts.mjs parker-lmd-downhill bike 400 day --json` 复核爬坡与林道。

### 压草与四车配件平衡（前一轮驾驶规则 v5）

- **压草**　`src/data/surfaces.js` 和 `src/ride/physics.js` 按驱动轮此前的路面限速进入草地。保留路肩缓冲，草地超速减速度基础值提高 8%，累计压草 2～8 米时随车速逐步加大阻力。轻刹不能跳过减速，正常刹车和草地阻力取较强者。低速起步和持续草地极速不变。
- **配件**　`src/data/parts.js` 和 `src/ride/vehicles.js` 调整四车越野轮胎的干地抓地、公路胎和越野避震的压草代价、自行车竞速胎及二手件取舍。原厂电自碎石极速调至 21.75 km/h，电动轮椅巡航电机改善中高速加速。价格、预算和违禁判定不变。`src/ui/workshop-layout.js` 的小摩托增压对比改用实际中段推力、消耗和回充值，配件说明同步中英文。
- **成绩与基线**　`src/data/ride-controls.js` 启用 `ride-controls-v5`，保留旧规则成绩与分段。切草损速改变了神步山爬坡赛雨天离路轨迹，审阅后新增 `scripts/fixtures/ride-controls-runtime-v5.json`，与 v4 相比仅该赛道 9 个草地采样点变化，9 条自动完赛结果一致。车库越野胎雨地抓地、配套带刹抓地的浏览器预期值随干地抓地系数同步。未改动旧物理快照、发布版运行时、地图、几何或硬件预算基线。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-four-player.mjs --shunde2` 及 `node scripts/verify-all.mjs --skip-build` 的驾驶、地形、确定性、AI、ESM、个人成绩、旧回放、地图、联机、存档、浏览器和预算挑战等 24 项定向检查。`node scripts/verify-data.mjs` 逐一核对 1,728 套合规配装的基础极速。`node scripts/verify-ride-controls.mjs` 覆盖短压、长切、轻刹和恢复。`node scripts/generate-tai-tam-tuk.mjs --check` 验证香港四线双向完赛。

## 5.1.0 — 资产检索、三维预览与建模工具

- **地图作者**　离线摆放器选中资产后可打开三维预览，旋转、缩放或切换四个固定视角，核对地面、方向轴、碰撞足迹、面数和检查提示。地图包沿用格式 2 和资产目录 8。入口见 `src/ui/asset-preview.js`、`src/world/map-package-scene.js` 和 `src/world/maps/UGC.md`。车库和作者预览共用 `src/render/preview-mesh.js`。
- **开发与 Agent**　从仓库根目录运行 `node scripts/assets.mjs search 长椅` 查找能力，用 `describe` 查参数和源码，`example` 生成样例，`check` 实测网格、足迹和部件，`preview` 生成独立离线页面。支持 `--json`。33 个公开 ID 和 45 个内部发射器都有可执行示例。公开示例与摆放器共用 `src/data/asset-examples.js`。未引入第三方运行时依赖。
- **模型**　`src/world/assets/local-model.js` 让组合模型和碰撞共用局部坐标，修正庭院长椅斜放时支脚错位和地图包公园椅在坡上悬空的问题。门机保留四处独立支脚和中央通道。`sections.js` 提供椭圆截面、接环和缓存网格变换，湖心双鲤保留 924 个三角面和原有朝向。
- **回归**　`node scripts/verify-asset-authoring.mjs` 检查全部示例、错误输入、21 个结构场景和可执行建模示例。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs`、`npm run verify:map-assets-perf` 及 `node scripts/verify-all.mjs --skip-build --checks=assets,maps,maps-shunde2,map-packages,tai-tam-tuk,runtime-parity,render-visibility,browser,map-author-editor` 对应专项。新增双鲤原点与旋转缩放的改造前网格摘要断言，未更新已有几何、地图、运行时或性能预算基线。
- **硬件与发行**　Chrome 158、NVIDIA GeForce RTX 5070 Ti Laptop GPU，`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` 雨天栖霭湖 1280×720 快渲染 FXAA 的帧间隔 P95 为 3.4 ms，输入响应 P95 为 10 ms。`node scripts/verify-performance.mjs --hardware --repeat-maps --route --memory` 五图四轮稳态及切图 JS 堆峰值分别为 385.8 和 446.6 MiB。通过 `npm run build:release -- --bundle-node`、`node scripts/verify-desktop-start.mjs` 和 `node scripts/verify-release-staging.mjs`。

## 5.0.3 — 深大校门与道路、UCL 庭院和大潭笃石栏

- **深大粤海校区**　重建八座校门，按校图补齐南区致新、致诚、致恒三处步行入口。立德门保留校名石与分流车道，立功门采用折面门洞，立言门以双塔和岗亭围合，立业门的门架与车道重新对齐。布局和模型见 `src/world/maps/szu/entrances.js`、`src/world/assets/campus-entrances.js`。
- **道路衔接**　西侧校内路与南海大道间设置连续绿化带，校内岔路和校门前的沥青、步道与转角共用 `src/world/ground-paving.js` 裁切。`src/world/surfaces.js` 将裁切后的沥青直接登记为硬地。`scripts/fixtures/map-regression.json` 更新深大摘要，46 处路肩外侧采样落入分隔带，车道内和 UCL 道路采样保持不变。
- **UCL**　`src/world/maps/ucl.js` 与 `src/world/assets/campus-v220.js` 在主庭院增加弧形树池座椅、露天桌椅和纪念旗，细化圆顶亭。南回廊和学生中心之间重铺日式庭园，设置樱树与纪念碑。两校的几何、标牌、设施和铺装采样更新在 `scripts/fixtures/campus-architecture-5.json`。未改动历史运行时、物理、硬件或性能预算基线。
- **大潭笃水坝石栏**　修复骑行时两侧石柱脚部和栏墙端面明暗闪烁的问题。`src/world/assets/masonry-arch.js` 让石柱从底座顶面起立，墙身止于滴水线下沿，消除不同石材外表面的重叠。`scripts/verify-assets.mjs` 新增三种高度的接缝检查。碰撞范围、三角面数和地图修订不变，未更新基线。
- **校园验收**　`node scripts/verify-all.mjs --skip-build --checks=data,assets,maps,maps-shunde2,map-assets-perf,route-builder-chase,runtime-parity,render-visibility,terrain-transition,save,tai-tam-tuk` 通过 11 项检查，覆盖两校 24,890 个道路采样点、十一座校门、主庭院和日式庭园通道。固定赛线自动骑行、雨天轨迹与既有基线一致。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-maps.mjs` 和 `node scripts/verify-shunde2.mjs`。`node scripts/generate-tai-tam-tuk.mjs --check` 验证香港四线双向完赛，`node scripts/verify-map-packages.mjs --browser-case=published` 验证桌面与手机离线版。用 `scripts/compare-ride-rendering.mjs` 对拍晴天第三人称过坝的 60 对画面，并在 Chrome 横屏触控模拟中复查柱脚。
- **发行验收**　`npm run build:release -- --bundle-node` 生成两种桌面包、手机单文件、地图和作者套件，`npm run release:github -- --skip-build` 在独立源码副本通过 23 项检查。另通过 `node scripts/verify-desktop-start.mjs`、`node scripts/verify-release-staging.mjs` 和 `node scripts/verify-all.mjs --skip-build --checks=browser-startup,map-published-browser`。

## 5.0.2 — 第一人称视线与胶水胎平衡

- **旅行站**　`src/ui/settings-dialog.js` 在退出车库和设置时立即恢复旅行按钮，快速打开目的地列表无需等到下一帧。通过 `node scripts/verify-all.mjs --skip-build --checks=ui,browser-startup` 的同帧按钮状态、旅行站赛线图、香港入口和桌面及手机启动检查。
- **第一人称**　1P 视线略向下看路，随车轮下的坡面平滑抬头或低头，过弯时最多向弯内看 5°。伏身和站姿会轻微改变眼高，地平线不随车身侧倾。系统开启减少动态效果时关闭转弯前视与骑姿升降。镜头参数和实现见 `src/data/interface.js`、`src/render/ride-camera.js`。
- **超级胶水胎**　四种载具保留高抓地和短暂压草缓冲。持续在平坦草地行驶时，基础极速为同配装铺装极速的 88%。仅换胶水胎的自行车，草地实测从 59.20 降至 37.54 km/h，铺装仍为 42.66 km/h。车库和实际骑行共用 `src/ride/vehicles.js` 算出的速度，`src/ride/physics.js` 移除了草地限速的铺装保底。胶水胎仍属违禁配件。
- **文档与存档**　README 将下载、骑行变化和创作说明分开。工作指南说明五图 28 线的交付与验证方式。桌面启动器优先读取 5.0.1 存档，保留旧文件和更早版本的回退路径。
- **验证**　通过 `npm run lint`、`npm run typecheck`、`npm run build` 和 `node scripts/verify-browser.mjs`。用 `scripts/verify-ride-controls.mjs` 验证四车入草、持续行驶、返回铺装和 1P 转向、坡度、减动及帧率一致性。数据、存档、地图、栖霭湖、地形、确定性、ESM 对拍、骑行音画和联机服务端检查通过。未更新基线。

## 5.0.1 — 香港地图默认开放

- **入口回归**　`node scripts/verify-ui.mjs --screenshots` 在桌面及四种触屏尺寸核对香港按钮完整显示在旅行站首屏，并确认点击位置没有被遮挡。
- **直接去香港**　网页版、桌面版和手机离线版随游戏提供「香港 · 大潭笃水塘 & 柏架山道」。从深圳大学打开「地图与旅行 → 到深大站 → 选择目的地 → 香港」即可出发。五张官方地图共有 28 条固定赛道。补齐香港的中英文地名与赛线名，调整手机横屏的目的地列表。
- **地图与存档**　`src/entry.js` 启动时注册香港修订 4，`src/world/map-packages.js` 分开管理随附、玩家导入与联机临时修订。重复导入同一份地图不占名额。保留旧修订、分版成绩和原存档，桌面版可从 5.0.0 读取进度。单独的 JSON 继续提供给地图作者。
- **启动与验证**　`src/world/map-package-scene.js` 复用空间索引筛选赛道碰撞候选，校验后释放。切图专项覆盖香港，历史对照保留原顺序。使用 `node scripts/verify-map-packages.mjs --browser-case=published` 验证空地图库下的桌面及手机离线入口和四线发车，结合 `--browser`、`node scripts/verify-save.mjs` 和 `node scripts/verify-ci-scope.mjs` 检查导入、迁移与验收范围。地图几何、路线指纹与历史基线未变。

## 5.0.0 — Next Generation

- **触控状态验证**　`scripts/verify-browser.mjs` 在四种尺寸逐一检查暂停时方向键和踏板隐藏、通过界面继续后恢复，再测量骑行布局。`scripts/verify-ui.mjs` 同步检查左右按钮组。用 1.15 秒长帧触发自动暂停后复验四种尺寸，原有边界断言和游戏规则保持不变。

- **小屏横向骑行**　`src/styles/hud-compact.css` 按计时器和小地图的实际缩放宽度留出按钮区，英文按钮换行时导航信息避开冲刺键。通过 `node scripts/verify-ui.mjs --screenshots` 的四种触屏尺寸、150% 缩放和 568 × 320 宽按钮回归。

- **香港 · 大潭笃水塘 & 柏架山道**　从发行页下载 `tai-tam-tuk.json`，通过「设置 → 存档与内容 → 地图内容包 → 导入地图」安装，从旅行站进入。修订 4 重塑水岸、山脊与林带，细化红砖抽水站、烟囱、石拱和栏墙。四条赛线、出生与复位点、八处闪送点沿用修订 3，旧修订与成绩独立保留。地图包与作者套件使用同一文件。
- **四张内置地图与共享资产**　移除灰岭采石场、柳闸渡口及配套剧情，作者套件不附测试地图。保留旧资产目录 1–7，新增目录 8 的阶梯岩壁、输送台与料仓、门机、锯齿顶厂房及船闸。五项均走 `src/world/assets/industry.js`，沿用声明式导入、同源足迹与离线摆放器。双层通行与投递改用专用测试数据。地图包、离线编辑、剧情浏览器、发行暂存、CI 分流及类型检查通过，旧存档和地图包不做清理。
- **栖霭湖山道**　`src/world/maps/shunde2/shore.js` 合并湖、渠外轮廓，消除约 99.63 平方米重叠水面。61 段外岸和浅滩取代两片独立水面，水面验收改为 181 面、面积、边界、绕序与深度 UV 连续性。坡林、苔草浅岸、林下植被、远山分层和随坡民居沿既有路网生成。苇汐桥、雾楹门、双塔及 22 栋村屋的发射器和净空检查见 `src/world/assets/` 与 `scripts/lib/verify-lake-architecture.mjs`。
- **两校与公共渲染**　UCL 更新广场街屋、学院拱廊和庭院，深大更新图书馆、教学楼、湖岸、天桥与楼群。`campus-architecture.js` 与 `frontage-material.js` 共用立面编码、窗洞视差和夜灯。静态分块顶点在 LOD 生成后从 44 字节原地压到 28 字节，保留位置、UV 精度及斜墙窗光种子。深大与栖霭湖各用 1 MiB 覆盖纹理处理树下地表，栖霭湖路肩沿实际路缘生成。同步调整四种天气、树冠、水体和路面着色。
- **四图精修**　顺峰山修复青云湖凹岸的水面填充，细化牌坊、桥拱与远山。深大清晰档从三处水体的岸线求反射裁剪范围，UCL 按街段重排立面构件。栖霭湖增加合流标线和坡面座椅接地验证。三档独立控制阴影、反射与远处道具。参考资料和建模入口见[地图指南](https://github.com/mizukidesuwa/forzero-budget/blob/v5.0.0/src/world/maps/README.md)。
- **界面与皮肤**　发车区和旅行站共用赛线简图，车库显示换装差值。统一骑行 HUD、名牌避让、设置分组、复盘和触控布局。五种双语建模提示词共用预算计算，支持锁定部位、保留草稿和局部修改。用五份手工样本检查四种载具的动作、预览和同屏显示。外部模型对照流程见[皮肤指南](https://github.com/mizukidesuwa/forzero-budget/blob/v5.0.0/FORZERO-ROUTE-SKIN-DESIGN.md)。
- **渲染与运行时**　`src/render/range-drawer.js` 按原顺序合批不连续区间，无多绘制扩展时逐段绘制。缓存重复的着色器参数，复用骑手倒角关节的网格拓扑，减少 HUD 重复写入。用 `verify-ride-stages.mjs` 核对三次构建的哈希、骑行输入、画面和对照门槛。
- **兼容性与基线**　保持四图赛线、碰撞、物理、地图修订、种子、路线码、幽灵与成绩归属，24 条赛道的运行时快照及旧核显记录未更新。新增 `campus-architecture-5.json` 记录立面与景观替换引起的几何差异，`next-generation-control.json` 冻结改造前 4.1.0 工作树、场景成本及同机测试。桌面迁移入口增加 4.1.0，验证旧档只读迁入和安装隔离。
- **验收**　`npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`、`npm run build:release:win -- --pages`、`npm run verify:all -- --release-all --skip-build`（39 项）、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-shunde2.mjs`、`npm run verify:map-assets-perf -- --uploads --harbor`、`node scripts/verify-render-visibility.mjs --benchmark`、`node scripts/verify-four-player.mjs --shunde2 --drive`、桌面和手机启动及骑行表现专项通过。四人各过 11 门并完成结算。Windows 便携包在空 PATH 下启动、迁移、建房，归档校验通过。
- **样本核对**　`verify-ui.mjs --screenshots` 和 `verify-rider-skins.mjs --previews=<目录> --sample=<模型>` 实测桌面及离线手机构建。另用十个独立 Codex 子任务对照新旧五种提示词。新版五份初稿都可导入，四车预览与四肢绑定通过。样本与外部服务的复测方法见[皮肤指南](https://github.com/mizukidesuwa/forzero-budget/blob/v5.0.0/FORZERO-ROUTE-SKIN-DESIGN.md)。
- **性能**　`npm run verify:all -- --hardware --skip-build`、`compare-ride-rendering.mjs --gate` 晴天单骑与雨天四骑、三档真实输入及四图 32 轮切换通过。切图专项首图预热固定踏板相位再复位，确保骑手动态缓冲按时进入统计。第 2 至 32 轮各图的缓冲区、纹理与 VAO 数量保持一致。合批减少了绘制提交，GPU 查询时间略升。详见[5.0 同机对照、预算与换机流程](https://github.com/mizukidesuwa/forzero-budget/blob/v5.0.0/src/render/next-performance.md)。手机仅做桌面浏览器触屏模拟，低端核显与手机实机留待独立验收。

- **香港专项**　`node scripts/generate-tai-tam-tuk.mjs --check` 核对修订 4 生成结果、路基高程、岸线、桥上下层和四条赛线双向完赛。原始地图和新图实测可同时安装、延迟切换和恢复，八个成绩键独立。新版高精度地形按边界选择地表覆盖纹理，香港为 256 KiB。陡崖复用地形场控制岩层走向与风化。全图 170,796 个三角形，保留 175,000 上限。地图包、生成器和两种浏览器入口分别由 `verify-map-packages.mjs`、`tai-tam-tuk`、`map-published-browser` 和 `map-author-editor` 验收。

## 4.1.0

- 稳定浏览器验收（`scripts/verify-four-player.mjs`、`scripts/verify-ride-audio.mjs`）。四人联机等待房主预算控件重新启用后再切换规则。落地音效先开启采样再触发落地，并使用能产生足够冲击差异的落差，继续验证轻重落地的冲击和实测音量。通过 `npm run lint`、`npm run typecheck`、`npm run build` 及 `node scripts/verify-all.mjs --skip-build --check=ride-audio`，沿用现有基线。

- **驾驶规则升级至 `ride-controls-v4`，平抛浮空与双上限草肩**：
  - `src/ride/terrain-contact.js` 与 `src/data/surfaces.js` 将接触高度修正与离地初速解耦，通过最近 `0.8 m` 有效支撑坡度（桥面与桥下严格隔离）抑制 120 Hz 微接缝尖峰，常规凸坡顶正向离地初速限在 `≤ 0.15 m/s` 呈现自然平抛，仅 ≥13% 真陡坡唇保留受限上抛（`≤ 2.15 m/s`），完全离地后空中俯仰角以受限速率平滑趋近弹道方向。
  - `src/data/surfaces.js` 与 `src/ride/physics.js` 调整草地阻力与减速（`poweredDefaults.grassSlowdown` 降至 `3.25`），浅草肩改用时间（`0.55 s`）+ 距离（`4.5 m`）双上限与 `0.30 s` 回铺装冷却，允许小幅压草切弯并严防高速长距离抄草近路；深大已知深切线同入速实测慢 `0.87 s`。
- **三段载具分化、摩托提速增重与「降档增压」新技能**：
  - `src/data/ride-controls.js`、`src/data/vehicles.js` 与 `src/ride/physics.js` 新增四车型底盘配置 `vehicleHandling`，拉开轮椅→电自（36 / 25–48 km/h）、单车（巡航 45–48 / 冲刺 55–63 km/h）、摩托（原厂 76 / 高速传动 83 / 降档增压 89 km/h）三段速率与操稳性格（摩托翻身阻尼更沉、倾角上限 36°、抗短阵风更强、制动距离自然拉长，并放开 `src/ride/vehicles.js` 对 `trail` 极速的硬截断）。
  - `src/data/vehicle-skills.js`、`src/data/parts.js` 与 `src/ride/physics.js` 淘汰旧「手刹甩尾 / 出弯牵引」，保留 `traction` / `quickEngage` / `longDrive` 槽位键名升级为可按住点放的「降档增压」（满条 `2.2 s` / 回充 `5.2 s`，30–68 km/h 中段驱动力 `+25%`、临时极速 `+6 km/h`），并受横向抓地负载约束与大倾角可控动力滑移，同期在 `src/race/course-benchmarks.js` 增加高速动力车后向制动回推并补齐 `src/data/english-text.js` 双语词条。
- **加强四车越野胎（¥180）与落地稳定联动**：
  - 修复 `src/ride/vehicles.js` 中 `mud` 泥地钉胎碎石极速倒挂公式，并将 `bike.traction`、`trail.mud`、`ebike.grip`、`chair.outdoor` 统一调校为本车同配装铺装极速的 `94%`、碎石抓地净增 `+16%`、柏油极速仅扣 `1%` / 滚阻 `+3%`、保留 `wetMitigate: 0.55` 并新增 `puddleMitigate: 0.55` 与浅草更快恢复；联合 `trail.suspension.soft` 提供上限 `30%` 的一次性落地冲击与恢复缓冲。
- **雨战摩擦圆手感、半透明水坑材质与自然轮胎水雾**：
  - `src/data/surfaces.js` 与 `src/ride/physics.js` 将雨天湿地倍率调至 `0.78 / 0.82`，新增湿滑路面纵向/横向抓地竞争（简化摩擦圆）与 `0.11 s` 进坑 / `0.35 s` 出坑平滑恢复，并在 `src/data/environment.js` 为 `shunde2` 补齐 5 处宽铺装积水点。
  - `src/world/environment.js`、`src/render/shaders.js` 与 `src/render/webgl-renderer.js` 将水坑重做为 12 边形贴合高程、带 `0.26 m` 羽化湿暗路缘与天光 Fresnel 反光的单 draw call 半透明通道（置于不透明通道之后、幽灵与粒子之前；节能画质自动关闭近处同心雨滴涟漪）。
  - `src/render/tire-particles.js` 与 `src/render/tire-effects.js` 重做雨天轮胎粒子：70% 贴地柔和细雾尾流 + 30% 细碎低抛水珠，踩过水坑触发短时水花爆发，保持 128 粒子上限。
- **设置面板新增「删除导入地图」功能**：
  - `src/world/map-packages.js`、`src/index.html`、`src/ui/map-package-controls.js`、`src/ui/settings-dialog.js` 与 `src/test-exports.js` 新增 `listInstalledMapPackages()`、`uninstallMapPackage()` 及两步确认删除 UI（保护内置地图与当前在用地图延迟卸载，联动存档同步且重载不复活）。
- **合并本周期先期地图、AI 与镜头更新**：

- 地图内容包升级至目录 7（`src/data/map-authoring.js`、`src/world/map-package-format.js`、`src/world/map-package-scene.js`）：新增 `src/world/assets/masonry-arch.js`（`emitMasonryArch`、`emitStoneParapet`）与 `src/world/assets/mountain-scenery.js`（`emitColonialHouse`、`emitTreeGrove`、`emitCliffOutcrop`、`emitCoastalPalm`、`emitTrailArch`、`emitRoadChevron`）及 `hillside-tree`；高度网格上限放宽至 `97 × 97`，资产上限放宽至 `640`；地形发射真实几何法线以启用陡坡岩壁着色，高宽铺装公路与目录 7 地图包启用抗锯齿标线与轮迹 UV，接近海平面（`0.017 ± 0.15 m`）的水域自动启用 4.0 实时平面反射与波纹水体，离线摆放器 `src/ui/map-author-editor.js` 增加地形高度离屏热力缓存。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-map-packages.mjs --browser` 与 `node scripts/verify-map-author-editor.mjs`。
- 重制独立地图包「香港 · 大潭笃水塘 & 柏架山道」修订 2（`scripts/generate-tai-tam-tuk.mjs`、`src/world/maps/packs/tai-tam-tuk.json`）。弧形石坝跨越水塘收口，东岸公路穿过抽水站桥下和花岗岩拱廊，柏架山林道从 50 m 望塘亭下到西湾林务站。77 × 93 高程网格、478 个资产、374 株成组山树、8 个闪送点，共 88,893 字节、148,524 个三角面。四条赛线均通过双向单人和双向三对手实骑。地面铺装最大纵坡 7.68%，碎石 11.78%，路面最大横坡 1.38%，实体离路缘最近 1.142 m；标准天桥预制坡道为 11.83%。通过 `node scripts/generate-tai-tam-tuk.mjs`、`npm run lint`、`npm run typecheck`、`npm run build` 和 `node scripts/verify-map-packages.mjs`，沿用现有基线。
- 地图内容包与天桥桥墩完成目录 7 收口打磨（`src/world/assets/cycle-footbridge.js`、`src/world/assets/mountain-scenery.js`、`src/data/map-authoring.js`、`src/world/map-package-format.js`、`src/world/map-package-scene.js`）：`emitCycleFootbridge` 增加 `insetPiers` 选项分离桥墩柱体、钢盖梁与桥底面共面闪烁；地面铺路自动跳过 `flyover` 高架与落地段，细密横断网格并将铺装/碎石分别抬升至 `ROAD_Y + 0.012 / 0.005 m`；铺装与碎石接驳处自动 `6 m` 渐变缩宽并于末 `3.5 m` 停止白线绘制以消除平切角；海平面反射地图包自动补齐 `±1100 m` 外围海面与 8 组远山/海岛剪影；新增 `valve-tower`、`brick-chimney`、`timber-jetty`、`mountain-pine` 四项目录 7 资产。
- 独立地图包「香港 · 大潭笃水塘 & 柏架山道」更新至修订 3（`scripts/generate-tai-tam-tuk.mjs`、`src/world/maps/packs/tai-tam-tuk.json`）：出生点移至天桥下平直 `0.72 m` 引道并确保 `2,190` 个站区道路三角面与地形保持 `≥ 0.043 m` 净高；南/东/西边界渐降入海与外围水面对接，四个主要路口 `16 m` 平直对齐；加入偏置红砖泵房烟囱、西湾木栈桥与 28 棵山脊层松（并经独立美术复核剔除与周边违和的坝顶阀塔及草坪孤石/矮墙）。共 92,271 字节、499 个资产、164,216 个全细节三角面（1,136 个静态网格分块，较 `shunde2` 分别减少 42.8% 与 59.5%），四条赛线正反向单人与三对手 AI 共 16 次完赛零复位；Chrome 158（RTX 5070 Ti Laptop，1280 × 720 清晰档 / FXAA）实测切图 296 ms、P95 帧间隔 3.4 ms、中位绘制调用 74–104 次、JS 堆 77.7 MiB、WebGL 错误 0。结合 `src/render/performance-study.md` 中 `shunde2` 在 Radeon 610M 上的 4.0.0 实测基线推算，该图在 610M `1534 × 648` 清晰档 / FXAA 理论 GPU 耗时约 `5.5–6.4 ms`、`920 × 389` 基础档约 `2.8–3.5 ms`（切图预期 `< 0.45 s`）。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs szu`、`npm run verify:map-assets-perf`、`node scripts/verify-map-packages.mjs` 与 `node scripts/generate-tai-tam-tuk.mjs`，沿用现有基线（未放入内置正式发行地图清单）。
- 固定赛线地图的路线工坊提示引导玩家到「挑战与联机」导入或分享路线代码。地图制作指南新增以 Harbor 为例的内置地图四步接入清单。核心路径见 `src/ui/launch-menus.js` 和 `src/world/maps/README.md`。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-map-registration.mjs --browser` 和 `node scripts/verify-browser-startup.mjs`，另在柳闸渡口核对中英文提示和 R1 导入。沿用现有基线。
- 补齐栖霭湖铺装旁的路基接缝。路基侧面沿实际铺装外边界生成，逐片接到草坡和苇汐渠岸，短段和长段使用相同的法线倾角。核心路径见 `src/world/maps/shunde2/road-mesh.js` 和 `src/world/maps/shunde2.js`。沿用地图高程、碰撞和历史运行时基线。
- 发车区取消独立的「1v1 街头单挑」。单对手竞速从「AI 车队赛」选择 1 名对手，历史单挑胜场并入同赛道、车型和难度的 AI 胜场。核心路径见 `src/race/launch-options.js`、`src/race/ai-results.js` 和 `src/index.html`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`npm run verify:map-assets-perf`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-drafting-ai.mjs` 和 `node scripts/verify-browser.mjs`。栖霭湖 19,929 个干地路缘采样点通过，湖边坡道完成同机位画面对照。桌面和手机布局均通过 1–3 名 AI 对手发车和旧胜场合计。
- AI 竞速发车时按路缘和车型选位，四车在宽路错位排成两排，窄处拉长前后间距。开启车辆碰撞箱后，侧撞会让双方偏移，主动侧撞的一方保留更多速度。进攻型 AI 能在直道并行时主动挤线。核心路径见 `src/race/rivals.js` 和 `src/ride/rival-contact.js`。
- 第一、第二和第三人称镜头取消由骑行速度、冲刺、技能和尾流触发的视野拉伸。核心路径见 `src/render/ride-camera.js`。
- 接平栖霭湖松弦里西侧弯内的路肩，把草坡的抬升移到铺装以外并拉长过渡。四种车型在晴雨天都从路面横切或斜切草地并驶回。核心路径见 `src/data/shunde2-road.js` 和 `src/world/maps/shunde2.js`。更新 `scripts/fixtures/map-registered-regression.json` 的栖霭湖地形与碰撞摘要，沿用固定赛道影子和历史运行时基线。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`npm run verify:map-assets-perf`、`node scripts/verify-drafting-ai.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-ride-presentation.mjs --hardware` 和 `node scripts/verify-ride-audio.mjs`。192 组内置赛道正反向四车发车的最小车间中心距离为 1.80 米。桌面和手机布局均验证了发车间距和固定视野大小。
- `node scripts/verify-four-player.mjs --shunde2 --network-only` 通过栖霭湖四浏览器联机发车、碰撞和追捕回放。桌面浏览器中，轮椅在雨天用键盘从松弦里弯内铺装切进草地。

- **4.1.0 综合验收与基线说明**：
  - 新增 `scripts/fixtures/ride-controls-runtime-v4.json` 记录 `ride-controls-v4` 四车全量轨迹与完赛快照；保留 `scripts/fixtures/runtime-baseline.json`（v2.6.0）全部 20 门课程、地形、静态批次、树位、碰撞探针、原厂单车 9 赛完赛/奖牌及 `bike`/`chair` 直道前段对拍。
  - 通过 `npm run lint`（`0 src SCC cycles`、`0 untranslated UI labels`）、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`npm run verify:map-assets-perf`、`node scripts/verify-terrain-transition.mjs`、`node scripts/verify-ride-controls.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-drafting-ai.mjs`、`node scripts/verify-save.mjs`、`node server/verify.mjs`、`node scripts/verify-ride-presentation.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-map-packages.mjs --browser`（含两步删除与重载持久化）与 `node scripts/verify-four-player.mjs --shunde2 --network-only`；四图六条赛线 `76/83 km/h` 摩托晴雨实骑均零复位完赛。
  - 本机 Chrome 158（RTX 5070 Ti Laptop GPU，920 × 389 快渲染 / FXAA / 标准画质，栖霭湖雨天）实测 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`：360 帧 P95 帧间隔 `3.40 ms`、P99 `3.50 ms`（`fps 300.0`），输入响应 P95 `8.70 ms`、首帧提交 P95 `9.20 ms`。

- **后续打磨**。
  - 继续处理 `shunde2` 起点附近的路宽过渡和支路接缝，微调开阔草坡的中景对比度和雨天轮胎接地阴影。
  - 针对后续评估并入正式版的大潭笃（`tai-tam-tuk`）：若纳入内置发行地图，接入 `roadside-props.js`（`96 m` 分块微地景）与地形渐进 LOD，并在目标核显（AMD Radeon 610M）到机后使用 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` 补采 `tai-tam-endurance` 真机输入帧时留档。
  - 在手机真机上复核离线单文件的画面、触屏与持续骑行性能。
  - 若后续四图切换稳态 JS 堆峰值逼近 640 MiB，按静态网格上传占用评估顶点压缩。

## 4.0.5

- 建房和大厅共用一张房规表。固定、每轮随机和自定义范围都在预算上限内选择，违禁配件设为独立开关。到改车截止时间时，服务端给已确认且合规的骑手锁定确认配装，给其他骑手配发本轮原厂件，并同步发车。核心路径见 `src/online/room-rules-ui.js`、`src/data/tuning-190.cjs` 和 `server/room-rules.cjs`。
- 联机车辆碰撞按车型宽度、车身长度和朝向判定。重叠时骑手可以驶离，撞击时双方按接触方向和车辆质量受到冲量，接触消息经过该轮的可靠点对点连接。核心路径见 `src/ride/rider-contact.js` 和 `src/online/rider-contact-channel.js`。
- 修整栖霭湖松弦里路牌附近的弯内草坪，让草面接回铺装，并按可见栏杆的尺寸收窄入口附近的碰撞范围。四种车型通过雨天双向切草，栖霭湖脊耐力赛通过全部 19 个检查点。更新 `scripts/fixtures/map-registered-regression.json` 的栖霭湖地形与碰撞摘要，沿用赛线、影子和历史运行时基线。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`node scripts/verify-shunde2.mjs`、`npm run verify:map-assets-perf` 和 `node scripts/verify-browser-startup.mjs`。四浏览器通过 `node scripts/verify-four-player.mjs --shunde2 --network-only`，覆盖窄屏房规、超时发车、同位起步与追尾双向受力。

## 4.0.4

- Windows 桌面版、网页版和手机离线版共用二级设置里的节能、标准和清晰三档。节能档跳过 SSAO 与 Bloom 并释放效果缓冲，使用较低的近景阴影分辨率，减少路边微地景实例和可见距离。标准档沿用现有自适应效果，清晰档在小画布上也运行完整光效。画质选择会保存，分辨率和抗锯齿各自可调。核心路径见 `src/data/display-resolution.js`、`src/ui/settings-dialog.js` 和 `src/render/{post-process,webgl-renderer}.js`。
- 铺装、碎石和草地按实际接地的前后轮混合滚动声，双轮离地时轮胎声收起。轻落与重落有不同的低频冲击与接地声，车身回弹区别于跨路肩的反馈。核心路径见 `src/ride/{physics,ride-feedback}.js` 和 `src/ui/audio.js`。
- Radeon 610M 与 Chrome 158 在栖霭湖雨天、920 × 389、FXAA 下对三个档位各采 360 帧和 8 次输入。三档 P95 帧间隔均为 4.30 ms，P95 输入响应为 9.70–11.90 ms。深大、UCL、顺峰山的黄昏及夜间共 18 张标准档画面与 4.0.3 同机位逐像素一致。四图 4 轮切换的稳态及暂态 JS 堆峰值分别为 487.8 和 523.2 MiB，未见 WebGL 错误。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node --pages`，以及画质存档、Pages 离线重启、`verify-ride-audio.mjs`、`verify-ride-presentation.mjs --hardware` 和 `verify-esm-parity.mjs`。两种桌面 ZIP 通过启动与存档迁移，便携完整版还在空 `PATH` 下完成建房。手机离线版在桌面浏览器的触屏模拟中通过。沿用物理、赛道和地图基线。

## 4.0.3

- 恢复存档时先装上已保存的配件，再显示发车预算。Windows 启动器等待磁盘存档读完才开放发车。计时赛用实际装车的配件计算预算和娱乐资格，装有违禁件的比赛不写入正式成绩、勋章或官方影子。核心路径为 `src/ui/app.js`、`src/online/client.js`、`src/ride/budget.js` 和 `src/race/time-trial.js`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node`、`node scripts/verify-data.mjs`、`node scripts/verify-save.mjs` 和 `node scripts/verify-personal-results.mjs`。在发行构建上验证了浏览器刷新直发与 Windows 延迟读档，两个桌面 ZIP 均通过启动和迁移。未更新回归基线。
- 此版本一并交付 4.0.2 的地形接触、检查点、桥栏和树干碰撞修复。4.0.2 的公开标签已保留，下载包由 4.0.3 提供。

## 4.0.2

- 构建 Windows 免安装版、轻量桌面版、手机离线版和地图作者套件。两个桌面归档均验证了启动及 4.0.1 存档迁移，Windows 免安装版还在空 `PATH` 下使用包内 Node.js 完成建房。正式构建通过 `npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node` 和栖霭湖、地形过渡、确定性竞速、地图资产预算及运行时对拍五项专项。

- 修复栖霭湖苇汐回湾的横向高程接缝。北桥头以 12 厘米间距扫描，最大高差由 1.35 米降至 5.8 厘米。苇汐桥渠面只给实际铺装留出通行范围，栏杆碰撞使用可见路缘石的端点和宽度。可骑区域登记 1,355 根实体树干，每根按发射器提交的根部半径建立足迹，并按地形三角面接地。桥栏双侧冲撞、树干正撞和贴边绕行均通过。核心路径见 `src/world/maps/shunde2.js`、`src/data/shunde2-road.js` 和 `src/world/assets/trees.js`。
- 检查点统一核对过线高度，常规赛段可正常通过低跳，桥上桥下不能互相计时。斜切路肩时驱动力读取后轴路面，转向抓地读取前轴路面。通过雨天斜切路肩及单车、轮椅带刹车斜落地。栖霭湖环湖和下坡两条固定线路完赛，镜头桥区采样的单帧相对车身高度变化 P95 约 4 毫米，远端坡度算法相对本机俯仰的差值 P95 分别为 0.08° 和 0.25°。核心路径见 `src/ride/{physics,terrain-contact}.js` 和 `src/race/records.js`。
- 更新 `scripts/fixtures/map-registered-regression.json` 中栖霭湖的地形与碰撞摘要，以及 `ride-controls-runtime-v3.json` 中前后轴分别读取材质后的轨迹。保留赛线、历史运行时快照和资产预算。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`npm run verify:map-assets-perf` 及栖霭湖、确定性竞速、尾流专项。
- 通过 `node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --shunde2` 和 `node scripts/verify-ride-presentation.mjs --hardware`。`node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target` 在 Radeon 610M、Chrome 158、栖霭湖雨天、920 × 389 基础档 FXAA 上采样 360 帧和八次输入，P95 帧间隔为 6.10 毫秒，P95 输入响应为 13.50 毫秒。

- 四种载具按前后轴计算接地、俯仰和垂直速度。前后轴可独立接地。高速过坡顶会带着向上的速度离地，驶过落差时按重力下落，重新接地后恢复轮胎抓地。落地冲击驱动声音和车身反馈，离地的车轮暂停扬尘和胎印。路边回放记录车身俯仰。核心路径见 `src/ride/{terrain-contact,physics,ride-feedback}.js`、`src/data/surfaces.js` 和 `src/replay/ride-clip.js`。
- 驾驶规则更新为 `ride-controls-v3`。在固定小起伏上，车身单步峰值高差从 40 mm 降到 8 mm。四种载具通过单轴支撑、离地轨迹、空中制动与转向、落地恢复和复位检查。9 条固定赛线保留原完赛、检查点和奖牌结果。新增 `scripts/fixtures/ride-controls-runtime-v3.json`，沿用发布版 `runtime-baseline.json` 的地形、赛道及直线加速段快照。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项），以及栖霭湖、确定性竞速和尾流专项。通过 `node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --shunde2`、`node scripts/verify-ride-presentation.mjs --hardware` 和 `node scripts/verify-ride-audio.mjs`。

## 4.0.1

- 优化四张内置地图与 UGC 共用的静态场景绘制。地形材质在相机附近复用世界坐标噪声，静态网格和阴影候选先按连续绘制范围做视锥剔除。微地景批次共享原型缓冲，路牌纹理按最后一个使用者释放，远景索引直接写入定长数组。栖霭湖使用道路实际影响半径查询高程，两张山地图复用最近一次静态高程采样。核心路径见 `src/render/{terrain-field,static-visibility,mesh-resources,distant-detail,webgl-renderer}.js`、`src/world/spatial-grid.js` 和 `src/world/query.js`。
- 优化重复旅行时的内存分配。栖霭湖主线程直接借用 Worker 的双精度网格，完整不可变地形可复用尚未回收的碰撞索引。标准种子场景复用微地景摆放结果，树冠整形减少法线临时数组并预留保留环的空间。连续 32 轮四图旅行、每版 38,400 帧中，稳态堆峰值从 674.7 降至 610.1 MiB。优化版 128 个窗口均通过 640 MiB 门槛。另以原装车连续实骑各 15 分钟，两版均完成 4 场、行驶约 9.075 km，无赛中复位或 WebGL 错误。
- Radeon 610M、Chrome 158、1534 × 648、FXAA 下，栖霭湖高清晴 / 雨两组各按双顺序采集每版 2,160 帧，平均 FPS 分别为 127.0 → 134.5 和 114.5 → 122.6，帧间隔分别降低 5.6% 和 6.6%。基础档四人同屏的平均 FPS 为 238.2 → 234.9，1% Low 为 153.5 → 111.8，双方该场景各 2,160 帧均未超过 16.67 ms。60 对同里程运动画面的像素差 P99 最高为 1 色阶。
- 同机独立对照中，45 秒固定输入的 5,401 次物理与赛事步进从 298.36 降至 121.07 ms，94,520 个高程样本逐位一致。四图 3,072 次视锥查询的 183,861 个可见范围逐项相同。栖霭湖微地景的原型几何上传从 1,077,936 降至 23,640 字节。新增 `node scripts/verify-render-visibility.mjs`，扩展渲染对拍、真实输入及切图性能脚本，沿用运行时和地图资产基线。逐场景帧时、影像和复跑条件见[性能实测](src/render/performance-study.md)。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release -- --bundle-node` 和 `node scripts/verify-all.mjs --release-all --skip-build`（38 项）。另验桌面与手机骑行表现、浏览器启动、栖霭湖四人联机、Harbor 上传释放，并在空 PATH 下以 Windows 便携包自带的 Node 完成启动、存档迁移隔离和建房。六个本地发行附件的 SHA-256 与清单一致。

- 以《Lonely Mountains: Downhill》的块面语言重做默认山地骑手。短檐头盔有两道凹入的通风槽，面部留白，宽松蓝色骑行衫、炭灰及膝短裤与手套通过平面法线着色。收紧上身前倾轮廓，以同一套关节驱动车库、本地、影子及联机。完整静态骑手由上一轮预览的 2,809 面降至 890 面。肘、膝沿相邻肢段的角平分线共用截面，踩踏时袖口、裤脚与露出的四肢相接。造型数据位于 `src/data/rider-skin-trail.js`，网格与关节装配位于 `src/ride/everyday-rider-mesh.js`、`src/ride/models.js` 和 `src/ride/skin-animation.js`。沿用玩家存档、皮肤哈希及运行时快照。
- 在 Radeon 610M（ANGLE / Direct3D 11）、Chrome 158 与基础档 FXAA（920×389）上，用 `node scripts/compare-ride-rendering.mjs` 的 `--baseline` 和 `--candidate` 指向前后两版桌面构建，固定 `--resolution=fast --weather=day`，分别以 `--riders=1` 和 `--riders=4` 在栖霭湖同段路线交替采样三轮，每轮 360 帧。相对上一轮骑手预览，单人 GPU 帧时从 3.30 到 3.29 ms，四人同屏从 3.54 到 3.25 ms。雨天实机 P95 帧间隔 4.30 ms，输入响应 P95 为 9.80 ms。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test -- --skip-build`（22 项）、`node scripts/verify-rider-skins.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-browser.mjs` 与 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`。离线单文件使用默认山地骑手完成 110 米下行实骑。
- 单只普通车轮从 2,224 减到 904 面，鞋底与手掌随踏板和车把定位。导入皮肤与联机共用的面数上限从 3,200 调至 4,000，生成提示词可按参考省略五官。
- 四图共用较近的第三人称跟车机位、行进时的轻量 HUD 遮罩、分层树冠和按真实道路曲率布置的路肩植被。栖霭湖叠加有山鞍的远近山脊。自由骑行设置和本机完赛复盘可从路边回看最近八秒，回看期间暂停当前骑行。记录使用定长内存缓冲。核心路径为 `src/ride/everyday-rider-mesh.js`、`src/ride/models.js`、`src/render/ride-camera.js`、`src/replay/ride-clip.js`。
- 调整阴影和 HDR 后处理开销。小画布使用 640 像素近景阴影图和一次高光预滤，较大画布使用 1024 像素近景阴影图、长宽各四分之一的 SSAO 和多级泛光。FXAA 亚像素采样复用色调缓存。顺德山道的分叉树更新视觉网格哈希和静态面数对拍，发布版的赛线、碰撞、物理及地图资产预算基线继续沿用。

- 上一轮四图画面与跟车机位改动在 Radeon 610M、Chrome 158、基础档 FXAA（920×389）上，沿栖霭湖同一路段每版采样三轮，每轮 360 帧。相对 4.0.0，单人 GPU 帧时从 4.77 降到 4.51 ms，四人同屏从 4.70 降到 4.07 ms。单独对照 3.1.18，单人 GPU 帧时从 3.91 到 4.49 ms，两版 P95 帧间隔均为 6.10 ms。雨天实机输入响应 P95 为 9.60 ms。通过 lint、typecheck、build、日常 22 项回归、地图资产预算、栖霭湖专项、浏览器、栖霭湖四人联机及桌面真机输入门禁。

- 参考 v3.1.18 调整晴天光照。恢复较高的暖阳角度，减淡青灰远雾，调出暖白云层和青蓝天空。去掉平坦地形误用的岸边泥色，恢复草坪和岸线的地图配色（`src/render/atmosphere.js`、`src/render/shaders.js`）。在 Radeon 610M 上比较深大和栖霭湖的同机位画面，并核对四图晴天、深大黄昏和栖霭湖雨天。通过 `npm run build -- --pages`。

- 栖霭湖山道按实际地形三角面移除 6 块失去支撑的碎石及其碰撞，保留 72 块接地岩石。场景三角面由 265,657 降至 265,513。通过 `node scripts/verify-shunde2.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-esm-parity.mjs` 和 `npm run verify:map-assets-perf`，沿用运行时、地图与资产基线（`src/world/maps/shunde2.js`）。

- 场景色调映射改用 AgX 基础色彩，移除原有的 1.15 倍饱和增强。Radeon 610M 上同机位比较 1.15、1.06、1.00 和 0.94，以最终构建核对四图晴天、深大黄昏和栖霭湖雨天，以及 FXAA 与关闭抗锯齿两条路径。通过 `npm run lint`、`npm run typecheck`、`npm run build -- --pages` 和 `node scripts/verify-assets.mjs`，沿用地图资产基线（`src/render/post-process.js`）。

- 移除自行车起步、冲刺和上坡时随踏板相位交替倾斜的动画，驾驶提示改为「站姿踩踏」。Radeon 610M 上以横屏触屏对照，平路和 8.1% 坡道的直行起步横滚幅度分别由 2.58° 和 5.60° 降至 0°。通过 `npm run lint`、`npm run typecheck`、`npm run build -- --pages`、`node scripts/verify-ride-presentation.mjs --hardware`、`node scripts/verify-ride-controls.mjs` 和 `node scripts/verify-esm-parity.mjs`，沿用驾驶与运行时基线（`src/render/bicycle-presentation.js`、`src/ui/app.js`）。

- 修复深大与顺峰山普通路面网格误触发程序标线，消除密集横纹并保留地图几何标线。Radeon 610M 在文山湖畔做触屏横屏对照，在栖霭湖核对中心线和边线。通过 `npm run lint`、`npm run typecheck`、`node scripts/verify-maps.mjs` 和 `node scripts/verify-assets.mjs`，沿用地图基线（`src/render/shaders.js`）。
- 修复在线入口优先使用旧离线缓存的问题。在线时重新请求入口，离线时打开按内容哈希缓存的页面。新缓存安装后接管后续导航，已打开的页面继续运行。通过 `npm run build -- --pages` 和 `node scripts/verify-pages-pwa.mjs --prebuilt`，核对旧标签打开时的更新、离线启动及浏览器存档（`src/pages/sw.js`、`scripts/build-pages.mjs`）。

- 推送 `main` 或正式标签时跳过 PR 专用浏览器矩阵，复用已合入提交的验收结果（`.github/workflows/ci.yml`，`node scripts/verify-ci-scope.mjs`）。

- 桌面版支持迁移 4.0.0 的本地存档。README 的玩家下载入口和构建版本同步至 4.0.1，发行标题使用英文（`package.json`、`server/server.mjs`、`README.md`、`scripts/stage-release.mjs`）。通过 `npm run lint`、`npm run typecheck`、`npm run build` 和 `npm run build:release -- --bundle-node`。用 `node scripts/verify-desktop-start.mjs --portable <解压目录>` 在空 PATH 下验证启动、存档迁移和建房。沿用既有基线。

## 4.0.0

- **场景与玩法**。栖霭湖山道移除 83 株棕榈及其碰撞登记，场景三角面由 286,573 降至 265,657。对照核对其余树位、灯位与道路网格，7,360 个地形和碰撞探针沿用原基线。发车区下线「夜骑盲区」和「随机夜线」，夜间灯光可用于普通骑行和计时，既有盲区成绩随存档备份导入和合并（`src/world/maps/shunde2.js`、`src/ui/app.js`、`src/race/night-results.js`）。

- **栖霭湖切图和阴影性能**。
  - 栖霭湖地形查询按道路最大半宽、路肩和过渡带提前剔除无贡献的路段，里程换算减少临时数组（`src/world/maps/shunde2.js`、`src/world/maps/shunde2/layout.js`）。Radeon 610M、Chrome 158 下，预热地形 Worker 后每版三次交错点选，深大到栖霭湖的切图中位数从 1,199.6 降至 896.2 毫秒。场景几何、树灯布点和 5,106 个高程采样的联合哈希一致。
  - 级联软阴影预计算 8 个 Vogel 圆盘偏移，每个片元只计算一次旋转（`src/render/shaders.js`）。同显卡雨天栖霭湖清晰 125% / FXAA 各三轮交错对照，原型 GPU 耗时中位数从 10.49 降至 9.94 毫秒，三张原尺寸截图的最大通道差 P99 均为 0。
  - 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-assets.mjs` 和 `npm run verify:map-assets-perf`。沿用运行时、地图及资产基线。
  - CI 将开发构建生成的 `forzero-budget-mobile.html` 随桌面工件传给浏览器验证（`.github/workflows/ci.yml`）。
  - 托管软件渲染的四人专项在参与者就绪后开启房主画面，并为浏览器功能检查单独配置 CDP 调用超时（`scripts/verify-four-player.mjs`、`.github/workflows/browser-checks.yml`）。
  - 手机 HUD 布局验收固定采样骑手的风场遮挡系数，并记录状态文字和边界，核对 150% 缩放时的状态布局和显示风速（`scripts/verify-browser.mjs`）。
  - 栖霭湖高程查询复用道路候选数据，林木上传按顶点编号使用紧凑索引，并在相应网格上传或重塑后释放源数组，降低四图切换的临时内存开销（`src/world/maps/shunde2.js`、`src/render/foliage-sculpt.js`、`src/render/scene-upload.js`）。
  - Radeon 610M 上两次 `node scripts/verify-performance.mjs --repeat-maps --route --memory --travel-input` 均通过，每次循环四图四轮。稳态 JS 堆最高 321.9 MiB，切图暂态最高 571.4 MiB。通过 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`，雨天快渲染帧间隔 P95 为 6.1 毫秒，输入到首次 WebGL 提交 P95 为 13.1 毫秒。

- **骑行表现（原 4.1 计划）**。
  - **轮胎反馈**。自行车、电助力、越野摩托与轮椅按前后轮接地点、路面和湿度产生尘土、飞石与水花。固定容量的 WebGL2 Transform Feedback 缓冲在 GPU 上生成并更新粒子，分轮实例化的刹车和侧滑痕迹随时间消退（`src/data/ride-presentation.js`、`src/render/tire-{effects,particles,tracks}.js`）。
  - **黄昏和夜间照明**。现有路灯、灯笼及门楼灯随场景上传光源，UBO 传递最近四盏环境灯与本车前灯、刹车尾灯。环境灯覆盖范围外跳过灯光计算，门楼范围剔除前后三张原尺寸 PNG 一致。地图包街灯走同一接口（`src/render/{local-lights,scene-upload,shaders}.js`、`src/world/assets/{lamps,park-gate,campus-v220}.js`）。
  - **单车动态**。前叉响应刹车与路面冲击，车轮沿原有接地轨迹。上坡踩踏摇车，过弯调整肩部姿态。车库支持预览前叉收缩（`src/render/{bicycle-presentation,workshop-preview}.js`、`src/ride/models.js`、`src/ui/app.js`）。
  - **同画质实测**。Radeon 610M、Chrome 158，`1534×648`、`sharp 125%`、`FXAA`。以已包含后处理优化的 4.0 开发构建为对照，晴天每版六轮的帧率中位数 `61.3 → 62.2 FPS`（范围 `55.9–88.7 → 54.9–68.1 FPS`），GPU 耗时中位数 `12.65 → 12.21 ms`。雨天每版三轮 `52.8 → 51.7 FPS`、`13.64 → 13.84 ms`。夜间门楼每版三轮 `101.9 → 90.7 FPS`、`8.66 → 9.71 ms`。晴天绘制次数一致，雨天粒子每帧增加两次绘制，门楼灯面增加一次绘制。所有采样 `glError = 0`。
  - **验证**。通过 `npm run lint`、`npm run typecheck`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --host-render-only` 和 `node scripts/verify-ride-presentation.mjs`（含 `--hardware`）。复用运行时、地图和资产基线。

- **版本与存档**。上述骑行表现随 4.0.0 构建。`npm run build:release -- --bundle-node` 生成 Windows 免安装包、桌面轻量包与手机离线版，发行附件通过清单 SHA-256 校验。`node scripts/verify-browser-startup.mjs` 核对两端启动发车。`node scripts/verify-desktop-start.mjs` 验证从 3.1.19 导入旧桌面存档和启动后存档隔离，Windows 免安装包通过空 PATH 启动与建房。

- **4.0 后处理性能**。 `src/render/post-process.js` 把 AgX 合成后的像素中心写入原分辨率的 `RGB10_A2` 纹理，供 FXAA 的五个探测点复用。亚像素边缘采样继续用 HDR、SSAO 和 Bloom 原公式。缓存目标不可用时走单次合成路径。
  - Radeon 610M、Chrome 158、栖霭湖 `1534×648`（`sharp 125%` / `FXAA`）同轨迹各三轮交错对照。晴天 GPU 耗时中位数 `11.22 → 9.93 ms`、帧率中位数 `80.4 → 89.1 FPS`。雨天 `11.71 → 10.22 ms`、`73.8 → 84.2 FPS`。晴雨各三张截图的最大通道差 P99 为 `1/255`。四车雨天同场交错采样中，GPU 耗时中位数 `11.01 → 9.46 ms`。
  - 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/compare-ride-rendering.mjs` 的晴雨与雨天四车对照，以及 `npm run verify:all -- --module=graphics --skip-build` 的 5 项检查。浏览器也核对了抗锯齿切换、画布缩放与缓存不受支持时的回退。沿用运行时、地图与资产基线。

- **风格化渲染与主角工艺换代**。
  - **渲染与光影管线**：新增线性 HDR（`R11F_G11F_B10F`）+ Dual Kawase Bloom + 半分辨率 Depth-Only SSAO（含路缘台阶过滤）+ AgX 色调映射与 FXAA（`src/render/post-process.js`）；升级 2 级天气同步动态 CSM、全天候单车 `uRiderPos` 解析接地接触阴影、26° 暖金斜阳与冷青暗部空气透视、晴空飘浮光尘与雨天风斜细雨丝（`src/render/{webgl-renderer,shaders,atmosphere,ride-camera}.js`）。
  - **水体、地貌与绿道标线**：水体恢复清澈青蓝渐变与浅岸白浪；地形改用 15–40 m 宏观暖黄绿/冷鼠尾草绿大色块与 `dFdx/dFdy` 42% 半硬折面雕塑光影；扩展 `Shape.triangle` 可选 UV 与 `src/world/maps/shunde2/road-mesh.js` 横纵路面 UV 插值，在着色器以 `fwidth` 抗锯齿渲染不断裂、不闪烁的中心奶油虚线与两侧白边线（`shunde2.js` 对支路关闭跨线标线），并增强雨天纵向车辙与掠射 Fresnel 水膜反光（`src/core/shape.js`、`src/world/maps/shunde2/{road-mesh.js,../shunde2.js}`、`src/render/shaders.js`）。
  - **林木、微地景与主角工艺**：新增上传期雕塑模块将孤立球状树冠重塑为五档和谐色相云团（含顶暖底冷渐变），并将悬空碎三角棕榈重建为连贯 V 形弯折羽叶（`src/render/foliage-sculpt.js`）；以 96 m 分块实例化带底座 AO 的弯道外侧、树根基座与路肩组团微地景并及时释放已上传 `Shape`（`src/render/{roadside-props,scene-upload}.js`）；重塑默认通勤骑手为约 1:5 二次元双马尾水手服比例，并为单车补齐碟刹、气嘴、飞轮、后拨、拉线与尾包灯（`src/data/everyday-rider.cjs`、`src/ride/{everyday-rider-mesh,models}.js`）。
  - **美术指南与工程索引**：新增 [美术与渲染指南](src/render/README.md) 明确 LMD 风格红线、核显性能/内存预算与待改路线，并同步接入 `AGENTS.md` 与 `FORZERO-WORK-GUIDE.md`。
  - **基线与实测记录**：沿用 `3.1.19` 运行时、地图及资产快照基线（`verify-assets.mjs` 三图哈希零变化）。已通过 `npm run lint`（`0 src SCC cycles`、`0 untranslated UI labels`）、`npm run typecheck`、`npm run build`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-rider-skins.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-shunde2.mjs` 与 `node scripts/verify-browser-startup.mjs`（桌面与手机离线页面启动渲染及发车倒计时通过）。在 `AMD Radeon(TM) 610M` / Chrome 158 同显卡 `1534×648`（`sharp 125%` / `FXAA`）交错 A/B 对比中：晴天 `76.6–79.8 FPS`、`gpuMs 11.25–11.62 ms`、`113.7` Draws、`travelMs 1.20–1.25 s`、`glError = 0`；雨天 `74.5–75.8 FPS`、`gpuMs 11.51–11.69 ms`、`111.0` Draws、`travelMs 1.22–1.24 s`、`glError = 0`；独立盲审较 `3.1.19`（综合 `3.9`）提升至 `7.0 / 10`（晴 `7.1` / 雨 `6.9`）。

## 3.1.19

- 系统性完成 3.1.18 工程审计四阶段整改（修复 `B01`–`B18` 18 项缺陷、落地 `A01`–`A07` 7 项架构治理与 `T01`–`T06` 6 项工程技术债，完成 `T07` 按需评估并清理 `dist-v2/` 中 14 个重复发行产物归档与 3 个废弃导出）：
  - **存档与成绩链路**：修正个人最佳跨存储介质写竞争（`src/ui/save-sync.js`、`src/race/personal-results.js`），为 `collectFriendArchiveSave`/`encodeSaveSnapshot` 增加基于好友档案修订号的缓存与剩余字节预算提前截断（40 份 × 8,100 帧超限档案编码耗时由 23.21–28.56 ms 降至冷启动 13.59 ms / 缓存命中 0.01–0.04 ms，同时保持个人档优先与不覆盖降级语义），并在存档恢复后统一对账地图内容包安装/延期卸载（`src/world/map-packages.js`）及剧情工坊热重载（`src/ui/story-workshop.js`）。
  - **竞速、练习与联机语义**：修复三人同局积分并列排名顺序及全轮并列判定（`server/room-rules.cjs`）、房规越界位姿边界校验与弱网退赛重试（`server/server.mjs`、`src/online/client.js`）、终点提示门按钮与非首门单练鬼车时间偏移及实时差值（`src/race/{time-trial,records,race-review}.js`、`src/ui/race-review-ui.js`）、逆向/无实体起点门判定（`src/render/scene-upload.js`、`src/world/maps/shunde{,2}/courses.js`、`src/world/map-package-scene.js`、`src/race/course-variants.js`）以及房间动态下发临时地图离房与帧循环切换生命周期竞争（`src/ui/app.js`、`src/online/client.js`）；限定 `createGameplaySession` 终端结果保留窗口为 128 条并保持迟到结算幂等去重（`src/race/gameplay-session.js`）。
  - **界面、工坊、Worker 与渲染释放**：统一网络路线能力源与动态勋章分组统计（`src/ui/{launch-menus,medal-travel,race-options}.js`、`src/index.html`、`src/data/english-text.js`），修正表单焦点与单层 `Escape` 拦截（`src/ui/{app,map-author-editor}.js`）；为 `shunde2` 地形预生成 Worker（`src/world/maps/shunde2/surface-worker.js`、`src/world/maps/shunde2.js`）补充有限超时、Abort 取消、`requestId` 防串台、`worker.terminate()` 与 Blob URL 回收，并保留同步回退；在 `src/render/scene-upload.js` 各批次网格上传后即时释放已消费 `Shape` 顶点/索引数组。
  - **模块去环与单源共享**：拆分提取 `src/replay/replay-core.js`、`src/race/course-benchmarks.js` 并将 `ROAD_CELL`/`streetCell` 迁入 `src/world/spatial-grid.js`，消除 `src/` 全部循环依赖并在 `scripts/verify-hygiene.mjs` 增加 Tarjan 强连通环路门禁；将规范 `R1` 路线编解码与标准化 `computeSkinSpecHash` 合入 `src/data/shared-rules.cjs`，由 `src/race/route-code.js`、`server/route-rules.cjs`、`src/ride/rider-skin.js` 与 `server/server.mjs` 共用；去除 `src/race/rivals.js` 的 `_actor` 隐式挂载，改经 `rider.onRivalContact` 回调与 `src/ride/physics.js` 交互，清理 `client.js` / `shunde2/layout.js` 的 3 个零引用死导出。
  - **工程化、CI 与性能口径**：补齐作者套件相对模块递归收集（`scripts/build-map-author-kit.mjs`），默认强制 Windows x64 完整包与工具依赖校验（`scripts/stage-release.mjs`、`scripts/ci-scope.mjs`），将 `.github/workflows/browser-checks.yml` 接入 PR 与发布门禁，`scripts/verify-all.mjs` 划分 `--daily` / `--release-all`（含 `maps-shunde2` 与 `pages-pwa`）/ `--hardware` 选择器；抽取 `scripts/lib/performance-budget.mjs` 区分 640 MiB 稳态采样窗口与 768 MiB 切图暂态窗口，并统一五份脚本的软件渲染识别（含 `Basic Render`）。同步更新 `AGENTS.md`、`CONTRIBUTING.md`、`FORZERO-WORK-GUIDE.md`、`FORZERO-ROUTE-SKIN-DESIGN.md`、`SECURITY.md` 与 `server/server.mjs` 版本兼容列表（加入 `'3.1.18'`）。
  - **基线与验收记录**：运行时与地图/资产快照基线（`scripts/fixtures/{runtime-baseline,map-regression,map-assets-2.1.2}.json`）保持不变（含 `T07` 保留深大固定水面反射以维持原绘制开销）。已完成 `npm run build:release:win`、`npm run lint`（`0 src SCC cycles`、`0 untranslated UI labels`）、`npm run typecheck`、`node scripts/verify-ci-scope.mjs`、`npm run verify:all -- --skip-build`（37 项全过）、`verify-desktop-start.mjs --portable` 及 `AMD Radeon(TM) 610M` / Chrome 158 同显卡对比：四图切图稳态堆峰值 `618.0 MiB`（`3.1.18` 为 `635.5 MiB`）、暂态峰值 `681.2 MiB`、帧间隔 `p95 = 6.60 ms`、进程工作集峰值 `2360.4 MiB`；实跑 `shunde2-lake` 雨天 `p50 = 5.60 ms`、`p95 = 6.10 ms`、`p99 = 6.50 ms`、`inputResponseP95 = 10.10 ms`（`3.1.18` 为 `10.40 ms`）。

## 3.1.18

- 车库自定义骑手皮肤可改名、二次确认删除、导出 JSON 和载入精修，预览支持鼠标与触屏 360° 拖拽旋转。删除当前皮肤后恢复默认骑手，旧备份不会重新加入已删除的皮肤。核心路径为 `src/ride/rider-skin.js`、`src/ui/{workshop-ui,settings-dialog,workshop-skin-preview,save-sync}.js`。验证记录为 `npm run build:release:win`、`npm test`（`Built 3.1.18 (standard)`，23 项通过）、`npm run lint`（`0 untranslated UI labels`）、`npm run typecheck`（退出码 0）、`node scripts/verify-rider-skins.mjs`（`Rider skin validation, library management, prompt tiers, mesh budgets, animated joints and ghost round trip passed.`）、`node server/verify.mjs`（`LAN skin: 40936-byte guest profile, 72 parts, 16 colors, 3200 triangles; skin dedup, reconnect, pruning and oversize fallback passed.`）、`node scripts/verify-browser.mjs`（`Garage skin rename, reload, draft, JSON export, drag rotation, and confirmed deletion passed.`）及 `node scripts/verify-save.mjs`（迁移和启动器待写存档通过）。沿用原运行时基线。

- 修复局域网客机提交大型自定义骑手皮肤失败的问题。客机命令体上限为 66,384 字节，皮肤仍以 50,000 UTF-8 字节为限。SSE 按连接去重模型，重连补发，客户端校验哈希、显示双语皮肤名并在离房时清理缓存。核心路径为 `server/server.mjs`、`src/online/client.js`、`src/ui/app.js` 和 `src/data/english-text.js`。`npm run build:release:win`、`npm run lint`（0 条未翻译标签）、`npm run typecheck`、`node scripts/verify-rider-skins.mjs`、`node server/verify.mjs`（40,936 字节客机请求通过，72 图元、16 色、3,200 三角面）和 `node scripts/verify-four-player.mjs`（14 个检查通过，四模型重连数据 93,811 字节，四客户端离房后缓存清空）全部通过。沿用原运行时基线。

## 3.1.17

- 移除「双馆穿行」发车区的首弯导览，清理独立演示、样式和场景渲染分支。入口原位于 `src/ui/launch-menus.js`，主场景由 `src/ui/app.js` 直接渲染。已通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-browser-startup.mjs`、`node scripts/verify-browser.mjs` 和 `node scripts/verify-esm-parity.mjs`。沿用原运行时基线。
- 升级自定义骑手皮肤生成与预览链路：双端（`src/data/shared-rules.cjs`、`src/data/rider-skins.js`、`src/ride/rider-skin.js`、`server/server.mjs`）将模型上限扩至 72 图元、16 调色板与 3200 三角面；重构 `src/data/rider-skin-prompt.js` 的三段式（低/中/高）提示词并新增 `riderSkinRefinePrompt`（支持 `refine-face` 精修面部与 `complete-body` 补全全身），兼顾外部服饰护具鞋靴与 +X 三层贴面五官及立体发型；在车库皮肤导入（`src/index.html`、`src/ui/{workshop-skin-preview,settings-dialog}.js`、`src/data/english-text.js`）新增「复制精修面部提示词」「复制补全全身提示词」与「面部特写 / 全身视角」预览切换，并修复 `src/render/workshop-preview.js` 误传 `viewAt(...)` 对象而非 `.matrix` 导致预览画布空白的问题。已在 `scripts/verify-rider-skins.mjs`、`server/verify.mjs` 与 `scripts/verify-browser.mjs` 补充配额、二段提示词与实时 WebGL2 像素/视角回归断言，并通过 `npm run build`、`npm run lint`、`npm run typecheck`、`node scripts/verify-rider-skins.mjs`、`node server/verify.mjs`、`node scripts/verify-browser.mjs`、`npm test`（23 项）及弱/中/强三档 AI 盲测与渲染检查。沿用原运行时基线。

## 3.1.16

- 房主可从游戏内已导入的地图包创建固定赛道房间。服务端按体积、格式和场景校验后通过邀请下发本房间的地图，客机在离房时清除临时地图。准备和发车继续检查修订、SHA-256 与路线布局。同修订不同内容会被拒绝。实现位于 `server/{server,map-packages}.mjs`、`src/online/map-package-transfer.js` 和 `src/world/map-packages.js`。
- 新增柳闸渡口示例包 `willow-lock-crossing.json`，随发行构建和地图作者套件提供。地图采用格式 2、目录 6，包含水域、落崖、定点投递、固定赛道 AI、立交桥面与桥下计时、建筑立面、六角亭和岸边植物。附带 `willow-lock-story.json`。
- 「设置 → 剧情工坊」可导入外部剧情。支持对话、选项、旅行、定点闪送、计时限额和结果分支。正式游玩和试演分别恢复进度，试演成绩与正式存档隔离。核心路径为 `src/race/story-package.js` 和 `src/ui/{career-runtime,story-workshop}.js`。
- 完赛复盘根据实际碎石和上坡用时给出适合本车的配件，按共享配件价格计算更换后的总价或缺口。「车库改装」打开对应槽位。联机结算可打开计时走线；街区捉人与 1 追 N 在对局结算后提供整场走线及抓捕时刻跳转。核心路径为 `src/race/{feedback,workshop-advice}.js`、`src/ui/{race-review-ui,map-review}.js` 和 `src/online/chase-replay-state.js`。
- Pages 构建提供安装清单和离线缓存。同一 Pages 地址更新时保留浏览器存档，缓存按构建内容替换。实现位于 `scripts/build-pages.mjs` 和 `src/pages/`。
- 栖霭湖开放 `Q1` 种子与每周挑战，从 `shunde2-network-v1` 的三个已验收路段按种子选择路线和方向。联机保持固定赛道。地图注册回归摘要加入 Q1 布局及周赛环境，固定赛线、历史影子、驾驶物理和资产基线沿用原快照。
- 柳闸渡口三条固定赛道正反向共六次原装自行车完赛，三条栖霭湖种子路线的六个方向及一个周码均完赛。已通过 `npm test -- --skip-build`、`node scripts/verify-shunde2.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-map-author-editor.mjs` 和 `node scripts/verify-career-browser.mjs`。Chrome 验证了地图自动下发与离房清理、超限和同修订冲突拒绝、剧情预算与双档恢复，以及复盘跳到轮胎槽。
- 原装自行车实跑叠岫岭登高赛完成全部九道计时门，复盘记录 31% 的用时为上坡，建议 ¥140 的短链低齿比。
- `npm run build -- --pages` 与 `node scripts/verify-pages-pwa.mjs --prebuilt` 验证 Chromium 可安装、断网启动、更新缓存后保留语言和配装。`npm run build:release` 生成并核对了作者套件和两份地图包的文件哈希。
- 已通过 `npm run lint`、`npm run typecheck`、`node server/verify.mjs`、`node scripts/verify-deterministic-race.mjs` 和 `node scripts/verify-browser.mjs`。`node scripts/verify-four-player.mjs --network-only --shunde2 --drive` 验证栖霭湖四名玩家完赛、计时赛结算回看，以及 1 追 N 和街区捉人的走线交换与抓捕时刻跳转。

## 3.1.15

- 作者套件附带 `map-editor.html`。双击即可使用 v1–v6 资产目录，在二维视图编辑道路、高度网格、资产、赛线和复位点。摆放器复用游戏的地图格式与场景校验，随套件可离线导入和导出 JSON。
- 地图包格式 2 新增定点闪送、可声明水域和落崖区。导入地图的固定赛道支持 AI 单挑与车队赛。局域网固定赛道用地图修订、规范化内容的 SHA-256 和布局指纹核对房主与客机。
- 车库皮肤导入提供载具和动作预览，可查看骑行、转向和制动。校验诊断列出实际字段、行列号，并定位到 JSON 值。预览通过后可保存应用。
- 三项工坊改动已通过 `npm run lint`、`npm run typecheck`、`npm test`、地图包与 AI 专项，以及 `node scripts/verify-map-author-editor.mjs` 的离线出包、完赛、同哈希联机和冲突拒绝验证。Windows x64 免安装包通过空 PATH 桌面启动。沿用地图资产、驾驶物理和运行时回归基线。

- 优化 3.1.11 首次打开自行车车库。涂装只统计各赛道的金牌及以上和紫牌，已有授牌按原有成绩证据校验，缺少授牌的合规旧成绩仍按门槛补判。空存档汇总从生成 24 个自行车基准降为零。改动位于 `src/race/records.js` 和 `src/ui/{workshop-ui,settings-dialog}.js`。
- 在 Ryzen 9 9955HX、Radeon 610M、Chrome 158 上交错对照修改前后的 3.1.11 构建，每版每种布局冷开 6 次。桌面 1280 × 720 的点击处理时间中位数由 949.2 降至 81.6 毫秒，494 × 984 的手机离线单文件触屏模拟由 932.3 降至 57.2 毫秒。基于两次 `requestAnimationFrame` 估算点击至首次绘制，桌面由 984.3 降至 90.8 毫秒，手机布局由 966.3 降至 93.5 毫秒。
- 已通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-browser.mjs` 和 `node scripts/verify-all.mjs --skip-build --checks=personal-results,replay-record,save,runtime-parity`。成绩回归覆盖空存档、已授牌的动力车型、未排名成绩和旧成绩补判。桌面构建分别导入带授牌凭证的电动自行车成绩和没有凭证的旧成绩，两种存档都能解锁限定涂装，选用暗曜金后重开车库仍保留选择。沿用玩法、存档及运行时基线。

## 3.1.14

- 顺峰山公园的神步山观景亭移到 34 米山脊，接入平齐的石板入口，六角瓦亭、柱础和坐凳构成可骑入的观景台。379 棵山树按实际渲染三角面扎根，陡崖和亭檐留出净空。青云湖闭合牌坊一侧的水面接缝，伏波桥水道两岸使用连续浅水色，湖心亭保留原栈道。
- 桂海芳丛增加双出入口的粤剧园游廊，伏波桥外增加宫粉紫荆花岛和滨水蒲苇，顺峰山导览同步绘出支线、岛形和山顶亭位置。景观按游戏比例布局，游廊宫灯和临桥花岛分别参考[羊城晚报现场报道](https://ep.ycwb.com/epaper/ywdf/html/2019-07/30/content_33757_167820.htm)与[广州日报公园实景](https://huacheng.gz-cmc.com/pages/2024/09/29/SF12696300cfca7548cedf4a86a7929f.html)。
- 通用地图作者套件资产目录 6 新增 `park-pavilion`、`flowering-tree`、`reed-clump`。旧目录 1–5 仍可导入，独立地图包已验收亭柱、亭内通行、树干和水岸植物。实现见 `src/world/assets/{park-pavilion,trees}.js`、`src/world/maps/shunde.js` 和 `src/world/maps/shunde/{gardens,overlook}.js`。
- 已通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-assets.mjs`、`node scripts/verify-map-packages.mjs`、`node scripts/verify-maps.mjs shunde`、`node scripts/verify-esm-parity.mjs` 和 `npm run verify:map-assets-perf`。4 条固定赛道正反向全部实跑完赛，亭台入口与桂海游廊分别双向骑通。顺峰山为 111,204 个三角面、350 个分块。与 v3.1.13 比较，3,025 个路面及碰撞采样中 4 个变为铺装，固定赛道与旧影子均匹配。按实际网格和新增地物更新顺峰山专项快照及地图采样摘要，沿用原硬件及几何预算。

## 3.1.13

- 重制 Bloomsbury 全图普通街楼的四面立面。Euston Road、Gower Street、Tottenham Court Road 与相邻支路补入 98 处带碰撞的临街建筑，保留医院后场、Euston Square Gardens 和 Malet Place 抄近线。Russell Square 酒店切分后的窄楼体补齐转角窗。外围设置连续石基铁栏与出口远景。
- Thornhaugh Street 重制 SOAS College Buildings 弧形东端、Brunei Gallery 展厅与天窗、Birkbeck 面向 Torrington Square 的入口，以及 Senate House 北翼和 North Quad 步行庭院。参考校方校园图、Historic England 登录和 Nicholas Hare Architects 实景，尺度按游戏街网压缩。
- 作者套件资产目录 5 增加 `street-frontage` 和 `boundary-rail`，支持旧目录 1 至 4。网格与材质接口见 `src/world/assets/frontage-course.js`、`src/render/frontage-material.js` 及地图制作指南。
- 按 v3.1.12 正式标签核对并更新 UCL 几何与街区建筑占地快照。地图回归的 7 条固定路线、46 条道路、12,250 个采样及种子路线保持原有基线。正逆向共 14 次原装自行车实跑全部完赛。共享资产、地图导入、ESM 对拍、lint、类型门禁及构建通过。UCL 静态网格为 319,446 个三角形、563 个分区，沿用原预算。

## 3.1.12

- 重制 UCL 的 Bedford Way 与 Russell Square 街景。IOE 东侧有连续窗带、混凝土竖肋和挑出教室，西侧教学翼逐层退台，Thornhaugh Street 一侧的入口平台可从南北两端骑上。广场东侧酒店有七组山墙、角塔和凸窗，南侧联排住宅按户分段。Gower Street、Torrington Place 书店及工程楼街角重建立面，Grafton Way 的医院后场补入十个无障碍车位和步行通道。建筑比例按游戏街区尺度简化。[UCL 建筑测绘与照片](https://discovery.ucl.ac.uk/id/eprint/10220500/1/University-College-London.pdf#page=355) · [罗素酒店照片](https://historicengland.org.uk/images-books/photos/item/UXC01/01/01/0970/04) · [书店转角照片](https://fitzrovianews.com/2025/10/27/licensing-application-waterstones-82-gower-street/)
- 地图作者套件的公开资产目录升级为 4。上下推拉窗、三面凸窗和阶梯山墙支持宽度、高度、朝向与离地高度。构件只写几何，使用建筑主体的碰撞。目录 1–3 的地图继续通过导入。核心路径为 `src/world/assets/architectural-frontage.js`、`src/world/maps/ucl/streetscape.js` 和 `src/world/map-package-{format,scene}.js`。
- 与 v3.1.11 干净标签对照，UCL 七条固定赛道双向共 14 次实跑，原装自行车的用时、过门数和布局均一致。46 条道路的 12,250 个采样点中，8 个点的高程或坡度随西侧平台改变。已更新 UCL 道路探针摘要和受影响的几何快照，保留历史运行时夹具与原有性能上限。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run verify:map-assets-perf` 以及资产、地图包、UCL 地图、栖霭湖和 ESM 对拍。UCL 含地形共 332,082 个三角形，535 个网格分区。Radeon 610M、Chrome 158、920 × 389 画布，四轮切图中 UCL 的帧间隔 P95 中位数从 4.70 毫秒变为 4.65 毫秒，P99 从 5.05 变为 4.90 毫秒。

## 3.1.11

- 物理、发车、复位和基准配速共用路面查询，区分铺装、碎石与草地。高架按赛线选择桥面或地面，计时门、复位和场景标记使用相同高度。地图内容包可用 `courses[].flyover` 制作连续坡道和桥面计时赛。已用原装自行车跑完 UGC 桥上与桥下的双向路线，复验两层复位以及同坐标跨层过门。深大「荔园环城耐力赛」双向完赛，沿用已发布的门宽和布局指纹。核心路径为 `src/world/{query,geometry,map-package-scene}.js`、`src/ride/physics.js` 和 `src/race/{time-trial,records}.js`。
- 栖霭湖山道在俯视地图开放路线工坊，可串联枫埠里、檐汀村、松弦里、苇汐桥和环线路段，复制 R1 并从发车区重新导入。发布路网为 `shunde2-network-v1`，房间沿用栖霭湖固定赛道。原装自行车正反向跑完西岸碎石、枫埠至檐汀及苇汐桥至松弦里三条路线，共六次完赛。檐汀闭环在两个方向均跑完三圈。路网数据和装配位于 `src/data/shunde2-road.js`、`src/world/maps/shunde2/workshop.js` 和 `src/world/seed-courses.js`。
- 共享网格生成复用三角函数与相同颜色值。与 v3.1.10 干净检出做 10 组交错冷场景构建，深大中位数由 232 降至 213 毫秒，顺峰山由 68 降至 52 毫秒。UCL 由 230 变为 231 毫秒，栖霭湖由 1287 变为 1262 毫秒。沿用栖霭湖地形与道路 Worker，以及 UCL 的障碍索引复用。四张地图的几何、资产和运行时快照沿用。
- Ryzen 9 9955HX / Radeon 610M、Chrome 158、FXAA、920 × 389 实际画布，同设备交换两个版本的测量顺序，各版每图采 8 轮。四图帧间隔中位 P95 为 4.70–5.00 毫秒，P99 为 5.00–5.45 毫秒。切图至首次油门响应的中位数按深大、UCL、顺峰山、栖霭湖顺序为 355、292、151、555 毫秒，v3.1.10 对照为 380、305、156、559 毫秒。两组浏览器进程峰值为 2437、2458 MiB，场景稳定采样阶段的 JS 堆峰值为 626 MiB。手机真机性能待验。
- `npm test` 的 23 项全部通过，另通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run verify:map-assets-perf`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-maps.mjs szu ucl shunde`、`node scripts/verify-map-packages.mjs --browser`、`node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs`、`node server/verify.mjs` 和 `node scripts/verify-four-player.mjs --shunde2 --drive`。桌面浏览器完成工坊点选、生成、复制和导入。手机单文件通过断网启动与触屏模拟。两种桌面包均由上一公开版 v3.1.10 迁移存档。与 v3.1.10 核对 24 条固定赛道的两个方向，布局、原装自行车基准影子和奖牌门槛均一致。

## 3.1.10

- 深大南海大道、立德门至白石路的街道改造。人行道上的树使用同一款石边种植花坛，沿主路保留至少 2.1 米连续通道。校门接入处补齐铺装、车道口和标线开口。原装自行车已实骑立德门的两条通道以及立业门、立言门，四处均可双向通行。
- 白石路人行天桥接入两端坡道与转向平台。用原装自行车两次从一侧坡脚骑到对侧，正反向各 133.5 米，最高 5.62 米。桥下双向通过时骑手保持地面高度。共享模型及高程查询位于 `src/world/assets/cycle-footbridge.js`，街道布局和桥面查询在 `src/world/maps/szu.js`、`src/world/maps/szu/terrain.js`。
- 地图作者套件的公开资产目录升级为 3，新增行道树花坛、校门门架、骑行天桥，继续支持目录 1、2 的地图。归档内包含参数表、模型源码和可导入的 `cycle-crossing.json`。从套件取出的示例在游戏内通过三道计时门，桥下直道用时 9.81 秒。
- 已通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm test`（23 项）、深大地图与栖霭湖回归、地图作者套件浏览器导入、地图资产几何预算、本机输入延迟及四轮切图内存检查。九条深大固定路线均实跑完赛。与 v3.1.9 干净标签核对后，仅更新深大几何、树木、碰撞探针及对应摘要。静态三角形由 439,494 增至 442,804，12,640 个道路探针中有 5 个随布局改变，赛线、旧影子、四种载具物理轨迹沿用。
- 在 Radeon 610M、Chrome 158 上用相同镜头交错测量白石路，每版每种视口采 618 帧。桌面 960 × 540 的帧间隔 P95 由 8.4 毫秒变为 8.5 毫秒，手机视口模拟 494 × 984 的 P95 均为 4.3 毫秒，P99 由 4.3 毫秒变为 8.4 毫秒。

## 3.1.9

- 移除骑行工具栏重复的「俯视地图」按钮。小地图和 M 键可打开大地图，大地图内提供「返回骑行」或「返回结算」。地图与旅行菜单、路线工坊和回放继续使用原有地图页面。桌面鼠标、键盘和手机离线版触屏模拟均已实测。
- 深大南图书馆的南馆外环向东接入中央联络道与东侧环道的既有路口，补齐 22.55 米路面。路线工坊支持双向通行和分享，新增路段追加在既有编号之后，原有种子选路次序沿用。用原装自行车实跑同一条 536.7 米路线，正反向均通过全部 10 道门。
- 主要改动位于 `src/world/maps/szu/layout.js`、`src/world/seed-courses.js` 和 `src/ui/map-controls.js`。已通过 lint、类型检查、构建、深大地图、共享资产、地图几何预算、路线工坊、ESM 对拍和本机性能检查。与 v3.1.8 干净标签逐项核对后，仅更新深大地图摘要、探针数、几何散列和运行时基线中的深大网格计数（静态三角形净增 116）。九条固定赛线、抽验种子、旧影子及树木数据一致。

## 3.1.8

- 设置中的渲染分辨率提供自动、原生和指定分辨率。原生按游戏画布的设备像素绘制。指定模式可锁定 540、720、900、1080 或 1440 像素短边，选项随窗口和屏幕方向显示对应宽高。实际 WebGL 绘制尺寸位于选择器下方，设备限制尺寸时显示原因。自动画质采样排除切图和暂停间隔。
- 旧版清晰 125% 和性能 75% 的像素预算及抗锯齿偏好继续生效。已用 3.1.7 正式桌面包与手机离线包生成备份，经 3.1.8 设置页导入，复核选中档位与实际尺寸。
- 主要改动位于 `src/data/display-resolution.js`、`src/ui/settings-dialog.js` 和 `src/ui/app.js`。已通过 lint、类型检查、构建、Radeon 610M 桌面及 Chrome 手机触屏模拟的分辨率专项、输入和全地图性能检查。桌面全屏原生为 1920 × 1080，手机全屏在 DPR 2.75 下竖屏为 1133 × 2255，横屏为 2255 × 1133。玩法和资产基线沿用。

## 3.1.7

- 从深大车站切换到 UCL 时，七条固定赛线在目的地的障碍物空间索引建好后校正。沿用骑行时的建筑、树木与街具精确判定。与 3.1.6 逐点核对了 12,250 个位置，七条赛线的门宽、弯道、参考弯速评分和切弯路径也一致。改动位于 `src/world/scene-builder.js` 和 `src/world/maps/ucl.js`。
- 在 Radeon 610M、Chrome 158、1280×720、日间快速分辨率和 FXAA 下，对 3.1.6 正式包与本版压缩构建做了八组交错冷切图。车站点选 UCL 到切图完成的中位数从 1,129 ms 降至 426 ms，到油门响应首次提交绘制从 1,143 ms 降至 448 ms。单独加计时的两次诊断中，赛线校正由 815–816 ms 降至 49–52 ms。几何、资产及玩法基线沿用。
- 正式版本统一从 `package.json` 读取。`npm version --no-git-tag-version patch` 同步锁文件、玩家下载入口与桌面存档的前序版本清单。3.1.7 可直接接续 3.1.6 桌面存档。已通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ci-scope.mjs`、`node scripts/verify-maps.mjs ucl` 和 `node scripts/verify-shunde2.mjs`。

## 3.1.6

- 统一自行车、电动自行车、越野小摩托和电动轮椅的车库。四车共用整车部件图、已装与候选配件对比和确认安装流程。每种车使用游戏内模型与自己的五个槽位，电控温度、出弯牵引、双电机分配等调校按实际配件取值。完整性能、配件说明、预算、违禁标记、四个配装槽和骑手皮肤均可在车库查看。手机竖屏选部件后滚到对应选项。
- 车库改动位于 `src/ui/{workshop-ui,workshop-layout,workshop-vehicle-view}.js` 和 `src/styles/launch-workshop.css`。`scripts/verify-browser.mjs` 覆盖四张整车图的点击命中、20 个槽位的预览与安装，以及手机英文界面中第五槽的图上入口与详细调校。已通过 `npm run lint`、`npm run typecheck`、`npm run build -- --out=dist-v2/garage-preview`、浏览器启动、完整浏览器与预算浏览器专项。桌面与手机横竖屏布局已实测，沿用原有玩法基线。

- 首次使用 3.1.6 桌面启动器时，优先从同级 3.1.5 安装目录迁移存档。两种桌面包均通过 `scripts/verify-desktop-start.mjs` 验证迁移顺序、存档隔离和启动建房。

## 3.1.5

- 正式版选用通勤骑手。相同源码的开发构建与选定的可玩预览逐字节一致（SHA-256 为 `9d0ea5879fb6…`）。已运行 `npm run build:release -- --bundle-node`，两种桌面包分别解压启动，Windows 免安装包使用内置 Node 建房。Radeon 610M、Chrome 158、1280 × 720 下，栖霭湖雨天实测 360 帧、8 次按键，动力响应 P95 为 7.1 毫秒，首个绘制帧 P95 为 7.8 毫秒，验收命令为 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`。发布前在本机运行差异选定的浏览器专项，发布页附带可下载的发行说明。

- 发车区采用深灰底、橙色选中态，一级菜单整合为发车、车库、地图与旅行、挑战与联机。自行车支持直接点整车图或部件名选槽，并排对比价格和性能，再确认安装。保留四种载具的原生调校、完整性能、配件说明、预算与违禁提示，以及每车四个配装槽。深大「双馆穿行」新增首弯导览，使用当前车辆与骑手实时绘制，退出后恢复发车画布和原有进度。入口位于 `src/ui/{launch-menus,workshop-layout,workshop-bike-view,first-turn-guide}.js`。
- 标准骑手重塑为穿日常衣着的通勤骑手，重新绘制眉眼、鼻唇和发际线。四种载具沿用座椅挂点，自行车前脚掌随踏面运动。旧标准骑手和候选橙衫骑手统一显示新默认外观，存档、幽灵与联机沿用原协议。数据及渲染入口在 `src/data/everyday-rider.cjs`、`src/ride/{everyday-rider-mesh,models,skin-animation}.js`。
- 界面与通勤骑手本地验收通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-rider-skins.mjs`、`node scripts/verify-save.mjs` 和 `node server/verify.mjs`。车库对照覆盖原有 72 个控件及信息节点、每车 8 项能力指标和 4 个配装槽，以及超预算、违禁配件、手机横竖屏和换胎到首弯的点击流程。单文件实测旧默认身份、候选身份和独立自定义皮肤在四车型的选择结果。沿用既有运行时、物理和几何基线。

- 天空和湖面倒影共用 1024 × 1024 的单通道云密度纹理。缓存沿用原先四层噪声，光照和天气仍实时更新。距离镜头 130 米以外，树冠使用较少的原有顶点，近似平坦的山道地形合并面片。近景、路面切边、碰撞几何和阴影烘焙保留原精度。涉及 `src/render/{shaders,cloud-texture,bounds,distant-detail,scene-upload,webgl-renderer}.js`。
- 固定赛线的刹车弯、官方影子和奖牌时间在首次读取时一起计算并缓存。栖霭湖山道在工作线程中沿用原算法生成道路与地形，桌面及手机离线版均从自身加载工作线程，浏览器禁用工作线程时可同步进图。涉及 `src/race/records.js`、`src/world/{scene-builder,maps/shunde2}.js`、`src/runtime.js` 和旅行入口。
- 每名骑手及其影子各自缓存姿态。转向或踩踏变化时只上传位置和法线，继续复用拓扑、顶点颜色和纹理坐标。涉及 `src/render/pose-stream.js`、`src/ride/models.js` 和帧循环。
- 有异步输出设备选择能力的浏览器提前准备 Web Audio，避免首次踩踏时同步打开设备。调低轮胎接近附着极限时的提示音，使明显侧滑的响度与轻微打滑区分开。采用原有的输入和实测 PCM 门槛。
- 桌面启动器优先迁移 3.1.4 的存档。Windows 免安装包、桌面轻量包和手机单文件沿用同一版本号。
- 以下同路段数据采自界面与骑手改版前的渲染优化验收，使用 3.1.4 与 3.1.5 当时的发行构建、Ryzen 9 9955HX / Radeon 610M、Chrome 158。栖霭湖环湖赛线固定雨天、第三人称、清晰 125% 和 FXAA，各版本每种负载交错测 3 轮，每轮记录 360 帧。单车中位平均帧率 111.8 → 125.2 FPS，P99 帧间隔 16.7 → 12.6 毫秒。四车 110.4 → 116.1 FPS，P99 均为 12.6 毫秒。六组雨天原尺寸画面的 PSNR 为 60.06–62.00 dB。另沿同一轨迹对照晴天四车的三帧，PSNR 为 57.04–60.30 dB。九组画面每组至少 99% 的像素最大通道差不超过 1/255，任一通道相差超过 8/255 的像素最多占 0.0271%。
- 单车组从页面导航至可玩首帧 1640.8 → 793.5 毫秒。旅行面板停留 1.2 秒后点选山道，至首个山道绘制帧 1054.4 → 740.2 毫秒。复测脚本为 `node scripts/compare-ride-rendering.mjs --baseline=<旧版桌面目录> --riders=<1或4> --out=<报告目录>`。

- 验证覆盖 24 条固定赛线的完整影子、刹车弯与奖牌时间，共 21,471 个影子采样与 3.1.4 相同。复验命令包括 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release:win`、`npm run verify:all -- --skip-build`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-four-player.mjs --shunde2` 和 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`。Radeon 610M 上真实按键到动力响应 P95 为 12 毫秒，到首个绘制帧为 13 毫秒。已核对手机工作线程及其同步回退、两种桌面包解压启动和旧档迁移。沿用现有运行时、物理、几何与硬件预算基线。
- 帧时、玩家输入延迟和浏览器运行内存改由本机或真机验收。发行计划的 `localPerformance` 列出本机检查。托管 CI 保留浏览器功能、静态几何预算、桌面启动和发行附件校验。Harbor 浏览器任务用 `npm ci` 安装锁定的 `esbuild`。地图浏览器的帧时检查及预算在本机照常执行，沿用现有基线。通过 `npm run lint`、`npm run typecheck`、`node scripts/verify-ci-scope.mjs` 和功能模式下的 `node scripts/verify-all.mjs --skip-build --checks=harbor-browser,map-package-browser`。

## 3.1.4

- **修复首次打开车库卡顿与切屏后暂停继续卡死缺陷**：
  - `bestCourseAchievement` 改为惰性求值 `courseMedalThresholds`，仅在赛道确有对应载具历史/无收据旧成绩时才按需计算动力载具基准，同时仅在自行车界面检查涂装解锁，消除首次打开车库触发全量 72 次物理模拟导致的主线程卡顿；
  - `visibilitychange` 改经 `gameplay.setPaused`（且 `settingsOpen` 时不叠层触发）并在 `gameplay-session.js` 的 `setPaused` 中始终同步写入受控实例的暂停态，彻底修复离屏/切出再返回时「继续」按键失效的问题。关联 `src/race/{records,gameplay-session}.js`、`src/ui/{app,workshop-ui}.js` 与 `scripts/verify-personal-results.mjs`。

- **`app.js` 职责边界拆分（`race-review-ui.js`）**：将完赛分段复盘面板（`populateRaceReview`）、行车提示与出弯对比（`updateCoach`）及俯视地图单练入口/退出控制（`startSectorPractice` / `renderMapStationExtras` / `exitSectorPractice`）从 `src/ui/app.js` 独立抽取至 `src/ui/race-review-ui.js`，为后续发车区与车库功能留出充足维护余量。
- **车库全载具 4 槽自定义配装（Custom Loadouts）**：将原自行车专属固定预设升级为 **4 种载具（自行车 / 电自 / 林道小摩托 / 电动轮椅）通用 4 槽自定义配装库**（`loadoutRules` / `src/ride/loadouts.js` 开启 `// @ts-check` + JSDoc 契约），支持一键切换、实时展示当前槽位配件总价与违禁标识、自定义槽位命名（最大 16 字并自动过滤控制字符）、覆盖保存至当前槽位及单槽恢复默认配置；存档键 `szu-litchi-loadouts-1` 自动接入桌面同步与 JSON 导入导出。关联 `src/data/{parts,english-text}.js`、`src/ride/loadouts.js`、`src/ui/{workshop-loadouts,workshop-ui,app}.js`、`src/styles/bike-workshop.css`、`src/index.html`、`scripts/verify-data.mjs` 与 `FORZERO-WORK-GUIDE.md`。
- **版本与迁移升级**：版本号升级至 `3.1.4`，桌面启动器优先迁移同级 `3.1.3` 存档，随后回退至 `3.1.2`、`3.1.1`、`3.1.0` 及更早版本。关联 `package.json`、`package-lock.json`、`scripts/build.mjs`、`server/server.mjs`、`scripts/verify-desktop-start.mjs` 与 `README.md`。
- **版本验收**：通过 `npm run lint`（`v3.1.4`，`app.js` 1435 行，`0` 未翻译 UI 标签）、`npm run typecheck`、`npm run build:release`、`npm run release:stage -- --skip-build`、`npm run release:github -- --skip-build`（导出纯净仓 `npm test` 23 项全过），以及 `verify-personal-results`、`verify-data`、`verify-deterministic-race`、`verify-save`、`verify-drafting-ai`、`verify-esm-parity`、`verify-desktop-start` 与 `verify-release-staging`（按要求跳过无显卡在线/托管浏览器测试；本机 `Node.js 安装目录` 缺少 `LICENSE` 未捆绑 Windows 便携版）。

## 3.1.3

- **AI 起步公平性与全档位固定真实配速**：收紧起步领先距离（`gridLead: [0.9, 0.5, 0.15]`），在 `rivalPaceProfile` 中保留前 `24 m` 真实 `1.0×` 起步加速（`launchDistance: 24`）并将战术冲刺延后至发车 `5.0 s` 后（`tactics.minStartSeconds: 5.0`），彻底杜绝紫牌 AI 起跑瞬移；移除全档位 AI 的改车动态缩放（`rivalBuildPace`）与领跑橡皮筋控速（`packCohesion`），使各档位 AI 严格按当前赛道与车型跑固定真实基准节奏（由玩家按路况改车去挑战固定 AI）。关联 `src/data/race.js`、`src/race/{rival-pace,rivals}.js` 与 `scripts/verify-drafting-ai.mjs`。
- **版本与迁移升级**：版本号升级至 `3.1.3`，桌面启动器优先迁移同级 `3.1.2` 存档，随后回退至 `3.1.1`、`3.1.0`、`3.0.2` 及更早版本。关联 `package.json`、`package-lock.json`、`scripts/build.mjs`、`server/server.mjs`、`scripts/verify-desktop-start.mjs` 与 `README.md`。
- **版本验收**：通过 `npm run lint`（`v3.1.3`，`app.js` 1559 行，`0` 未翻译 UI 标签）、`npm run typecheck`、`npm run build:release`、`npm run release:stage -- --skip-build`、`npm run release:github -- --skip-build`（导出仓内 23 项 `verify-all --fast` 全部通过），以及 `verify-drafting-ai`、`verify-deterministic-race`、`verify-ride-controls`、`verify-esm-parity`、`verify-data`、`verify-shunde2`、`verify-desktop-start` 与 `verify-release-staging`（按要求跳过无显卡在线/托管浏览器测试；本机 `Node.js 安装目录` 缺少 `LICENSE` 未捆绑 Windows 便携版）。

## 3.1.2

- **操控与草坪路肩平衡（方案 A + D）**：适度回调 `corneringPhysics` 倾角跨零变线阻尼与满舵推头（`flipYawRateScale: 0.72`、`saturationStart: 0.90`、`understeerSlope: 0.14`、`overLimitScrub: 2.1`），在保持 3.1.0 真实入弯挑战的同时提高连弯稳定性；新增草坪路肩 `0.42 s` 渐进缓冲（`surfacePhysics.grassShoulder`，初触草缘只受 `25%` 惩罚，持续踩草再进入满额减速）并将电自/轮椅默认草坪减速由 `8.85` 调优至 `5.20`。关联 `src/data/{ride-controls,surfaces,vehicles}.js`、`src/ride/physics.js` 与 `scripts/fixtures/ride-controls-runtime-v2.json`。
- **AI 难度、改装收益与窄道超车（方案 B + C）**：新增发车区 **「对手数量」**（`1 / 2 / 3 名对手`）选择；重校三档 AI 节奏（标准 `1.04`、强劲 `0.965`、紫牌 `0.90`），减少起步领先距离并引入目标时间防超跑封顶，修正「改车越快 AI 越强」的反向缩放（改为 40% 部分跟随）；窄道禁用横向封线、玩家靠近 `3.5 m` 内时 AI 主动微让行，侧碰改为 AI 承受更明显横向退让与掉速而玩家仅受轻度干扰，并防止 AI 在闭环终点撞上停在起点的空闲玩家车辆。关联 `src/data/race.js`、`src/race/{rivals,launch-options,time-trial}.js`、`src/ride/physics.js`、`src/index.html`、`src/ui/{app,race-options}.js` 与 `src/data/english-text.js`。
- **版本与迁移升级**：版本号升级至 `3.1.2`，桌面启动器优先迁移同级 `3.1.1` 存档，随后回退至 `3.1.0`、`3.0.2` 及更早版本。关联 `package.json`、`package-lock.json`、`scripts/build.mjs`、`server/server.mjs`、`scripts/verify-desktop-start.mjs` 与 `README.md`。
- **版本验收**：沿用并刷新 `scripts/fixtures/ride-controls-runtime-v2.json`（保留 v2.6.0 直线基线与全部 9 条自动跑圈金牌），实测通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`npm run release:stage -- --skip-build` 及全部核心离线/Node 验证（`verify-esm-parity`、`verify-ride-controls`、`verify-drafting-ai`、`verify-deterministic-race`、`verify-terrain-transition`、`verify-shunde2`、`verify-data`、`verify-maps`、`verify-map-packages`、`verify-personal-results`、`verify-save`、`verify-desktop-start`、`verify-release-staging`、`verify-ci-scope` 与 `server/verify.mjs`；按要求跳过无显卡在线/托管浏览器测试；本机 `Node.js 安装目录` 缺少 `LICENSE` 未捆绑 Windows 便携版）。

## 3.1.1

- **完赛结算、旧版记录与 AI 胜负文案修正**：移除完赛弹窗末尾的旧版成绩与「规则未核实」标签，仅展示本版本当次成绩刷新状态；奖牌弹窗旧版历史记录改以「旧版最佳 / 旧版记录 / 旧版物理 / 旧版地图 / 旧版赛道」呈现（内部档案校验契约保持不变）。修复 AI 竞速中玩家夺冠仍误显为「AI 夺冠」的问题，改为「战胜 AI · 累计 N 胜」/「战胜 AI」/「AI 赛独立成绩」。关联 `src/ui/{race-hud,medal-travel}.js` 与 `src/data/english-text.js`。
- **第三人称动态视角幅度下调与默认关闭**：大幅收敛第三人称随动倾角与拉扯幅度（`maxRoll: 0.75°`、`apexOffset: 0.85 m`、`maxElasticOffset: 0.30 m`、`motionResponse: 5.5`），并在设置中新增默认关闭的「动态视角随动」开关（防晕眩）。关联 `src/data/interface.js`、`src/render/ride-camera.js`、`src/index.html`、`src/ui/{app,settings-dialog}.js`。
- **合规环境与历史旧存档奖牌颁发规则调整**：所有合规（非违禁改装）的单人单圈正向计时赛，无论天气、车流密度、碰撞箱或风场组合，只要达成对应时间门槛均授予并统计奖牌；`bestCourseAchievement` 同步汇总当前物理修订下各合规环境的最好成绩与奖牌，并为旧版无收据存档按成绩时间补全应得奖牌显示，违禁配件与篡改收据仍严格拦截。关联 `src/race/{time-trial,personal-results,records}.js` 与 `scripts/verify-personal-results.mjs`。
- **停用无显卡托管浏览器检查与版本升级**：从 GitHub Actions PR / Release 工作流移除依赖无显卡托管运行器的浏览器 E2E 作业（`.github/workflows/{ci,release}.yml`）并同步 `scripts/verify-hygiene.mjs`。版本号升级至 `3.1.1`，桌面版优先迁移同级 `3.1.0` 存档，再回退至 `3.0.2` 及更早版本。关联 `package.json`、`package-lock.json`、`scripts/build.mjs`、`server/server.mjs`、`scripts/verify-desktop-start.mjs` 与 `README.md`。
- **版本验收**：通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`npm run release:stage -- --skip-build`，以及 `verify-ci-scope`、`verify-personal-results`、`verify-drafting-ai`、`verify-ride-controls`、`verify-data`、`verify-maps`、`verify-map-packages`、`verify-save`、`verify-desktop-start`、`verify-release-staging` 与 `server/verify.mjs`（按要求跳过无显卡在线/托管浏览器测试）。

## 3.1.0

- **核心过弯与沿墙物理（`ride-controls-v2`）**：新增倾角跨零翻身阻尼、渐进抓地饱和与超限推头阻力、循迹刹车重心转移（低倾角轻刹助入弯、高倾角重刹增滑移）、摇车踩踏脉动及边界轴向/法线切向沿墙滑动与垂直撞壁立即停刹（`deadStopImpact` / `deadStopScale`）；更新物理修订号至 `ride-controls-v2` 并保留 `2.6.6` 与 `ride-controls-v1` 的历史成绩/影子/挑战兼容识别。同步审阅并刷新物理对拍夹具至 `scripts/fixtures/ride-controls-runtime-v2.json`（保留 `v2.6.0` 课程、地形、9 条自动跑圈金牌与纯直线段 `tick < 240` 基线）。关联 `src/data/ride-controls.js`、`src/ride/physics.js`、`src/race/personal-results.js`、`src/replay/ghost.js`、`src/ui/budget-challenge-ui.js` 和 `scripts/verify-esm-parity.mjs`。
- **AI 竞速手感重做**：新增三车差异化性格（`aggressive` / `drafter` / `steady`）、非发车保护期双向碰撞冲量与车身晃动、外-内-外 Apex 走线、AI 尾流切出弹弓与单边防守走线，以及出弯回正/被超反击/末段冲刺情境技能。关联 `src/data/race.js`、`src/race/rivals.js`、`src/ride/physics.js` 和 `src/ui/app.js`。
- **夜骑盲区重构**：统一隐藏 96 m 检查点浮标、领路影子和刹车提示，改为近距离车灯反光条；接入深大与 UCL 随机夜线；按铃新增 3D 扩散声呐环、目标方向反光路桩与原生 Web Audio `StereoPannerNode` 立体声方位回声；新增入弯前 `48 m` 自动拉力路书（含碎石/下坡提示与同弯去重）及动态车灯光锥；调整夜骑与非计时 HUD 布局。关联 `src/data/modes.js`、`src/race/blind-nav.js`、`src/render/scene-upload.js`、`src/ui/audio.js`、`src/ui/mode-hud.js`、`src/ui/app.js` 和 `src/world/seed-courses.js`。
- **立体捉人（单人动态逃逸 + 联机反制 + 多图街区捉人）**：单人影子追捕按金牌、紫牌或个人最佳配速运行，深大/UCL 接入路网动态逃逸 AI（`src/race/chase-evade.js`）；所有追捕模式收紧抓捕半径并统一检查建筑视线遮挡与近身锁定读条，并将联机连续锁定采样容差调整为 `freshPoseMs: 650` / `lockSampleGapMs: 450` 以兼容低帧率渲染场景；联机 1 追 N 逃跑者新增 `4.5 s` / `22 s` 冷却的「静默滑行」反制（按 `B`/`H` 或触屏按键屏蔽周期雷达 Ping）；1v1 街区捉人扩图至深大粤海（`szu-district-chase`）与栖霭湖山道（`shunde2-district-chase`），并在联机建房界面提供街区场景选择器（默认 `ucl-district-chase`）。关联 `src/race/{chase,chase-evade,chase-contact,online-chase,district-chase}.js`、`src/data/{shared-rules,district-scenes}.cjs`、`server/{room-rules.cjs,server.mjs}`、`src/index.html` 与 `src/online/client.js`。
- **自由闪送多单与损耗**：自由校园闪送支持同时生成 3 处不重复地标任意顺序送达并实时补单，大小地图同步标注全部待送点与序号，新增碰撞（`−3 s`）与重颠簸（`−1.5 s`）损耗惩罚与冷却；定点投递与生涯复盘契约保持不变。关联 `src/data/courier-sites.js`、`src/race/courier.js`、`src/ui/{minimap,mode-hud,presentation-text,app}.js`。
- **版本与归档迁移**：版本号升级至 `3.1.0`，桌面版优先迁移同级 `3.0.2` 存档，再依次回退至 `3.0.1`、`3.0.0` 及更早版本；补充标准/便携构建与发行归档编排。关联 `package.json`、`package-lock.json`、`scripts/build.mjs`、`server/server.mjs` 和 `scripts/verify-desktop-start.mjs`。
- **输入、反馈与 CI 编排**：接入键盘两段转向、原生标准手柄（左摇杆/扳机/震动）、第三人称镜头随动、两段抓地胎噪、三款动力车型专属合成音与路面微冲击；按模块编排本地/PR/Release 验收、AudioWorklet PCM 棘轮校验及地图包性能采样。关联 `src/ui/drive-input.js`、`src/ride/{control-state,ride-feedback}.js`、`src/render/ride-camera.js`、`scripts/verification-*.mjs` 与 `.github/workflows/`。
- **版本验收**：通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`npm run release:stage -- --skip-build`，以及全量 `verify-all` 静态/地图/资产/对拍/音效/浏览器/性能检查与 `node scripts/verify-four-player.mjs`（含 `--shunde2`）联机全流程验收（更新并复核 `scripts/fixtures/ride-controls-runtime-v2.json`；本机因 `Node.js 安装目录` 缺少 `LICENSE` 未捆绑 Windows 便携压缩包）。

## 3.0.2

- 新增可直接导入的「灰岭采石场」地图包。采石场环线约 1.64 公里，高差 35 米，铺装爬坡接两道碎石发夹弯。另有 450 米全碎石下坡短计时。Release 提供独立 JSON 下载，地图作者套件也包含同一份地图。关联 `src/world/maps/packs/grey-ridge-quarry.json`。
- 公开资产目录 2 新增切石料块 `quarry-block`、木长椅 `park-bench` 和弯臂路灯 `street-lamp`。切石料块宽、深、高、朝向和碰撞可调。长椅和路灯可旋转并随地形放置。地图包继续读取目录 1。桌面版优先迁移同级 3.0.1 存档。关联 `src/data/map-authoring.js`、`src/world/assets/quarry-block.js`、`src/world/map-package-format.js` 和 `server/server.mjs`。
- 自定义骑手模型新增 44 面的 `bevel-box` 倒角盒。低档提示给完整四肢预留管件，中档恢复 2.6.6 的椭球、管和盒体建议数量，高档可自由分配图元。三档提示明确车型、左右轴、面部朝向和可动部件挂点。导入和联机继续共用 2,400 面预算及外包络校验。关联 `src/data/rider-skin-prompt.js`、`src/data/shared-rules.cjs`、`src/ride/skin-animation.js` 和 `src/core/shape.js`。
- 音频验收使用浏览器的无声输出设备，以 Web Audio 时钟采样实际 PCM。使用已打包的桌面版运行音频检查，核对路面、打滑、棘轮声、车铃和音量持久化。关联 `scripts/verify-ride-audio.mjs`。
- 发行验收按浏览器、玩法、联机与性能并行执行。云端联机持续渲染房主画面，并验证四端通信、重赛和房主地图。云端 CDP 请求使用独立的 120 秒上限，验收仍读取实际赛果、存档和性能指标。CI 支持从主分支对已存在的标签重新验收，核对标签提交与候选产物，并验证运行时代码一致。关联 `.github/workflows/`、`scripts/browser-runner.mjs` 和 `scripts/verify-all.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release:win`、`node scripts/verify-data.mjs`、`node scripts/verify-map-packages.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-shunde2.mjs` 与 `node server/verify.mjs` 的检查。Windows 便携包通过空 PATH 下的启动、3.0.1 存档迁移和建房。沿用内置地图、资产和运行时基线。

## 3.0.1

- 发车和空间查询绑定地图修订。旧地图包复盘按同一修订读取地形、路面与围挡，缺失修订可明确识别。天气抓地与本局物理步使用独立参数和状态，地图提供者负责道路、桥面与亭廊的驾驶文案。关联 `src/world/query.js`、`src/race/time-trial.js`、`src/ride/live-physics-context.js` 和 `src/ui/ride-location.js`。
- 大地形可按视野裁剪。场景网格以紧凑索引分块，切图时释放已离开的雨水网格和反射引用。真实键盘、触屏与切图性能报告分别增加帧间隔尾部、物理响应、首次绘制提交和堆内存低水位。关联 `src/render/`、`scripts/verify-player-performance.mjs` 和 `scripts/verify-performance.mjs`。
- 局域网竞速仅在本轮时间窗接收完赛，抓捕时间按房主收到事件的时刻记录。3.0.1 桌面优先迁移同级 3.0.0 存档。关联 `server/server.mjs`。
- 主分支验收汇总为 `Required checks`。发行工作流对同一份候选运行专项浏览器检查和 Windows 便携启动，发布清单记录源码提交及 SHA-256。GitHub Release 在草稿中上传并校验附件，重复执行时核对已有附件。关联 `.github/workflows/` 和 `scripts/publish-release.mjs`。
- 地图制作指南补充每周挑战接入规范，说明地图路网输入、共享种子生成、路线重建和跨客户端验收。入口位于 `FORZERO-WORK-GUIDE.md` 和 `src/world/maps/README.md`。

- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release:win`、`npm run verify:all -- --skip-build` 的 34 项回归，以及栖霭湖山道和四人联机专项。Windows 便携包通过空 PATH 的启动、3.0.0 存档迁移和开房测试。验收沿用原 24 条赛线与地图、资产、运行时基线。

## 3.0.0

- 主工作区同步至 3.0.0。移除已完成的规划文档，并同步调整 `scripts/stage-release.mjs` 的源码导出清单和发布验收用例。沿用 3.0.0 的地图与运行时基线。
- 从根目录通过 `npm run lint`、`npm run typecheck`、`npm run build:release:win` 和 `npm run verify:all -- --skip-build` 的 33 项回归。栖霭湖山道通过 `node scripts/verify-shunde2.mjs` 和 `node scripts/verify-four-player.mjs --shunde2 --network-only`。发布导出的源码副本通过 `npm test` 的 23 项检查，四个本地发行文件的 SHA-256 与正式版一致。

### 3.0.0 · 音效音量

- 设置新增 0–100% 音效音量，统一调节骑行声、内置提示音和自定义提示音。静音开关可恢复原音量，触屏点按滑轨也会保存并在刷新后读回。关联 `src/ui/audio.js` 和 `src/ui/settings-dialog.js`。
- 通过 `node scripts/verify-ride-audio.mjs`、lint、类型检查和发行构建。浏览器测得骑行声和内置及自定义车铃在 50% 时的 PCM 振幅均约为满音量的一半。验证采用既有骑行与地图基线。

- 最终候选 `7cbc3a1` 通过浏览器、存档和音量回归。独立运行 `node scripts/verify-performance.mjs --repeat-maps --route --memory`，四轮切图均在现有预算内。栖霭湖山道的 JS 堆峰值约 623 MiB。

### 3.0.0 · 手机触屏换向

- 修复手机上按住方向键再横滑至另一侧时可能失去换向的问题。触控按同一触点跟随滑动，另一指可同时保持加速。关联 `src/ui/drive-input.js`。
- `node scripts/verify-browser.mjs` 在横竖屏复验按住右转键滑至左转键、另一指保持加速、触控取消与刹停。通过 lint、类型检查、构建、Windows 发行构建和 `node scripts/verify-ride-controls.mjs`，验证采用既有骑行基线。

### 3.0.0 · 发行候选验收

- 候选源码 `1d949ab` 通过 `npm run lint`、`npm run typecheck`、`npm run build:release:win` 和 `npm run verify:all -- --skip-build` 的 33 项整版回归。地图、资产及运行时基线沿用。
- `npm run release:github -- --skip-build` 的独立源码包通过 23 项检查，发行附件的 SHA-256 与 `SHA256SUMS.txt` 一致。用 `node scripts/verify-desktop-start.mjs --portable` 验证本地 Windows 便携包在空 `PATH` 下启动、迁移并隔离存档、创建联机房间。

### 3.0.0 · 预算挑战校验

- 工坊发车和成绩导入共用五槽配装校验，缺槽、未知配件、超预算和违禁件显示相同错误。没有调校过的电助力车按五槽原厂配件发车。关联 `src/ui/budget-challenge-ui.js` 与 `src/race/budget-challenge.js`。
- 旧挑战缺少地图修订时指出所需地图 ID 和修订。档案保留原始用时、分段及各次尝试。
- 通过 `node scripts/verify-budget-challenge.mjs`、`node scripts/verify-budget-browser.mjs`、lint、类型检查及发行构建。地图与运行时基线沿用。

### 3.0.0 · 骑行界面

- 移除骑行界面及相关提示中的「自由骑行」标签。比赛和追捕期间显示对应的退出操作，完赛后可关闭成绩。旅行、地图与闪送照常可用。关联 `src/index.html`、`src/ui/mode-hud.js`、`src/ui/app.js` 与 `src/ui/settings-dialog.js`。
- 通过 lint、类型检查、构建、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-map-registration.mjs --browser` 和 `node scripts/verify-map-packages.mjs --browser`。地图与运行时基线沿用。

### 3.0.0 开发记录 — 主线构建与地图作者套件

- 版本统一为 3.0.0，沿用 `栖霭湖山道开发副本` 的栖霭湖山道、四条赛线和记录键，游戏内双语帮助列出四站直达。桌面启动器迁移旧 b7、b6、b5 安装存档，再读取 2.6.6 及更早的正式版。
- 发行构建同时生成桌面、手机和地图作者套件，暂存清单分别校验三个文件。地图作者套件公开 JSON 格式、资产参数、围挡朝向与示例性能预算。通过 `npm run build:release`、`npm run release:stage -- --skip-build`、`node scripts/verify-desktop-start.mjs`、`node scripts/verify-release-staging.mjs`、`node scripts/verify-map-packages.mjs`、lint 和类型检查。24 条既有赛线基线沿用。
- 独立作者仅根据 3.0.0 套件制作了 Alderwick Riverworks。`node scripts/verify-map-packages.mjs --browser` 用干净玩家环境验收导入、围挡、边界复位、漏门与全程过门。实测完赛 22866.36 毫秒，934 个三角面与 14 个网格分块，快渲染及 FXAA 的 SwiftShader 帧耗时 P95 为 121.0 毫秒。上坡驶出作者地图的边界时现在能正常复位。

- ESLint 的 Windows 开发用传递依赖 `cross-spawn` 从 7.0.6 更新至 7.1.2。安装锁定依赖后，`npm audit` 与 lint 通过。

### 3.0.0 · 旧影子与定点投递复盘

- 友人成绩新增复盘入口。能核实地图修订和布局的影子使用对应地形高程与投影。缺图时仍可查看原始完赛时间与分段，重新装入对应地图即可恢复走线。新导出的影子随记录保存地图与规则修订。实时影子与复盘沿用同一套复位断点判定。关联 `src/replay/ghost-replay.js`、`src/replay/pose-jump.js`、`src/ui/friend-duel.js` 与 `src/ui/map-review.js`。
- 导入已安装旧修订的影子时直接存入友人档案。友人赛按地图修订分组，只有匹配当前修订的影子可参赛。`node scripts/verify-map-packages.mjs --browser` 用发行版导入两个 Harbor 修订，实跑完赛并分别回看两份导出的影子。复验改变标题后沿用原包、缺图及重新装入、回看期间保留当前地图的围挡，以及返回内置图后的路线和碰撞。
- 友人档案同时按玩法规则分组。声明旧版或未知规则的影子仍可回看原始分段，档案会显示分组原因。未声明规则的旧格式保留原有对战条件和单独分组。发行版浏览器用同一份 Harbor 完赛导出复验了当前、旧版、未知及缺省规则四种导入。
- 发车区可选择定点投递，沿用剧情投递的玩法会话和原有闪送判定。完成后可按当前档案查看本次走线与「已送达」标记。关联 `src/ui/courier-activity.js`、`src/race/courier.js` 与 `src/replay/courier-replay.js`。
- 复盘进度条用比例定位到原始用时。Chrome 回归确认拖至末端会显示当刻的送达标记，原始毫秒和分段数值保持一致。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-legacy-replay.mjs`、`node scripts/verify-map-registration.mjs --browser`、`node scripts/verify-replay-record.mjs`、`node scripts/verify-career.mjs`、`node scripts/verify-deterministic-race.mjs` 和 `node scripts/verify-shunde2.mjs`。旧格式 0.500 米离地样本按旧地图还原为世界高程 5.452 米，当前地图仍为 9 米并保留围挡碰撞。浏览器验证独立和剧情投递的尝试编号及送达时刻。原运行时基线沿用。

### 3.0.0 · 个人成绩与规则修订

- 个人最佳按实际赛道布局、地图修订、车型、环境和规则分组。恢复时保留同组最好成绩与对应的原始分段，重复尝试或相互冲突的记录不会覆盖已确认成绩。旧档若无法复核，仍可在勋章面板查看原始用时和分段。相关逻辑位于 `src/race/personal-results.js`、`src/race/records.js` 与 `src/ui/save-sync.js`。
- 夜骑结算使用实际发车快照的赛道布局、地图修订、车型、环境和规则。存档沿用旧版通关次数及最佳用时，按尝试编号合并新记录。通过 `node scripts/verify-chase-blind.mjs`、lint、类型检查和构建，运行时基线沿用。
- 授牌时记录档位和原门槛。调整门槛后，既有勋章照原门槛展示，合法用时沿用同一成绩组。通过 `node scripts/verify-personal-results.mjs`、`node scripts/verify-deterministic-race.mjs`、`node scripts/verify-career.mjs`、`node scripts/verify-drafting-ai.mjs`、`node scripts/verify-save.mjs` 和 `node scripts/verify-shunde2.mjs`。原地图及运行时基线沿用。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build` 和 `npm test -- --skip-build` 的 21 项快速回归。
- `node scripts/verify-map-packages.mjs --browser` 验证地图包更新后，同一路线的旧修订用时和分段仍可读，新修订使用独立的成绩组。旧存档最后一段早于完赛用时的原始记录也可继续查看。
- `node scripts/verify-browser.mjs` 验证桌面安装先恢复新修订、先恢复旧修订和重复导入的存档，重开后仍同时保有两个成绩组。
- 浏览器因配额限制无法回滚时，当前页面暂停正式存档和启动器待写文件的自动保存。用 `node scripts/verify-browser.mjs` 触发回滚失败及离页，核对两条写入路径都没有请求，桌面档案原样保留。通过 `node scripts/verify-save.mjs`，存档验证基线沿用。

### 3.0.0 · 生涯运行与试演档案

- 占位剧情包覆盖章节、对话、选择、结果分支和重复发通知。计时、定点闪送与旅行走同一玩法会话，节点推进及领奖凭据按原尝试编号持久化。正式和试演档案分别保存个人最佳、探索、夜骑与单人追捕成绩。
- `node scripts/verify-career.mjs` 和 `node scripts/verify-career-browser.mjs` 覆盖章节续玩、门槛、实际投递与过门、跨图、两种待写顺序及启动器重启。启动校验失败时，剧情调用方可读取拒绝原因，且没有尝试编号。待推进的已提交结果随原包版本保留分支和奖励，显式节点映射可接续旧结算。浏览器用真实过门和定点投递验收试演档的个人最佳、勋章、探索与奖励，重启后核对原归属。原课程基线沿用。

### 3.0.0 开发记录 — 地图登记与玩法会话

- `src/data/maps.cjs`、`src/world/registry.js` 与路线解析按地图修订登记能力、重建路线并复算实际几何。Harbor 测试图从旅行进入，复制并导入固定 R1，再按顺序过门完赛。原有 24 条赛线快照及栖霭湖山道成绩键保留，另加地图登记与资产验收基线。通过 `node scripts/verify-map-registration.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-shunde2.mjs`。
- `src/race/gameplay-session.js` 与 `src/ui/ride-session.js` 按尝试编号提交一次终态。夜骑在 HUD 更新前写档，联机退出后恢复原配装、环境和操控，旅行成功以目的地加载完成为准。通过 `node scripts/verify-chase-blind.mjs`、`node scripts/verify-deterministic-race.mjs`、`node scripts/verify-browser.mjs` 及 `node scripts/verify-four-player.mjs --shunde2`。

### 3.0.0 · 街区捉人复盘交换

- 每端分别记录本机世界坐标与轮次首尾校时。服务端确认正常完成两轮后，双方通过可靠通道交换对应对局与轮次的走线。提前退房时只保留本机片段，没有收到终局的一端标为赛果未确认。房间中的录制开关在开局前控制本次采样，重开后可从房间对话框选择已收录的复盘。
- 复盘保留原始本机采样时刻和校时误差。每轮分别检查证据、误差和缺口，证据不足的轨迹按本机时间查看，合计误差超出 100 毫秒时分开查看两条轨迹。关联 `src/replay/district-replay.js`、`src/online/district-replay-session.js` 和 `src/data/district-replay.js`。
- 缺发令时刻的轮次仍可从本机时间轴回看。合计校时超出容差时显示误差数值与各骑手的轨迹入口。提前退房的复盘显示实际轮次的双方角色及已确认赛果，上一局的重复终局消息不会切断新局录制。使用 `node scripts/verify-four-player.mjs --network-only --district-clock` 对照双端开关录制时的两轮角色、触发和结算，并验证关闭录制后照常重开。用 `node scripts/verify-map-registration.mjs --browser` 和 `node scripts/verify-district-replay.mjs` 核对合计误差提示、缺发令时刻及退场。运行时基线沿用。
- 双浏览器从首轮、换边和第二轮分别提前退场，逐场核对服务端的实际轮次数、角色、事件与成绩。本机都保有可用轨迹，双方未向彼此发送复盘包。通过 `node scripts/verify-four-player.mjs --network-only --district-clock`。
- 追加 WebRTC 实测：拦住赛后走线交换再让一端退场，留在房间的一端仍可立即读取两轮确认赛果和本机走线。第二轮截去发令后 5 至 8 秒的单端样本，回看提示受影响骑手和时段，画布只显示另一位骑手并将缺口两侧的走线分开。通过 `node scripts/verify-four-player.mjs --network-only --district-clock --district-replay-edges`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-district-replay.mjs` 与 `node scripts/verify-four-player.mjs --network-only`。专项覆盖双轨 40＋60 / 40＋61 毫秒边界、第二轮 102000 毫秒标记、轨迹缺段、录制关闭、重开和提前退房。两端 Chrome 各自收到两人两轮走线，局域环境的单端校时估算均低于 1 毫秒，提早退房仅保留本机片段。原运行时基线沿用。
- 通过 `node scripts/verify-four-player.mjs --network-only --district-clock`。注入不对称延迟和抖动后，首轮两条轨迹相对服务端事件的实测偏差为 1.45 和 7.35 毫秒，双轨相差 5.90 毫秒。第二轮一端主线程暂停 650 毫秒后改用本机时间，另一端仍与房间事件对齐，两轮照常结算并重开，叠加容差采用 100 毫秒。

### 3.0.0 · 街区捉人场景与房间记录

- 街区捉人的规则参数和 UCL 场景分别登记修订。出生点、区域和地图修订由场景提供，客户端用对应地图查询遮挡，房间按本局场景核对触发与撤离。两轮换边、先行时间、抓捕距离和积分沿用原规则。关联 `src/data/district-rules.cjs`、`src/data/district-scenes.cjs`、`src/race/district-chase.js` 与 `server/district-chase.cjs`。
- 服务端逐轮确认触发、撤离、抓捕、超时与退场事件，并在结算时提供对局标识、实际轮次、角色和比分。提前退场只保留已发生的轮次。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-district-chase.mjs`、`node scripts/verify-route-builder-chase.mjs`、`node server/verify.mjs`、`node scripts/verify-release-staging.mjs`、`node scripts/verify-shunde2.mjs` 和 `node scripts/verify-four-player.mjs --network-only`。新增 v2.6.6 两轮计分对照，原运行时基线沿用。专项验证了平移后的场景、指定修订遮挡以及首轮、轮间和第二轮退房。两个浏览器完成撤离、换边抓捕和重开。

### 3.0.0 开发记录 — 好友预算挑战契约

- `src/race/budget-challenge.js` 核对路线布局、环境、五槽配装、规则及原始分段。`src/ui/budget-challenge-ui.js` 接通工坊发单、异步成绩文件与重试，备份按同次尝试去重。浏览器已验证雨天杜鹃山发车、过门结算、关闭轨迹录制、重试时导出上一场和重复恢复。通过 `node scripts/verify-budget-challenge.mjs`、`npm run lint`、`npm run typecheck` 与 `npm run build`，基线沿用原值。
- `node scripts/verify-budget-browser.mjs` 在两个独立档案以 ¥400 和 ¥340 配装实际完成雨天杜鹃山，双向交换、去重、备份并重启恢复。全程关闭复盘录制。旧影子在挑战工坊提示「预算未核实」，不兼容的成绩文件提示版本，均不改变挑战排行。
- 挑战工坊先检查成绩文件的版本，再查找原挑战单。整档备份恢复遇到同一尝试的冲突时会显示尝试编号，原记录保留。两个场景均通过 `node scripts/verify-budget-browser.mjs`，存档回归和既有基线沿用。
- 通用复盘从同次计时结果取得原始用时、分段和轨迹。`node scripts/verify-replay-record.mjs` 覆盖三名骑手、轨迹缺口、分段时间、缺地图与旧格式高度。

### 3.0.0 开发记录 — 皮肤规格与准入

- 车库可复制低、中、高三档中英文造型提示词。`src/data/rider-skin-prompt.js` 按共享面数上限与图元成本计算建议配额。联机准入和客户端导入沿用共同的模型上限，原有合规模型仍可导入。中档中文与高档英文提示词生成的橙衣骑手样例通过车库文件选择、导入并应用。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run verify:fast -- --skip-build`、`node scripts/verify-browser.mjs` 与 `node scripts/verify-shunde2.mjs`。另在隔离副本把面数上限调至 1200，核对六份提示词与双端模型在 1200、1201 的准入结果。正式上限仍为 2400，运行时和地图基线沿用原值。

- 车库设置快速关闭再打开时，浏览器迟到的旧关闭事件不会让新面板失去关闭能力。发行构建的 Chrome 回归通过实际关闭事件及全屏按钮的指针操作检查。

### 3.0.0 · 骑行输入与反馈

- 键盘和触屏共用 120 Hz 转向轴。点按和长按沿用原转向上限，横拖可在起点两侧连续调节。轻点制动在首个物理步咬合，刹停后持续按住会保持原位。松开所有制动输入后，再长按可倒车。关联 `src/ui/drive-input.js`、`src/ride/control-state.js` 和 `src/ride/physics.js`。
- 车把首帧响应输入，车身倾斜继续读取物理状态。新增制动姿态、碎石颗粒声与细振、独立擦胎声。减少动态效果时取消碎石细振，第一人称沿用原相机。关联 `src/ride/ride-feedback.js`、`src/ride/models.js` 和 `src/ui/audio.js`。
- 驾驶修订为 `ride-controls-v1`。保留原运行时快照和精确的刹车前轨迹对拍。新增 v2.6.6 干湿路对照及当前修订的固定路线与完整轨迹快照。雨天杜鹃山 ¥400 配车按同一固定步输入在 30、60、120 FPS 完赛，逐步位置、朝向、速度与分段一致。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-ride-controls.mjs`、`npm test -- --skip-build`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-deterministic-race.mjs` 和 `node scripts/verify-browser.mjs`。Chrome 手机仿真覆盖横竖屏各自的紧凑和超大按钮、双指输入、手势取消、暂停恢复与另一次长按倒车。手机真机和可听路感验收待补。
- `node scripts/verify-ride-audio.mjs` 在发布构建的 Chrome Web Audio 图中读取实际 PCM。顺峰山与栖霭湖山道的碎石声随物理接触进入和退出，草地信号可区分。飞轮随踩踏或停车消音，直线点刹的擦胎声道保持安静，湿弯擦胎声随滑移增强并在回正后衰减。静音可关闭输出，减少动态效果时第一人称的相机方向与位置一致。运行时基线沿用。

## 栖霭湖山道接入记录

### 2.6.6fork · b7 — 外围连续试骑与版本整理

- 从枫埠外堤路接出约 55 米长的枫檐联络道，顺接檐汀村道。松弦街南口移到环线与苇汐桥南引道的交会处，骑手可以沿环线方向直接进街。雾楹门北侧补铺弯内空地，让返程能用更大的半径转弯。
- 在三个街区和桥头设置九块双语方向牌，标出进街、回环线和回雾楹门的方向。路网与路牌坐标见 `src/data/shunde2-road.js`，牌面使用 `src/world/assets/street-furniture.js` 的共用资产。
- 在 `package.json` 登记 fork 构建号。`scripts/build.mjs` 从同一构建号生成游戏显示、桌面和手机文件名、构建清单与服务端说明。正式打包校验已有同号文件，防止同一编号指向两个版本。桌面启动器优先寻找同级较早的 fork 存档。
- 在 Chrome 用游戏物理按「雾楹门、枫埠里、檐汀村、松弦里、苇汐桥、雾楹门」行程连续骑行，晴天和雨天各约 2.1 公里。两圈均无碰撞、驶离铺装路面或复位。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release` 和 `node scripts/verify-shunde2.mjs`。专项新增联络道和南口的进出角度检查、标牌位置检查和雾楹门内弯双向试骑。四条固定赛线及快照基线沿用原值。
- `node scripts/verify-release-staging.mjs` 验证了过期构建清单拒绝暂存及 b7 发行说明的版本范围。`node scripts/verify-desktop-start.mjs` 验证了启动器显示 b7，并优先读取同级 b6 存档。
- GitHub Release 的标签检查和附件路径使用同一构建标识。PR 源码检出与发行附件分开暂存。

### 2.6.6fork · b6 — 栖霭湖山道外围路网

- 西岸扩出枫埠里，南侧建檐汀村，东侧坡脚建松弦里。新增七条沥青和碎石支路，合计约 1.2 公里，全部通过两端的接点回到环线。支路和接点在 `src/data/shunde2-road.js`，路网沿用原有铺装、复位和导览查询。
- 可骑入的民居街区按实际墙体范围登记碰撞，房屋之间的空地保持开放。街区和绿化摆放见 `src/world/maps/shunde2/details.js`，地名和导览标签提供中英文。
- 在 Chrome 中先检查旧版西、南、东侧空地及山腰回接，再用游戏物理沿七条新路双向骑行，经过每条路入口及出口。反向试骑使用雨天。固定赛线和运行时基线沿用原快照。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release`、`node scripts/verify-shunde2.mjs` 和 `npm run verify:all -- --skip-build` 的 18 项检查。专项覆盖民居碰撞、全部支路双向通行和四车型试骑坡脚路段。通过 `node scripts/verify-four-player.mjs --shunde2`。

### 华南 · 栖霭湖山道

- 扩充苇汐桥两岸及东北、东西与南侧外围的林带、灌木、街边树列、休憩点和低层屋顶。外围景物沿道路与水岸布置，新增低层民居发射器位于 `src/world/assets/park-backdrop.js`，摆放数据位于 `src/world/maps/shunde2/details.js`。
- 苇汐桥北端修顺高程、桥栏和路缘，接入苇汐回湾、苇汐林荫街与栖霭苇园径。林荫街和园径各自接回原湖岸路网，路面覆盖、碰撞高程、复位和导览共用道路数据。关联 `src/data/shunde2-road.js` 与 `src/world/maps/shunde2.js`。
- 顶栏和旅行目的地显示「华南 · 栖霭湖山道」。四条赛线、检查点、站名、地图地标和闪送目的地使用独立的虚构名称，并提供英文。名称集中在 `src/data/shunde2-places.js`。已发现的旧闪送地标读入时映射到新名称，固定赛道沿用原布局指纹、`R1` 路线码和成绩键。
- `scripts/fixtures/runtime-baseline.json` 的四条 fork 快照仅更新赛线、检查点和赛段名称。核对原版 20 条赛线与四条 fork 赛线的长度、检查点坐标、基准配速及勋章门槛。
- 回切栖霭湖山道时复用已生成的道路和地形网格，共用碰撞索引从恢复的三角形建立。通过 `node scripts/verify-performance.mjs --repeat-maps --route --memory` 四轮性能验收。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build` 与 `npm run build:release`。Chrome 桌面发行版在雨天从北桥头直行进林荫街，并沿苇汐回湾转入湖岸路。
- 通过 `node scripts/verify-shunde2.mjs`、`npm test -- --skip-build`、`npm run verify:map-assets-perf`、`node scripts/verify-browser.mjs` 和 `node scripts/verify-four-player.mjs --shunde2`。专项覆盖四车型双向骑行、切图后地形恢复、双语名称和旧闪送发现记录。打包版验证桌面与手机的地图名、旅行和发车，以及四客户端的选图、发车与位置同步。

### 顺峰湖山公路骑行修复

- 修平盘山折返一号内侧的路基，两段柏油路之间按实际高程过渡，修复接缝穿模与骑行卡住的问题。路基铺设和高度查询见 `src/world/maps/shunde2.js` 与 `src/data/shunde2-road.js`，内侧护栏缩短约 12 米以开放草地通道。
- 南侧草坡可越野通行，悬崖保护按实际落差触发。平滑湖岸距离的远近切换，消除草地上的隐形台阶。
- 在地图外围和山脚补上远景树群、低丘与东侧低层街区。`src/world/maps/shunde2/details.js` 定义摆放参数，远景使用纯视觉网格。
- 通过 `node scripts/verify-shunde2.mjs`，覆盖四车型双向穿过折返弯和跨过原草坡阻挡位置、护栏碰撞与实际落崖复位。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release` 和 `npm run verify:all -- --skip-build` 的 18 项检查。四轮地图跑线达到帧耗时与内存预算，沿用 24 条运行时课程基线和原版地图及资产快照。
- Chrome 中使用桌面发行版的键盘输入，从反馈位置双向骑过折返弯，并沿南侧草坡上行越过原阻挡点。`node scripts/verify-four-player.mjs --shunde2` 通过新图四人选图、发车、位置与进度同步。

### 上游同步记录

- 本地 fork 同步至上游 `v2.6.6`（`031cf5e`），界面显示 `2.6.6fork · b5`。保留新版的桌面存档迁移、路线工坊和 UCL 街区捉人。
- 顺峰湖山公路在 `src/world/maps/shunde2.js` 注册 `buildScene`，用 `emitTerrain()` 将山体和路基交给新版共享地形索引。桥面与赛线沿用原骑行标高，碰撞和镜头可查询实绘地形。
- 与 2.6.5 fork 逐项对比，八组网格哈希以及四条赛线的布局指纹、检查点、`R1` 路线码和 `shunde2-loop-3:` 成绩键均一致。24 条课程快照及上游原版地图和资产基线沿用现有值。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release`、`node scripts/verify-shunde2.mjs` 和 `npm run verify:all -- --skip-build` 的 18 项检查。专项验证实绘地形采样和切图隔离，Chrome 验证桌面与手机发车及四张地图的性能。
- 通过 `node scripts/verify-four-player.mjs --shunde2`。四客户端选择顺峰湖山公路的青云湖环线，同房发车并同步位置与进度。

## 2.6.6 — 共享地形碰撞、第一人称与 UCL 街区捉人

- 深大、UCL 和顺峰山统一登记 `buildScene`，用 `emitTerrain()` 绘制实体地形。场景构建时按实际三角形建立共享索引，供车辆碰撞和镜头避让读取。顺峰山的分块山体也走同一入口。新图可直接用网格提供骑行标高。关联 `src/world/geometry.js`、`src/world/scene-builder.js`、`src/world/collision-index.js`、`src/world/mesh-surface.js` 与 `src/world/query.js`，接入示例见 `src/world/maps/README.md`。
- 第一人称镜头提高 12 至 14 厘米。自行车、电动自行车、越野小摩托和电动轮椅的镜头相对骑手位置分别为 1.78、1.72、1.82 和 1.42 米。关联 `src/data/interface.js`。
- 回归覆盖新图网格支撑、坡脚阻挡与倒车、镜头避让、切图地形索引和三图四车型的横竖屏 1P 高度。通过 `npm run build`、`npm run lint`、`npm run typecheck` 和 `npm run verify:all -- --skip-build` 的 18 项检查。沿用 v2.6.0 运行时基线和现有地图及资产快照。

- 修复崖脚上坡误触发「冲出山路」并复位到高处，以及沿边滑动进入危险区时漏判的问题。直接移动、滑动和碰撞推挤共用落点判定，草地连续陡坡受上行坡度限制。共用三角网格查询向碰撞和镜头提供实际绘制的地形高度，自由骑行复位时立即刷新显示姿态。关联 `src/ride/physics.js`、`src/world/mesh-surface.js`、`src/world/query.js`、`src/render/ride-camera.js` 与 `src/race/time-trial.js`。
- 顺峰山回归覆盖四车型崖脚停车和倒车、实际山路落崖加 2 秒、路肩山体阻挡及二、三人称镜头避让。独立测试地图验证了共享网格查询的阻挡与倒车。通过 `npm run build`、`npm run lint`、`npm run typecheck` 和 `npm run verify:all -- --skip-build` 的 18 项检查。沿用 v2.6.0 运行时基线和现有地图快照。

- 修复骑手皮肤轻微旋转时被误判为超尺寸的问题。客户端和联机服务端共用椭球和方盒按渲染角度计算的包围盒，头部实际最大跨度上限为 0.56 米。中英文 AI 提示词补充旋转顺序、弧度和头部跨度的例子。关联 `src/data/shared-rules.cjs`、`src/ride/rider-skin.js`、`server/server.mjs` 与 `src/data/rider-skin-prompt.js`。
- 回归验证半径 0.20 米的圆头倾斜 0.05 弧度仍可导入和联机同步，实际超限的旋转方头仍被拒绝。GPT-5.6-Luna 按中文提示词首次生成的样例通过本地注册和联机同步。通过 `npm run build`、`npm run lint`、`npm run typecheck` 与 `npm run verify:all -- --skip-build` 的 18 项检查。沿用 v2.6.0 运行时基线和现有地图快照。

- 联机新增 UCL「街区捉人 · 1 对 1」试跑赛制。跑者先行 4 秒，经过任一触发区后可从两个出口择一撤离。触发地点只向猎手提示 3 秒，近距离无遮挡才显示对手，6 米内可抓捕。每轮 85 秒，两轮换边各计一分。关联 `src/data/shared-rules.cjs`、`src/race/district-chase.js`、`src/online/client.js`、`src/ui/minimap.js` 与 `server/district-chase.cjs`。
- 双端 Chrome 验证了地图的公共目标、短暂提示、撤离、抓捕、换边和重开。无干扰的游戏物理试骑分别用时约 38 秒和 44 秒。通过 `npm run build`、`npm run lint`、`npm run typecheck` 与 `npm run verify:all -- --skip-build` 的 18 项检查，并核对了桌面发行 ZIP 的房规模块。沿用 v2.6.0 运行时基线和现有地图快照。

- 移除 UCL 俯视地图的「标出 UCLH 路线」按钮与辅助走线，将俯视地图的画布事件、缩放和走线对比统一接入地图控制模块。关联 `src/ui/map-controls.js`、`src/ui/minimap.js` 与 `src/world/maps/ucl.js`。
- 深大与 UCL 路线工坊的单条长度上限从 1080 米和 1280 米统一提高到 3000 米，道路段数上限从 32 提高到 64。客户端与联机服务端共用 1024 字符的 R1 分享码上限。关联 `src/data/shared-rules.cjs`、`src/world/route-builder.js`、`src/world/seed-courses.js`、`src/ui/seed-dialog.js` 与 `server/route-rules.cjs`。
- 通过 `npm run build`、`npm run lint`、`npm run typecheck` 和 `npm run verify:all -- --skip-build` 的 18 项全量检查。Chrome 验证了 UCL 约 2.77 公里的路线码粘贴导入与发车，服务端验证了深大 64 段道路路线建房。覆盖距离、段数和路线码超限，沿用 v2.6.0 运行时基线及现有地图快照。

- 桌面版从 2.6.5 升级时，优先迁移同版本的匹配包型存档。两种 2.6.5 存档都损坏时继续尝试 2.6.4。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`node scripts/verify-save.mjs` 与 `node scripts/verify-desktop-start.mjs`，核对了轻量版和 Windows 免安装版的存档继承顺序与损坏回退。

## 2.6.5fork · b5 — 顺峰湖山公路同步至 2.6.5

- 从上游 `v2.6.5`（`1f57d95`）更新本地 fork，界面显示 `2.6.5fork · b5`。桌面启动器识别带 fork 后缀的标题，并按上游 2.6.5 的版本号查找和迁移存档。
- 将 `src/world/maps/shunde2.js` 及其路网、四条赛线、碎石、护栏、牌坊、双鲤和远景挂接到新版。桌面与手机可经旅行进入新图，并使用导览、勋章和计时。原版顺峰山公园独立提供。
- 客户端和服务端接受新图的固定赛道代码和联机路线。新图保留 `shunde2-loop-3:` 成绩前缀，并接入上游按环境记录的成绩与影子规则。核心路径为 `src/data/shared-rules.cjs`、`src/race/route-code.js`、`src/race/records.js`、`src/online/client.js` 和 `server/route-rules.cjs`。
- `scripts/fixtures/runtime-baseline.json` 在上游 20 条课程快照后追加 b5 的 4 条课程，共 24 条。运行时对拍逐项吻合，原版地图和资产基线与上游一致。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release`、`node scripts/verify-shunde2.mjs` 和 `npm run verify:all -- --skip-build` 的 18 项检查。Chrome 验证桌面与手机的旅行、导览和发车，以及四张地图的循环切换、帧时延和内存。
- 通过 `node scripts/verify-four-player.mjs --shunde2`。四客户端在同一房间选择顺峰湖山公路的青云湖环线，完成发车与位置同步。

## 2.6.5 — 桌面存档跨端口与浏览器恢复

- 桌面启动器在同一安装的 `save/player-data.pending.json` 持久化待写个人进度。桌面导入等启动器确认后再显示成功，旧正式保存响应挂起时仍可登记新进度。换端口或浏览器配置重开时先合并待写进度，正式保存完成后按修订清理。关联 `src/ui/save-sync.js`、`src/data/interface.js` 与 `server/server.mjs`。
- 桌面版优先迁移同级的 2.6.4 存档，同版本优先匹配当前安装包型，两份 2.6.4 存档都损坏时尝试 2.6.3。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release` 和 `npm run verify:all -- --skip-build` 的 18 项检查。真实 Chrome 验证了在正式存档仍为 2 单、旧响应挂起时导入 134 单，关闭页面并换端口或使用全新浏览器上下文后恢复 134 单并补写正式存档。覆盖旧修订回执、失败重试及后续 135 单的正常恢复。沿用 v2.6.0 运行时基线。

## 2.6.4 — 竞速环境、桌面存档与联机发车修复

- 计时、区间单练、夜骑盲区和单人影子追捕在倒计时或发车时冻结天气、风速风向、阵风模式与种子、车流和碰撞。赛中调整设置在下一场生效，物理与完赛记录使用同一份环境。关联 `src/world/ride-environment.js`、`src/world/environment.js`、`src/race/time-trial.js` 与 `src/ride/physics.js`。
- 个人最佳和成绩影子按赛道、车型及环境保存和读取。好友排行榜按布局与环境分组，导入及发车均校验条件。条件不同或无法核实的旧影子仍可归档，历史成绩与已获勋章保留。关联 `src/race/environment-key.js`、`src/race/records.js`、`src/replay/ghost.js`、`src/ui/friend-duel.js` 与 `src/ui/save-sync.js`。
- 桌面版在浏览器内保留尚未确认写入的个人进度修订。关闭重开会合并磁盘与待写内容并续写，旧响应只能确认它对应的修订。桌面服务在提交时复核磁盘版本，过期写入收到冲突后由当前页面合并重试。关联 `src/core/desktop-save-journal.js`、`src/ui/save-sync.js` 与 `server/server.mjs`。
- 调校到期、最后一人就绪、跳过调校等路径在创建正式轮次前统一复核在线人数。捉人轮同时要求有效的猎手与逃跑者。等待重连后可继续，宽限期结束仍不足两人时取消待发车轮次，已完成轮次照常计分。关联 `server/room-rules.cjs`、`server/server.mjs` 与 `src/online/client.js`。
- 设置相符时，好友对战可沿用影子记录的联机车流和阵风种子。实际车流、风况及成绩使用相同的完整环境标识。同场多影子对战仍要求种子与其余环境条件一致。关联 `src/race/environment-key.js`、`src/race/time-trial.js`、`src/world/traffic.js` 与 `src/ui/friend-duel.js`。
- 桌面版优先迁移同级的 2.6.3 存档，同版本按当前安装包型优先匹配。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release` 与 `npm run verify:all -- --skip-build` 的 18 项检查，另通过 `node scripts/verify-four-player.mjs --drive` 四端实骑。真实 Chrome 验证了旧响应挂起或迟到时，导入的 134 单关页重开后仍在并成功补写到磁盘。服务端验证了调校掉线、重连、预算暂停和只剩一人时的轮次及成绩。环境验收覆盖赛中从无风改为 15 m/s、下一场采用设置、联机种子重放、条件不符时拒绝发车以及旧影子归档。沿用 v2.6.0 运行时基线和原有地图快照。

## 2.6.3 — 统一骑行界面与玩法提示

- 驾驶仪表跨车型和玩法保持同一位置。计时、校园闪送、影子追捕、联机捉人共用左上状态区，导航、警告、检查点反馈和夜骑提示各有位置。漏过检查点和回归赛道的提示可与下一站同时显示，手机横竖屏沿用相同的信息顺序。关联 `src/index.html` 与 `src/styles/hud-compact.css`。
- 玩法提供计时、任务、警告和阶段提示的显示状态，`src/ui/scene-hud.js` 统一控制显隐和内容。切换玩法清除前一模式的提示，开关俯视地图沿用当前的倒计时、暂停或结算状态。关联 `src/ui/race-hud.js`、`src/ui/mode-hud.js` 与 `src/ui/map-controls.js`。
- 桌面版优先迁移同级的 2.6.2 存档，按当前安装包型匹配，并在存档损坏时继续尝试可用备份。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release` 与 `npm run verify:all -- --skip-build` 的 18 项检查。覆盖计时、闪送、追捕和夜骑的切换，地图开关与暂停提示，四种手机尺寸下 150% 缩放，以及真实联机捉人和离房清理。运行时快照基线沿用已发布 v2.6.0。

## 2.6.2 — 统一驾驶 HUD 与坡度读数

- 统一四种车型的驾驶 HUD。速度、路面、坡度和道路名使用固定位置，坡度从当前骑行世界查询读取。风况并入驾驶状态区，与积水、尾流及自行车骑姿共用提示样式。手机紧凑布局允许状态并存，夜骑按触屏或键盘显示摇铃提示。关联 `src/ui/hud-controls.js`、`src/ui/app.js`、`src/ui/mode-hud.js` 与 `src/styles/hud-compact.css`。
- 桌面版优先迁移同级的 2.6.1 存档，同版本优先匹配当前安装包型。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release` 与 `npm run verify:all -- --skip-build` 的 18 项检查。浏览器覆盖四车型真实正负坡度、平路、自由与计时的共用路况，以及四种手机尺寸下 150% 缩放的驾驶信息和夜骑触控。四人联机、存档迁移和性能验证通过，沿用已发布 v2.6.0 的运行时基线。

## 2.6.1 — 地形断层与桥面通行修复

- 共享骑行物理在贴地前沿位移检测向上的地形断层。超过 0.40 米的单级断面触发减速和沿边滑移，连续坡面按细分高度样本判断。斜向避让和车辆接触推挤也检查过渡，重叠的桥面与地面分别取高。关联 `src/ride/physics.js`、`src/ride/terrain-transition.js` 与 `src/data/surfaces.js`。
- 高地上恰好 0.40 米的台阶可以通过，桥面埋入地面时按地面高度判断断层。`node scripts/verify-terrain-transition.mjs` 纳入快速和全量检查，覆盖四车型、倒车、斜撞、落崖、连续陡坡、窄脊、桥面分层和车辆推挤。深大立交和顺峰山三条捷径通过实际移动探针。
- 桌面版优先迁移同级 2.6.0 存档。同版本优先读取与当前安装包型匹配的存档。关联 `server/server.mjs`、`scripts/verify-save.mjs` 与 `scripts/verify-desktop-start.mjs`。

- 日常运行时对拍从入库快照读取参考值。快照从已发布 v2.6.0（`7d86888`）采集，与 v2.5.7 核对了 20 条赛道、3 张地图、9 次固定跑圈和四车型轨迹。关联 `scripts/verify-esm-parity.mjs`、`scripts/verify-all.mjs` 与 `scripts/fixtures/runtime-baseline.json`。
- 通过 `npm run build`、`npm run lint`、`npm run typecheck`、`npm run build:release -- --bundle-node` 和 `npm run verify:all -- --skip-build` 的 18 项检查，覆盖地图、资产、确定性、桌面和手机浏览器、四人联机与性能。用 `node scripts/verify-desktop-start.mjs --portable` 验证解压后的免安装包在空 `PATH` 下启动、迁移存档和建房。沿用地图、资产和性能基线，运行时对拍使用上述 v2.6.0 快照。

## 2.6.0 — 动力车五槽改装与预算策略

- 越野小摩托增加制动分配与出弯牵引，电自增加车架几何与超频回收，轮椅增加制动响应与双电机分配。新增槽位各提供 ¥0 原厂件和两种合法取舍。现有配件价格与违禁清单沿用，动力火箭继续独立计算。关联 `src/data/parts.js`、`src/data/tuning-190.cjs` 与 `src/ride/physics.js`。
- 三种动力车的 ¥700 档分别允许 272、270 和 301 套合法搭配，均少于全目录的 432 套。穷举三车型的 ¥400 与 ¥700 合法配装，比较无风干直道、雨地带刹转向和短陡坡，六组均无同时在三个工况领先的构筑。动力二手光头胎的铺装加成收敛至 1.5%、滚阻系数 0.94，保留廉价干地定位与原雨地代价。
- 车库按配件目录显示槽位，沿用通用数值、预算高亮和发车锁定。2.5.7 桌面存档可迁移，历史三槽配装读取为新增槽位的原厂件。联机升级到协议 v4，采用同一套五槽核价、技能效果和发车配置。关联 `src/ui/workshop-ui.js`、`server/server.mjs` 与 `server/verify.mjs`。

- 调整自行车二手光头胎、各车型二手轻框和电自合法电控。电自新国标原厂保留 ¥0、25 km/h 与原草地表现，标准、强扭、平顺电控的铺装上限为 45、42、42 km/h。价格表与违禁规则沿用现有配置。关联 `src/data/parts.js`。
- 自行车火箭收敛冲刺峰值并提高消耗。三种动力车型的火箭改为技能键触发，爆发 2 秒、冷却 8 秒，替代原主动技能。HUD 显示就绪、爆发与冷却，持续按键、发车倒计时和返场均按同一计时规则处理。关联 `src/data/vehicle-skills.js`、`src/ride/physics.js`、`src/race/time-trial.js` 和 `src/ui/hud-controls.js`。
- 车库能力栏增加雨地抓地、雨地带刹抓地与雨地直线制动，按同车型原厂在无积水湿铺装下的表现比较。自行车原越野湿地综合项改为草地表现。关联 `src/ui/workshop-ui.js`、`src/ride/vehicles.js` 和 `scripts/verify-browser.mjs`。
- 平衡改动通过 `npm run verify:all -- --skip-build` 的 17 项检查。雨地面板完成后重跑 `npm run build`、`npm run lint`、`npm run typecheck`、`npm run verify:fast -- --skip-build` 与 `node scripts/verify-browser.mjs`。车库选装及 Shift 火箭烟测通过，面板接入前后的干地、雨地与爬坡物理对照一致。沿用地图、资产、物理与性能验证基线。
- 四种车型的速度仪表统一显示实时抓地余量与技能百分比。抓地余量沿用各车型当下的横向转向极限，包含路面、雨地、带刹和甩尾修正。车库将六项同口径能力放在相同位置，后接车型特色项。关联 `src/ride/physics.js`、`src/ui/hud-controls.js` 与 `src/ui/workshop-ui.js`。
- 仪表和车库统一通过 `npm run build`、`npm run lint`、`npm run typecheck`、`npm run verify:fast -- --skip-build`、`node scripts/verify-deterministic-race.mjs` 与 `node scripts/verify-browser.mjs`。浏览器覆盖四车型转向读数、车库顺序和三个手机尺寸的仪表布局。沿用现有验证基线。
- 2.6.0 通过 `npm run lint`、`npm run typecheck`、`npm run build:release` 与 `npm run verify:all -- --skip-build` 的 17 项检查，覆盖桌面和手机五槽、联机过预算及旧协议拒绝、四人 WebRTC、存档迁移和性能。沿用现有地图、资产、原厂物理及性能基线。

## 2.5.7 — 桌面存档恢复与联机比赛修复

- 同一桌面安装写盘失败后，重开会保留有效的更快个人最佳，以及尚待写盘的手动导入成绩。临时写入失败会在设置中提示并重试。采集存档时一次枚举安装内的存储键。关联 `src/ui/save-sync.js`、`src/core/browser-storage.js` 和 `scripts/verify-browser.mjs`。
- 普通联机赛通过姿态包同步有效赛程，可区分同一位置的不同圈次。旧客户端继续使用原姿态包，多圈进度不足时暂缓显示实时名次。房间连续换线时只采用最新路线，服务端拒绝针对过期路线发出的准备和发车请求。关联 `src/online/client.js`、`server/server.mjs` 和 `scripts/verify-four-player.mjs`。
- 联机捉人按本轮退赛记录计算存活人数，退赛骑手从雷达和拦截候选中移除。关联 `src/race/online-chase.js`、`src/ui/mode-hud.js` 和 `scripts/verify-route-builder-chase.mjs`。
- 桌面版优先从同级 2.5.6 轻量版或 Windows 免安装版迁移存档，同版本优先匹配当前包型。关联 `server/server.mjs`、`scripts/verify-save.mjs` 和 `scripts/verify-desktop-start.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release -- --bundle-node`、`npm run verify:all -- --skip-build` 的 17 项检查及 `node scripts/verify-four-player.mjs --network-only --drive`。便携 ZIP 解压后用 `node scripts/verify-desktop-start.mjs --portable` 验证了包内 Node.js 启动、2.5.6 存档迁移与建房。地图、资产、物理和性能沿用现有基线。

## 2.5.6 — 桌面存档隔离、玩法成绩与联机修复

- 桌面版按安装实例隔离浏览器缓存和友人档案，读取该安装的磁盘快照后才开启自动保存。服务端校验写入请求的安装身份，防止旧标签页在端口复用后覆盖另一份存档。旧的无实例标记浏览器缓存原样保留，桌面恢复沿用磁盘存档和同级版本迁移。关联 `src/core/browser-storage.js`、`src/ui/save-sync.js`、`src/replay/ghost.js` 和 `server/server.mjs`。
- 从同级 2.5.4 升级时优先读取上一版存档，并支持 Windows 免安装版和轻量版的解压目录名。关联 `scripts/verify-save.mjs` 和 `scripts/verify-desktop-start.mjs`。
- 影子追捕和夜骑盲区的进度进入备份和桌面存档，最佳成绩按方向、圈数和车型记录。导入写入失败时回滚本次已写入的个人数据。关联 `src/ui/save-sync.js`、`src/race/chase.js` 和 `src/race/blind-nav.js`。
- 耐力赛分段单练只展示该段的完赛结果。普通联机赛按房间规则发车，实时排名使用远端姿态的 X/Z 坐标。关联 `src/race/race-review.js`、`src/race/launch-options.js`、`src/ui/app.js` 和 `src/online/client.js`。
- 手机预览默认从当前构建清单选取并校验 HTML。GitHub 导出在候选源码的隔离副本完成依赖安装和测试，通过后再替换旧导出。关联 `scripts/serve-phone.mjs`、`scripts/stage-release.mjs` 和 `scripts/verify-release-staging.mjs`。
- 耐力单练的浏览器验收通过固定物理步进完成骑行，完赛后仍检查三次实际游戏帧更新，避免托管 CI 的渲染帧率触发自动暂停。2.5.5 标签的发布流程在浏览器验收失败后停止，本版接续发行。关联 `scripts/verify-browser.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release` 和 `npm run verify:all -- --skip-build` 的 17 项检查。Chrome 覆盖同端口双安装、导入写入失败及回滚失败、耐力单练实骑、联机预选追捕后的发车与实时排名。隔离导出通过 12 项快速检查，桌面 ZIP 和手机 HTML 的 SHA-256 一致。沿用原有基线。
- 移除未接入当前验证流程的旧版桌面验收脚本 `server/browser.mjs`、`server/browser-mock.js` 和 `server/verify-version-folder.mjs`，归档历史性能采样报告。通过 `npm run build`（临时输出）、`npm run typecheck`、`npm run verify:hygiene` 和 `npm test -- --skip-build`。正式基线校验值一致。

## 2.5.4 — 联机复赛、存档兼容与发布验收

- CI 的四客户端联机验收完成场景初始化后暂停持续绘制，覆盖实际 WebRTC、骑行状态、重连和 BO1 复赛。桌面与手机浏览器验收继续覆盖完整渲染。关联 `scripts/verify-four-player.mjs` 和 `.github/workflows/ci.yml`。
- 验收结束时通过 DevTools 关闭 Chrome，等待进程退出后再清理临时配置目录。关联 `scripts/browser-runner.mjs`。

- 联机比赛和轮次分别使用服务端身份。BO1 结算后，同一房间可以连续开跑同一赛道，旧轮次的完赛请求会被拒绝。浏览器联机验收覆盖只改天气的复赛。关联 `server/room-rules.cjs`、`server/server.mjs`、`src/online/client.js` 和 `scripts/verify-four-player.mjs`。
- 桌面端按版本查找轻量版和 Windows 便携版的解压目录，同版本优先匹配当前包型。实例按规范化后的存档位置识别。关联 `server/server.mjs`、`scripts/verify-save.mjs` 和 `scripts/verify-desktop-start.mjs`。
- 备份包含自定义骑手皮肤库，并兼容从旧备份的驾驶员记录恢复内嵌模型。友人影子档案超限时，导出和自动存档回退到可导入的个人存档并提示，桌面端保留已保存的友人档案。友人对战列表复用导入时的路线布局校验，支持重玩青云湖等固定赛道变体。关联 `src/ui/save-sync.js`、`src/ride/rider-skin.js`、`src/ride/vehicles.js`、`src/replay/ghost.js` 和 `src/ui/friend-duel.js`。
- 手机验收和发行暂存按本次构建清单取文件，校验文件内容，手机文件缺失直接失败。Pages 和 Release 等同一提交的 CI 通过后运行，Release 从暂存的 Windows ZIP 解压，使用包内 Node.js 验收启动和建房。关联 `scripts/build.mjs`、`scripts/build-manifest.mjs`、`scripts/stage-release.mjs`、`scripts/verify-browser.mjs` 和 `.github/workflows/`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release:win`、`npm run release:stage -- --skip-build`、`npm run verify:all -- --skip-build` 的 17 项检查和 `actionlint`。从暂存 ZIP 解压后以空 `PATH` 运行 `node scripts/verify-desktop-start.mjs --portable`，验证存档迁移、双安装隔离与建房。地图、资产、物理及性能沿用现有基线。
- 手机 HUD 布局验收通过游戏的固定物理步进完成发车倒计时，覆盖原有的引导、触控和相机布局断言。通过 `node scripts/verify-browser.mjs`、`npm run lint` 和 `npm run typecheck`。地图、资产和物理基线沿用原有数据。
- `scripts/verify-hygiene.mjs` 报告 `src/ui/app.js` 行数，超过 1700 行时给出职责边界审阅提示并继续执行校验。同步开发指导、工作指南、贡献说明和 PR 模板。通过 `npm run lint`、`npm run typecheck` 和 `npm test`，并验证 1700 行、1701 行及提示后触发其他校验错误的行为。沿用现有基线。

## 2.5.3 — 存档、工坊影子、联机轮换与发行修复

- 导入备份时刷新受影响的个人最佳缓存，并在返回自由骑行或重新发车时应用恢复的车辆配置，保持当局配件和发车资格一致。关联 `src/ui/save-sync.js`、`src/race/time-trial.js` 和 `src/ui/workshop-ui.js`。
- 路线工坊影子随文件保存 R1 路线码。导入时重建路线并校验地图、赛道、方向与圈数、布局及检查点数量，支持在友人对战列表重玩。关联 `src/replay/ghost.js` 和 `src/ui/friend-duel.js`。
- 联机捉人由服务端从在房玩家中轮换捉人者，比分结算保留离场记录。轮间预告读取服务端房间状态。关联 `server/room-rules.cjs`、`server/server.mjs` 和 `src/race/online-chase.js`。
- GitHub 导出在独立暂存目录完成校验，只替换内容完整的旧导出。当前版本性能检查独立运行并对帧耗时、JS 堆和浏览器进程内存设立上限，历史对比通过显式参数启用。关联 `scripts/stage-release.mjs` 和 `scripts/verify-performance.mjs`。
- Windows 便携包要求提供完整的 Node.js 许可。发行工作流校验官方 Windows x64 归档的 SHA-256 后从同一归档取用二进制和许可。桌面启动器优先迁移同级 2.5.2 存档。关联 `scripts/build.mjs`、`.github/workflows/release.yml` 和 `server/server.mjs`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release:win`、`npm run verify:fast -- --skip-build`、导出源码树内的 `npm test` 与 `npm run verify:all -- --skip-build`。核对附件 SHA-256、官方 Node.js 许可及空 `PATH` 建房。地图、资产、物理和历史性能基线沿用原有数据。

## 2.5.2 — Windows 免安装便携 Node.js 运行时发行包

- **自定义导入角色四肢动态联动（兼容无四肢/Q 版角色）**：新增 `// @ts-check` 契约模块 [src/ride/skin-animation.js](src/ride/skin-animation.js) 并接入 [src/ride/models.js](src/ride/models.js)、[src/ui/app.js](src/ui/app.js) 与 [src/data/rider-skin-prompt.js](src/data/rider-skin-prompt.js)；依据 `anchor`（`leftHand`/`rightHand`/`leftFoot`/`rightFoot`）及兜底四肢命名自动识别左右臂与左右腿，骑行自行车时恢复曲柄脚踏旋转并驱动腿脚自适应踩踏、手臂/手随车把转向，电自与越野小摩托同步驱动手臂随车把转向；未标四肢或无四肢角色与耳/尾配饰保持原样静态随车体动作，协议 `schemaVersion` 与 `skinSpecHash` 保持兼容，并在 [scripts/verify-data.mjs](scripts/verify-data.mjs) 新增四肢与无肢模型探针校验。
- **新增内置 Node.js 的 Windows 免安装完整版**：[scripts/deterministic-zip.mjs](scripts/deterministic-zip.mjs) 支持 `zlib.crc32` 与按大文件自动切换压缩级别及外部文件条目映射；[scripts/build.mjs](scripts/build.mjs) 新增 `--bundle-node`（对应 [package.json](package.json) 的 `npm run build:release:win`），生成额外包含 `runtime/node.exe`（Node.js 22 win-x64 便携运行时）与 `runtime/NODE-LICENSE.txt` 的 **`forzero-budget-windows-x64-2.5.2.zip`**，玩家解压后直接双击 `启动游戏.bat` 即可开启应用壳自动存档与房主建房，无需电脑提前安装 Node.js。
- **保持 GitHub 主干轻量无二进制**：[scripts/stage-release.mjs](scripts/stage-release.mjs) 自动识别并暂存 `forzero-budget-windows-x64-2.5.2.zip` 至 Release 附件目录，同时显式阻止 `.exe`/`.zip` 进入 `repo/` 源码树；[.github/workflows/release.yml](.github/workflows/release.yml) 切换至 `windows-latest` 执行 `npm run build:release -- --bundle-node`，在推送 `v*` 标签后自动同时上传 Windows 免安装完整版、轻量版与手机离线单文件至 GitHub Releases。
- **启动器缺失提示与离线建房防误触**：[server/start-game.bat](server/start-game.bat) 在轻量版未检测到 `node.exe` 时明确提示可改用 `forzero-budget-windows-x64-*.zip` 免装版或安装 Node.js 22+（停留 8 秒便于阅读）；[src/online/client.js](src/online/client.js) 在 `file://` 离线网页或 `*.github.io` 静态站点模式下禁用「创建房间」按钮并展示双语引导（填入 IP 仅解锁「加入房间」不再误导本地建房），同步在 [src/data/english-text.js](src/data/english-text.js) 与 [scripts/verify-data.mjs](scripts/verify-data.mjs) 补齐双语校验；版本同步升级至 `2.5.2`，`server/server.mjs` 与 `scripts/verify-save.mjs` 新增同级 `2.5.1.1` 存档优先迁移。
- 通过 `npm run typecheck`、`npm run lint`、`npm run build:release:win`、无系统 Node 环境（清空 `PATH` 仅运行解压包内 `runtime\node.exe`）建房实测、`npm run verify:fast -- --skip-build`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs` 与导出仓库独立校验。

## 2.5.1.1 — 联机错误双语诊断与源码直启路径修复

- **修复源码目录直接启动 `server/server.mjs` 的遗留路径报错**：[server/server.mjs](server/server.mjs) 找不到同级 `index.html` 时的回退构建路径由已移除的 `../ride-update/release/` 修正为 `../dist-v2/desktop/`，并在缺失构建产物时给出明确的中英文 `npm run build` 提示；`previousSaveFile` 新增同级 `forzero-budget-2.5.1/save/player-data.json` 优先迁移并向后兼容 `2.5.0` 及前序版本。
- **细化 `Failed to fetch` 双语联机错误提示**：[src/online/client.js](src/online/client.js) 为 `onlineRequest` 补充 HTTPS/HTTP 混合内容拦截提示、请求超时提示、本机应用壳连接失败提示（提示通过 `启动游戏.bat` 重启并放行 `127.0.0.1` 代理/防火墙）、远端房主不可达提示及 GitHub Pages / 静态站点无法直接开房的引导文案；同步在 [src/data/english-text.js](src/data/english-text.js) 补全全部 5 条新增提示的完整英文翻译，并在 [scripts/verify-data.mjs](scripts/verify-data.mjs) 增加双语断言覆盖。
- **版本升级至 `2.5.1.1`**：同步更新 `package.json`、`package-lock.json`、`scripts/build.mjs`、`src/index.html`、`server/README.md`、`README.md`、`FORZERO-WORK-GUIDE.md` 与 `scripts/verify-save.mjs`；通过 `npm run typecheck`、`npm run lint`、`npm run build:release`、`npm run verify:fast -- --skip-build`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs` 与导出仓库独立校验。

## 2.5.1-b5 — 远景与山路防护

- 北岸和东北补上街区建筑，西、南、东侧补远山。街区与山丘由 `src/world/assets/park-backdrop.js` 的标准资产生成，放在可骑行区外。
- 湖心双鲤整体放大约 66%，最高点约 21 米。南岸雨天视角仍可辨认双鲤和倒影。
- 从半山外缘补齐至太平塔登顶路和西返下坡。护栏带连续碰撞，陡坡附近越过开放路肩会触发遣返。塔前观景入口保持通行。布置和规则分别见 `src/world/maps/shunde2/details.js` 和 `src/data/shunde2-road.js`。
- 四条赛线与 b4 一致，沿用 `shunde2-loop-3:` 成绩键。新版挂接步骤见 `FORZERO-WORK-GUIDE.md`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build`、`npm run build:release` 和 `node scripts/verify-shunde2.mjs`。专项验收覆盖九处高速护栏碰撞、开放路肩遣返和山顶入口。
- 通过 `node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs`、`npm run verify:map-assets-perf` 和 `node scripts/verify-browser.mjs`。24 条赛线及原版地图基线吻合。新图有 236,852 个静态三角面，建筑和景观资产生成 1,109 个网格分块。

## 2.5.1-b4 — 双鲤跃水与混合路面

- **清理道路衔接**：将约 345 米的重合山脚绿道收进主路，移除南岸断头铺装和塔前回钩，修顺东岸短折返。岔口的道路面按轮廓合并，地形沿路缘裁切并封边，薄路基填住斜坡接缝。道路渲染与骑行路面判定共用覆盖数据。
- **加入碎石与湖岸景观**：太平山爬坡赛约 800–940 米使用碎石，西岸 U 形步道也改为碎石。南岸和桥头用低灌木、岩石和长椅组织观景位置。双鲤跃水从岸边可见，在小地图标出位置。
- **标准资产和快速迁移**：`src/world/assets/lake-sculpture.js` 统一生成双鲤、支撑和石台，在资产索引导出 `emitLeapingCarp`。`shunde2Map` 统一提供地图资料、赛道、构建和小地图。迁移清单见 `FORZERO-WORK-GUIDE.md`。
- **赛道基线**：重新生成 24 条快照中的四条 fork 赛道。原版顺峰山通过既有回归。b4 成绩使用 `shunde2-loop-3:`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs shunde`、`node scripts/verify-esm-parity.mjs` 和 `npm run verify:map-assets-perf`。浏览器复核雨天岔口、碎石 HUD 和南岸雕像视角。

## 2.5.1-b3 — 顺峰湖山公路

- 新图以「顺峰湖山公路」独立显示，保留 `shunde2` 注册键。原版顺峰山公园继续独立发车。
- **西岸与山边公路**：牌坊至西岸用两段连续弧线接顺，原 U 形路保留为步道。沿途以现有树木、岩石和长椅组成观景点，山边落坡侧加贴地护栏。
- **成绩与迁移**：四条 fork 赛道以 `shunde2-loop-2:` 重新计时，旧成绩停用。两条走西岸的赛线各缩短约 60 m，对应更新 24 条课程快照中的两条。地图布局与布置数据集中在 `src/world/maps/shunde2/`，迁移顺序记录在 `FORZERO-WORK-GUIDE.md`。
- 通过 `npm run lint`、`npm run typecheck`、`npm run build:release`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-esm-parity.mjs`、`npm run verify:map-assets-perf` 和桌面及手机浏览器验收。发行包使用 `-b3` 后缀。

### b3 前的局部精修

- **顺峰山重制版局部精修**：复用现有栏杆和长椅，沿半山环线内侧护肩加连续碰撞，封住半山入口至东坡林道的切草线。疏开西岸和半山观景处的树冠，补齐西岸地形。主路宽度变化改为渐变，拱桥两端用渐宽铺装接入主路。
- 主要改动在 `src/data/map-assets.js`、`src/world/maps/shunde2.js` 和 `scripts/verify-shunde2.mjs`。通过 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-shunde2.mjs`、`npm run verify:map-assets-perf` 和 `node scripts/verify-esm-parity.mjs`。24 条赛道通过现有基线。

## 2.5.1fork（构建 2）— 路面闪烁修复

- **修复顺峰山环湖步道与山路的路面闪烁**：山脚步道 `park2FootPath` 与环湖主路 `park2Path` 东段完全重合（344.8 m、高差 0），两套 ribbon 共面重叠导致 z-fighting。路面绘制改为单带逐顶点法线（`normalize(cross(tangent, side))`，按 ±1 站中心差分切向并做朝向连续化），弯道按曲率半径把半宽夹到 `0.95R`；新增同路径（index 差 ≥40 且中点距 <1.5 m）与跨路径（中点距 <1.1 m）重复段去重，重合步道合并为一条路面。
- **地形路堑封顶收窄到走廊混合分支**：`park2GroundHeight` 的 `cap()` 只压低 blend 高度，走廊内仍返回道路自身高程，避免相邻道路把路面压低（`verify-shunde2` 第 3 项 deck 误差回落到 0.05 m 内）；拱桥桥头补 `park2BridgeNear` 跳过地形格，桥面不再被 5 m 网格顶出。
- **构建线命名**：产物改为 `forzero-budget-2.5.1-b2.zip` 与 `forzero-budget-mobile-2.5.1-b2.html`，界面版本保持 `2.5.1fork`，存档与联机协议不变。
- 通过 `npm run lint`、`npm run typecheck`、`npm run verify:hygiene`、`node scripts/verify-shunde2.mjs`、`npm run build`、`npm run build:release`、`npm run verify:all`。

## 2.5.1fork — 与上游 2.5.1 接轨（保留顺峰山重制）

- **同步上游 2.5.1 全树**：接入 `server/` 目录迁移、`src/world/assets/` 资产库归拢（`trees`/`rail-fence`/`street-furniture`/`traffic-vehicles`/`barriers`/`lamps`/`campus-v220` 统一从 `index.js` 导出）、ESLint AST 门禁（`npm run lint`）、`npm run typecheck`、`verify-hygiene`、双平台 CI 与无头浏览器 E2E；`szu-litchi-dev/` 仅本地保留作 1.9.1.1 对拍。
- **重新移植顺峰山（重制版）**：[src/world/maps/shunde2.js](src/world/maps/shunde2.js)、[src/world/maps/shunde2/layout.js](src/world/maps/shunde2/layout.js)、[src/world/maps/shunde2/courses.js](src/world/maps/shunde2/courses.js)、[src/world/assets/park-gate.js](src/world/assets/park-gate.js)（补入资产索引）、[scripts/verify-shunde2.mjs](scripts/verify-shunde2.mjs)，并恢复 4 条赛道、10 个闪送地标、英文映射，以及 `scene-builder`/`scene-upload`/`minimap`/`app`/`map-controls`/`medal-travel`/`courier`/`records`/`physics`/`environment`/`collision-index`/`online client` 中的 shunde2 分支。
- **环境改用新资产包**：山体植被改用上游 [src/world/assets/trees.js](src/world/assets/trees.js) 的 `emitMountainTree`/`emitLowTree`（广场疏林同时使用），保留岩壁配色分带、环湖行道树、盘山近景林带与路堑碎石；顺峰山场景 42,784 → 约 27 万三角面、树木 0 → 2,326 个碰撞点。
- **性能修复**：为 `corridorBranches` 增加按道路格预存候选线段的窗口缓存（`corridorWindow`），模块导入从 11.8 s 降到 1.2 s，浏览器四开联机验收不再触发 20 s evaluate 超时；`hits` 排序补 `distance` 次级键保证基准可复现。
- **基线更新**：`scripts/fixtures/runtime-baseline.json` 的课程快照由 20 条扩到 24 条（新增 4 条 shunde2 赛道及门位/奖牌/基准时间），其余静态批次、树木与碰撞探针哈希保持不变；版本显示为 `2.5.1fork`，构建产物文件名仍按 `2.5.1`（存档与协议不变）。
- **Agent 约束同步**：[AGENTS.md](AGENTS.md) 与上游 2.5.1 逐字一致，并新增「本地增量与上游同步（fork 专属）」章节，固化顺峰山源码/挂接钩子/24 条课程基线/`2.5.1fork` 版本标识/必需门禁/本地保留目录，供后续从上游拉取新版本时逐项重挂。
- **资产与类型契约**：[src/world/assets/park-gate.js](src/world/assets/park-gate.js) 与 [src/world/maps/shunde2/courses.js](src/world/maps/shunde2/courses.js) 启用 `// @ts-check` 并补齐 JSDoc，牌坊匾额改为顶点色石框（移除未使用的 `signCanvas` 死路径），`npm run typecheck` 保持通过。
- 通过 `npm run build`、`npm run build:release`、`node scripts/verify-shunde2.mjs`、`npm run lint`、`npm run typecheck`、`npm run verify:hygiene`、`npm run verify:all`（含 `verify-240`/`verify-250`/`verify-save`/`verify-four-player`/`verify-browser`/联机协议/ESM 对拍）、`npm run verify:map-assets-perf`。

## 2.5.1 — AST 静态检查、`server/` 目录迁移与工程治理

- **双平台 CI 与零警告门禁**：[.github/workflows/ci.yml](.github/workflows/ci.yml) 新增 `ubuntu-latest` + `windows-latest` 双系统矩阵覆盖 Windows 桌面启动器与路径兼容；清理全仓 34 处无用导入/变量并将 `no-unused-vars` 升级为 `error`，`npm run lint` 达到 0 errors、0 warnings。
- **CI 补齐无头浏览器 E2E**：[scripts/browser-runner.mjs](scripts/browser-runner.mjs) 补充 Linux/macOS Chrome/Chromium 路径探测与 `--disable-dev-shm-usage`；[.github/workflows/ci.yml](.github/workflows/ci.yml) 新增 `browser-e2e` 任务在 `ubuntu-latest` 上自动执行 `node scripts/verify-browser.mjs`（覆盖桌面/手机双语、全屏视角、Ghost 导入、每周种子赛、3 圈 AI 与触屏自适应）。
- **AST 级静态分析与依赖修复**：新增 `eslint.config.mjs`（开发期 `devDependencies` 引入 `eslint` + `globals`，浏览器与联机服务端继续保持零第三方运行时依赖），`npm run lint` 在仓库卫生检查前强制运行 `no-undef`、`no-unreachable` 等语法级检查；收口 `src/debug-bridge.js` 为单一 `globalThis.__FORZERO__` 命名空间并显式补齐 `src/online/client.js` 中 `buildBike` 导入。
- **彻底剥离公开仓库遗留目录**：将活跃的联机服务端与规则模板从 `szu-litchi-dev/online/` 迁移至顶层 `server/`，将 `szu-litchi-dev/rounds/drive-path.js` 迁至 `scripts/lib/drive-path.js`；公开仓库彻底移除 `szu-litchi-dev/`（本地 `szu-litchi-dev/` 保留作离线 `1.9.1.1` 对拍）。
- **版本与存档迁移**：按规范升级至 `2.5.1`（`package.json`、`package-lock.json`、`scripts/build.mjs`、`src/index.html`、`server/README.md`、`README.md`），`server/server.mjs` 优先发现并迁移同级 `2.5.0` 与 `2.4.0` 存档（同步扩展 `scripts/verify-save.mjs`、`scripts/verify-browser.mjs` 动态读取 `package.json` 版本号）。
- **纯函数通用小件资产库归拢（零几何回归）**：将散落在 `geometry.js`、`campus-v220.js` 及三张地图主文件中的树（`emitLowTree`、`emitMountainTree`、`emitGatePalm` → [src/world/assets/trees.js](src/world/assets/trees.js)）、栏杆/边界（`emitStoneRail`、`emitIronGateRail`、`emitLowHedgeBorder`、`emitSlopedCourtRail` → [src/world/assets/rail-fence.js](src/world/assets/rail-fence.js)）、街具与护桩（`emitParkBench`、`emitCourtyardBench`、`emitPlanter`、`emitTrailPost` → [src/world/assets/street-furniture.js](src/world/assets/street-furniture.js)）及三图车流载具（`emitCityTrafficVehicle`、`emitParkShuttleVehicle` → [src/world/assets/traffic-vehicles.js](src/world/assets/traffic-vehicles.js)）收拢并统一从 [src/world/assets/index.js](src/world/assets/index.js) 导出；`src/world/assets/` 纯模块（`index`/`trees`/`rail-fence`/`street-furniture`/`traffic-vehicles`/`barriers`/`lamps`）全量启用 `// @ts-check` + JSDoc 契约，并在 `scripts/verify-assets.mjs` 新增 13 类小件纯函数隔离与几何探针，三图 SHA-256 几何快照逐字节保持一致。
- **渐进式 JSDoc 类型契约与双平台类型门禁**：`devDependencies` 新增 `typescript`（运行时零依赖不变），`package.json` 新增 `npm run typecheck`（`tsc -p jsconfig.json --noEmit`）并保持 `jsconfig.json` `"checkJs": false` 避免存量 WebGL/地图文件噪音；为 5 个核心纯逻辑契约模块（`src/race/seed-code.js`、`src/race/route-code.js`、`src/race/route-key.js`、`src/ride/rider-skin.js`、`src/race/online-chase.js`）启用 `// @ts-check` 与完整 JSDoc `@typedef` 契约，接入 `.github/workflows/ci.yml`（Ubuntu + Windows）及 `scripts/verify-hygiene.mjs`，并在 `AGENTS.md`、`CONTRIBUTING.md` 与 `FORZERO-WORK-GUIDE.md` 固化后续 Agent 与社区 PR 规范。
- 通过 `npm run typecheck`、`npm run lint`、`npm run build:release`、`npm run verify:fast -- --skip-build`、`node scripts/verify-drafting-ai.mjs`、`node scripts/verify-deterministic-race.mjs`、`npm run verify:map-assets-perf`、`npm run release:stage -- --skip-build`、`npm run release:github -- --skip-build` 及导出仓库独立 `npm test` / ESLint / `tsc` 校验（同步保留前序 `npm run verify:all` 全量浏览器/联机/性能/对拍基线）；玩法、地图、资产与物理基线保持不变。

## 2.5.0 — 联机捉人、可视化路线工坊与工程健康重构

- 新增 **「联机捉人 · 1 追 N（三轮轮换）」** 联机赛制（`src/data/modes.js`、`szu-litchi-dev/online/room-rules.cjs`、`szu-litchi-dev/online/server.mjs`、`src/race/online-chase.js`、`src/online/client.js`、`src/ui/mode-hud.js`）：2–4 人房间轮流担任捉人者（3 轮），开局统一倒计时后逃跑者先发 6 秒；支持非对称视野显形（55m/85m）、每 4 秒周期雷达多目标扫描与逼近感知、8.5m/3.5m 服务端 `tag` 拦截判定、全抓即时结算或 120 秒超时脱逃计分，并将 `chase` 角色、抓获耗时与总分完整接入房间列表与战绩统计。
- 新增 **「地图点选路线工坊」**（`src/world/route-builder.js`、`src/ui/map-controls.js`、`src/ui/minimap.js`、`src/world/seed-courses.js`、`src/core/state.js`）：在全屏俯视地图 `.map-tools` 接入二次面板开关，支持深大粤海与伦敦 Bloomsbury 路网节点高亮与鼠标点选连线（Dijkstra 防急转回溯寻路 + 闭环/撤销/清空），实时生成可分享 `R1...` 路线代码并一键构建可直接开跑和建房的自定义赛道（同步补齐 `makeNetworkCourse` 的 `cityAccess`、`referenceCornerScores` 与伦敦弯道修正，并入 `availableCourses` 列表）。
- 升级 **`liveDeltaMs` 参考影子速度曲线实时插值**（`src/race/records.js`）：利用 `reference.samples` 在 `[refPrev, refNext]` 区间内的真实里程-时间曲线进行二分反查，消除平路与爬坡/碎石混段间的实时领先/落后秒数漂移，并保留无采样数据时的线性回退。
- 工程健康与版本同步：
  - 新增单源共享规则真源 `src/data/shared-rules.cjs`（`ONLINE_CHASE_RULES`、`ROUTE_RULES`、`CAMPUS_NETWORKS`、`SKIN_CONSTANTS`）与服务端桥接 `szu-litchi-dev/online/shared-rules.cjs`，`src/data/{modes,routes,rider-skins}.js` 与 `szu-litchi-dev/online/{room-rules.cjs,route-rules.cjs,server.mjs}` 统一引用；`scripts/build.mjs` 同步复制 `shared-rules.cjs` 至桌面产物/ZIP，并开启 esbuild `metafile: true` 输出 Top 6 源码体积构成。
  - 从 `src/ui/app.js` 增量拆分 `src/ui/seed-dialog.js`、`src/ui/map-controls.js`、`src/ui/friend-duel.js`、`src/ui/medal-travel.js`、`src/ui/workshop-ui.js` 与 `src/ui/settings-dialog.js`（`app.js` 降至 1,686 行），补全 `src/data/english-text.js` 全部新增双语词条。
  - 渲染相位平滑与自定义路线显存回收：`src/race/time-trial.js` 新增只读 `previousRiderPose` 与 `interpolatedRiderPose()` 供 `drawScene` 采样（物理状态保持整数步进确定性）；`drawScene` 切图/换线时主动 `dispose()` 过期自定义 `networkEdges` 路线网格，防止 `routeMeshes` 累积。
  - 新增统一静态门禁 `scripts/verify-hygiene.mjs`（版本一致性、`.cjs` 双侧同源、`app.js` 行数上限、Pure Asset/零第三方运行时依赖、`src/entry.js` 零全局命名空间污染、CI/Pages/Release 工作流完整性与英文词条全覆盖）、一键回归编排 `scripts/verify-all.mjs` 与发行暂存/分包器 `scripts/stage-release.mjs`（`package.json` 暴露 `test`、`lint`、`verify:*` 与 `release:*` 脚本）；并将版本硬编码验证脚本语义化重命名为 `verify-drafting-ai.mjs`、`verify-deterministic-race.mjs`、`verify-chase-blind.mjs` 与 `verify-route-builder-chase.mjs`。
  - 收口全局调试桥接并补齐 GitHub 工程配套：新增 [src/debug-bridge.js](src/debug-bridge.js) 将测试钩子收口为单一 `globalThis.__FORZERO__` 命名空间，简化 `src/entry.js`；补齐 `.github/workflows/ci.yml`（push/PR 主干自动化测试）、`CONTRIBUTING.md`、`SECURITY.md`、`.editorconfig`、`.gitattributes`、`jsconfig.json` 与 Issue/PR 模板；公开仓库导出包 `release:github` 瘦身 `szu-litchi-dev/`（仅含 `online/` 与 `rounds/drive-path.js` 并自动剔除 `LOCAL-ONLY` 规范区块）。
  - 版本统一升级至 `2.5.0`（`package.json`、`scripts/build.mjs`、`src/index.html`、`szu-litchi-dev/online/README.md`），存档迁移序列优先读取 `2.4.0`（同步扩展 `scripts/verify-save.mjs`）。
- 通过 `npm run lint`、`npm run build:release`、`npm run verify:all`（含 `verify-route-builder-chase`、`verify-chase-blind`、`verify-data`、`verify-assets`、`verify-maps`、`verify-esm-parity`、`verify-runtime-parity`、`verify-drafting-ai`、`verify-deterministic-race`、`verify-save`、`szu-litchi-dev/online/verify.mjs`、`npm run verify:map-assets-perf`、`verify-browser`、`verify-four-player`、`verify-performance --repeat-maps --route --memory`）、`npm run release:stage -- --skip-build`、`npm run release:github -- --skip-build` 及导出仓库内无构建包独立 `npm test` 验证；原有地图、资产与物理基线保持不变。

## 2.4.0 — 影子追捕与夜骑盲区

- 新增开放地图单人玩法 **「影子追捕」**（`src/data/modes.js`、`src/race/chase.js`、`src/ui/mode-hud.js`）：参考黎明杀机非对称追逃节奏重构，发车前统一 3 秒快启动倒计时并让逃跑者刷新在赛道前方约 110–180 米处以低配速巡航逃跑（标准 `0.65×`、强劲 `0.76×`），既告别原地秒抓，又确保追击者具备稳定机动优势；支持周期性雷达扫描与逼近感知（`far` / `near` / `locked`）、55m/45m 显形并显示头顶距离标牌、放宽拦截距离（8.5m/7.0m）与 3.5m 立交高差校验、闭环 2 圈脱逃与独立 `forzero-chase-v1` 存档。
- 新增 **「夜骑盲区」** 独立玩法模式（`src/race/blind-nav.js`、`src/ui/mode-hud.js`、`src/ui/audio.js`）：与单人计时、车队、1v1、影子追捕并列放入底栏五选一菜单，去掉底部多余复选框保持底栏紧凑；开赛临时锁定夜景并在退出/切图后恢复原天气，隐藏小地图/大地图/3D 引导线与刹车线；优化 `B`/`H` 或 `#touchBell` 摇铃回声（2 秒冷却、3.5 秒显示且立即清除并屏蔽危险警告覆盖，穿过检查点自动清理旧回声），精简弯道误报探针并将通关记录写入独立 `forzero-blind-v1`。
- `src/ui/race-options.js`、`src/ui/minimap.js`、`src/ui/app.js`、`src/index.html`、`src/styles/gameplay-170.css` 与 `src/data/english-text.js` 接入五选一模式切换、雷达扫频绘制、逃跑目标头顶标牌、暂停/结算双语文案及触屏摇铃按钮；版本与存档迁移链升级至 `2.4.0`（优先读取同级 `2.3.4` 并向下兼容）。
- 更新并运行 `node scripts/verify-240.mjs`，通过 `npm run build`、`npm run build:release`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-212.mjs`、`node scripts/verify-save.mjs`、`node szu-litchi-dev/online/verify.mjs`、`node scripts/verify-browser.mjs` 及桌面/英文浏览器端到端冒烟验证，并输出 `github-upload-2.4.0/` 上传包（跳过 `save/`）；沿用现有地图、资产与物理基线。

## 2.3.4 — 骑手皮肤独立化、四载具通用与导入清洗

- 将骑手皮肤从自行车底盘解耦：`src/ride/models.js` 新增独立于车型的 `riderSkinBodyCache` 与 `makeRiderSkinBody`，`bicycleRigCache` 仅缓存自行车涂装与配件，不再按皮肤重复构建车架；`src/data/vehicles.js` 新增 `RIDER_SKIN_HIP` 与 `vehicleSkinMounts`，通过 `vehicleSkinTransform` 与 `poweredPose` 将同一自定义皮肤网格适配到自行车、电动自行车、电动轮椅和越野小摩托四款载具。
- 车库 UI 拆分独立折叠区：`src/index.html` 将 `#riderSkin` 及其导入工具移出 `#bikeParts` 为独立的 `#riderSkinGroup`，切换四款载具均可随时选择与导入骑手皮肤；`src/ui/app.js` 与 `src/replay/ghost.js` 同步覆盖玩家本体、影子、AI 与联机对手在四款载具下的皮肤导出与渲染。
- `src/ride/rider-skin.js` 新增 `extractSkinJsonText` 与 `skinAllowedOnVehicle`，导入时先在客户端自动剥离外围 Markdown 代码围栏、`\` 行尾续行符、`&#x20;` 空白实体与零宽字符，再执行严格白名单校验；英文翻译同步至 `src/data/english-text.js`。
- 版本与存档迁移链升级至 `2.3.4`（优先读取同级 `2.3.3.1` 并向下兼容）。通过 `npm run build`、`npm run build:release`、`node scripts/verify-data.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-save.mjs`、`node szu-litchi-dev/online/verify.mjs`、`node scripts/verify-browser.mjs` 及四载具皮肤切换浏览器验收；沿用现有地图、资产与物理基线。

## 2.3.3.1 — SkinModelSpec 校验与弱模型提示词修正

- 修复客户端 `src/ride/rider-skin.js`（`MODEL_MATERIAL`）与联机服务端 `szu-litchi-dev/online/server.mjs`（`SKIN_MATERIAL`）中图元 `material` 正则禁止大写字母、与 `palette` 键及 AI 提示词允许驼峰命名冲突的问题；同时将 `tube` 外包络半径计算修正为 `Math.max(radius, radius2)`。
- 重构 `validateSkinSpec` 与新增 `validateSkinProposal` 返回具体字段级错误，`src/ui/app.js` 的 `importRiderSkinText` 与 `src/data/english-text.js` 直接展示具体失败字段路径，避免笼统提示误导。
- 更新中英文提示词 `src/data/rider-skin-prompt.js` 与 `FORZERO-ROUTE-SKIN-DESIGN.md`：明确 `neckLengthScale` 必须落在 `0.04–0.22`（默认 `0.08`）、补充图元数量安全配额与固定 `triangleBudget: 2400`、给出免心算安全坐标盒与 `bounds` 推荐值，并同步设计文档旧示例尺寸。
- 桌面启动器 `szu-litchi-dev/online/server.mjs` 优先读取同级 `2.3.3` 存档并兼容前序版本，验证测试补入 `scripts/verify-data.mjs` 与 `scripts/verify-save.mjs`。使用 `flash_lite` 盲测子代理配合随机参考图完成客户端、联机服务端哈希对拍和 `makeRider` 全链路跑通。通过 `npm run build`、`npm run build:release`、`node scripts/verify-data.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-save.mjs`、`node szu-litchi-dev/online/verify.mjs` 与 `node scripts/verify-browser.mjs`，沿用现有地图、资产和物理回归基线。

## 2.3.3 — HUD 缩放与骑行视角

- FPS 与路线提示按行排列。HUD 和触屏按钮各自支持 50%–150% 缩放，保留 HUD 自动档。触屏热区跟随缩放，横向空间不足时按屏幕宽度收紧按钮。旧缩放偏好可继续读取。
- 新增游戏画面内的视角切换，依次使用第一人称、前方回看的第二人称和后方跟随的第三人称。全屏也可使用按钮，电脑快捷键为 `V`。镜头逻辑位于 `src/render/ride-camera.js`，缩放与设置接入位于 `src/data/interface.js`、`src/ui/hud-controls.js`。
- 桌面启动器可读取同级 2.3.2 存档。通过 `npm run build`、`npm run build:release`、`node scripts/verify-browser.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-save.mjs` 及三图横竖屏镜头方向检查。沿用现有地图、资产和物理回归基线。

## 2.3.2 — 游戏内英文界面

- 新增「设置 → 界面语言」，桌面版和手机离线单文件共用中英双语资源。菜单、操作说明、车库、HUD、赛事结算、联机提示和地图界面文字支持英文。默认简体中文，手动选择单独保存在本机。
- `src/ui/language.js`、`src/ui/presentation-text.js`、`src/data/english-text.js` 接入界面和动态文案翻译。赛道标识、存档键、协议 v3 和 3D 场景招牌沿用原数据。桌面版兼容同级 2.3.1 的存档。
- 通过 `npm run build`、`npm run build:release`、`node scripts/verify-data.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-maps.mjs`、`node szu-litchi-dev/online/verify.mjs` 和 `node scripts/verify-four-player.mjs --drive`。四个中英文客户端同房完成比赛并结算。地图和资产基线沿用原快照。

## 2.3.1 — UCL 门口花坛与骑手外观修正

- 将 UCL 到达庭院两组花坛从铺装道路内的 `zOffset ±17.5` 移到庭院边缘 `zOffset ±31.5`，视觉和碰撞继续由同一 `beds` 数据生成，路线层保持不变。
- 移除标准自行车与动力车型的默认安全帽、背包几何。SkinSpec 导入可省略这两类部件，客户端和服务端继续拒绝显式的 `helmet`、`backpack` 图元，并移除失败的 `yellow-orb` 内置皮肤。
- 同步 2.3.1 版本源、联机说明、手机入口、浏览器验收入口和发行指南。构建生成桌面目录、手机单文件和确定性 ZIP，个人存档目录不随发行包覆盖。
- 新增 `github-upload-2.3.1/` GitHub 上传包，包含桌面 `index.html`、`style.css`、`game.js`、联机服务文件、许可证、声音目录和 `forzero-budget-mobile-2.3.1.html`，不包含 `save/`。该目录已针对 `mizukidesuwa/forzero:budget` 整理。
- 重写图片识别到 SkinSpec 的 AI 提示词，加入唯一 JSON envelope、字段白名单、精确范围、局部坐标、图元属性、面数公式、完整身体部位、非人类头躯干连接、禁止项和失败重算流程，并同步 `FORZERO-ROUTE-SKIN-DESIGN.md`。
- 收紧 SkinSpec 比例与 bounds 范围，明确米制坐标、ellipsoid 半径、box 完整尺寸和 tube 半径语义。客户端 `src/ride/rider-skin.js` 与联机服务端 `szu-litchi-dev/online/server.mjs` 都重新计算缩放后的最终外包络，校验整体宽高深、body/head 中心与每轴尺寸、部位跨度、髋部偏移和 bounds 上限，拒绝恶意过大、过小、远移或虚报 bounds 的模型，并拒绝字符串数字。
- 修正合法模型到达车把参考点时的误判。x 方向偏移检查保留最终 depth 和髋部安全约束，同时允许覆盖 `[0.43, 1.052, ±0.238]` 的把手位置，并在提示词中明确手臂可延伸到该挂点。客户端和联机服务端规则同步。
- 将髋部偏移阈值写入 `skinGeometryRules.hipOffset`，并把客户端、联机服务端使用的同一计算公式加入图片识别 Prompt 和设计文档。生成器现在必须预检 `x=max(bounds.depth×0.72,0.76)`、`y=bounds.height×0.75`、`z=bounds.width×0.72` 三轴限制。
- 定向验证运行 `npm run build`、`npm run build:release`、`node scripts/verify-maps.mjs ucl`、`node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-esm-parity.mjs`、`node szu-litchi-dev/online/verify.mjs` 及 SkinSpec 冒烟检查，未执行全量回归。
- 数值边界补丁追加运行 `node --check src/ride/rider-skin.js`、`node --check szu-litchi-dev/online/server.mjs`、合法/恶意 SkinSpec 冒烟、`node scripts/verify-data.mjs`、`node scripts/verify-esm-parity.mjs`、PowerShell 设置 `FORZERO_RELEASE_DIR=github-upload-2.3.1` 后运行 `node szu-litchi-dev/online/verify.mjs` 和 `node scripts/verify-browser.mjs`，均通过。上传包已在最终 `npm run build:release` 后刷新。

## 2.3.0 — 路线代码、SkinModelSpec UCG 与第一阶段性能优化

- 新增 `src/data/routes.js`、`src/race/route-code.js` 和 `src/race/route-key.js`，提供版本化路线引用、编码/解析、canonical key 和环境键。路线代码限制为固定/种子/道路图逻辑引用，不携带自由坐标。
- 新增 `src/data/rider-skins.js` 与 `src/ride/rider-skin.js`，提供 `shared-rider-v1` 的 SkinModelSpec 白名单、比例边界、非人类头躯干一体模式、配饰挂点、面数预算和规范化哈希。玩家可把参考图与强约束提示词交给外部 AI 生成 JSON/ModelFile，再在车库导入并生成完整骑手网格。
- 路线代码已接入路线对话框、`src/world/route-resolver.js` 和联机房间。fixed/seed/network 三类 `R1...` 代码均由客户端和服务端 canonicalize，网络路线校验 revision、边存在性、首尾连接、长度、方向和圈数，联机只传路线身份与边列表并在各端重建。
- 车库导入皮肤统一按完整特殊 `SkinModelSpec` 处理。内置黄团示例已移除，导入模型不自动添加安全帽或背包，自定义 `skinSpec/skinSpecHash` 继续进入本地 profile、Ghost 外观和联机低频 profile。
- SkinModelSpec 校验现在按声明式 `ellipsoid`、`tube`、`box` 的实际 emitter 三角面成本核对 `triangleBudget`，客户端和服务端拒绝超预算模型。标准自行车与动力车型的共享骑手网格都不再强制生成安全帽或背包，导入皮肤可以保持完整身体轮廓。
- `src/world/traffic.js`、`src/render/traffic.js` 与 `src/ride/physics.js` 复用按物理时间缓存的车流姿态，渲染高程修正使用独立点位，避免污染碰撞姿态。
- `src/render/webgl-renderer.js` 为动态骑手网格预分配容量，容量可复用时使用 `bufferSubData`，保持顶点布局变化时的安全重分配。
- `src/data/traffic.js` 与 `src/ride/physics.js` 修复车流碰撞持续推行。碰撞现在按法线安全推出，失败回滚到碰撞前位置，加入 780 ms 同车免疫、160 ms 全局恢复、侧擦减伤、单步限次和 960 ms 无位移后的 `nearestSafeRoad` 脱困。恢复状态使用不可枚举字段，不进入存档或联机对象。
- 更新版本源、构建入口、验证入口和工作指南为 2.3.0。路线、SkinSpec 与性能模块均导出至 `src/test-exports.js`。地图与资产基线保持可追踪，UCL 视觉层另完成一次定点去重修复。
- 修复 UCL 到达庭院花坛向道路凸出的问题，并过滤与 legacy 街墙、前排建筑重叠的候选填充楼层。门口花坛规格集中在 `src/data/map-assets.js`，`src/world/assets/campus-v220.js` 统一生成视觉和 `uclFixtures` footprint，`src/world/maps/ucl.js` 移除旧内院重复种植绘制。同步更新 `scripts/verify-assets.mjs` 与 `scripts/verify-esm-parity.mjs` 的 UCL 几何统计断言。UCL 资产校验为 311,402 三角面、535 个 mesh cell，2.1.2 基线为 302,654/533，ESM batch 统计为 311,400 静态三角面。
- 本次局部修复将 UCL 到达庭院两组花坛从铺装道路内的 `zOffset ±17.5` 移到庭院边缘 `zOffset ±31.5`，视觉树冠与碰撞 footprint 继续由同一 `beds` 数据生成。同步更新 UCL 有序几何哈希，并移除标准骑手的默认安全帽和背包几何。定向验证运行 `npm run build`、`node scripts/verify-maps.mjs ucl`、`node scripts/verify-assets.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-esm-parity.mjs`、`node szu-litchi-dev/online/verify.mjs` 及 SkinSpec 冒烟检查，未执行全量回归。
- 已通过 `npm run build`、`npm run build:release`、`node scripts/verify-runtime-parity.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs szu`、`node scripts/verify-maps.mjs ucl`、`node scripts/verify-maps.mjs shunde`、`node scripts/verify-210.mjs`、`node scripts/verify-212.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-save.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-four-player.mjs --drive`、`node scripts/verify-performance.mjs --repeat-maps --route --memory`、`npm run verify:map-assets-perf`、`node szu-litchi-dev/online/verify.mjs` 及路线/SkinModelSpec/碰撞定向探针。`scripts/fixtures/hardware-perf.json` 和 `scripts/fixtures/runtime-baseline.json` 已记录本次 2.3.0 硬件与 UCL 去重基线，资产性能和 ESM 统计已同步。

## 2.2.0 — 真实地图资产精修

- 基于 2.1.2 源码新增 `src/world/assets/campus-v220.js` 与 `src/data/map-assets.js`，按 UCL 官方校园地图、深圳大学官方校园地图和顺峰山牌坊实景参考，为三张地图增加庭院、街区立面、牌坊前场和石桥栏杆细节。2.1.2 旧资产保留为 legacy 基础层。
- UCL 全图新增候选街区地块与浅层 Bloomsbury 街墙，经过道路与旧建筑间距过滤后作为独立视觉层接入，主 Quad 到达右转区域增加低墙、树阵、花池和连续庭院边界，旧店铺名字与原有碰撞路线保持不变。
- 顺峰山牌坊视觉模型与碰撞 footprint 分离，缩小石柱碰撞盒并加入牌坊中心通道、内侧净空和柱体保留阻挡验收。
- 新增 FPS HUD 与设置开关，复用现有 HUD，不增加一级菜单按钮。
- 统一骑手初始 drafting 状态，保持 ESM 与旧运行时交通验收结果一致。
- 删除旧迁移 Prompt、阶段维护脚本和旧阶段命名残留，将持续验证入口改为按职责命名的 `verify-assets.mjs`、`verify-maps.mjs`、`verify-browser.mjs`、`verify-performance.mjs` 等。
- 在 `FORZERO-GPT-开发指导.md` 补齐当前 2.2.0 的源码、资产、发布和验收交接说明。
- 新增 `UCL-穿模定点修复Prompt.md`，将 UCL 穿模排查限制为坐标复现、局部读取、视觉/碰撞分层和定向验证。
- 新增 `scripts/verify-map-assets-perf.mjs` 与 2.1.2 基线 fixture，UCL 精修后为 323,428 静态三角面，仍处于 10% 资产预算内。
- 通过 `npm run build`、`npm run build:release`、`node scripts/verify-runtime-parity.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-212.mjs`、`npm run verify:map-assets-perf`、`node scripts/verify-save.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-performance.mjs --repeat-maps --route --memory`、`node scripts/verify-four-player.mjs --drive` 和 `node szu-litchi-dev/online/verify.mjs`。地图与资产基线已同步更新。

## 2.1.2 — 确定性竞速、AI 行为与完整验收

- `src/world/traffic.js`、`src/data/traffic.js`、`src/race/environment-key.js` 和 `src/replay/ghost.js` 为固定赛道、赛道变体、车流、天气与风生成稳定环境标识，旧 Ghost 继续按原格式读取。`src/race/rival-pace.js`、`src/race/rivals.js` 与 `src/data/race.js` 加入确定性的线路偏置、弯道配速、受控失误、跟车增益和技能延迟。
- `src/race/courier.js` 改为事件/会话种子随机源。新增 `src/race/feedback.js`，`src/race/time-trial.js`、`src/ride/physics.js` 和完赛复盘 UI 展示尾流、车流、逆风、路面与弯道反馈。
- 版本源、桌面/手机发行文件、联机说明和验证入口统一更新为 2.1.2。`scripts/fixtures/map-regression.json` 仅补充 Ghost 环境元数据，地图几何与资产基线未变化。
- 通过 `npm run build`、`npm run build:release`、`node scripts/verify-212.mjs`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs szu|ucl|shunde`、`node scripts/verify-save.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-performance.mjs --memory --route`、`node scripts/verify-four-player.mjs`、`node scripts/verify-four-player.mjs --drive` 和 `node szu-litchi-dev/online/verify.mjs`。

## 2.1.1 — 伦敦车流优化

- `src/data/traffic.js`、`src/world/traffic.js`、`src/world/maps/ucl/traffic.js` 为 UCL 开放路线加入路端渐隐和回流空档，保留 Russell Square 连续闭环。降低车流密度并避开发车前方。
- `src/render/traffic.js`、`src/render/webgl-renderer.js`、`src/world/assets/traffic-vehicles.js` 加入车流视锥裁剪、远处简模和 WebGL 实例绘制。
- `src/ride/physics.js` 取消普通 NPC 尾流，保留 AI 和联机骑手的蓄力与弹弓。青云湖自动跑圈预期随之更新，静态地图和资产快照保持原值。
- 通过 `npm run build`、`npm run build:release`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs` 和 `node szu-litchi-dev/online/verify.mjs`。

## 2.1.0 — 尾流竞速

- 深大开放校外草地、荔香公园及八座校门外侧引道。实心围墙、道路围挡和立交低净空有实体或路障提示，立德门北侧两棵棕榈退出主路。
- 四种载具均可吸取车流、AI 和联机对手的尾流。尾流约 1.5 秒充满，横切超车触发约 1.5 秒弹弓加速。UCL 主干道新增黑出租和少量双层巴士。
- AI 车队赛从后排发车，可选标准或强劲难度。王牌按车型和赛道金牌线配速，AI 胜场独立保存。
- 固定赛道支持反向，青云湖环线和顺峰山环山耐力赛支持 1–3 圈。方向和圈数各有独立计时成绩与影子。
- 联机四项全能依次锁定自行车、电动自行车、电动轮椅和越野小摩托，并按轮校验改车预算。
- 触屏长按骑行按钮时保持按键输入，抑制系统选字和菜单。桌面版可自动发现同级 2.0.0 存档。
- `scripts/verify-esm-parity.mjs` 保留 1.9.1.1 快照，单列 2.1.0 围挡、草地通行、伦敦车流、青云湖尾流及轮椅路面变化的预期。几何和地图快照已随 2.1.0 更新。
- 发行通过 `npm run build:release`、`node scripts/verify-esm-parity.mjs`、`node scripts/verify-210.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs`、`node scripts/verify-maps.mjs`、`node scripts/verify-browser.mjs`、`node scripts/verify-save.mjs` 和 `node szu-litchi-dev/online/verify.mjs`。

## 早期工程维护记录

- 收敛开发指导。仓库根目录的 AGENTS.md 作为唯一权威入口，FORZERO-WORK-GUIDE.md 标记为按需索引，删除外部重复提示词。同步修正工作指南中的 2.2.0 版本和构建说明，未更新地图或资产基线。
- 在 `AGENTS.md` 第 6 节补充大文件治理边界：对 `src/ui/app.js` 采用“改到哪拆哪”的增量剥离原则（改一块用 `node scripts/verify-browser.mjs` 验一块），不搞重构专项；已稳定的 `szu.js`、`ucl.js`、`client.js` 不作无收益硬拆。

## 2.0.0 — 架构迁移

- 客户端改为 ESM 源码与统一打包，四种载具、三张地图、20 条固定赛事和联机协议 v3 保持原有规则。
- 车型与配件参数、地图道路和检查点、程序化资产写入独立模块。桌面与手机单文件使用同一份客户端构建。
- 桌面版首次启动可自动读取同级 1.9.1.1 的存档，也支持原有 JSON 备份导入。手机继续支持单文件离线游玩。

## 1.9.1.1 — AI 发车与追尾修复

- AI 起步加入反应时间与渐进加速，后排站位平滑并入正常赛线。发车后前 3 秒免受 AI 碰撞，随后 AI 追上玩家时优先让车，避免从后方顶退。

## 1.9.1 — 小屏 HUD 与发车提示

- 手机默认使用精简 HUD。设置新增 HUD 缩放，支持自动、65%、80%、100%、115% 和 130%，触屏按键大小单独调节。
- 「下一站」移到右上角操作区下方，竖屏小地图也移到同一区域。
- 「娱乐改装 · 不计榜」显示在发车区、倒计时和结算页，比赛中清除提示。

## 1.9.0 — 车型技能、天气路况、AI 车队、地贫预算

- 四种车型共用 Shift 和原触屏技能键。自行车保留体力冲刺，越野摩托甩尾后可获得出弯牵引，电自支持回收与超频过热保护，轮椅可差速急转与低速爆发。相机按速度和推进状态平滑拉伸视野，遵循减少动态效果设置。
- 三图各加入 10 处雨天积水，共 240 个三角面，使用原场景绘制与单独积水抓地判定。风场支持恒定和确定性阵风，迎风两点判定遮挡。三图闪送按车速、距离和高差给时，7.8 米内且高度匹配时可交单，新增方向箭头。
- 单人发车区可选计时、三车 AI 竞速或 1v1。AI 有独立排名、尾流和可选实体碰撞。AI 成绩单独结算。完赛俯视对比支持双车动画、暂停、1×/2× 和进度拖动。
- 车库配件直开并标价，加入二手光头胎、二手轻框和四类娱乐魔改。单人任选不限预算、¥400 或 ¥700，超额无法发车；违禁件可体验赛道，隔离个人记录、勋章与官方影子。
- 联机协议升至 v3。房规同步预算、轮次盲盒额度、娱乐配件通行权和阵风参数。服务端验证配车并在发车时锁定实际配置。

## 1.8.8 — 动力载具碎石调校、统一车库、青云湖湖心亭栈道

- 越野小摩托、电动自行车和电动轮椅分别计算碎石限速、滚阻、驱动力、抓地与制动，雨天再按各自的轮胎和刹车配置降低抓地与制动力。现有越野轮胎和悬挂选项影响碎石表现。电动自行车原厂电控保持 25 km/h 铺装限速，碎石和草地限速随原厂电控一起下调。
- 四种载具的车库复用极速卡片、能力条和性能调校分组，均显示铺装、碎石和草地极速。动力载具能力条对照本车型原厂配置。
- 顺峰山湖心亭原为水中景观。青云塔山脚新增约 79 米长、2.8 米宽的无护栏栈道，连接环湖路和可掉头的亭台。导览图标注路径，驶出边缘会触发落水遣返。

## 1.8.7 · 深大校门边界对齐、移除压路捷径与落水强制遣返

- **移除深大高风险捷径（方案 B）**：
  - 清空 `szuHighRiskShortcuts`（原杜鹃山坡脚内切线 / 双湖坡脚窄切线与护桩侵占主路及坡脚路口），保留 UCL 捷径与顺峰山捷径不受影响。
- **深大校门口去空气墙与边界可视化对齐**：
  - 新增 `szuAprons()` / `gateApronAt(x, z)` 开放 8 座校门前石材广场与立德门双弧道中间可骑行区域（仅保留门房与标志建筑实体碰撞），并将计入 `surfaceAt` 铺装表面。
  - 重写 `boundaryEdges()`，去除原 `< 9.6 m` 粗暴大缺口，靠近校门/路口段自动细分为 5 格并严格贴合 `cityStreetAt || gateApronAt || buildingAt` 真实边界收口，彻底消除无围栏区域的空气墙。
  - 新增 `drawGateLinkBorders()`，沿校外联络通道与暴露在外侧的校门广场边缘自动生成低矮石缘与修剪绿篱（纯视觉网格，不占用 `roads` 净空），`online/server.mjs` 本地存档序列同步支持 `1.8.6` 迁移。
- **深大文山湖落水强制遣返（复用顺峰山机制 + AABB 预剔除）**：
  - 在 `qingyun.js` 抽离通用 `nearestPathSpot(paths, x, z, elevFn)` 供顺峰山 `parkNearestRoad` 与深大 `nearestSafeRoad` 复用，并在 `szu-boundaries.js` 新增 `szuWaterBoxes()` / `szuInWater()`（三处湖泊 `basins` 先经外接矩形快速剔除再算 `lakeClearance(x, z) <= .08`）与通用 `waterHazardAt(x, z)`。
  - `safeToRide(..., skipHazard)` 统一顺峰山与深大：正常 AI/出生点校验避开湖面，玩家骑行经 `mayRide` 传入 `skipHazard = true` 取消湖边空气墙，落水后直接接入 `TimeTrial.step()` 强制遣返逻辑（自由骑行传回最近路面并弹出 `落水，已强制遣返最近赛道` 与提示音，计时赛触发 `rejoin()` 回赛道并 `+2s` 罚时）。
- **自动化校验升级**：
  - 在 `verify-map.mjs` 新增 `szuShortcuts === 0`、无围栏开口 `fenceAirWalls` 一致性扫描、立德门门前广场可骑性、三处湖泊 `waterHazardAt`/`nearestSafeRoad` 及 `TimeTrial` 自由/竞赛落水遣返集成测试。

## 1.8.6 · 局内车流、独立碰撞箱与 HUD / 触屏体验升级

- **局内动态车流与独立碰撞**：
  - 深大校外和顺峰山新增关闭、稀疏、标准车流档。默认稀疏，碰撞箱另选。
  - 单人重开换种子，周赛按周码派生种子，联机房间每轮同步种子和密度。倒计时与比赛连续推进车流，回归赛道罚时不改变车流位置。
  - 1.8.6 联机房间要求客户端和服务端使用协议 2。桌面首次读取存档时优先检查 1.8.5。
- **速度表与 HUD 精简（电脑 & 手机统一生效）**：
  - 移除无实战作用的踏频 `rpm`（`#bikeCadence`）及重复的「路面抓地 / 抓地接近上限」文案；`#surfaceType` 聚焦纯路段位置与路面状态（自由骑行显示地标/路名 + 路面类型，竞赛显示路面状态与路名），抓地极限提示统一交由底部「抓地」进度条表达。
  - 将非默认骑行姿态（`伏身破风` / `起身摇车`）与 `尾流破风` 移至速度表正上方外侧胶囊区（`#speedBadges`），常态「坐姿巡航」隐藏不占空间，显著压缩左下角信息框高度。
- **手机端 L 形大触控区、滑动切键与按键大小设置**：
  - 触控区重构为左手放大转向（`左转` / `右转`）+ 右手 L 形布局（`加速` 为大主键、`冲刺` 置顶、`刹车` 置左；非自行车车型自动隐藏 `冲刺` 行），按钮外缘增加 `::after` 扩边热区。
  - 取消单键 `setPointerCapture`，改为 `.touch` 容器 + `window` 级多点追踪，支持拇指左右滑动无缝切转向、按住 `加速` 上滑直接进 `冲刺`。
  - 「设置」新增 `触屏按键大小`（`紧凑` / `标准` / `超大`，默认 `标准`）并持久化至偏好设置；竖屏联动抬升底部 HUD、横屏将速度表与小地图内收至触控区两侧内缘，确保全档位不遮挡，同时适度放大移动端顶栏与底栏功能按钮。
- **二级菜单「玩法说明」与顶部状态按钮整理**：
  - 在「设置」弹窗标题栏内置二级视图入口 **`玩法说明 / 返回设置`**（`#guideSettings`），集中说明键鼠/触屏滑动、破风姿态、路面与抓地及联机玩法，不额外增加一级界面按钮。
  - 顶部 `#freeRide` 按钮在自由骑行时自动隐藏以精简顶栏；进入倒计时/比赛或完赛时自动显示为 **`退出比赛`** / **`返回自由骑行`**，同时保留「设置」弹窗内的退出入口。

## 1.8.5 · 顺峰山手感优化、车辆碰撞箱、联机改装阶段与品牌更名
- **全局可调地图风速与风向**：将风场控制从每周挑战专属中解放出来——单人设置面板（`0–15 m/s` + 8 方位风向）与联机房主规则均支持自由调节地图风速/风向（周赛仍保留其确定性风场），风力实时作用于自由骑行与竞赛物理并在 HUD 显示。
- **中文更名与新透明 SVG 标志**：中文正式名称更名为 **「有限竞速：地贫线」**（英文 `FORZERO: BUDGET`），接入无底色 `340×150` 透明斜体 SVG 主标志与精简顶栏标志；移除加载屏、主界面与页面描述中的冗余标语。
- **修复耐力赛上山挡路树木**：将伏波桥北侧树丛中侵占「顺峰山环山耐力赛」爬坡入口（`d = 832 m`）的路树 `[143, 90.8]` 移至路旁 `[137.5, 88.5]`，保证进山斜坡全程通畅并维持青云塔视线遮挡变化。
- **去除顺峰山捷径与草地过多空气墙 + 落水/落崖强制遣返**：
  - 开放公园干地草坪与 3 条捷径两侧的通行边界（`parkRideable` 仅保留实体建筑/牌坊石柱/护桩/树干/桥栏/青云塔陡坡核心及外围陡山物理阻挡），分离 `paved`（`路面抓地`）、`gravel`（`碎石路面`）与 `grass`（`草地减速`）三级地表判定。
  - 新增 `parkInWater`（湖区多边形 + 桥侧水道检测，桥面除外）与 `parkMountainDropOff`（山路高层悬崖检测）：骑手落水或冲出山路悬崖时触发**强制遣返赛道**（计时赛自动 `rejoin()` 传回赛道并 `+2.0s` 罚时，自由骑行传回最近路面并弹出 HUD 提示）。
- **可选本局「车辆碰撞箱」开关**：
  - 设置面板新增 `车辆碰撞箱` 开关（`preferences.collision`，默认关闭）；开启后单人游玩会与深大车流 / 顺峰山观光车产生实体 OBB 推离与减速碰撞，联机开启时同时支持房内骑手间实体碰撞推挤。
- **联机模式扩展（顺峰山地图 + 赛前改车倒计时 + 碰撞箱规则）**：
  - 开放顺峰山公园在线联机游玩（取消顺峰山联机按钮隐藏，`server.mjs` 支持 `shunde` 赛道校验）。
  - 新增联机**改车时间**设置（`0–180s`，UI 默认 `30s`）与**车辆碰撞箱**房间规则；房主发车后若设定改车时间大于 `0`，全房进入 `tuning` 阶段，支持直接在车库/工坊内查看实时倒计时、即时同步配件与涂装、个人点「完成改装」提前就绪（全员完成或倒计时结束自动进入发车倒计时，房主亦可点「立即发车」跳过）。
  - `server.mjs` 本地存档迁移序列新增 `../forzero-budget-1.8.1/save/player-data.json` 最高优先级。
- **1.8.5 性能与减面专项优化**：
  - **顺峰山物理 CPU 大幅减负**：qingyun.js 新增 `parkWaterBounds` 湖区 AABB 预剔除，shunde-mountain.js 预计算 `shundeHighRiskShortcuts` 段向量与外接框，且 `moveCyclist` 与 `parkRideable(x,z,true)` 合并重复落水/悬崖/路面判定。120 Hz 单步耗时：`shunde-endur-default` 由 `150.38 µs` 降至 **`29.71 µs`**（约 **5.06×** 提速，60 Hz 单帧 `0.059 ms`），`shunde-lake` 由 `121.30 µs` 降至 **`32.07 µs`**，`shunde-endur-coll+wind` 由 `148.76 µs` 降至 **`45.70 µs`**。
  - **深大 / UCL 静态减面（零可见轮廓损失）**：`deciduous`/`palm` 默认使用 `light = true` 树冠细分（完整保留树位随机数序列）并将荔枝果改为紧凑小方块；深大 `lamppost` 灯头改用盒体/6 边管体；UCL 收敛 `londonFence`（`1.35m` 间距 4 边无盖管）、`londonLantern`、`londonArch` 细分并仅在 1–2 层保留细窗棂/窄窗台。深大静态三角面由 `689,567` 降至 **`432,323`**（`-37.3%`），UCL 由 `426,032` 降至 **`302,654`**（`-29.0%`），顺峰山维持 **`105,324`** 不变。
  - **渲染与加载提速**：硬件 GPU（`1280×720` `auto`）深大起点 `74.8 → 192.0 FPS`、UCL `73.1 → 165.0 FPS`、顺峰山牌坊 `72.4 → 170.6 FPS`、伏波桥 `82.0 → 172.2 FPS`，冷启动 `1,086 → 790 ms`；SwiftShader 纯软渲染（`987×522` `fast` + `fxaa`）深大起点 `24.5 → 30.4 FPS`、UCL `24.2 → 26.6 FPS`；稳态显存缓冲 `0 / 0`。

## 1.8.1 · 发布前品牌与工程整理
- **品牌与标识更新**：
  - 正式英文名定为 **FORZERO: BUDGET**，中文名定为 **有限竞速：零预算**
  - 接入纯代码原创 SVG Logo（`FORZERO: BUDGET` 深黑竞速风格）至顶栏、主菜单自由骑行面板、WebGL 加载界面（`#bootLoader`）及 SVG Favicon。
- **玩家默认名与商标合规**：
  - 新玩家默认名称与空名称回退统一为小写 `player`（前端 `DEFAULT_RIDER_NAME` 与联机服务端 `normalizeName` 同步），清除源码中硬编码的开发者个人名称，同时完整保留已有玩家本地存档及已导出 `.ghost.json` 影子中的原始名称。
- **工程与许可整理**：
  - 根目录新增 `LICENSE`（PolyForm Noncommercial License 1.0.0 原文与 `Required Notice`）、`README.md`、`CHANGELOG.md`、`.gitignore`，同步更新开发交接文档并清理示例 IP。
  - 当前 1.8.1 发行目录与交付文件更名为 `forzero-budget-1.8.1/`、`forzero-budget-mobile-1.8.1.html` 与 `FORZERO-WORK-GUIDE.md`（保留内部构建目录及历史版本目录名以兼容测试与旧存档迁移）。
- **趣味配件**：
  - 电动自行车（新国标）电控输出默认配置为「原厂配件」（`stock`，最高速度限制为 `25 km/h`），并保留「标准输出」（`standard`，`48 km/h`）等可选调校。
- **顺峰山性能优化**：
  - 精简顺峰山路旁乔木（`deciduous(..., light=true)`）与棕榈（`palm(..., light=true)`）网格细分数及隐蔽内枝、外围山丘背向球冠（`parkHills`）、环湖外围树带与碎石路缘标记密度，并在 `plantMountainTree` 中区分路旁圆冠与远坡轻量树冠，顺峰山总静态实体三角面由 `168,826` 降至 `101,602`（其中 `foliage` `99,292 → 51,948`，`scenery` `61,114 → 41,234`）。
  - 将 `parkReflectionBounds` 收紧为贴合实际湖区与桥道水面的 28m 网格分块（避免陆地触发全屏宽反射），并在渲染管线中为镜像反射加入 `275m` 水平距离裁剪、反射单次阴影采样及 95m 外主阴影单次采样 / 近景阴影裁剪。

## 1.8.1 · 顺峰山山地扩展与玩法升级
- 顺峰山公园新增「神步山爬坡赛」（`516.04 m`，爬升 `34.0 m`）、「神步山下坡赛」（`498.33 m`，下降 `34.0 m`）与「顺峰山环山耐力赛」（`shunde-endurance`，约 `1,954 m` 闭环串联牌坊、青云湖、伏波桥与神步山上下坡，固定赛道总计 `20` 条）。
- **碎石路独立物理分级**：顺峰山路内碎石段与深大/UCL 离路草地分离，保留越野配置抓地与极速优势的同时，提升非越野轮胎的压实碎石巡航极速（`×1.32` 自行车 / `×1.18` 电动与摩托基准草地上限，不超过公路极速）、缓和超速入区减速与滚阻，并开放弱化冲刺推力（`0.68×`）以改善爬坡二次起步与下坡连贯手感。
- **高风险窄切捷径、观光车尾流与公园闪送**：
  - 新增 3 条顺峰山窄切线（`牌坊东弯窄切线`、`神步山林间土坡捷径`、`下山坡脚林荫斜切线`），搭配护桩标识与大地图橙色虚线标记。
  - 环青云湖主路新增 6 辆随高程起伏的观光接驳车，支持自由骑行与计时赛触发自行车尾流破风。
  - 顺峰山开放自由骑行「闪送」模式（`CampusCourier` 覆盖牌坊、伏波桥、青云塔山脚与神步山观景台等 10 处高程地标）。
- 地图区分为上山橙色与下山浅蓝路线，「看赛道」支持高亮并展示海拔剖面；碎石段提供路牌提示与 HUD `碎石路面` 反馈。
- `server.mjs` 本地存档自动迁移序列加入 `1.8.0` 优先级。

## 1.8.0 · 顺峰山公园与三站直达
- 新增「佛山顺德 · 顺峰山公园」场景及「青云湖环线」（`1,072.74 m`，含顺峰山牌坊、九孔伏波桥与青云塔）。
- 深大粤海、伦敦 Bloomsbury（UCL）与顺峰山公园支持任一站台间直达旅行。

## 1.7.0 · 玩法深化与多影子系统
- 电动自行车（`48 km/h`）、电动轮椅（`36 km/h`）节奏升级，越野小摩托保持 `63 km/h`。
- 新增实时滚动毫秒差（`#liveDelta`）、周赛绑定天气与风场（`1.0–2.4 m/s`）、紫牌大师挑战与 16 赛道勋章总览、限定涂装（`amethyst` / `obsidian`）、自由骑行「校园闪送」、多影子同场群跑、联机 `random`（盲盒随机）与 `triathlon`（铁人三项）赛制、动态车流尾流与 Web Audio 动态骑行音效。

## 1.6.1 – 1.6.6 · 街景、赛道 v2 与稳定性迭代
- `1.6.6` / `1.6.5`：历史坏档回退保护与存档恢复加固。
- `1.6.4`：消除 `avoidWall()` 离散采样镜头抖动、统一更名「友人对战」、修复周赛检查点与过点反馈。
- `1.6.2` – `1.6.3`：新增深大「荔香公园城景环线」「白石科创城际冲刺」与 UCL 4 条赛道，种子系统升级至 v2（`S2-*` / `U2-*`）。
- `1.6.1`：工坊极速看板、UCL 正门共面闪烁修复、手机竖/横屏自适应与独立单文件构建。

## 1.6.0 · 自行车工坊与骑行姿态
- 新增自动双姿态（伏身破风 / 起身摇车）、自行车专属反馈 HUD（坡度/踏频/抓地余量）、门类联动 3D 车模与 LRU 缓存、4 套预设与 5 槽外观定制。

## 1.4.0 – 1.5.0 · 联机主机壳、天气与复盘
- `1.5.0`：全车型平衡改装（自行车 5 槽 + 摩托/电驴/轮椅各 3 槽）、4 种时段天气、高风险切线近路、俯视图走线对比与区间单练、本地 `save/player-data.json` 自动同步及 `sound/` 自定义音效目录。
- `1.4.0`：多文件目录与 `--app` 本地房主应用壳，支持跨源直连 IP 好友房。

## 1.0.0 – 1.3.2 · 初始发布与早期演进
- 深圳大学粤海校区 3D 计时赛起步，陆续引入伦敦 Bloomsbury（UCL）地图、种子赛道、`.ghost.json` 友人影子、WebGL 2 静态分块性能优化与 WebRTC 多人联机原型。
