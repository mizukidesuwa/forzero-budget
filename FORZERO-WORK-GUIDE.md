# FORZERO: BUDGET（有限竞速：地贫线）开发速查

按[文件](#按文件运行检查)选测，按关键词跳到[玩法与模拟](#52-运行时与模拟)、[手机](#游戏手机与剧情工坊)、[建模](#查找建模与验收)、[性能](#性能对照)或[发行](#发行与存档)。仓库规则见 [AGENTS.md](AGENTS.md)。

## 按文件运行检查

首次检出用 Node 22 运行 `npm ci`。在仓库根目录预览或实测。有删除、改名或未跟踪文件时用 `--changed` 对照 HEAD。纯升版和发行按实际 Git 基线判断。

```powershell
node scripts/verify-all.mjs --file=src/ride/drafting.js --dry-run
node scripts/verify-all.mjs --file=src/ride/drafting.js --file=src/race/rival-pace.js --summary
node scripts/verify-all.mjs --changed --summary
```

同一源码已构建可加 `--skip-build`。验证脚本和工作流也可能归属业务模块。未登记路径或缺少可比基线时扩大检查范围。

| 要改的规则 | 维护入口 | 快速复验 |
| --- | --- | --- |
| 依赖、隔离、类型指令、剧情文本 | [ESLint](eslint.config.mjs)、[正反例](scripts/verify-lint.mjs)、[类型范围](jsconfig.json) | `npm run lint`、`npm run typecheck`、`node scripts/verify-lint.mjs` |
| 路线往返、预算边界、固定步长、成绩与活动归属 | [固定种子属性测试](scripts/verify-properties.mjs)、[进程隔离的变异测试](scripts/verify-mutations.mjs) | `node scripts/verify-mutations.mjs` 先跑原版，再要求每处变异命中指定断言。两项都进 `npm test` |
| 依赖环、纯规则间接读取实时状态、共享规则、词条及占位符、版本和工作流 | [源码检查](scripts/lib/source-contracts.mjs)、[安装前源码检查](scripts/verify-hygiene.mjs) | `npm run verify:hygiene` |
| 文件归属、共享检查、构建需求 | [模块](scripts/verification-modules.mjs)、[检查清单](scripts/verification-catalog.mjs)、[调度](scripts/verify-all.mjs) | `node scripts/verify-ci-scope.mjs` |
| 托管并行检查和复跑 | [源码分组](scripts/ci-scope.mjs)、[浏览器分组](scripts/lib/ci-browser.mjs)、[CI](.github/workflows/ci.yml) | `node scripts/verify-all.mjs --skip-build --check=browser --part=mobile --summary` |

### 验证摘要

成功只回传摘要，失败按 `failure.reproduce` 定位日志，修复后复验。保留 `dist-v2/verification/` 的[报告和日志](scripts/lib/verification-summary.mjs)。仅在输入与条件一致时用 `--reuse=<report.json>` 复用[允许的检查](scripts/lib/verification-inputs.mjs)。`hardware` 项另在实机验。

GitHub 上先看 Scope 摘要的选测原因和分组数。Linux 构建一次，源码检查与浏览器共用产物并行执行。16 项及以上的 Node 计划分为最多四组，静态检查在首组执行。Windows 独立验证。每个入选分组都必须通过。同一提交只重跑失败任务，源码、构建或工作流变化后按新提交重新选测。耗时从选测起算，普通 PR 目标 5 分钟，全量或大范围变更 15 分钟，正式发行 20 分钟，超预算在 Actions 提醒。记录耗时与断言结果分开处理。

已有匹配构建时用 `node scripts/verify-all.mjs --skip-build --check=<检查> --part=<分组> --summary` 复现。省略 `--part` 保留本地完整流程。浏览器分组只用于独立场景，单组通过不能代替整项验收。

| 检查 | 分组 |
| --- | --- |
| `browser` | `mobile` 触屏、`desktop` 桌面骑行、`launcher` 启动与存档、`display-desktop` 和 `display-mobile` 画质 |
| `yuehai-browser` | `ride` 旅行、比赛与恢复存档，`views-1`、`views-2`、`views-3` 按顺序覆盖全部机位 |
| `bloomsbury-browser` | `ride` 旅行、街边活动、比赛与触屏，`gallery` 覆盖全部机位 |

### 触屏旅行与资源回收

- [iOS 骑行与跨图性能计划](src/runtime/PLAN.md#ios-骑行与跨图性能计划)列出按需光照、分阶段上传、持续骑行、静态资源预编译和分区回收的任务编号、依赖与验收方式。
- [6.0.1 触屏性能报告](src/render/ios-performance-6.0.1.md)列出八图对照和未测项。[场景装配](src/ui/riding-scenes.js)绑定画质、分层上传和回滚。用 `node scripts/compare-scene-queries.mjs --baseline=<原源码目录> --uploads --active --lighting-cycle` 补验同图升降档，另跑 [measure-scene-transfer](scripts/measure-scene-transfer.mjs) 记录暂存和失败回滚。
- [建筑内存对照](src/render/solid-memory-6.0.1.md)列出八图首访、重访和分项结果。用 `node scripts/measure-scene-transfer.mjs --baseline=<原源码目录> --touch-standard --overlap --pages` 对齐画质，补采树木展开和道路合并。原版也已分批时加 `--baseline-pages`。用 [verify-solid-pages](scripts/verify-solid-pages.mjs) 或 `--check=solid-pages` 对拍五图近远景逐索引属性、墙面、高程和周边图层。
- [measure-touch-travel](scripts/measure-touch-travel.mjs) 接受输出 JSON 和依次运行的构建目录。Windows 进程工作集另加 `--working-set`。单独测大缓冲上传时的堆读数加 `--upload-memory`。[measure-touch-passes](scripts/measure-touch-passes.mjs) 使用 `--profile-passes` 开发构建，分列 CPU 提交和 GPU 查询。触屏定帧用 [compare-ride-rendering](scripts/compare-ride-rendering.mjs) 加 `--touch-images --images-only --fixed-prelude`。构建试验 `--lazy-surveys` 不进入发行。分区试验 `node lab/measure-partitions.mjs` 仅在 dist-v2/foliage-experiment 生成三个测量页和本地二进制。
- 用 `node scripts/verify-mobile-lifecycle.mjs --london --ride-seconds=5 --interrupt` 分别在建筑写入中和整层上传后取消，再注入一次上下文丢失，复核旧图和重试。另用 `--fail-upload` 测首块申请失败，`--fail-page` 测部分写入后失败，三种命令分开跑。
- 在本机执行 `npm run build` 后运行 `node scripts/serve-ios.mjs`。仅提供测试首页与单文件游戏。多个网卡时用 `--host=<电脑的局域网 IPv4>` 指定。测试页只在本浏览器放置测试设置，存档按站点隔离。用 `--host=127.0.0.1` 可在电脑上检查页面，手机需要使用局域网地址。
- 香港直达伦敦 UCL 使用 `node scripts/verify-mobile-lifecycle.mjs --london --resolution=auto --ride-seconds=6`，手机视口 390 × 669、三倍像素密度。加 `--fail-upload` 在首次上传时注入一次失败，检查香港画面、网格、自由骑行和重试。加 `--all-maps` 继续骑完其余地图。大型静态顶点缓冲按单块至少 1 MiB 统计，不含索引、纹理或浏览器内部开销。
- 切图时 `→` 后记录目的地和最新进度，依次包括 prepare、build、buildings、trees、ground、roads、traffic、uploaded 和 first-draw。submitted 表示绘制已提交，不能证明屏幕已显示。若页面重启，最后一个进度只能限定排查范围，不能单独认定故障原因。
- 触屏帧率上限与恢复窗口见 [参数](src/data/frame-timing.js)、[绘制调度](src/runtime/frame-pacing.js)。[运行记录](src/runtime/ride-journal.js) 以 5 秒为间隔，另记切图、暂停、恢复和 WebGL 事件。设置中的「慢帧诊断」可查看上次运行。记录不写入导出存档，浏览器存储不可用时跳过。只有开启续骑且位置安全的个人自由骑行才定期更新停车位置。
- 构建后运行 `node scripts/verify-mobile-lifecycle.mjs --ride-seconds=8 --all-maps`，加 `--tablet` 换平板视口。首次启动等待 9.5 秒，从香港出发，在八张地图分别从车站落点推摇杆、暂停、点继续并再次推杆。保留车流和碰撞。去掉 `--all-maps` 只测香港到粤海，`--resolution=auto` 测自动分辨率，`--build=<旧构建目录> --measure-only` 留对照。详细提交间隔、纹理与附件申请字节及画面在构建目录的 `ride-*.json` 与 `ride-*.png`。暂停由脚本触发，不能由此判断真机自动暂停的原因。
- 真机使用同一机型、朝向、天气与路线，先标准原生、自动抗锯齿，再对照自动分辨率。iPad Pro M1 和 iPhone 13 Pro 分别用 Safari 与 Chrome 从香港旅行、直接起步、连续骑行至少 30 分钟，核对卡顿、切后台、继续骑行和是否重载。若异常，先截测试页的记录，标注设备、系统、浏览器、时刻和地图。页面重载不等于已查明系统终止原因。

- 6.0.1 时间与天气见 `src/data/weather.js`、`src/world/traffic.js`、`src/render/atmosphere.js`、`src/ui/settings-dialog.js`。联机协议 v9 见 `src/data/shared-rules.cjs`、`src/online/room-rules-ui.js` 和 `server/server.mjs`。执行 `node scripts/verify-six.mjs`、`node scripts/verify-deterministic-race.mjs`、`node server/verify.mjs`、`node scripts/verify-four-player.mjs` 验时分、天气、成绩兼容和房主同步。手机实骑覆盖平板横竖屏 300% 摇杆。
- 手机实骑用 `node scripts/verify-browser.mjs --mobile-only` 验横竖屏。默认左摇杆以落指点为原点，横拖精细转向，上推加速、下拉制动，斜推合并两轴。技能键与摇杆中心等高。核对直行按技能时转向维持零、任一指取消时另一指不丢输入。「左右手互换」只调换两侧区域。关闭「触屏摇杆」后验双键与踏板。仅详细 HUD 显示随加速和刹车变化的轮载表。
- 本地双键验收见 `.dsh/skills/verify-forzero/SKILL.md`。手势在 `verify.mjs`，帧校验在 `frames.mjs`。

- [移动端稳定性实测](src/render/mobile-stability.md) 记录分配口径、同机对照和真机排查。画布改尺寸走 `src/core/canvas-size.js`，触屏布局合并走 `src/render/viewport.js`。前后台与上下文事件共用 `src/ui/render-loop.js` 的帧调度，重建时保留 `src/runtime/world-lifecycle.js` 的当前索引和车流，骑手与车身资源按上下文重新创建，见 `src/render/ride-models.js`。
- 构建后用 `node scripts/verify-mobile-lifecycle.mjs --rounds=10` 在离线触屏包上执行七图十轮、四天气、分辨率和抗锯齿切换、页面冻结与 WebGL 丢失恢复。报告写入构建目录下的 `mobile-lifecycle.json`。选测 `node scripts/verify-all.mjs --skip-build --check=mobile-lifecycle` 跑一轮。旧构建加 `--build=<目录> --measure-only` 只采集共同指标。
- `node scripts/compare-scene-queries.mjs --baseline=<修改前含 src 的目录> --uploads` 对比七图首次和再次建图的独占顶点容量，核对打包后顶点及近远景索引摘要。去掉 `--uploads` 验高程、地表及跟车相机。
- 6.0.1 在上述上传命令后加 `--active`，加载当前八图，逐图对照首访与再访的分块顶点、近远景索引、实例、65,536 处地形高度和光照图集。查看[内存实测与复测口径](src/render/memory-6.0.1.md)。`scripts/verify-performance.mjs` 的 `sampledJsHeapMedian` 取每图预热后 300 帧的中位数，`--retained-heap` 单独运行。
- `node scripts/verify-map-assets-perf.mjs --uploads --harbor` 检查共用顶点缓冲的缩短、扩容与释放，按底层缓冲去重统计暂存。伦敦换图后的索引回收用 `node scripts/verify-performance.mjs --hardware --route --cycles=2 --retained-heap` 比较第二圈。桌面本地服务和房主端对两种传输编码的内容校验见 `node scripts/verify-desktop-start.mjs`。
- 拍动态标记时可给 `scripts/compare-ride-rendering.mjs` 加 `--images-only --fixed-prelude` 对齐进图前的时钟。遇到差异时用同一份构建对拍核验。计时和性能门槛检查不使用这个选项。

- `src/core/sign-source.js` 保存路牌绘制参数，`src/render/mesh-resources.js` 按来源管理纹理。触屏宽度上限在 `src/data/display-resolution.js`。旅行目的地预加载见 `src/ui/medal-travel.js`。同图和跨图旅行在 `src/runtime/travel-activity.js` 统一选线和结算，跨图预加载后按本次活动快照复核修订和目标赛道，上传成功后再选线。切图顺序和失败回滚见 `src/runtime/world-lifecycle.js`。
- 运行 `node scripts/verify-whut-browser.mjs --build=dist-v2 --platform=mobile --memory` 或 `npm run verify:all -- --check=touch-travel`，覆盖三倍像素密度的竖屏出发、香港与武理往返、横竖屏切入广工和郑大、大地图缩放定位和栖霭湖按需加载。检查画布复用、纹理释放和 WebGL 错误。浏览器报告的堆和缓冲区采样不能代替 iPhone 真机进程测量。
- 路牌的牌面和纹理层分开计数。上述 `--memory` 检查按绘制文字及底色、墨色计算预期图层，并核对浏览器实际上传的各块牌面、顶点层号、配色、索引、纹理分辨率和完整 mip 链。

### 游戏手机与剧情工坊

外部包只含数据和纯文本，权限由本地授予。App 只收快照和操作。读消息、收起、看地点、改道、接任务互不代办。桌面与离线触屏均验外部导入、续档、失效回复、分支和开放日程。

- [剧情包作者指南](src/world/maps/UGC.md#制作配套剧情)。src/ui/phone/shell.js 管页面和清理，install.js 装配受限接口，ride-apps.js、story-apps.js、venue-apps.js 实现仪表、地图、消息、日程及地点与消费。src/ui/ride-status.js 显示节点声明的提示。样式见 src/styles/phone.css。
- 地图级路边可交互地点契约在 `src/data/map-venues.js`（消费账本与武理 15 处试点），3D 路边地环浮标在 `src/render/venue-markers.js`，交互与自由骑行转向导航控制器在 `src/ui/map-venues.js`。
- src/race/story-package.js、story-mail.js、career-runner.js、career-store.js 校验内容、投递消息和结算。src/ui/story-workshop.js、story-presentation.js、story-visit.js 接入内置作品、外部文件、双界面与到达任务。武理时间与来信见 src/data/whut-agenda.js，手机投影和回复见 src/ui/whut-phone.js。
- 执行 node scripts/verify-phone.mjs 和 node scripts/verify-phone-browser.mjs --build=dist-v2，后者追加 --story 验实际导入或 --whut 验更换地图。--platform=mobile 使用触屏模拟。node scripts/verify-whut-browser.mjs --build=dist-v2 --paths 验不看手机骑到、错过、改道、跨日和工坊隔离，--changed 验原地点、群消息和课表同时变更。

### 闪送导航与屏幕安全区

- `src/ui/courier-activity.js` 按当前活动、地图修订与目标更新路线。`src/world/road-guidance.js` 与 `src/data/navigation.js` 提供统一道路规划与多源引导仲裁，`src/world/courier-directions.js`、`school-directions.js` 复用其转向预告、`src/ui/ride-status.js` 横条和地图引导线。没有路网时显示直线方向。剧情专用订单沿用剧情导航。
- `node scripts/verify-route-builder-chase.mjs` 验六图连通、途中投递点与转向。`node scripts/verify-ui.mjs --screenshots` 验模拟安全区、触屏按键和菜单返回。`node scripts/verify-browser.mjs` 验全屏功能可达。

### 武汉理工大学 · 武理的一天

- 「菜单 → 剧情」见 `src/index.html` 的 `rcNav-story`、`rcStory` 和 `src/ui/launch-menus.js`。`src/ui/whut-session.js` 维护无 DOM 的剧情日程状态机，`src/ui/whut-day.js` 管入口、对话框绑定、续玩和退出，`src/ui/venue-controller.js` 解耦路边交互点状态，`src/ui/story-workshop.js` 复用工坊入口。`summary` 的 `ride` 回到同晚 `roam`，只有 `next` 走 `finish` 并跨日。`--branches` 验退出后继续夜骑，`--evening` 验重新打开小结跨日。
- 内置剧情修订 4 通过 `src/data/story-calendar.js` 的独立随机流、加权抽取、分时钟、候选结束时间和选择记录组织日程。其他内置作品可传入自己的事件池、时间窗与历史记录，外部 JSON 权限不变。课程、站点距离和自习见 `src/data/whut-schedule.js`。选择及次日回复见 `whut-life.js`，闲聊见 `whut-chats.js`，旧档保留在玩日原教室。
- `node scripts/verify-whut-browser.mjs --build=dist-v2 --calendar` 检查白天到馆、跨日选择、东院课表、主动导航前后的选站高亮和实骑签到。追加 `--platform=mobile` 验离线触屏。单独用 `--branches` 验到馆选时和结算，`--evening` 验修订 3 迁移、等座和打机后补自习，`--attendance` 验点名截止、主动迟到导航、下课清理和缺勤续档，`--open` 覆盖跨日停课和补笔记，`--mall` 验佰港城常驻标记、自由骑行连玩、存档隔离和深夜重玩，`--arcade` 验双人演出与恢复。`node scripts/verify-whut.mjs` 还核对 2000 个日程、双语对话分支、已读续档、过期回复与上课入口坐标。

- [勘图、取景和上下层](src/world/maps/campus-plan/WHUT.md) 对应 `src/data/whut.js`、`src/world/maps/whut.js`、`src/world/maps/campuses/underpass.js` 及 `src/world/assets/{whut-landmarks,underpass}.js`。常规多人、挑战和工坊共用 `src/data/maps.cjs`。车群与临时事件沿用 `commute.js` 和 `traffic-sites.js`。
- `src/data/whut-day.js` 维护剧情包、游戏周、站点与作息，`whut-english.js` 维护英文消息。`src/ui/whut-session.js`、`src/ui/whut-day.js` 和 `src/styles/whut.css` 负责入口、到点、暂停与续玩。`src/world/school-shuttle.js` 采样运营线路，`school-directions.js` 与 `src/world/road-guidance.js` 从工坊路网计算引导。
- `node scripts/verify-whut.mjs` 验四周排程、12 对有向站点以及 25 处减速带的网格、双向与四车型响应。`node scripts/verify-campuses.mjs --whut` 验双层实骑、全校往返与六赛，可分开追加 `--activities`、`--generated`、`--opponents`。浏览器另加 `--browser`，按目的选 `--exchange`、`--views`、`--transfer` 或 `--platform=mobile`。
- `node scripts/verify-whut-browser.mjs` 默认读取 `dist-v2/`，也可设 `FORZERO_BUILD_DIR`。可选 `--platform=mobile` 测触屏，`--day` 跑至次日，`--skip` 跳过首程校车，`--branches` 验取消、读档、迟到、自习、换图与替换活动，`--english` 验英文，`--memory` 验连续换图。用 `--build` 与 `--out` 指定构建和证据目录。
- `FORZERO_RELEASE_DIR` 指向预览内 desktop，运行 `node scripts/verify-four-player.mjs --campus=whut --course=morning --drive --rush --network-only`。性能入口 `node scripts/verify-player-performance.mjs --map=whut --traffic=rush --hardware --section=morning,924`，用 `FORZERO_BUILD_DIR` 指向预览。

- `whut-grounds.js` 布置停车、街具、林荫和城市远景，发射器在 `src/world/assets/whut-street.js`。剧情的定向车流用 `src/data/commute.js` 的 schoolRush 和 schoolFlow。事件前置条件、日记、规则提示与现场回复均在 `src/data/whut-events.js`。`src/data/whut-messages.js` 负责按里程、时段和地点投递，保存本日已见消息，处理闲聊和邀约。街机对应 `src/{data,render,ui,world/assets}/whut-arcade.js`，站姿在 `src/ride/models.js` 的 standingRider。
- `verify-whut-browser.mjs` 追加 `--moving` 实测行驶中打开课表、近站上车和变更行程，`--bump` 实测博学楼前路低速起伏与高速落地，`--chat` 实测骑行中收到闲聊、直接回复及消退，`--parcel` 核对邀请、未读续玩、拒绝、直接骑远及到站揭晓，`--open` 实测跨日及跨周，`--arcade` 测过场和恢复，`--public` 验公共照明。指定测试用 `WHUT_ENCODER` 为本地 FFmpeg 路径后，`--arcade` 同步输出画面，`--film` 录南湖到西院两段校车。运行游戏不依赖编码器。`node scripts/verify-whut-motion.mjs` 采集双洞运动，`--before --build=<对照目录>` 复验旧构建，`--matrix` 加双向、晴雨夜和镜头，另加 `--mobile` 验触屏视口。
- 自由骑行和剧情共用 `src/world/school-shuttle.js` 的站亭、停靠点判定与线路采样，以及 `src/ui/whut-day.js` 的上车按钮和乘车流程。自由乘车由 `campus-shuttle` 管理暂停、退出和切换活动。剧情乘车沿用原任务。
- 运行 `node scripts/verify-whut-browser.mjs --free-shuttle` 验证未开启剧情时的四站换乘、站亭侧上车、暂停、退出及存档隔离。加 `--platform=mobile` 验触屏。

### 地图制作与渲染

- [伦敦 · UCL 重制决策与验收](src/world/maps/campus-plan/BLOOMSBURY.md)和[米制勘图记录](src/world/maps/campus-plan/BLOOMSBURY-SURVEY.md)。[离线制备与校验](lab/art/bloomsbury/prepare.py)、[参数与赛线](src/data/bloomsbury.js)、[地图入口](src/world/maps/bloomsbury.js)、[通行](src/world/maps/bloomsbury-layout.js)、[地形](src/world/maps/bloomsbury-terrain.js)、[街景](src/world/maps/bloomsbury-scene.js)、[沿街立面](src/world/maps/bloomsbury-facades.js)、[主庭院](src/world/maps/bloomsbury-wilkins.js)、[工程学院](src/world/maps/bloomsbury-engineering.js)、[车流](src/world/maps/bloomsbury-traffic.js)。
  - 常规版内置伦敦。[校园与后巷](src/world/maps/campus-plan/BLOOMSBURY-CAMPUS.md)、[13 个车站](src/world/maps/campus-plan/BLOOMSBURY-STATIONS.md)、[跨图选站](src/ui/travel-stops.js)、[街边地点](src/data/bloomsbury-life.js)、[固定赛和种子](src/data/bloomsbury-rides.js)、[工坊与常规导航](src/world/maps/bloomsbury-network.js)。`node scripts/build-bloomsbury.mjs` 在 `dist-v2/bloomsbury/` 输出[独立直达版](scripts/build-bloomsbury.mjs)和[校园 A/B 双线导览](scripts/lib/bloomsbury-guide.mjs)。
  - `node scripts/verify-all.mjs --module=bloomsbury --summary` 复验[赛线、车站、碰撞与车流](scripts/verify-bloomsbury.mjs)、[工坊和导航](scripts/lib/bloomsbury-routes.mjs)、[独立版](scripts/verify-bloomsbury-browser.mjs)、[常规桌面和离线手机](scripts/verify-bloomsbury-release.mjs)及架构。`FORZERO_BUILD_DIR` 指向常规构建后执行 `node scripts/verify-bloomsbury-release.mjs --all-stations`。四人联机运行 `node scripts/verify-four-player.mjs --campus=bloomsbury --course=russell --drive --network-only`，工坊把 `--course=russell` 换成 `--route-kind=network`。
  - [左行与占道位置](src/data/bloomsbury-traffic.js)复用[临停、施工、绕行](src/world/campus-events.js)和[路口让行](src/world/traffic-priority.js)。[车队走线](src/world/maps/bloomsbury-line.js)的[车辆与雨天净距检查](scripts/lib/bloomsbury-rivals.mjs)由伦敦专项执行。四人高峰种子赛用 `node scripts/verify-four-player.mjs --campus=bloomsbury --route-kind=seed --drive --rush --network-only`。
  - `node scripts/verify-bloomsbury-browser.mjs --measure` 加测主庭院、高尔街雨骑、后巷和 Malet Place 夜骑，每段 300 帧。设备、像素、画质、帧间隔和 JS 堆峰值写入 `dist-v2/bloomsbury/render-traces.json`。
- [深圳大学粤海校区 P6 全图](src/world/maps/campus-plan/YUEHAI.md)。[米制底图](src/data/yuehai-survey.json)、[场景参数](src/data/yuehai.js)、[地图注册](src/world/maps/yuehai.js)、[道路与赛线](src/world/maps/yuehai-layout.js)、[连续地形](src/world/maps/yuehai-terrain.js)、[跨区桥](src/world/maps/yuehai-bridge.js)、[场景装配](src/world/maps/yuehai-scene.js)。[南馆](src/world/maps/yuehai-library.js)、[杜鹃山](src/world/maps/yuehai-grove.js)、[树种](src/world/maps/yuehai-trees.js)、[文山湖](src/world/maps/yuehai-lakes.js)、[道路设施](src/world/maps/yuehai-streets.js)、[周边建筑](src/world/maps/yuehai-district.js)。
  - 校内看[校门及入口表](src/data/yuehai-campus.js)、[校园](src/world/maps/yuehai-campus.js)、[门体](src/world/maps/yuehai-gates.js)、[楼前](src/world/maps/yuehai-fronts.js)、[运动场](src/world/maps/yuehai-sports.js)、[林荫道](src/world/maps/yuehai-avenues.js)。校外看[地块表](src/data/yuehai-city.js)、[城市](src/world/maps/yuehai-city.js)、[写字楼](src/world/maps/yuehai-offices.js)、[荔香公园](src/world/maps/yuehai-park.js)。南海大道主桥、匝道和跨校桥共用桥面查询。
  - [赛道与种子](src/data/yuehai-routes.js)、[路网](src/world/maps/yuehai-network.js)、[生活站点及车流](src/data/yuehai-life.js)、[场景设施](src/world/maps/yuehai-life.js)、[荔园小巴](src/world/maps/yuehai-shuttle.js)、[候车和上下车](src/ui/roadside-shuttle.js)。[八赛基线](scripts/fixtures/yuehai-courses.json)记录门位、宽度与里程。
  - [独立构建](scripts/build-yuehai.mjs)生成 `dist-v2/yuehai-p6/index.html`。[互动图册](scripts/lib/yuehai-atlas.mjs)用 `node scripts/lib/yuehai-atlas.mjs --browser` 生成并验收。运行 `node scripts/verify-all.mjs --module=yuehai --summary` 复验[通行与双向赛道](scripts/verify-yuehai.mjs)、[双桥导览](scripts/lib/yuehai-guide.mjs)、[工坊与导航](scripts/verify-yuehai-routes.mjs)、[四载具赛事](scripts/verify-yuehai-races.mjs)、[生活与乘车](scripts/verify-yuehai-life.mjs)、[离线浏览器](scripts/verify-yuehai-browser.mjs)、图册与架构。[八段帧时间对照](scripts/measure-yuehai.mjs)运行 `node scripts/measure-yuehai.mjs --baseline=dist-v2/yuehai-p2/index.html`。`node scripts/verify-player-performance.mjs --map=yuehai --weather=rain` 从「文山湖畔」35 米处用键盘和触屏输入复测。

### 6.0 开发台与晴雨对照

[香港路段表](lab/hong-kong.js)共用赛道和起始里程，新增路段要核对地图修订、自由骑行落点及相机方向。用 `node scripts/capture-six.mjs --hk` 和 `node lab/gallery.mjs --hk` 采集并对照，两次传入相同的 `--baseline=<修改前原生构建目录>`。雨天分开验泥路和沥青。深大保留历史回归。载荷表现随 [驾驶检查](scripts/verify-ride-controls.mjs)、骑手姿态和回放一起验证。

[启动开发台](FORZERO-6.cmd)。[开发构建](scripts/build-six.mjs)、[启动](scripts/start-six.mjs)、[F4 实骑调光](lab/scene-tools.js)、[开发检查](scripts/verify-six.mjs)、[跨图与离线触屏](lab/smoke.mjs)、[几何对拍](lab/verify-geometry.mjs)、[地图远景](lab/verify-hlod.mjs)、[画面采集](scripts/capture-six.mjs)、[五组跨图机位与十二组香港机位](lab/comparison-output.mjs)、[离线对照](lab/gallery.mjs)、[双上下文](lab/transfers.mjs)、[同版校准](scripts/score-six.mjs)。[场景资产编译](lab/art/scenery.mjs)、[替换与回退验证](lab/art/verify-scenery.mjs)。[依赖检查](scripts/lib/runtime-packages.mjs) 在安装前核对版本、完整性与许可。

- [实骑可见范围](src/render/static-visibility.js) 与 [墙体遮挡](src/render/wall-visibility.js) 只影响相机提交。远山轮廓、实例、标牌和骑手分别见 [ridgelines](src/render/ridgelines.js)、[prop-stream](src/render/prop-stream.js)、[label-layers](src/render/label-layers.js)、[rig-batches](src/render/rig-batches.js)。核对扩展与普通绘制时用 `scripts/compare-ride-rendering.mjs` 的 `--no-multi-draw` 和 `--images-only --motion`。

- [场景内存和实骑对照](src/render/scene-performance.md) 记录 5.7.1 工作树对照、硬件口径和复测命令。用 `node scripts/compare-scene-queries.mjs --baseline=<包含 src 的对照源码根目录>` 交错测试深大、栖霭湖的镜头和高程，核对几何与采样摘要。浏览器两版对拍另用 `scripts/compare-ride-rendering.mjs`，可选武理和 `--uncapped` 压力测试。
- `src/core/mesh-channels.js` 负责只读网格的分属性存储和展开。`src/world/mesh-surface.js` 索引原始位置，`src/render/bounds.js` 接手独占的场景缓冲，`src/render/static-vertices.js` 按 GPU 实际读取的属性合并顶点。`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 分开统计原布局和实际顶点字节，并按近远景索引逐项核对。

新地图的场景、危险区、固定赛道、路线码和验收步骤见 [地图制作指南](src/world/maps/README.md)。每周挑战的路网输入、通用引擎边界和复验步骤见 [每周挑战接入规范](src/world/maps/README.md#每周挑战接入规范)。WebGL2 渲染管线、风格化色彩光照与核显预算见 [美术与渲染指南](src/render/README.md)。

广工和郑大见[双校资料](src/world/maps/campus-plan/README.md)、[验收清单](src/world/maps/campus-plan/VERIFY.md)和[交付记录](src/world/maps/campus-plan/DELIVERY.md)。

- [实景依据与校准](src/world/maps/campus-plan/SURVEY.md)关联底图和代码节点。`src/data/{gdut,zzu,campus-survey}.js` 维护校区数据，`src/data/campus-english.js` 维护译名，`src/world/maps/{gdut,zzu}.js` 从 `campuses/` 装配路面、查询和赛道。
- [双校林坡](src/world/maps/campuses/upland.js) 负责网格高程、双向计时和爬升。碎石面与林木在 `campuses/grounds.js`，叠瀑在 `src/world/assets/water-basin.js`。用 `node scripts/verify-four-player.mjs --campus=zzu --course=houshan-trail --drive --network-only` 实跑指定固定赛，广工换成 `--campus=gdut --course=grove-crossing`。
- 执行 `node scripts/verify-campuses.mjs` 及构建后的 `node scripts/verify-campuses.mjs --browser`，报告默认写入 `dist-v2/campus-evidence/`。同脚本 `--generated` 检查工坊与种子，`--opponents` 跑四车与 AI，`--activities` 经 `scripts/lib/campus-activities.mjs` 测活动、场景恢复和成绩。
- `scripts/lib/campus-browser.mjs` 辅助三端验收，`--browser --exchange` 另验两校上传失败恢复、好友对战、双车复盘和闪送标记，`--browser --transfer` 用独立浏览器档将三类反向路线从桌面版导入手机离线版，`--browser --views` 按分区截图。`--browser --platform=mobile` 验离线版，`--platform=pages` 使用 `npm run build -- --pages` 生成的页面。
- 四人实跑用 `node scripts/verify-four-player.mjs --campus=gdut --route-kind=network --drive --network-only`，学校可换 `zzu`，来源另有 `fixed`、`seed`。`node scripts/verify-budget-browser.mjs --campus=gdut` 实测独立存档预算挑战，`node scripts/verify-player-performance.mjs --map=zzu --section=meihu,59 --hardware --desktop-only --require-target` 复验指定路段。两者都能切换为另一校。

## 查找、建模与验收

建模先跑 `node scripts/assets.mjs search 长椅` 和 `node scripts/assets.mjs describe park-bench --json`。优先复用分类资产，保留 legacy。地图包只用 public ID，纯装饰不加碰撞。通过注册和查询接入，共享改动同步调用、测试与指南。

资产验 `map-assets-perf`、几何和硬件基线。独立地图包验导入、资产与约定赛线完赛。栖霭湖同步跑 `verify-shunde2`，大改跑整版与 `verify-four-player --shunde2`，见[挂接步骤](#栖霭湖山道迁移与验证)。

| 任务 | 入口 | 命令 |
| --- | --- | --- |
| 按中文、英文、功能找已有代码 | [命令行](scripts/assets.mjs)、[从源码索引](scripts/lib/asset-index.mjs)、[内部示例](scripts/lib/asset-examples.mjs) | `node scripts/assets.mjs search 接地`、`node scripts/assets.mjs describe emitLeapingCarp --json` |
| 生成一个可导入的示例地图 | [初始化](src/data/asset-examples.js)、[包内资产装配](src/world/map-package-scene.js)、[作者指南](src/world/maps/UGC.md) | `node scripts/assets.mjs example campus-portal --map` |
| 组合、碰撞与曲面 | [局部坐标](src/world/assets/local-model.js)、[截面与缓存](src/world/assets/sections.js)、[用法](src/world/maps/README.md#查找和接入地图资产) | `node scripts/assets.mjs example localModel`、`node scripts/assets.mjs example loftRings` |
| 生成可离线打开的单模型页面 | [生成器](scripts/lib/asset-preview.mjs)、[作者预览](src/ui/asset-preview.js)、[共享 WebGL2 网格](src/render/preview-mesh.js) | `node scripts/assets.mjs preview emitLeapingCarp`、`node scripts/verify-map-author-editor.mjs` |
| 无画面检查几何、接地、通行 | [几何报告](src/ui/asset-inspection.js)、[结构诊断](src/ui/asset-structure.js)、[测试场景](scripts/lib/asset-probes.mjs)、[目录回归](scripts/verify-asset-authoring.mjs) | `node scripts/assets.mjs check all --json`、`node scripts/verify-asset-authoring.mjs` |

## 5.5.0 动态校园

- 入口为 src/world/traffic.js。src/data/traffic-session.js 分隔种子与成绩，src/world/environment.js 捕获预览，src/race/ride-launch.js 在校验发车后抽取随机号。房间由 server/room-rules.cjs 统一时段和种子，协议 v7。无版本前缀的原局沿用原时刻表。已记录的环境与成绩证据保留完整种子。
- src/data/campus-events.js 配置预告、互斥、让行、占道和可通行宽度。src/world/maps/campuses/traffic-sites.js 声明道路和可选转向。src/world/traffic-timetable.js、campus-events.js、traffic-priority.js 建立可直接查询的停车、绕行、车群和让行时间表。src/render/traffic.js 只预测来车提示，不参与物理判定。
- node scripts/verify-dynamic-campus.mjs 验两校七个时段、时刻表、索引、关闭、重开与四条开碰撞赛线。构建后用 node scripts/verify-traffic-sight.mjs 检查桌面及离线触屏输入，保存晴、雨、夜各交会时刻的画面。对比脚本增加 --traffic=rush --traffic-seed=dc1-1-77，可配合 --course=yuanhe --start=255 或 --course=outer-ring --start=1570。旧构建把相同输入读为普通种子。
- 联机按 node scripts/verify-four-player.mjs --campus=zzu --route-kind=network --long --drive --rush --network-only 核对四端在相同比赛时刻的车辆空间位置。回归包括 verify-data、verify-ride-controls、verify-deterministic-race、verify-personal-results、verify-replay-record、verify-campuses 和 verify-map-assets-perf --uploads。

## 生效源码索引

### 5.2 运行时与模拟

- 实骑与独立模拟共用步进，显式传修订查询、车和冻结环境，对拍独立与交错执行。
- 活动用 `GameplaySession.register`，异步和清理核对 `attemptId`。新玩法覆盖拒绝、重试、暂停、结束、取消、切换和成绩隔离。
- 跨图区分已安装和已选修订，异步后重验。上传成功才释放旧场景，失败恢复索引和修订并回收临时资源。触屏单人旅行可提前回收可重建的旧图静态网格缓冲，失败后重建原图并复用旧车流。保留包格式、哈希、安装所有权、成绩键与存档迁移。

| 任务 | 入口 | 定向验证 |
| --- | --- | --- |
| 实时数据与操作 | `src/core/ride-services.js` 提供配装、预算和骑手快照，按本局身份采样联机位置。纯规则从调用方接收数据 | `node scripts/verify-runtime-architecture.mjs` |
| 计时、技能与赛道 | `src/core/clock.js`、`src/ride/vehicle-skills.js`、`src/race/course-rules.js`、`src/data/race.js` 的 nextTrialPhase | `node scripts/verify-deterministic-race.mjs` |
| 发车与追捕 | `src/race/{ride-launch,chase-activity,gameplay-session}.js` 分别负责发车快照、影子追捕和本局生命周期 | `node scripts/verify-chase-blind.mjs`、`node scripts/verify-browser.mjs` |
| 成绩与回放 | `src/race/{result-policy,record-keys,record-settlement,time-trial}.js`、`src/replay/timed-replay.js` | `node scripts/verify-personal-results.mjs`、`node scripts/verify-replay-record.mjs` |
| 独立模拟 | `src/world/simulation-world.js` 保留当前修订查询，`src/simulation/{step,ride}.js` 提供 120 Hz 步进和单车实例。`scripts/compare-loadouts.mjs` 使用此接口 | `node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-esm-parity.mjs` |
| 内容与旅行 | `src/core/content-identity.js`、`src/runtime/{content-catalog,travel-activity,world-lifecycle}.js` 负责修订键、玩法依赖与切图回退 | `npm run verify:all -- --module=content-catalog` |
| 帧调度 | `src/data/frame-timing.js`、`src/runtime/ride-frame.js`、`src/ui/presentation-updates.js` 分开推进模拟和刷新视图 | `npm run verify:all -- --module=runtime-architecture` |

6.0 正式游戏从香港启动，在役图的注册由 src/world/bundled-maps.js 和 src/data/maps.cjs 共同负责。深圳大学粤海校区用 yuehai，伦敦 UCL 用 bloomsbury。旧版 szu、ucl 仅在 src/test-retired-maps.js 中恢复供历史对拍。

驾驶 v8 见 src/data/{ride-controls,dynamics}.js、src/ride/{control-state,dynamics,physics,suspension-pose}.js 和 src/race/ride-rewind.js。进阶、专业的按键刹压由 control-state.js 递增，dynamics.js 按前后轮载荷、刹压和侧滑计算轮胎受力，倒回时恢复悬挂与横向速度。模拟摇杆和扳机直接传入刹力。动态晴雨见 src/data/weather.js、src/render/atmosphere.js 与 src/simulation/step.js。续骑见 src/runtime/resume-ride.js。预算分档见 src/data/solo-budget.js 和 src/race/score-group.js。运行 `node scripts/verify-ride-controls.mjs`、`node scripts/verify-budget-browser.mjs --mobile`、`node scripts/verify-six.mjs`、`node lab/smoke.mjs`。外部剧情使用 scripts/fixtures/visit-contract.mjs 动态生成测试数据，作者套件不附测试内容。

5.x 驾驶规则 v7 保留已有地图包、存档和成绩分组。离地按键与重撞恢复由 `src/ride/physics.js` 和 `src/ride/dynamics.js` 共同处理，参数见 `src/data/dynamics.js`。用 `node scripts/verify-ride-controls.mjs` 验双向压弯重撞、滑行转向、持续刹车和空中特技。用 `node scripts/verify-replay-record.mjs` 验停车回正采样，`node scripts/verify-rider-skins.mjs` 验近景握点、缺失部件与缓存，`node scripts/verify-ride-presentation.mjs` 验桌面与触屏第一人称换装。

### 其他生效入口

| 入口 | 用途与专项参数 |
| --- | --- |
| `src/entry.js`、`src/debug-bridge.js`、`src/test-exports.js` | `src/ride/`、`src/world/`、`src/data/`、`scripts/lib/drive-path.js` |
| `src/ui/language.js`、`src/ui/presentation-text.js`、`src/data/english-text.js` | 设置语言选择、界面词条和动态文案。翻译应用于界面与俯视地图文字。路线身份、记录键及场景招牌沿用原数据　`node scripts/verify-four-player.mjs --drive` |
| [界面开发](src/ui/README.md)、`src/ui/control-groups.js`、`src/ui/course-trace.js`、`src/ui/projected-labels.js`、`src/styles/{launch,results,route-map}.css` | 发车、赛道概要、结算和路线图，中英文及触屏布局　`node scripts/verify-ui.mjs --screenshots` |
| [QSS 2](FORZERO-ROUTE-SKIN-DESIGN.md#qss-2-骑手皮肤)、`src/data/skin-{v2,bases,surfaces}.cjs`、`src/ride/skin-studio.js`、`scripts/skin-studio.mjs` | 两端共用的配方展开、几何、材质与预算。用 `node scripts/skin-studio.mjs bases` 查基础选项，`check 文件.json` 检查，`views 文件.json --all` 输出四车六视图。 |
| `scripts/lib/rider-skin-studio.mjs`、`scripts/verify-skin-studio.mjs` | `node scripts/verify-rider-skins.mjs` 含两代格式的几何、哈希、镜像、锁定和越界断言。构建后 `node scripts/verify-skin-studio.mjs` 检查车库窗口、全屏、四骑和第一人称。追加 `--mobile=dist-v2/forzero-budget-mobile.html --out=dist-v2/studio-touch` 验离线触屏。可传四个 `--sample=文件` 自选骑手。 |
| [骑手皮肤](FORZERO-ROUTE-SKIN-DESIGN.md)、`src/data/rider-skin-prompt.js`、`scripts/lib/rider-skin-{authoring,previews}.mjs`、`scripts/fixtures/rider-skin-reference.mjs` | 提示词、参考模型、预算和关节验证。预览需先构建，可追加多个 `--sample=<回复文件>` 检查四肢绑定　`node scripts/verify-rider-skins.mjs --desktop=dist-v2/desktop --previews=dist-v2/skin-previews` |
| `src/ui/app.js`、`friend-duel.js`、`medal-travel.js`、`workshop-ui.js`、`workshop-loadouts.js`、`race-review-ui.js`、`settings-dialog.js` | 主舞台、模块装配与帧循环调度、友人对战弹窗、勋章/站点旅行与海拔图、车库/预算/四载具自定义配装槽/皮肤导入 UI、赛段复盘与单练控制、二级设置面板 |
| `src/data/interface.js`、`src/ui/hud-controls.js`、`src/styles/ride-instruments.css`、`src/render/ride-camera.js` | 各平台 HUD 信息量（自动、简略、详细）与 HUD 缩放、触屏热区大小分别设置。V 或视角键循环 3P、1P、2P 与 SIDE 侧面跟拍。用 `node scripts/verify-ui.mjs` 和 `node scripts/verify-ride-presentation.mjs` 验布局与镜头 |
| [键位规则](src/data/key-bindings.js)、[键盘按键设置](src/ui/keyboard-settings.js)、`src/ui/stage-modal-router.js` | 默认 WASD 驾驶，Shift 冲刺或使用技能。物理按键映射到操作槽位。改键冲突可交换，Esc 取消，支持恢复默认。连同设置存取、输入释放和快捷键提示一起验收 |
| `src/ui/drive-input.js`、`src/ride/control-state.js`、`src/data/ride-controls.js` | 键盘两段转向、原生标准手柄与触屏 120 Hz 转向轴、四车型底盘配置（`vehicleHandling`）、过弯与雨战摩擦圆物理及切向擦墙。当前驾驶规则为 `ride-controls-v8` |
| `src/data/dynamics.js`、`src/ride/dynamics.js`、`src/ride/wheel-contact.js` | 逐轮接触、载荷转移、横向速度、差速、原地挪车、空中姿态和事故恢复。与 `src/ride/physics.js` 共用 120 Hz 步进。跑 `node scripts/verify-ride-controls.mjs` 和 `node scripts/verify-terrain-transition.mjs` |
| `src/render/rider-view.js`、`src/render/ride-models.js`、`src/render/pose-stream.js` | 第一人称近景网格、骑手与车辆姿态、换车及上下文恢复。用 `node scripts/verify-ride-presentation.mjs --out=dist-v2/ride-v7-preview` 生成四车桌面和离线触屏对照图 |
| `scripts/compare-loadouts.mjs` | 两条走线使用相同预算，分别模拟外侧入弯和晚刹切弯。比较各槽位换件后能达到的最快用时，统计完赛数和压草距离。只使用内存存档，不提交成绩。　`node scripts/compare-loadouts.mjs shenbu-climb ebike 400 day`，依次传入赛道 ID、车型、预算、天气。用 `--keyboard` 对比键盘转向并在轮椅直道使用爆发，可加 `--json` 查看全部配装及未完赛检查点。 |
| `src/data/surfaces.js`、`src/ride/physics.js`、`src/data/parts.js`、`src/ride/vehicles.js` | 压草缓冲按驱动轮此前的铺装或碎石限速过渡。`grassSlowdownScale` 在连续压草 2～8 米之间逐步增加超速阻力，轮胎和避震影响实际减速。四车合规配装逐一核对草地、碎石和铺装极速 |
| `src/ride/ride-feedback.js`、`src/ride/models.js`、`src/ui/audio.js` | 车辆与骑手姿态、路面细振、路面声和擦胎声读取骑行状态 |
| `src/ui/scene-hud.js`、`src/ui/race-hud.js`、`src/ui/mode-hud.js`、`src/styles/hud-compact.css` | 骑行时的计时与任务、导航与警告、阶段提示共用布局与渲染入口。玩法模块提供显示状态 |
| `src/data/vehicles.js`、`parts.js`、`surfaces.js`、`src/ride/loadouts.js` | `src/ride/vehicles.js`、`physics.js` 组装四车型五槽调校，并维护四载具 4 槽自定义配装契约与存档持久化。动力车技能槽只作用于原车技能，火箭沿用独立短爆发 |
| `src/data/shared-rules.cjs`、`server/shared-rules.cjs` | 联机捉人、路线规则/R1 编解码、路网快照与皮肤校验/规范哈希单源真源（双端复用） |
| `src/data/maps.cjs`、`src/world/registry.js`、`src/world/scene-builder.js`、`src/data/courier-sites.js` | 双端共用地图目录、修订绑定的底图与高程、稳定闪送地标和旧发现进度映射　`node scripts/verify-map-registration.mjs --browser`、`node scripts/verify-maps.mjs harbor`、`node scripts/verify-map-assets-perf.mjs --harbor` |
| `scripts/generate-tai-tam-tuk.mjs`、`src/world/maps/packs/tai-tam-tuk.json` | 香港随游戏默认注册，`src/entry.js` 载入同一份地图，由 `src/world/map-packages.js` 区分随附与玩家安装的修订。检查四线双向完赛。去掉 `--check` 重新生成地图包。发行附件与作者套件共用 `scripts/build-manifest.mjs`　`node scripts/generate-tai-tam-tuk.mjs --check`、`node scripts/verify-map-packages.mjs --browser-case=published` |
| `src/data/map-authoring.js`、`src/world/map-package-format.js`、`src/world/map-package-scene.js`、`src/world/map-packages.js`、`src/ui/map-package-controls.js` | 地图内容包、公开资产目录、同修订保存恢复、两步确认删除与延迟卸载、导入后的旅行和骑行 |
| `src/ui/map-workshop-editor.js`、`src/ui/map-author-editor.js`、`scripts/build-map-author-kit.mjs` | 游戏内工坊与作者套件共用离线摆放器。地图数据在页面加载后传入。保存走地图包校验和安装流程，导出与删除按本机地图 ID 和修订号执行 |
| `src/ui/map-author-editor.{html,js}`、`server/map-packages.mjs`、`src/online/map-package-transfer.js` | 单文件 2D 作者摆放器，房主地图下发、客机临时登记和 SHA-256 核对 |
| `src/ui/workshop-skin-{import,preview}.js`、`src/render/workshop-preview.js` | SkinModelSpec 字段定位、车库动作预览与保存应用 |
| `src/data/map-authoring.js`、`src/world/assets/{quarry-block,industry}.js` | 作者套件目录、切石料块、岩壁、工业与水工构件。`scripts/fixtures/deck-contract.mjs` 只用于双层道路与剧情回归。 |
| `src/ui/story-workshop.js`、`src/ui/career-runtime.js`、`src/race/story-package.js` | 外部剧情导入、依赖校验、计时任务预算、正式和试演进度 |
| `src/data/routes.js`、`src/race/seed-code.js`、`src/race/route-code.js`、`src/race/route-key.js`、`src/race/route-validation.js` | 版本化 fixed/seed/network RouteRef、R1 编码、网络 revision/边链校验、canonical key、路线几何指纹和环境键 |
| `src/world/route-resolver.js`、`src/world/route-builder.js`、`src/world/road-network.js`、`src/world/seed-courses.js`、`src/ui/map-controls.js`、`src/ui/seed-dialog.js`、`src/ui/app.js` | fixed/seed/network `R1...` 路线导入、地图点选道路建线、道路边路线重建、方向/圈数变体和联机身份 |
| `src/data/routes.js`、`src/world/workshop-course.js`、`src/ui/minimap.js`、`src/data/shared-rules.cjs` | 六图路线工坊选线预览、出弯检查点、长距离计时和联机期限。用 `node scripts/verify-route-builder-chase.mjs` 验三圈、回放、分享与房间，`node scripts/verify-campuses.mjs --generated` 验双向过门，`node scripts/verify-campuses.mjs --browser --platform=mobile` 验离线触屏。 |
| `src/data/campus-survey.js`、`src/world/maps/campuses/checkpoints.js`、`src/race/course-variants.js` | 武理、广工、郑大的固定赛道按骑行方向布置出弯检查点。用 `node scripts/verify-campuses.mjs` 和 `node scripts/verify-campuses.mjs --whut` 验双向切草过门 |
| `src/data/rider-skins.js`、`src/ride/rider-skin.js`、`src/ride/models.js` | shared-rider-v1 SkinModelSpec、AI JSON/ModelFile 导入、比例/挂点/图元白名单、完整非人类模型发射 |
| `src/data/rider-skin-prompt.js`、`src/ui/settings-dialog.js`、`src/data/shared-rules.cjs`、`src/core/shape.js` | 三档双语提示词、倒角盒网格、导入与联机共用的图元成本和面数上限 |
| `src/ride/vehicles.js`、`src/ride/models.js`、`src/ride/skin-animation.js`、`src/data/vehicles.js`、`src/replay/ghost.js`、`src/online/client.js`、`server/server.mjs` | 独立骑手皮肤缓存、动态四肢踩踏/转向联动、四载具座椅挂点适配、本地/Ghost/联机 profile 与规范哈希 |
| `src/ui/map-navigation.js`、`src/ui/map-viewport.js`、`src/data/map-navigation.js`、`src/ui/minimap.js` | 大地图和回放的手势、缩放中心、点击逆投影与工坊面板　`node scripts/verify-campuses.mjs --browser --platform=mobile --exchange` |
| `src/data/commute.js`、`src/world/commute.js`、`src/world/assets/traffic-vehicles.js` | 分时密度、路段、停靠表、动态骑手模型和高峰车流　`node scripts/verify-four-player.mjs --campus=zzu --route-kind=network --long --drive --rush --network-only` |
| `src/ride/traffic-impact.js`、`src/data/traffic.js` | 车流接触处的相对速度、车型质量、水平冲量与抬升 |
| `src/world/traffic.js`、`src/render/traffic.js`、`src/ride/physics.js` | 车流空间索引与姿态缓存，渲染点与碰撞姿态隔离 |
| `src/world/ride-environment.js`、`src/world/environment.js`、`src/race/environment-key.js`、`src/race/time-trial.js`、`src/race/records.js` | 发车时冻结天气、风场、交通和碰撞。好友影子可在匹配设置下复现房间车流与阵风种子，成绩按完整环境标识比较。旧环境元数据按档案处理 |
| `src/world/ground-paving.js`、`src/world/maps/szu/entrances.js`、`src/world/assets/campus-entrances.js`、`src/data/map-assets.js` | 深大校门、道路分隔带、两校路口铺装裁切与 UCL 庭院参数，见[地图指南](src/world/maps/README.md) |
| `src/world/geometry.js`、`src/world/spatial-grid.js`、`src/world/scene-builder.js`、`src/world/collision-index.js`、`src/world/mesh-surface.js`、`src/world/query.js` | `emitTerrain()` 地形入口、无环道路空间网格（`spatial-grid.js`）、共享网格索引、`surfaceKindAt()` 的路面查询和 `flyoverAt()` 的多层支撑 |
| `src/ride/terrain-transition.js`、`src/ride/physics.js`、`src/render/ride-camera.js` | 移动、滑移和碰撞推挤的落点判定，镜头地形避让 |
| `src/ride/terrain-contact.js`、`src/data/surfaces.js` | 按车型采样前后轴，计算车身垂直速度、俯仰、离地和落地冲击。驱动按后轴路面，转向按前轴路面，轮胎反馈读取接触状态 |
| `src/render/webgl-renderer.js`、`src/render/range-drawer.js`、`src/render/post-process.js`、`src/render/shaders.js`、`src/render/atmosphere.js` | HDR + AgX + 半分辨率 SSAO + Bloom + FXAA 合成、2 级动态 CSM 与全天候单车 `uRiderPos` 接地阴影、宏观半硬折面地形、清澈水体与天气光照 |
| `src/data/ride-presentation.js`、`src/render/{tire-effects,tire-particles,tire-tracks,bicycle-presentation,local-lights}.js` | 读取路面、抓地、制动和坡度。GPU 推进轮胎粒子（70% 贴地细雾 + 30% 低抛水珠 + 压坑水花），按轮迹留刹车印，水坑半透明反光通道，黄昏和夜间从场景灯位选取近灯 |
| `src/render/{static-vertices,ground-cover,frontage-material}.js`、`src/data/map-assets.js` | 分块顶点原地压缩、树下和路肩覆盖、立面进深、夜窗与抗锯齿 |
| `src/world/assets/{campus-architecture,canal-bridge}.js`、`src/world/maps/shunde2/shore.js`、`scripts/lib/verify-lake-architecture.mjs` | 两校建筑和滨水景观、石拱桥、湖渠并集与浅岸、地标净空 |
| `scripts/{compare-ride-rendering,verify-ride-stages}.mjs`、`scripts/lib/{ride-comparison,draw-audit}.mjs`、`scripts/fixtures/next-generation-control.json` | [5.0 同机对照与换机流程](src/render/next-performance.md) |
| `src/render/foliage-sculpt.js`、`src/render/roadside-props.js`、`src/render/scene-upload.js`、`src/render/README.md` | 上传期重塑五档色相树冠与弯折棕榈羽叶，按 96 m 分块布置弯道和树根微地景。相机和两级阴影分开缓存实例页，网格上传后归还独占顶点与索引缓冲 |
| `src/data/tuning-190.cjs`、`server/tuning-190.cjs` | 客户端及 `server/` 房间服务 |
| `src/world/assets/`（`index.js`、`trees.js`、`rail-fence.js`、`street-furniture.js`、`lamps.js`、`barriers.js`、`traffic-vehicles.js`、`masonry-arch.js`、`mountain-scenery.js`、`campus-v220.js`）、`src/world/maps/ucl/gardens.js` 的 `extraGardenFences` | 统一纯函数小件/街具/车辆/精修资产库，供 `geometry.js`、内置地图与自制地图包复用 |
| `src/world/maps/{szu,ucl,shunde}/` 中的 `courses.js` 检查点与地图数据 | `src/world/query.js`、`src/world/scene-builder.js` |
| `src/world/maps/shunde2.js`、`src/world/maps/shunde2/`、`src/data/shunde2-road.js`、`src/data/shunde2-places.js` | 栖霭湖山道的地图注册、四条固定赛道、碎石和小地图。`shunde2/workshop.js` 按稳定边序号组装工坊路网，`shunde2/road-mesh.js` 输出道路覆盖与着色器标线 UV |
| `src/world/assets/{park-gate,lake-sculpture,park-backdrop,pagodas}.js` | 栖霭湖山道的门楼、湖心雕塑、远山、沿街低层建筑和双塔，由资产索引导出 |
| `src/data/modes.js`、`src/race/chase.js`、`src/race/chase-evade.js`、`src/race/chase-contact.js`、`src/race/online-chase.js`、`src/ui/mode-hud.js` | 单人路网动态逃逸与影子追捕、联机 1 追 N（「静默滑行」反制）与多图街区捉人。 |
| `src/data/district-rules.cjs`、`src/data/district-scenes.cjs`、`src/race/district-chase.js`、`server/district-chase.cjs`、`src/online/client.js` | 街区捉人按版本选择规则与场景，指定地图修订提供出生点标高与遮挡查询。房间确认各轮角色、事件、用时与终局。 |
| `src/data/district-replay.js`、`src/replay/district-replay.js`、`src/online/district-replay-session.js` | 街区捉人按对局和轮次采集本机位置及首尾校时，双方确认正常终局后交换走线，交给共用播放器。　`node scripts/verify-four-player.mjs --network-only --district-clock` |
| `src/replay/ghost-replay.js`、`src/ui/friend-duel.js`、`src/ui/map-review.js` | 友人档案按原地图修订回放。旧格式按发布版布局复核，缺少地图修订时展示原始用时和分段。 |
| `src/ui/courier-activity.js`、`src/race/courier.js`、`src/replay/courier-replay.js` | 定点投递与生涯共用玩法会话，完成时按当前档案提供带送达标记的复盘。 |
| `scripts/build.mjs`、`scripts/stage-release.mjs` | esbuild 构建与体积报告、Windows 发行暂存、GitHub 源码和附件分包 |
| `src/data/shared-rules.cjs`、`server/server.mjs`、`server/room-rules.cjs`、`server/route-rules.cjs`、`src/online/room-session.js`、`src/online/room-dialog.js`、`src/online/client.js`、`src/online/desktop-host.js` | 桌面实例和存档迁移、桌面主机启停顺序、无 DOM 联机房间状态机（`room-session.js`）、房间界面绑定（`room-dialog.js`）、参赛者与轮次身份、房间状态迁移、快照校验和 R1 路线契约。运行 `node server/verify.mjs` |
| `src/online/room-rules-ui.js`、`src/data/tuning-190.cjs`、`server/room-rules.cjs` | 建房和大厅共用房规面板，服务端每轮抽预算、锁定配装，超时为未确认或不合规的玩家选用原厂件 |
| `src/ride/rider-contact.js`、`src/data/traffic.js`、`src/online/rider-contact-channel.js` | 分车型的联机碰撞轮廓、重叠后驶离与双向冲量，冲量消息绑定当轮 |
| `server/start-game.bat`、`server/server.mjs` | Windows 桌面包可运行 `.\启动游戏.bat --window`。专用 Chrome 配置和默认浏览器均使用原有应用服务。验桌面启动、存档和联机时分别覆盖两种入口 |
| `src/world/foliage-layer.js`、`src/render/prop-stream.js` | 只写植被的延迟展开与行道树双面边界。用 map-assets-perf 检查完整顶点和索引，实骑另查近裁面靠近树冠与无多绘制扩展的路径 |
| `src/core/browser-storage.js`、`src/ui/save-sync-engine.js`、`src/ui/save-sync.js`、`server/server.mjs`、`src/race/time-trial.js`、`src/replay/ghost.js` | 桌面安装的存档隔离、两阶段桌面存档引擎与待写日记（`save-sync-engine.js` 在 `save/player-data.pending.json` 持久化待写个人进度）、跨端口与浏览器恢复、磁盘修订核对、个人最佳与影子布局校验 |
| `src/race/launch-options.js`、`src/race/race-review.js`、`src/ui/race-review-ui.js`、`src/ui/app.js` | 单机与房间发车选项、完赛复盘赛段和单练结果 |
| `src/race/workshop-advice.js`、`src/ui/race-review-ui.js` | 从完赛碎石和上坡用时选择配件，按共享价格计算换件预算并定位车库槽位 |
| `src/race/budget-challenge.js`、`src/race/score-group.js`、`src/race/environment-key.js` | 好友预算挑战文件、冻结环境复原、五槽准入、完赛文件及成绩分组契约 |
| `src/race/personal-results.js`、`src/race/records.js`、`src/race/course-benchmarks.js`、`src/ui/save-sync.js`、`src/ui/medal-travel.js` | 复核个人成绩的发车证据、独立基准计算模块（`course-benchmarks.js`）、分开保存当前规则与历史最佳、原始分段及授牌门槛，并按档案合并浏览器和桌面备份 |
| `src/ui/ride-session.js` | 恢复进退房状态。旅行在场景就绪后报告结果 |
| `src/race/night-results.js` | 合并已归档的夜骑盲区存档，保留原始分段、尝试编号和通关统计。 |
| `src/replay/replay-core.js`、`src/replay/replay-record.js`、`src/replay/replay-player.js`、`src/replay/timed-replay.js`、`src/ui/map-review.js` | 无环回放基础校验/采样（`replay-core.js`）、复盘契约、分段与本机时间定位、复原旧轨迹高度、按修订查看地图 |
| `src/replay/ride-clip.js`、`src/ui/ride-clip-controls.js`、`src/render/ride-camera.js` | 本机最近八秒骑姿的定频采样、路边机位、自由骑行与完赛回看 |
| `src/online/{chase-replay-state,district-replay-session}.js` | 联机捉人本机和对端走线按对局与服务端抓捕时刻归档 |
| `src/pages/`、`scripts/build-pages.mjs` | Pages 安装清单、离线缓存、同站点更新和旧缓存回收　`npm run build -- --pages`、`node scripts/verify-pages-pwa.mjs --prebuilt` |
| `src/data/career-actions.js`、`src/race/{story-package,career-runner,career-store}.js`、`src/core/gameplay-profiles.js`、`src/ui/career-runtime.js` | 校验章节、分支与玩法引用，按尝试编号恢复节点和奖励，分开保存正式及试演进度。占位剧情验证跨图旅行、计时和定点闪送 |
| `scripts/build-manifest.mjs`、`scripts/stage-release.mjs`、`scripts/publish-release.mjs`、`scripts/verify-release-staging.mjs` | 正式版标识、源提交、附件哈希、同一候选的浏览器发行门禁与 GitHub 草稿发布 |
| `scripts/verify-player-performance.mjs`、`scripts/verify-performance.mjs`、`scripts/lib/performance-budget.mjs`、`src/render/bounds.js`、`src/render/scene-upload.js` | 键盘与触屏实跑帧间隔、输入延迟及切图暂态/稳态内存口径与软件渲染统一识别。高面数地形按分块裁剪。 |
| `src/render/cloud-texture.js`、`distant-detail.js`、`pose-stream.js`、`src/runtime.js`、`src/world/maps/shunde2/surface-worker.js` | 云密度纹理、远景地形与树冠索引、骑手动态顶点流、离线地形预生成。完整几何供碰撞和近景使用 |
| `scripts/compare-ride-rendering.mjs` | 两份桌面构建按同天气、镜头和轨迹交错采样，输出帧时间、GPU 时间和三组原尺寸 PNG、像素差。晴雨采栖霭湖岸路，黄昏和夜间采雾楹门灯区。单人和四车分别指定输出目录　`node scripts/compare-ride-rendering.mjs --baseline=<旧版桌面目录> --riders=4 --out=<报告目录>` |
| `src/data/weather.js`、`src/world/weather.js`、`src/ride/live-physics-context.js`、`src/ui/ride-location.js` | 抓地参数、当前天气的状态归属、每物理步的本局输入，以及通过地图提供者查询驾驶位置。 |

> 历史交付与早期架构见 [HISTORY.md](HISTORY.md)；版本流水见 [CHANGELOG.md](CHANGELOG.md)。

## 当前构建产物与本地版

游戏菜单与分层返回位于 `src/ui/launch-menus.js`，设置内的说明页返回、Esc 直接收起菜单及重开时旧关闭事件的处理见 `src/ui/settings-dialog.js`。`src/ui/stage-modal-router.js` 负责舞台锁与热键优先级，其中 `createModalStack` 仅由测试调用。游戏手机显示地图时仍持有热键，按 `M` 或 `Esc` 返回，组合键不得触发骑行操作。运行 `node scripts/verify-runtime-architecture.mjs` 验规则，`node scripts/verify-ui.mjs` 验桌面和离线触屏的焦点、暂停与选线。赛事暂选和预览见 `src/ui/course-preview.js`，四种载具的整车部件图位于 `src/ui/workshop-vehicle-view.js`，共用配件对比与安装界面位于 `src/ui/workshop-layout.js`。默认山地骑手沿用 `src/data/everyday-rider.cjs` 的公开身份。服装、比例与四肢挂点位于 `src/data/rider-skin-trail.js`，头盔、脸与上衣网格位于 `src/ride/everyday-rider-mesh.js`，装配入口为 `src/ride/models.js`。界面走 `node scripts/verify-browser.mjs`，模型走 `node scripts/verify-rider-skins.mjs`。

- 分辨率模式、短边档位、旧档预算和自动画质采样位于 `src/data/display-resolution.js`。选项联动在 `src/ui/settings-dialog.js`，实际尺寸取自 WebGL 绘制结果。`scripts/lib/display-resolution-check.mjs` 随浏览器专项覆盖桌面与手机离线版、旧设置、旋转和设备尺寸限制。
- 慢帧统计由 `src/runtime/frame-diagnostics.js` 按同一地图连续前台骑行的 rAF 时间戳计算。阈值见 `src/data/frame-timing.js`。在「设置 → 常规与画面 → 慢帧诊断」重新统计后返回骑行，复现后再打开该面板。记录设备、浏览器、地图、天气和画质。最长间隔对应前一次回调，模拟与场景绘制耗时属于该回调的子项，不能据此推算 GPU 耗时。切图、重载或手动重置会清空统计。
- `node scripts/verify-player-performance.mjs --touch-auto` 在 390 × 844、3 倍像素密度的触屏模拟下，使用自动分辨率和自动抗锯齿，进入栖霭湖雨天后预热一帧再采样。加 `--soak` 将 360 个间隔延长至 1800 个，覆盖加速、滑行与停车。报告分别记录画布尺寸和三维视口变化，并保留慢帧次数、最长连续慢帧与原始间隔。使用 `FORZERO_PLAYER_PERF_OUTPUT` 单独保存不同条件的报告。原有固定画质及桌面预算验收仍独立执行。
- 触屏过载时的降档和恢复规则见 [渲染指南](src/render/README.md)。`verify-runtime-architecture.mjs` 检查时间窗口与手动设置，`scripts/lib/display-resolution-check.mjs` 随 `browser` 验收模拟连续慢帧，分开核对画布尺寸、WebGL 放大区域、实际分辨率和恢复，检查 WebGL 错误。模拟时间戳仅用于功能验证。冷启动另测首帧前耗时、首帧至首次输入间隔和音频恢复，`verify-ride-audio.mjs` 检查输出上下文复用与实际 PCM。
- Windows 便携版构建需要同一个官方 Node.js 22 Windows x64 归档内的 `node.exe` 和完整的 `LICENSE`。将 `FORZERO_NODE_EXE` 指向解压后的二进制，再执行 `npm run build:release:win`。构建器默认从二进制同目录读取 `LICENSE`，也可通过 `FORZERO_NODE_LICENSE` 指定该归档里的许可文件。

### 性能对照

同机同场景对照优化前工作树，以实骑 rAF 为准，分记主线程、GPU、切图和进程内存。刷新基线用最近正式标签的干净检出，审阅差异并记录原因。保留原对照客户端、清单及原始报告。

- 切图与稳态的帧时、JS 堆和进程内存阈值见 [PERFORMANCE_BUDGET](scripts/lib/performance-budget.mjs)，报告写入 `dist-v2/hardware-perf.verify.json`。历史硬件对比用 `--baseline=<旧版桌面目录>`，仅比较旧版已有地图时加 `--baseline-current-maps`。
- 骑行帧间隔与输入延迟目标见 [desktopBudget](scripts/verify-player-performance.mjs)。参照场景为硬件 WebGL、1280×720、快渲染、FXAA、雨天栖霭湖山道。
- Windows 上执行 `node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target`，避免和其他负载同时运行。可加 `--baseline=<目录>` 进行同显卡对比。报告位于 `dist-v2/player-performance.verify.json`。
- 托管 CI 使用 Chrome 软件渲染检查键盘、手机布局、触屏、地图导入和完赛等功能。帧时、输入延迟和运行内存预算在本机或有代表性的真机上验证。手机真机按同地图、天气和画质采集性能轨迹，记录具体机型、浏览器、刷新率和屏幕分辨率。

### 发行与存档

按[版本同步](#专项验收与版本同步)更新包、下载与存档兼容。正式版保留发行构建、归档、桌面启动及附件和压缩包的 SHA-256 核验，可复用同源码 PR 静态检查。旧链仅在明确复现 1.x 时使用，保留 `rounds/drive-path.js`，验后清理阶段产物。

- `npm run build:release` 生成 `dist-v2/desktop/`、桌面 ZIP、手机离线 HTML 和地图作者套件。游戏和套件文件名使用 `package.json` 的正式版本号。`npm run build` 的开发版手机文件为 `forzero-budget-mobile.html`。执行 `npm run build:release:win` 可生成内置 `runtime/node.exe` 的 Windows ZIP。
- 地图与赛道以 `src/data/maps.cjs` 的注册为准。`scripts/verify-esm-parity.mjs` 对照固定快照与校园夹具，香港另走随附地图包验收。
- `npm run build -- --pages` 生成 `dist-v2/pages/`。Pages 工作流上传此目录，内容哈希绑定离线入口、脚本和样式。Service Worker 在线时优先请求最新入口，网络不可用时使用同一构建的缓存。新缓存安装完成后立即生效，已打开的游戏页面继续运行。
- `npm run release:stage` 将归档和校验清单暂存到 `dist-v2/release/v<构建标识>/`。`npm run release:github` 默认按完整正式发布（含 Windows ZIP 与 Node 22 运行时）生成 `github-upload-<构建标识>/repo/` 和 `release-assets/`；仅生成无便携执行器的轻量对照包时显式传入 `--light`（`npm run release:github:light`）。
- GitHub 导出先校验候选源码，再在隔离副本中运行 `npm ci` 和 `npm test`。验证通过后才替换旧导出，测试生成的依赖和构建文件留在隔离目录。
- 进入验收后记下候选完整提交号，在独立干净检出中用 `npm run release:github -- --candidate=<完整提交号> --out github-upload-<版本>-<短提交号>` 固定源码与构建。导出前后核对当前提交和工作树，复用构建还要核对清单的 `sourceCommit`。候选只接收阻断发行的修复，修复后登记新提交。其他功能在开发分支继续，不混入已验收的候选。Pages 专项自行构建时使用 `pwa-check/` 子目录，保留候选的发行清单。
- 用 `node scripts/ci-scope.mjs --base=origin/main` 预览与上游的差异。`node scripts/verify-all.mjs --list` 列出验证入口，`--module=<模块>` 验模块，`--check=<检查>` 复现单项。日常用 `--daily`，整版用 `--release-all`，硬件用 `--hardware`。见[按文件选测](#按文件运行检查)。
- PR 按差异做静态、源码、Windows 和托管 `.github/workflows/browser-checks.yml` 专项。各 Chrome 检查从同一次构建下载产物，独立执行并汇总为 Required checks。`scripts/verify-reviewed-source.mjs` 核对合并源码树和通过记录，供 Pages 与发行复用。
- 版本标签与最近可核对的正式发布提交比较，按差异验收，另验两种桌面 ZIP 的启动及附件。`localPerformance` 列出本机检查。可用 `node scripts/verify-all.mjs --skip-build --checks=player-performance,performance` 验已构建的候选。
- 地图包浏览器验收可分别选 map-contract-browser、map-handoff-browser、map-lock-browser 或 map-published-browser。已有标签的补验可在 main 手动运行 CI 并传入 `release_tag`。
- `dist-v2/build-manifest.json` 指定本次构建的手机 HTML 和发行附件及其校验值。浏览器验收 `node scripts/verify-browser.mjs` 和手机预览 `node scripts/serve-phone.mjs` 从该清单选择手机文件。手动指定其他构建时使用 `FORZERO_BUILD_DIR`，或通过 `FORZERO_MOBILE_HTML` 提供明确文件。
- 桌面启动器从 `server/server.mjs` 的 `desktopSaveVersions` 依次查找旧版存档。`scripts/sync-release-version.mjs` 升版时将上一正式版加到列表开头。浏览器与启动器的同步、手机单文件的备份导入和导出见 `src/ui/save-sync.js`。用 `node scripts/verify-save.mjs` 核对旧版优先级和原文件保护。

深大与外部地图共用的天桥模型和上下层查询在 `src/world/assets/cycle-footbridge.js`，与门架、花坛一起登记于 `src/data/map-authoring.js`。不随套件交付的回归输入为 `scripts/fixtures/cycle-crossing-ugc.json`。两端上桥、下桥、桥下通行与校门进出的实骑检查在 `scripts/lib/verify-cycle-crossing.mjs`，由深大地图和地图包验证调用。

### 栖霭湖山道迁移与验证

栖霭湖山道在上游 `v2.6.6`（`031cf5e`）上接入。版本历史见 [CHANGELOG.md](CHANGELOG.md)。合并到其他基线时，按以下项目验收地图接入。

1. 在独立检出固定目标上游标签和提交，先运行目标版构建与 `node scripts/verify-maps.mjs shunde`。在地图提供者中登记 `buildScene`，由 `emitTerrain()` 输出山体和路基，并用专项验收核对共享地形查询和切图。
2. 固定赛道 `shunde2-lake`、`shunde2-climb`、`shunde2-descent`、`shunde2-grand` 通过两端的 `R1` 路线校验。接入点在 `src/data/shared-rules.cjs`、`src/race/route-code.js`、`server/route-rules.cjs` 与 `src/online/client.js`。
3. 将 4 条新图快照与目标版的课程快照一起验证。赛线路面一致时保留 `shunde2-loop-3:`。运行 `node scripts/verify-shunde2.mjs` 与 `node scripts/verify-esm-parity.mjs`，并核对原版 `shunde` 地图及成绩键。
4. 验证桌面与手机的旅行、导览和发车，运行 `node scripts/verify-four-player.mjs --shunde2` 检查联机选图与发车。原版和新图的固定赛线都可以从各自的赛事中心进入。
5. 半山碎石位于参考里程 2459 至 2599 m。西岸 U 形旧步道与北岸苇园径也使用碎石。道路网格与 `surfaceKindAt` 共用覆盖数据。鳞影戏潮雕塑的 `x`、`z` 取底座中心，`y` 取水面基准，`yaw` 为弧度，`size` 为统一缩放。
6. 外围支路的节点在 `src/data/shunde2-road.js`，街区导览标注和民居尺寸在 `src/world/maps/shunde2/details.js`。合并后沿两端接入点来回试骑西岸枫埠里、南侧檐汀村和东侧松弦里，核对碎石支路、民居碰撞和切图后地形恢复。
7. 从雾楹门驶入枫埠街，沿枫埠外堤路、枫檐联络道进入檐汀村，由村东口回到环线。经南桥头穿过松弦里，沿苇汐桥和苇汐回湾骑回雾楹门。晴雨两种天气各走一遍，检查路牌能否在入弯前辨认，以及松弦里南口和雾楹门返程弯的铺装。

仅复现 1.x 交付时查 5.x 对照工作树的工程索引。已有旧包可用 `node scripts/verify-runtime-parity.mjs` 手工对拍。

## 当前构建与运行时验证

- 渲染和运行时优化的实测、指标定义与复跑条件见 [4.0.0 工作树性能报告](src/render/performance-study.md)。`scripts/compare-ride-rendering.mjs` 可指定 `--map`、`--weather`、`--resolution`、`--riders` 和 `--reverse`。默认每版测三轮，加 `--gate` 后交错测六轮并检查组内中位数。用 `--course`、`--start` 与 `--quality` 固定赛道、起始米数和画质，每轮预热 60 帧后记录 360 帧。GPU 时间从游戏画布首个绘制调用计到回调结束，只汇总已返回且有效的硬件查询，`gpuSamples` 是实际样本数。另一次骑行在三个相同机位读取原尺寸画布。
- 要检查连续骑行的画面差异，运行 `node scripts/compare-ride-rendering.mjs --baseline=<优化前桌面目录> --candidate=<优化后桌面目录> --map=shunde2 --weather=day --resolution=sharp --riders=1 --images-only --motion --out=<动作对拍目录>`。按固定 60 Hz 模拟时钟每六帧保存一对 PNG，共 60 对，单张最大宽度 640 像素；像素差在该输出尺寸计算。省略 `--images-only` 可同时采性能，读回图片另跑一轮。`comparison.json` 记录源构建哈希、机位里程、源画布尺寸及浏览器。
- `node scripts/verify-render-visibility.mjs --benchmark` 对拍四图视锥、阴影和 LOD 范围。`node scripts/verify-map-assets-perf.mjs --uploads --harbor` 核对静态实例缓冲和地图释放。`node scripts/verify-performance.mjs --cycles=32 --route --memory --travel-input` 逐轮切换含香港的五张地图，报告逐帧间隔、实例绘制与采样堆峰。指定历史基线时双方都跳过香港，保持原有测试顺序。

- 跨图对照使用 `node scripts/verify-performance.mjs --baseline=<3.1.10 桌面构建目录> --baseline-current-maps --repeat-maps --route --memory --travel-input`。调换 `FORZERO_PERF_ORDER` 的运行顺序，分别记录点选到切图完成、点选到油门响应、帧时 P95/P99、画布尺寸、浏览器进程内存与 JS 堆。`scripts/lib/drive-course.mjs` 复用对拍的原装车自动驾驶，与栖霭湖工坊和地图包的过门测试共用。
- 在 Windows 上为上述跨图命令追加 `--gpu-memory`，会同时启用 `--memory`。监测器从浏览器进程清单采样工作集，并从 Windows GPU Process Memory 计数器汇总这些进程的专用、共享和已提交字节。进程和驱动也会占用这些内存。每条记录保存采样时间，峰值取实际采到的最大值。
- 如需复核垃圾回收后的驻留量，另跑一轮 `node scripts/verify-performance.mjs --repeat-maps --route --retained-heap`，用 `FORZERO_PERF_OUTPUT` 指向单独的 JSON。每张图测完 300 帧后触发一次主页面 V8 垃圾回收，`scenes[].retainedHeap` 保存 CDP 返回的 `usedSize`、`totalSize` 及可用的后备存储等字段，单位为字节。这会影响下次切图的起始堆状态；自然 GC 下的切图峰值从单独的 `--memory` 运行读取。
- 真实输入专项用 `verify-player-performance.mjs` 在雨天发出八次键盘或触屏加速输入。触屏默认按下摇杆并上推，旧版踏板布局仍按加速键。报告以 `accelerator` 区分输入方式，保留 360 个 rAF 帧间隔、每次输入到物理油门变化及随后首个索引绘制提交的延迟。`browserTaskMs` 是含八次输入的整个观测窗口内的 Chrome 主线程任务时间，可结合 `inputWindowMs` 理解。实际扫描视角的跨图脚本每帧调用 `gl.finish()`，其帧间隔包含 GPU 同步。

- `node scripts/verify-esm-parity.mjs` 使用 `scripts/fixtures/runtime-baseline.json` 中公开 v2.6.0 发布源码生成的固定快照。`npm test` 和 `npm run verify:all` 均执行这项检查。
- 驾驶验收用 `scripts/fixtures/ride-controls-v2.6.6.json` 与四车底盘/雨战/平抛契约对照基准。ESM 继续核对发布版的地形、路线、`bike`/`chair` 直道加速段（`tick < 240`）轨迹和 9 条固定赛道的完赛与奖牌。v6 均衡胎在神步山两条含碎石的赛道上将自动完赛提高到紫牌，基准影子和各档门槛沿用原值。`scripts/fixtures/ride-controls-runtime-v6.json` 保留 v6 完整轨迹和完赛用时。`scripts/fixtures/ride-controls-runtime-v7.json` 单独记录 v7，验证器同时核对 v6 的检查门、奖牌和用时差、新国标电动车原厂电控无超频。可用 `node scripts/verify-esm-parity.mjs --capture-current-physics` 输出当前规则的对照值，审阅差异后再写入夹具。
- 用 `node scripts/verify-esm-parity.mjs --capture-from=<检出目录>` 输出 JSON，按[性能对照](#性能对照)审阅。
- 2.1.2 地图资产与性能基线的入口见下方地图资产章节。

## 专项验收与版本同步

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
- `src/ride/physics.js` 只对 AI 和联机骑手采样尾流。普通车流仍由碰撞开关控制。`scripts/verify-drafting-ai.mjs` 的 `startTactics` 固定空路与碰撞条件，`measureWakeStep` 对照尾流内外。用 `drafting-ai` 和 `verify-esm-parity.mjs` 检查蓄力、弹弓及对拍。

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
- 2.3.1 第一阶段性能优化保持碰撞语义和姿态包结构。UCL 定点花坛修复同步更新资产哈希、ESM 统计断言、运行时树摘要和性能统计。同步版本目录时跳过 save/ 和 player-data.json。
