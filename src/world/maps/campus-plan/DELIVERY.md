# FORZERO 5.3.0 双校园交付记录

双校园首次随 [v5.3.0](https://github.com/mizukidesuwa/forzero-budget/releases/tag/v5.3.0) 发行。下文实跑数据采于 2026-12-13 的开发工作树，定版前曾沿用 5.2.2 标识。原 v5.2.2 正式版未包含两校。两校修订为 `gdut-1`、`zzu-1`，路网为 `gdut-network-v1`、`zzu-network-v1`。桌面及网页脚本 SHA-256 均为 `96f2448006f9fa5f286ca096a5a25a1e8a4591245b12706a37971119e535a4b7`。定版前手机离线 HTML 的历史哈希为 `e9f79f723878b5080cb95fda37b0da328b719cdfc56ccd8e4cc5c401d19f7eb7`。5.3.0 本地正式构建的游戏脚本哈希与定版前一致。手机离线文件 SHA-256 为 `f5f3e70de8afcc1442332af56619307a19d0a856ed33aaaebbd836d4052995fa`。桌面、网页和手机离线文件均已重跑两校 `--browser --exchange`，结果在 `dist-v2/campus-evidence/release-5.3.0/`。下文的历史证据文件均相对 `dist-v2/campus-evidence/final/`。

本地构建后直接打开 `dist-v2/desktop/index.html`。选择「地图与旅行」，离站时先返回车站，然后点「选择目的地」。广东工业大学大学城校区到达广工南门站，郑州大学主校区到达郑大南门站。沿知行大道到综合楼向东可见工一馆。沿五星广场东侧进入天健大道，向北经过理工科园，到元和广场可看钟楼和图书馆。两校都能从发车栏选择固定赛道。

[逐项核对](VERIFY.md) · [调查及比例](SURVEY.md) · [分区机位与差异](FIELD.md) · [广工平面](gdut.svg) · [郑大平面](zzu.svg)

## 地面

| 检查 | 广工 | 郑大 |
| --- | --- | --- |
| 道路、节点、地块与建筑组团 | 49、125、103 | 52、135、180 |
| 导览路线实骑、另加路缘斜骑 | 24、4 | 28、10 |
| 路面五列采样、地图回归探针 | 143190、31050 | 189390、41025 |
| 静态三角面、网格分块 | 349315、1789 | 376037、2087 |
| 顶点、索引上传字节 | 16866892、8428692 | 15765512、6216744 |
| 车流标准、稀疏数量 | 36、18 | 18、9 |
| 自由骑行触水点 X / Z、比赛处罚 | 253.28 / 230.08，2.017 秒 | −124.85 / −235.60，2.050 秒 |

- `rides.json` 的 links、segments、parcels、tours 分别给出路口、路段、地块和骑行输入。自动驾驶器知道节点，按前进、制动和转向输入骑行。另看 `views.json` 和分区 PNG 核对地标及回头视线。未做在校生盲骑或现场测绘。
- edges 验知行大道、广工通道、天健大道和眉湖四桥。沿两侧 88% 半路宽斜穿，每条正反各跑一次。两校所有道路再以 0.8 米步距验中心和路缘安全、坡高和地形渲染。郑大厚山外侧在路边按人行道与地形网格留距，用 12 米过渡回草坡。改变坡脚时保留峰顶及三条草坡骑行线，山坡树列相对山顶布置。相对本次开发中较早的构建，41025 个郑大探针只有天健大道 27 处高程或坡度变化，路面类别、危险区及可通行判断均一致，见 `height-diff.json`。
- contacts 记录两校的门柱、路灯、车棚、图书馆外阶，广工另有桥墩和树池，郑大另有桥栏和廊柱。各从外侧 3 米正对实体持续骑入，再制动倒退。均在离碰撞边约 0.38 米处停住，并能退至约 5.53 米。
- 广工中环上层和南北向下层独立计时。混合工坊线按行进方向确定上下层，正逆向均检查门高、制动区、地面箭头和三名 AI 过门。郑大四桥均全程骑过，最高车轮位置低于 0.08 米。厚山三条草坡最高约 8.23、13.85 和 14.72 米。
- 静态预算采用两校分区成形时的 320381 / 1786、345041 / 2088 及项目原有增长上限，另限两校均不得超过深大历史 438683 面。两校各 11 个实例化道具缓冲在释放后均已回收。未提高旧图上限。

## 玩法

- `rides.json` 记录 10 条固定线正逆向、三条闭环的双向 2 圈和 3 圈，共 32 次逐门完赛。无自动回赛道。两条首线原装自行车分别 93.900、139.238 秒。`opponents.json` 另录每条线双向各三名 AI，共 60 个对手完赛，另有四车型及一名强手与两名精英的场次。
- `generated.json` 包含广工 12 场和郑大 10 场工坊计时、每校普通种子 326 与 72、固定周码 W20261123。夜间 G1 周赛 23/23，221.925 秒。雨天 Z1 周赛 21/21，202.893 秒。跨图重建校验布局和环境，无解输入不生成路线。
- `activities.json` 验证两校单独和交错模拟各 720 个物理步，车流、触水、重试、追捕、闪送和归档。广工 12 个、郑大 14 个地标对应入口可达。跨区送达分别 136.725 / 175 秒、190.017 / 259 秒，回放分别 1173、1630 个样本。七种结果另验个人、违禁、单练、挑战、AI、联机、好友的存储边界。两校原厂首线均获铜牌。雨天 400 元挑战在两份隔离浏览器档间互导、去重与恢复。
- 实跑和注入状态的用例分列。固定、生成、跨区闪送使用骑手输入。浏览器送达回放测试单独把骑手放在交付点，追捕接触测试构造近距位置。多人计时另见房间记录。

## 三端

`browser-desktop.json`、`browser-pages.json`、`browser-mobile.json` 分别来自打开本地桌面文件、本地 HTTP 提供的网页和手机离线单文件。三个环境都从全新档经深大、广工、郑大、深大，再到广工、郑大。只在目标场景创建缓冲区时注入上传失败，检查原图仍能骑行、结果归属、WebGL 错误及重试。界面选择英文后核对地名、赛道、俯视图与闪送数量，再切回中文。核对工坊道路点击、路线码、周码、好友影子、分段与双车录像、投递标记、退出重进后两校成绩。

| 从界面开始骑行 | 广工 6 门 / 秒 | 郑大 6 门 / 秒 | 广工对战 / 秒 | 郑大对战 / 秒 |
| --- | --- | --- | --- | --- |
| 桌面 1280 × 720 | 93.967 | 139.305 | 117.451 | 175.590 |
| 网页 1280 × 720 | 93.942 | 139.288 | 117.460 | 175.598 |
| 离线 HTML，触屏模拟 844 × 390 | 93.959 | 139.305 | 117.451 | 175.582 |

每一项均从游戏界面发车，自动驾驶负责赛中输入。5.3.0 的浏览器复验脚本在点按发车后逐步执行真实倒计时，并断言计数归零且进入比赛。预算互导测试在新档加载和刷新期间暂停其他空闲页面，避免多个软件渲染场景争用资源。最后复验的三端记录在 `dist-v2/campus-evidence/final-5.3.0/`。计时归档与末次过门时间相等，较慢的好友对战不覆盖原纪录。手机测试含手指点路、触摸加速和松手。另在 4 种触屏尺寸下验 150% 控件，两校入口及旧地图入口都保留。截图保存在同级的 `final-ui/`。未使用手机真机、外网服务器或上架渠道。

## 资产

| 构件 | 用法及碰撞 | 交付范围 |
| --- | --- | --- |
| `campus-arcade` | 12 × 5.35 米，两排共六柱，净宽 3.62 米。示例 312 面，开碰撞只占六处脚位 | 目录 9，校园连廊，可旋转和缩放 |
| `cycle-shelter` | 6.87 × 2.83 米，六车位，开碰撞后实体为 6.4 × 2.12 米。示例 1060 面 | 目录 9，生活区停车棚，可旋转和缩放 |
| `emitAcademicWing`、`emitCourtyardDeck`、`emitReflectingPool` | 普通教学翼、带孔架空平台和浅水景。地面实体与承重柱分开登记 | 内部共用，不写入地图包 |
| 工一馆、郑大钟楼与图书馆 | 各楼体及场地由分区装配 | 校区专有，未设公开整楼 ID |

公开两项默认装饰，支持 0.5～2 倍。见[地图包示例](../UGC.md#校园连廊)和[模型接口](../README.md#大学城与河园)。核对目录版本、清单和旋转参数，实测离线摆放器拖放、导出和入图。内部标识或过低目录版本拒绝。作者套件独立构建与本地附件 SHA-256 相同，含 35 个公开 ID。无外部运行时依赖。

## 联机

- `transfer.json` 保存独立桌面和手机浏览器档的交接。广工团结湖和郑大眉湖各反向两圈，另有每校的反向种子 326 及反向工坊首线。取第一个客户端对话框实际显示的 R1 文本，在第二个客户端提交，检查代码、方向、圈数、修订、出生点和每道门坐标。错校、错误前缀、过期路网、无效边均被拒绝，保留当前选线。
- `rooms.json` 按地图与固定、工坊、种子三类保存完整路线码、修订、布局、每个客户端的逐门计时与终局。使用本地 HTTP 服务与四个浏览器客户端，验证 12 条 WebRTC 连接、信令重连、跨图换线、旧准备失效及版本与指纹拒绝。按固定步长加速输入，`--network-only` 隐藏舞台，不用于推断多人渲染性能。每人实际过完全部门，未调用回赛道。
- 另以双人房间验三轮追捕，工学馆和元和广场街区各验目标触发、撤离、捕获、交换角色和录像。服务器对两校各跑 2、3、4 人追捕轮换及街区超时。客户端另核实工一和钟楼遮挡。未使用异地网络。

| 校区 | 固定布局、门数 | 工坊布局、门数 | 种子布局、门数 | 实际完赛 |
| --- | --- | --- | --- | --- |
| 广工 | c4962dc9，6 门 | 58257a08，14 门 | a8a51150，17 门 | 12/12 |
| 郑大 | fbb0ab28，6 门 | 80aebbca，6 门 | e894bf72，20 门 | 12/12 |

## 性能

Windows 内核 10.0.26300，AMD Ryzen 9 9955HX 16-Core Processor，RTX 5070 Ti Laptop，驱动 32.0.15.9649，Chrome 158.0.8127.108，经 ANGLE / D3D11 硬件加速。无头模式下 FPS 表示采样期间的帧提交频率。未测物理显示时延、手机真机和独立显存。

桌面用 1280 × 720 窗口、920 × 389 画布、标准画质、快速分辨率、FXAA。触屏用 390 × 844、像素比 3、自动分辨率及自动抗锯齿。均为雨天。每次测试 8 次输入，骑行 rAF 间隔与输入延迟按毫秒列示。慢帧为单帧至少 100 ms。报告文件名为学校 ID 加 desktop、touch 或分段线路名。

| 设备 | 赛线 / 起始米 | 帧数 | FPS | P50 / P95 / P99 / 最长 | 慢帧 / 最长连续 | 输入至物理 / 首帧 P95 |
| --- | --- | --- | --- | --- | --- | --- |
| 广工 桌面 | gongyi / 190 | 360 | 213.5 | 4.7 / 5.1 / 5.5 / 14.4 | 0 / 0 | 9.6 / 10.2 |
| 广工 桌面 | dorm-express / 165 | 360 | 209.9 | 4.9 / 5.1 / 5.6 / 5.6 | 0 / 0 | 11.4 / 11.6 |
| 广工 桌面 | tuanknot / 22 | 360 | 211.1 | 4.9 / 5.1 / 5.5 / 5.6 | 0 / 0 | 11.2 / 12.1 |
| 广工 桌面 | outer-ring / 506 | 360 | 209.5 | 4.9 / 5.1 / 5.5 / 10.2 | 0 / 0 | 10.8 / 11.2 |
| 广工 触屏模拟 | gongyi / 190 | 1800 | 210.2 | 4.9 / 5.1 / 5.5 / 9.4 | 0 / 0 | 21.0 / 21.1 |
| 郑大 桌面 | yuanhe / 895 | 360 | 208.8 | 4.9 / 5.1 / 5.6 / 14.5 | 0 / 0 | 11.0 / 11.4 |
| 郑大 桌面 | four-gardens / 524 | 360 | 209.1 | 5.0 / 5.1 / 5.6 / 9.1 | 0 / 0 | 11.0 / 11.3 |
| 郑大 桌面 | meihu / 59 | 360 | 214.4 | 4.7 / 5.1 / 5.5 / 5.6 | 0 / 0 | 11.5 / 12.0 |
| 郑大 桌面 | yuanhe / 127 | 360 | 216.0 | 4.7 / 5.1 / 5.5 / 9.5 | 0 / 0 | 11.8 / 12.0 |
| 郑大 触屏模拟 | yuanhe / 895 | 1800 | 209.5 | 4.9 / 5.1 / 5.5 / 5.6 | 0 / 0 | 18.4 / 18.8 |

桌面八段均通过项目门槛，含 P95 ≤ 18.67、P99 ≤ 35.33、输入响应 P95 ≤ 50、首帧 P95 ≤ 66.67 ms。触屏 1800 个间隔按脚本的触屏场景检查。

**同机对照**　保留 P2 初测工作树构建 `e37f92467b0b`，与交付构建 `96f2448006f9` 以 ABBAAB 顺序各跑三次，每次 360 个间隔。按相同雨天、画质、骑手、第三人称、每帧 0.23 米在 gongyi 190 米与 yuanhe 895 米处开始。下表列出 P2 → 交付，单位为毫秒或计数。主线程为每帧回调均值，GPU 为独立计时查询。时间采样和画面读回分开执行。

| 校区 | 平均帧 | P95 | P99 | 主线程 | GPU | 旅行 | 可见三角面 | 绘制调用 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 广工 | 4.90 → 4.89 | 5.10 → 5.10 | 5.50 → 5.20 | 0.59 → 0.59 | 2.47 → 2.44 | 456 → 450 | 89755 → 83152 | 31.0 → 32.1 |
| 郑大 | 4.89 → 4.89 | 5.10 → 5.10 | 5.40 → 5.40 | 0.65 → 0.66 | 2.57 → 2.58 | 541 → 412 | 192489 → 172858 | 30.5 → 34.3 |

广工九项均在对照参考内，郑大超出对照参考的指标为 draws。郑大每帧绘制调用增长 12.5%，高于按 P2 计的 8% 参考增幅。同期可见三角面减少 10.2%，P95 均为 5.1 ms。P2 尚未完成全校，截图差异用于核对新增细节。每校三个位置的截图、逐帧耗时和统计在 `gdut-compare/comparison.json` 和 `zzu-compare/comparison.json` 同目录。

**完整场景对照**　另用最后一次地形修正前的完整校园构建 `63370ee83515`，在同一设备与机位开启 `--gate`。地形修正前后各跑 6 次，两校各 9 项通过。郑大绘制调用增加约 4.9%，仍在完整场景的 8% 参考范围内。此对照和上方 P2 分区变化分开列示。可将文末对照命令的基准目录换为 `dist-v2/campus-evidence/before-terrain/desktop`，加 `--gate` 并另设输出目录。详见 `gdut-terrain/comparison.json`、`zzu-terrain/comparison.json`。

| 校区 | 平均帧 | P95 | P99 | 主线程 | GPU | 旅行 | 可见三角面 | 绘制调用 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 广工 | 4.90 → 4.89 | 5.10 → 5.10 | 5.20 → 5.40 | 0.58 → 0.59 | 2.44 → 2.45 | 441.95 → 459.10 | 83151.62 → 83151.62 | 32.08 → 32.08 |
| 郑大 | 4.88 → 4.90 | 5.10 → 5.10 | 5.15 → 5.30 | 0.66 → 0.68 | 2.50 → 2.49 | 413.85 → 410.40 | 172788.49 → 172857.84 | 32.73 → 34.35 |

**切图与内存**　白天、同桌面窗口、快速分辨率和 FXAA。按七张内置地图顺序往返 4 轮，共 28 次场景测量。每次预热 30 帧后采样 300 帧，含 GL 同步，单独记录在 memory.json。冷启动 3211.0 ms，进程工作集采样峰值 1576.6 MiB，末次采样 1226.9 MiB。进程预算 3072 MiB，切图和稳态 JS 堆预算分别为 768、640 MiB。

| 地图 | 切图 ms | 四轮最大 P95 ms | 切图堆峰值 MiB | 稳态堆峰值 MiB | 缓冲 / 纹理 / VAO |
| --- | --- | --- | --- | --- | --- |
| 广工 | 258.2～297.8 | 5.6 | 371.0 | 282.0 | 80 / 23 / 672 |
| 郑大 | 231.0～294.2 | 5.6 | 352.5 | 371.3 | 80 / 23 / 848 |

## 回归

- 在隔离工程副本执行 `npm run verify:all` 和 `npm run verify:all -- --hardware`。游戏脚本与本地交付逐字节校验，完整回归先通过 45 项，同构建再以 --skip-build --checks=player-performance,performance,map-published-browser,pages-pwa 连续验证余下四项。共 49 项通过，硬件组另 3 项通过。单项结果及用时在 `validation.json`。原有栖霭湖 shunde2-lake 在 SwiftShader 软件渲染复验中，桌面与手机模拟的 P95 为 63.4、240.0 ms，均在 250 ms 冒烟门槛内，手机模拟余量小。这一项与前述双校 D3D11 实测分开记录。隔离了打包输出和测试账号，不读取玩家存档。另跑 `npm run lint`、`npm run typecheck`、`npm run build`、`node scripts/verify-runtime-architecture.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-four-player.mjs --shunde2`、`node server/verify.mjs` 和 `node scripts/verify-ci-scope.mjs`。新增 --transfer 专项与其配套辅助脚本在整版回归之外另测。栖霭湖房间专项在本轮最后一次郑大坡脚调整前完成，地图和房间逻辑未变。
- `verify-maps.mjs` 不带参数核对全图，另按 gdut、zzu 分校核对地形、碰撞、种子和迁移前影子。`verify-map-assets-perf.mjs --uploads` 另看释放与上传。保留原五图、安装图、S2 / U2 / Q1、原工坊边和 `shunde2-loop-3:`。旧存档、受损存档保护、个人纪录、预算归档、好友影子、职业旅行和跨版本地图包均有原有用例。
- 两份注册图基线 `map-registration.json`、`map-registered-regression.json` 只追加 gdut、zzu 的首次几何、地形探针和路线摘要。郑大摘要包含上述 27 个坡脚修正。独立 `campus-courses.json` 固化十条新课程。ESM 对拍同时校验旧 24、新 10 和总计 34 条。原 `runtime-baseline.json`、`map-regression.json`、`map-assets-2.1.2.json` 及旧硬件基线未重采。

## 交付

`dist-v2/` 由 `npm run build:release -- --pages --bundle-node` 构建。便携版使用与已装 Node 一致的 Windows x64 Node 及官方许可。两种桌面启动器都实测，便携版在空 PATH 下验证自带 Node、隔离存档与建房。[在线游玩](https://mizukidesuwa.github.io/forzero-budget/) 使用 Pages 构建。

| 文件 | 用途 |
| --- | --- |
| `desktop/index.html` | 本地直接打开，桌面联机可用同目录启动器 |
| `pages/index.html` | 配套的静态网页入口 |
| `forzero-budget-windows-x64-5.3.0.zip` | Windows 便携版，解压后运行启动游戏.bat |
| `forzero-budget-5.3.0.zip` | 标准桌面包，使用本机 Node 启动服务 |
| `forzero-budget-mobile-5.3.0.html` | 离线单文件 |
| `forzero-map-author-kit-5.3.0.zip` | 含离线编辑器、目录与模型源码 |
| `tai-tam-tuk.json` | 既有香港地图作者示例，新校园已内置 |

核验 `build-manifest.json` 和 `github-upload-5.3.0/release-assets/SHA256SUMS.txt` 登记的五个附件。三个 ZIP 分别 19、17、41 个条目，逐项检查无存档、私有配置、调查照片和临时调试内容。归档明细见 `packages.json`。校区报告与游戏分开存放，打开 `dist-v2/campus-evidence/final/index.html` 可切换两校、展开路线码和查看 71 个实景对照机位。5.3.0 正式下载文件及校验值以 GitHub Release 为准。

## 复现

在仓库根目录准备好构建后运行。浏览器脚本采用隔离的测试档。回归使用同一份脚本哈希。

```powershell
$env:FORZERO_BUILD_DIR = 'dist-v2'
$env:FORZERO_RELEASE_DIR = (Resolve-Path dist-v2/desktop).Path
$out = 'dist-v2/campus-evidence/recheck'
node scripts/verify-campuses.mjs --out=$out
foreach ($mode in '--opponents','--generated','--activities') {
  node scripts/verify-campuses.mjs $mode --out=$out
}
foreach ($platform in 'desktop','pages','mobile') {
  node scripts/verify-campuses.mjs --browser --build=$env:FORZERO_BUILD_DIR --platform=$platform --exchange --out=$out
}
node scripts/verify-campuses.mjs --browser --build=$env:FORZERO_BUILD_DIR --transfer --out=$out
node scripts/verify-campuses.mjs --browser --build=$env:FORZERO_BUILD_DIR --views --out=$out
foreach ($map in 'gdut','zzu') {
  node scripts/verify-budget-browser.mjs --campus=$map
  foreach ($kind in 'fixed','network','seed') {
    node scripts/verify-four-player.mjs --campus=$map --drive --network-only --route-kind=$kind
  }
  $env:FORZERO_PLAYER_PERF_OUTPUT = "$out/$map-desktop.json"
  node scripts/verify-player-performance.mjs --hardware --desktop-only --map=$map --require-target
  $env:FORZERO_PLAYER_PERF_OUTPUT = "$out/$map-touch.json"
  node scripts/verify-player-performance.mjs --hardware --map=$map --touch-auto --soak
}
foreach ($section in 'dorm-express,165','tuanknot,22','outer-ring,506','four-gardens,524','meihu,59','yuanhe,127') {
  $course = $section.Split(',')[0]
  $map = if ($course -in 'dorm-express','tuanknot','outer-ring') { 'gdut' } else { 'zzu' }
  $env:FORZERO_PLAYER_PERF_OUTPUT = "$out/$map-$course.json"
  node scripts/verify-player-performance.mjs --hardware --desktop-only --map=$map --section=$section --require-target
}
$env:FORZERO_PERF_OUTPUT = "$out/memory.json"
node scripts/verify-performance.mjs --repeat-maps --route --memory --hardware
```

同机对照以 `node scripts/compare-ride-rendering.mjs --baseline=dist-v2/campus-evidence/p2/desktop --candidate=dist-v2/desktop --resolution=fast --weather=rain --map=gdut --course=gongyi --start=190 --out=dist-v2/campus-evidence/recheck/gdut-compare` 为例。郑大参数改为 `--map=zzu --course=yuanhe --start=895`，另存至 zzu-compare。P2 是当时保留在本机的构建。更换基准输入时需另记对照关系。
