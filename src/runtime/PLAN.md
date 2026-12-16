# FORZERO 6.0 技术调查与架构规划

**6.0.0 候选版**　保留 JavaScript 与自研 WebGL2。Windows、网页、离线单文件和 Android 资源共用游戏客户端。实验台、物理试验与美术样件单独构建。

**开发入口**　启动 [FORZERO-6.cmd](../../FORZERO-6.cmd) 比较经典画面与原生光照，按 F3 查看实际绘制尺寸、光照缓存更新及反射路径。参见 [开发与验证](../../SIX.md)。

## 1. 已确认的产品边界

- 打开即可骑行。主要地图、车辆、自由探索和基础赛事默认开放。勋章记录成就，几乎不设强制解锁。单人核心玩法离线可用，不强制注册。保留地标、车流、地点互动和校园生活，玩家主要留在车上。
- 6.0 首次启动从香港大潭花岗岩坝出发。保留香港、栖霭湖、顺峰山、广工、郑大和武理，四种载具与现有赛事、改装、剧情、工坊、联机和回放。SZU 和 UCL 的早期路线设计退役，等待重制。旧图仅供历史对照，保留 ID。
- 以开放驾驶、预算改装和自由走线为核心。比赛和自由骑行都能选择标准、进阶或专业驾驶，联机默认由玩家选择，房主可明确指定模式。驾驶规则 v8，普通计时的 ¥400、¥700 和不限预算分档。
- Windows、Web、Android、iOS 共用玩法和内容。桌面和手机可有不同画质。安装包可达数 GB，仍须测冷启动、首次可控、内存与持续骑行。包体上限和帧率承诺等真机数据齐备后再定。
- 5.x 的玩家存档、成绩、协议和作品不要求迁移。旧版数据原地保留。6.0 开始同代兼容，详见第 6 节。

## 2. 工程调查结果

下列 5.10.4 调查、早期试验模板和路线建议保留为技术背景。当前状态看 [交接记录](../../SIX-HANDOFF.md) 和实际实现。

对照为本地 5.10.4 提交 `48fdbd1eebbae2706d7e0d0629a9205b3e0a0a09`。统计涵盖 `src/` 和 `server/` 的 377 个 JS、MJS、CJS 文件，共 72,552 行、1,669 条本地静态依赖。含测试出口和服务端验证文件，排除发行物、脚本目录、动态导入和 JSON。用仓库现有 [staticSpecifiers](../../scripts/lib/source-contracts.mjs) 计数，同文件同导入名去重。这些数字衡量改动传播范围，不能据此推断运行耗时。

| 入口 | 直接依赖 / 直接引用它的文件 | 结论与先做的事 |
| --- | ---: | --- |
| [界面装配](../ui/app.js) | 92 / 1 | 其中 35 个来自 UI、10 个来自渲染。先将渲染器创建与上传成组传入，保持输入、暂停及活动调度的顺序。 |
| [世界几何](../world/geometry.js) | 13 / 68 | 保留生成器和查询，先在上传处提取一份可重放的场景，避免同时改八张图。 |
| [共享状态](../core/state.js) | 2 / 56 | 高影响范围。按一次发车、一次旅行、一次绘制传递所需数据，逐个移除隐式读取。 |
| [WebGL](../render/webgl-renderer.js) 与 [场景上传](../render/scene-upload.js) | 25 / 2 和 15 / 2 | 两者仅由应用和测试出口直接导入，适合并行接入候选。间接使用的网格、着色器和调试接口仍须单验。 |
| [驾驶物理](../ride/physics.js) | 25 / 5 | 车流、尾流、接触和车型规则共同影响移动。先分离接触求解，保留现有输入和规则。 |
| [共同步进](../simulation/step.js) | 2 / 2 | 计时与独立模拟已经共用步进。候选物理从这里接入，禁止另建一套只供测试的驾驶循环。 |

现有目录登记 **57 个选测模块、72 个检查项**。全量源码计划选择 39 项 Node、8 项浏览器、1 项 Windows 检查，发行和本机硬件另算。仅改 `scene-upload.js` 选到 4 项 Node 和 3 项浏览器检查，改共享 `scripts/build.mjs` 则扩大到全量。以上为程序生成的计划，未执行全量测试。[按文件选测](../../FORZERO-WORK-GUIDE.md#按文件运行检查)继续作为唯一选测入口。

## 3. 架构与复用决策

| 边界 | 保留 | 6.0 的改造与失败处理 |
| --- | --- | --- |
| 发车与模拟 | [单车实例](../simulation/ride.js)、固定步长、[活动生命周期](../race/gameplay-session.js) | 每局持有地图修订查询、车型、冻结环境、时钟及车辆状态。输入只采样一次。退出、切换和迟到结果核对 attemptId。以单局、双局交错和无 DOM 对拍驱动抽取。 |
| 地图构建与旅行 | [场景生成](../world/scene-builder.js)、[世界切换](world-lifecycle.js)、[内容目录](content-catalog.js) | 区分已安装、已选和正在准备的修订。生成器给出场景层和查询，渲染端持有 GPU 资源。异步后重验身份，上传完成才替换，失败恢复索引和修订、回收临时资源。只重建几何的路径不能代替首次完整建图。 |
| 表现与回放 | [帧调度](ride-frame.js)、[骑行姿态](../render/bicycle-presentation.js)、[视图刷新](../ui/presentation-updates.js) | 场景只在切图或恢复时上传。每帧只读车辆姿态、镜头、天气、活动与 HUD 数据。渲染端不写入物理或结算。关闭画面和声音后同规则复算仍须一致。 |
| 平台与联网 | 桌面本地服务、输入、房间、服务端规则校验 | 入口按平台传入存储、文件、窗口和建房能力。不得仅凭页面地址判断能否建房。客户端和服务端继续共用 `src/data/` 规则，握手先校验协议与内容修订。 |

5.2 提案中的独立赛事、场景归属和只读表现随实际调用点逐步落实。可分享赛事清单、外部剧情追捕、批量模拟 Worker 和大图分区暂缓，分别等明确玩法需求或性能证据。保留现有同步回退。不因文件大就拆分稳定地图和联机模块。

## 4. 程序负责判定，AI 负责调用和接收

**默认一次调用，返回一条摘要。** 程序做枚举、选测、构建、断言、数值比较和失败定位。AI 不手选几十项检查、不逐行审阅成功日志、不凭截图推断性能。美术偏好和操控手感由人比较程序选出的固定样本。

1. 复用 [planVerification](../../scripts/ci-scope.mjs)、[模块归属](../../scripts/verification-modules.mjs)、[检查目录](../../scripts/verification-catalog.mjs) 和 [调度器](../../scripts/verify-all.mjs)。已有文件用 `--file`，预览加 `--dry-run`。删除、纯升版和发行用 Git 差异计划。未知路径和缺少基线扩大范围。执行示例见[验证摘要](../../FORZERO-WORK-GUIDE.md#验证摘要)。
2. 在原调度器上规划机器摘要。传回检查状态、失败项 ID、退出码、首个差异、复现命令、完整报告路径、未完成的硬件项。原日志、逐帧数据和全量截图留在本机。失败时只读取对应检查附近的证据，保留非零退出。缺测、超时和不可比均不能报通过。
3. 对照记录源码修订及工作树差异摘要、依赖锁和资源哈希、构建参数、地图修订、控制序列、浏览器、GPU、驱动、画布及内部渲染尺寸。只复用输入与条件一致的通过结果。程序校验样本数量、顺序和完整性，失败定位到首个 tick、检查点或资源。
4. 复用 [依赖检查](../../scripts/verify-hygiene.mjs)、属性测试和变异测试。新增检查先声明归属，再用 `node scripts/verify-ci-scope.mjs` 核对源码与发行计划。为每个新约束准备一个必须失败的反例，例如渲染改写姿态、漏计硬件、错误地图修订、缺帧、非法跨代写入。不降低现有门槛。
5. 6.0 候选通过独立入口构建。依赖使用精确版本、锁文件和本地捆绑。正式接入前将第三方包名、版本、许可、传递依赖、离线来源和包体增量纳入可执行检查。拒绝未声明包、远程运行时下载及缺失许可。把非白名单导入放进反例后再调整现有限制，保留依赖环、纯规则隔离和类型保护。

**节约成本的验收**　同一份改动比较执行次数、墙钟时间、返回给 AI 的字节数和需要人工判断的项目。刻意制造一个失败，确认短摘要能定位并复现，且退出状态仍失败。日志长度不充当实测 token 或费用。

## 5. 三项独立验证

### 5.1 画面与制作效率

以香港柏架山林道、花岗岩坝与海滨公路为主要对照，固定车辆、路段、天气、镜头、时钟及画布尺寸。可分别对比静帧、运动画面和操控。美术与物理尺度、环境轮廓、接地和可持续的内容制作是评审方向。

1. **先让旧版与自身比较。** 复用 [骑行对照](../../scripts/compare-ride-rendering.mjs) 和 [指标预算](../../scripts/lib/ride-comparison.mjs)。它通过 `__FORZERO__` 选赛道，并按 WebGL 的 `uSun` 和 `uTime` 观测天气与冻结时间。为候选增加能读取实际提交值的探针，先对旧版探针交叉验证。故意改一帧天气必须检出。不可用期望值代替实际观测。
2. **共享输入，分次运行。** 在 [场景上传](../render/scene-upload.js) 释放暂存前，读取 [readShapeGeometry](../core/shape.js) 的有效范围。对照保存分层、材质号、索引、顶点、树冠重塑结果及分块边界。自动检查非有限数、越界、空层和资源释放。对照进程各自装载，手机不同时持有两套场景。保留随机流、栖霭湖挂接、桥面高程及碰撞索引。
3. **验证接入成本。** [分通道上传对拍](../../lab/verify-geometry.mjs) 检查交错属性、压缩法线与颜色、立面种子、标线里程、接地和前叉字节偏移。模型工坊用自制模型验证离线 glTF/GLB 往返、尺寸、朝向、材质、批次和许可，试车场与工坊共用原生预览器。独立保留物理求解器和移动入口。
4. **决定是否扩大。** 同机同 GPU 同浏览器，先验证硬件和画布。沿用 60 帧预热、360 帧采样及 `--gate` 每版六轮交错。计时后再截图，原固定帧 80、220、370 保留。加 `--bend` 时改拍第 233、308、395 帧，覆盖坡脚、上山缓弯与山腰直坡。动态序列另跑。主线程、GPU、帧时间分位数、首次可控、切图和进程内存分别记录。保留[核显与输入预算](../render/README.md)及原有回归断言。托管浏览器只验功能。交付同机对照图、短骑行片段和数值报告，评审弯道预读、景深层次、闪烁和遮挡。若只有换素材才改善，先沿用旧渲染器，保留资产工具。性能不合格或缺测时不升为默认。

以下为**后续实测模板**。在 6.0 工作树中设置两个已构建桌面目录和单独输出目录。首次两端都用干净对照版，接入候选后只替换第二个目录，每次用新输出目录。

```powershell
node scripts/compare-ride-rendering.mjs --baseline="$before" --candidate="$after" --out="$out" --map=tai-tam-tuk --course=parker-lmd-downhill --start=290 --bend --traffic=off --weather=rain --riders=1 --quality=standard --resolution=sharp --gate
```

### 5.2 驾驶与物理

先验证自行车的起步回正、湿弯刹车、反打救车、压减速带、撞墙恢复和落地。然后用小摩托补高速压弯、连续起伏和动力响应。保持镜头、输入曲线和地图不变。旧版与候选各自完整运行，不让两个求解器同时修改车辆。

| 选项 | 适用范围与证据 | 必须单独验证 |
| --- | --- | --- |
| 现有 [轮地接触](../ride/wheel-contact.js) 与 [动力学](../ride/dynamics.js) | 保留 120 Hz、环境、配装、尾流和辅助，先区分操控、物理和镜头问题 | 触屏延迟与倒向、抓地恢复、改动一项对其他车型的影响 |
| [JoltPhysics.js 摩托示例](https://jrouwe.github.io/JoltPhysics.js/vehicle_motorcycle.html) | 已有 JS 两轮示例，[控制器](https://github.com/jrouwe/JoltPhysics/blob/master/Jolt/Physics/Vehicle/MotorcycleController.h)仍提示需要调校。优先验证小摩托 | 低速与单轮接地、坡上停车、WASM 初始化、内存释放、Android 帧时间。人力踩踏需另接 |
| [Rapier 车辆接口](https://rapier.rs/javascript3d/classes/DynamicRayCastVehicleController.html) | 提供射线轮、接触、悬挂和制动接口，保留为局部对照 | 两轮平衡和骑手动作没有现成验收证据。若需重新自研大半控制器就停止 |
| [Cedar Drop 的公开实现](https://github.com/Ashen00001/cedar-drop/blob/main/src/physics.ts) | 参考山地车轮地采样、重心和落地辅助 | 速降适用性不能外推到校园慢骑、车流与路缘。仅按需要评估算法，不迁入整套游戏 |

复用 [雨天输入试验](../../scripts/verify-ride-controls.mjs)。当前逐步输入只在内存，规划按 tick 记录控制量、速度、航向、位置、倾角、侧滑、门序和恢复时间。**同规则**在独立、交错和 30/60/120 FPS 下核对每步与分段。**跨规则**用相同初始条件测刹距、偏航响应、滑移与回正，另用各自闭环驾驶完成同一路线。旧输入可能在新物理下偏离赛线，不能把逐点复刻旧轨迹当成品质。盲评首次入弯、救车和第二次主动重试意愿。没有可辨改善或调试负担更重，保留原求解器。

### 5.3 平台与离线交付

[当前构建](../../scripts/build.mjs)用 esbuild 组装网页和手机单文件。建议复用网页打包阶段输出独立 `webDir`，含 `index.html`、脚本、样式和本地模型、纹理、WASM。清单校验每个资源的路径、大小、哈希及许可。不带桌面服务和玩家数据，不依赖 CDN。保留 [栖霭湖 Blob Worker](../runtime.js) 在离线环境的启动与恢复测试。若改为拆包，先证明 Worker 不会间接加载 DOM 或在线资源。

| 交付 | 首轮范围 | 程序验收与回退 |
| --- | --- | --- |
| Windows 与 Web | 继续桌面启动、本地服务及 Pages。保留手机离线单文件，若资源规模迫使调整则另议 | 桌面启动、同站更新、断网重开、切后台恢复、同版建房。封装失败不阻塞现有入口 |
| Android | 先将原渲染器装进 [Capacitor Android](https://capacitorjs.com/docs/android)，用 [cap sync](https://capacitorjs.com/docs/cli/commands/sync) 同步后由 Gradle 生成测试 APK。Windows 开发机先确认 SDK 与[模拟器加速](https://developer.android.com/studio/run/emulator-acceleration) | 模拟器自动全新安装、首次离线开车、横竖屏、暂停恢复、杀进程续档、同签名升级、文件选择与导出。Android 真机另测触感、发热、内存和长骑帧时间。无真机则记录待验 |
| iOS | 优先 [Safari 主屏幕应用](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/ios)，首次在线缓存。保留 [Capacitor iOS](https://capacitorjs.com/docs/ios) 接口 | 断网二次启动、安全区、来回切图和系统回收恢复需真机。安装式应用另需 macOS、Xcode、签名与分发决定，可评估 [macOS 托管环境](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)。本轮不购会员、不上架 |

WebView 的本地来源不等同桌面房主。显式传递建房、加入和文件能力，核对 [HTTPS 与 HTTP 限制](../online/client.js)。拒绝文件权限、写盘失败或资源缺失必须可恢复。手机端独立验触控操作、真实写盘、WebGL 恢复及画布降档，桌面模拟不替代真机。

## 6. 兼容起点与隔离

以 6.0 第一份正式导出的各类数据为兼容起点。保存最小匿名样例和错误反例。新增字段给默认值，破坏性变化必须先有转换或明确的版本拒绝路径。兼容承诺覆盖同代历史存档和已发布的作品格式。不可执行的回放与不匹配的联机协议要明确提示。

| 类别 | 跨代处理 | 6.x 自动约束 |
| --- | --- | --- |
| 存档、设置、勋章 | 新建 6.x 命名空间。隔离浏览器键、IndexedDB、桌面目录、待写日记与导入。核对 [版本钩子](../../scripts/sync-release-version.mjs) 自动添加上一版、[服务端扫描旧目录](../../server/server.mjs)及 [Pages 共用站点](../core/browser-storage.js) | 新档默认开放。导入先验证再提交。用合成旧档验证并列启动不会读写 5.x，逐版和跳版升级都要测保存、断写恢复和失败回滚 |
| 官方内容与作者格式 | 不为 5.x 玩家作品开发通用转换器。香港 [随附地图](../entry.js) 和 [附件生成](../../scripts/generate-tai-tam-tuk.mjs)、[武理剧情](../data/whut-day.js)、[默认皮肤](../data/rider-skins.js)及作者套件要随格式同步 | 地图格式、资产目录、作品修订、皮肤骨架、剧情格式分别版本化。校验公共 ID、依赖、哈希、安装所有权、外部权限和试演隔离。旧作品读入再导出语义不丢失，未知新格式拒绝且不污染现有内容 |
| 驾驶、成绩、回放 | 可重定新驾驶规则和金牌目标，无须沿用 5.x 幽灵 | 复用 [地图身份](../core/content-identity.js) 和 [成绩键](../race/record-keys.js) 思路。按路线、修订、车型、预算、环境及规则分组。美术升级不清成绩，规则升级不混榜，回放标记采样与规则版本 |
| 房间 | 新旧协议不互通 | 双端读同一协议定义，握手校验不匹配时给出更新提示。验取消、重试、断线恢复、换图与临时修订释放 |

## 7. 落地顺序与决策

| 阶段 | 交付和判断 | 未通过时 |
| --- | --- | --- |
| 0　保留对照 | 保持 5.x 工作区不动，从已核准提交建独立 6.0 分支与相邻工作树。依赖、构建、浏览器档案、存档、服务端口和报告隔离。用固定输入估计测量误差 | 采样不稳或设备不匹配时，标注受影响的结论并独立复测。正式刷新基线须另核最近正式标签的干净检出 |
| 1　单项验证 | 香港画面对照、独立驾驶试验、Android 离线测试包各出一份结果。记录体验差异、回归、迭代成本和剩余自研量 | 分别采用、调整或放弃。允许部分复用 |
| 2　首段可玩 | 将已验证的改动接入同一条路线，验开局、连续骑行、暂停、失误恢复、重试、结束及关闭再开 | 按边界切回旧实现，复查入口和共享契约。未采用的实验不随正式包交付 |
| 3　内容回归 | 在役地图四车、赛线完赛、栖霭湖、香港、工坊导入、校园剧情、单人及四人联机与回放。补桌面窗口、全屏、横竖触屏与移动续档 | 检查实际发行清单。失败保留原始证据 |
| 4　发行评审 | 复用构建与发行白名单、隔离验收、桌面启动、附件哈希和版本同步。增补新平台包的签名与升级验收 | 独立审阅版本与发行许可。本计划不创建标签、推送或发布 |

已有 [工程索引](../../FORZERO-WORK-GUIDE.md) 继续维护验证入口。重点沿用 `runtime-architecture`、`ride-controls`、`deterministic-race`、`render-visibility`、`ride-presentation`、`map-assets-perf`、`mobile-lifecycle`、`pages-pwa` 和 `save`。按文件选测之外，跨入口变动补共享契约与 [栖霭湖专项](../../FORZERO-WORK-GUIDE.md#栖霭湖山道迁移与验证)。硬件性能单验。

## 附录　复算调查摘要

从对照工作树的仓库根目录用 PowerShell 运行，需要 Node 和 rg。只读取源码与现有选测声明。每个 `degree` 元组依次为路径、直接依赖数、直接引用它的文件数。`forbidden` 是现有纯规则检查发现的首条实时依赖路径，`full` 按 Node、浏览器、Windows 排列。

```powershell
@'
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {posix as path} from 'node:path';
import {staticSpecifiers, liveDependencyPath} from './scripts/lib/source-contracts.mjs';
import {planVerification} from './scripts/ci-scope.mjs';
import {verificationModules} from './scripts/verification-modules.mjs';
import {allChecks} from './scripts/verification-catalog.mjs';
const globs = ['*.js','*.mjs','*.cjs','!game.js','!forzero-budget-*','!**/release/**','!**/szu-litchi-dev/**'];
const list = execFileSync('rg',['--files','src','server',...globs.flatMap(g=>['-g',g])],{encoding:'utf8'});
const files = new Set(list.trim().replaceAll('\\','/').split(/\r?\n/).sort());
const graph = new Map();
let lines = 0, edges = 0;
for (const file of files) {
  const text = readFileSync(file,'utf8');
  const deps = [...staticSpecifiers(text)].filter(s=>s.startsWith('.'))
    .map(s=>path.join(path.dirname(file),s)).filter(f=>files.has(f));
  graph.set(file,deps);
  lines += text.trimEnd().split('\n').length;
  edges += deps.length;
}
const focus = ['ui/app','world/geometry','core/state','render/webgl-renderer','render/scene-upload','ride/physics','simulation/step'];
const degree = focus.map(name=>'src/'+name+'.js').map(f=>
  [f,graph.get(f).length,[...graph.values()].filter(d=>d.includes(f)).length]);
const plan = planVerification([],undefined,{full:true});
console.log(JSON.stringify({files:files.size,lines,edges,degree,forbidden:liveDependencyPath(graph),
  modules:verificationModules.length,checks:allChecks.length,full:[plan.node.length,plan.browser.length,plan.windows.length]}));
'@ | node --input-type=module
if ($LASTEXITCODE -ne 0) { throw 'Inventory failed' }
```
