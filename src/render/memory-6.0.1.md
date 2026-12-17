# FORZERO 6.0.1 八图内存对照

## 2026-12-17 · 触屏从香港切到伦敦 UCL

设备反馈中，iPad Pro 可以进入伦敦，iPhone 13 Pro 在目的地出现前白屏。上次运行的最后一条记录是从香港出发，无法区分目的地建图、上传和首帧。第二版诊断在同一条本地记录中更新目的地和当前进度。新图提交第一帧后另记 `submitted`。这些事件无法判断系统终止网页的原因。

在 Windows Chrome 159 的独立触屏模拟中，用 390 × 669、DPR 3、标准画质、自动分辨率、自动抗锯齿，从香港直接去伦敦。对照构建与复测构建的手机文件 SHA-256 前缀为 `5e0505435a1a` 和 `e20d068e38f8`。脚本按每个 WebGL 缓冲对象最后申请的字节数记账，删除时扣除，只统计单块至少 1 MiB 的静态 ARRAY_BUFFER。

| 统计项 | 修改前 | 复测 2 |
|---|---:|---:|
| 伦敦首次大顶点上传前仍有的旧图大顶点缓冲 | 5,343,164 B | 0 B |
| 这次旅行中上述缓冲合计峰值 | 36,166,296 B | 30,823,132 B |

灯光体素的另一组数据来自 Node 的八图场景上传对照。以下为最后一盏灯写入后、压紧颜色表前的临时数组容量。按实际分配的颜色块和行偏移表统计，首访和再访相同。两组数据的取样时刻和资源种类不同，不能相加推算进程内存。

| 地图 | 原临时数组 B | 按行分配后 B |
|---|---:|---:|
| 香港 | 3,145,728 | 1,179,648 |
| 伦敦 UCL | 15,990,784 | 7,503,872 |
| 深大粤海 | 16,384,000 | 7,553,024 |
| 顺峰山 | 1,310,720 | 557,056 |
| 栖霭湖 | 5,636,096 | 2,015,232 |
| 广工 | 4,718,592 | 1,638,400 |
| 郑大 | 5,505,024 | 1,998,848 |
| 武理 | 4,325,376 | 1,589,248 |

复测命令见 [触屏旅行与资源回收](../../FORZERO-WORK-GUIDE.md#触屏旅行与资源回收)。`node scripts/compare-scene-queries.mjs --baseline=dist-v2/ucl-switch/before --uploads --active` 校验八图两轮的顶点、近远景索引、实例、高程和光照图集。另禁用 WeakRef 和 ArrayBuffer 的 resize、transfer、transferToFixedLength 接口重跑。两组对拍均一致。光照数组不含 JS 对象及页面内存，大顶点缓冲不含索引、纹理及驱动内部副本。测试未测量 iOS 的进程内存。

## 2026-12-17 · 本轮进程峰值对照

**按 Windows 独立窗口的进程总工作集衡量，常驻与峰值均未达 1 GB。** 三轮实测的压缩版峰值中位数增加 2.65 MB，常驻中位数降低 5.69 MB。两组峰值范围重叠，不能认定全程峰值有稳定改善。专用工作集峰值在两版中都低于 1 GB。

### 压缩版独立窗口

| 每版三次，除最高值外取中位数 | 本轮修改前 | 本轮修改后 |
| --- | ---: | ---: |
| 进程总工作集峰值 MB | 1,200.01 | 1,202.66 |
| 三轮中最高的总工作集 MB | 1,248.92 | 1,214.26 |
| 骑行常驻 MB | 1,059.93 | 1,054.24 |
| 专用工作集峰值 MB | 698.92 | 698.83 |
| 骑行专用常驻 MB | 574.46 | 584.43 |
| 本地服务常驻 MB | 63.28 | 56.15 |
| 骑行 JS 中位数 MB | 140.37 | 135.68 |
| 骑行 JS 峰值 MB | 205.46 | 198.12 |
| 旅行 JS 峰值 MB | 254.55 | 244.16 |
| 各图帧间隔 P95 中位数 ms | 5.70 | 5.70 |
| 旅行中位数 ms | 304.60 | 302.70 |
| 再进伦敦 ms | 600.20 | 711.30 |

同机按旧、新、新、旧、旧、新交错。原版三次峰值为 1,196.24、1,200.01、1,248.92 MB，新版为 1,202.66、1,191.26、1,214.26 MB，分别出现在第二圈的粤海、香港、伦敦。新版首次进粤海的总峰值中位数为 1,038.38 MB，之后返回香港仍为 1,191.26 MB。只看开局会低估跨图峰值。每轮采集 1,192 至 1,201 点，采样间隔中位数为 31 ms。两版读取时至少一个短命进程缺失的采样点分别为 7、8、5 和 8、9、7 个。

### 对照方式

本轮沿用工作区现有的 6.0.1 和天气、联机、摇杆设置。Windows 10.0.26300，Chrome 159.0.8154.59，RTX 5070 Ti Laptop，ANGLE D3D11，Node 22.23.3，esbuild 0.28.2。压缩版客户端 SHA-256 前缀从 `566b32aa7626` 到 `a844d648b77f`，标准开发版从 `82cbe72f7d53` 到 `3bbe77f38218`。两种构建使用相同的服务端改动。原包在 `dist-v2/optimized-6.0.1`，本轮压缩包在 `dist-v2/peak-601/local`。以下用十进制 MB，1 GB 等于 1,000 MB。下方上轮记录保留原有 MiB 单位。

每次新建独立用户目录。按香港、顺峰山、栖霭湖、广工、郑大、武理、粤海、伦敦跑两圈，15 次旅行，进图预热 30 帧后采样 300 帧，每次共 4,800 帧。1280 × 720 视窗，960 × 540 画布，快渲染、FXAA、晴天和默认车流，含 GL 同步。

本地独立窗口使用安装版的 Chrome 应用窗口和内存参数、单独的本地 Node 服务与端口。测试额外启用调试、精确堆计数、后台保活和移出屏幕的窗口位置。在状态页接入后再打开游戏。Windows 采样器用进程快照补全浏览器子进程，通过 K32GetProcessMemoryInfo 对同一时点的工作集求和，含服务端。保留共享页，多个进程映射同一页可能重复计数。专用工作集单列。两者均不扣空白页，也不和 GPU 或 JS 读数相加。测试覆盖游戏页加载、骑行和旅行，未覆盖浏览器与服务进程刚启动的时段。采样可能漏掉瞬时峰值。

常驻取每次运行各图切换完成 150 ms 后至该图采样结束的所有进程读数中位数，峰值取该次所有样本最大值。表内对各次结果再取中位数，另列最坏一轮。JS 取每图 300 帧的中位数再跨图取中位数，旅行读数另从点击开始在大缓冲上传和帧回调等时机采集。

### 标准开发版交叉核对

独立窗口各三次，采样间隔中位数 31 ms。每次采集 1,198 至 1,214 点，部分短命进程读数缺失的采样点分别为 0、5、0 和 7、0、10 个。进程总工作集峰值分别为 1,143.65、1,265.64、1,150.14 MB 和 1,228.35、1,128.03、1,189.43 MB。峰值中位数从 1,150.14 到 1,189.43 MB，骑行常驻从 995.73 到 1,065.84 MB，专用工作集峰值从 711.43 到 707.45 MB。服务进程从 66.12 到 56.82 MB，首次进粤海期间的专用工作集最大值中位数从约 604 到 577 MB。全程峰值没有稳定下降。

另用项目自带的 `verify-performance.mjs` 无头浏览器模式打开桌面文件，修改前四次、修改后三次。进程样本只含浏览器，不启动本地服务，浏览器启动方式与独立窗口不同。每次有 40 至 47 个工作集及 GPU 样本，修改前首轮有一次计数器调用失败，保留该轮有效数据。

| 项目 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 浏览器全程工作集中位数 MB | 1,550.45 | 1,550.77 |
| 浏览器工作集峰值 MB | 1,734.76 | 1,723.18 |
| GPU 已提交峰值 MB | 448.49 | 456.93 |
| 骑行 JS 中位数 MB | 179.04 | 169.39 |
| 骑行 JS 峰值 MB | 289.65 | 282.51 |
| 旅行 JS 峰值 MB | 324.66 | 326.14 |
| 各图帧间隔 P95 中位数 ms | 5.70 | 5.70 |
| 旅行中位数 ms | 257.95 | 268.10 |
| 点击至油门响应中位数 ms | 267.40 | 278.10 |
| 再进伦敦 ms | 610.60 | 687.40 |

### 可复核的收益和代价

- 粤海和伦敦的建筑、景物、城市直接写入同一底层缓冲的独立区段。铺面推迟到需要时才为完整路面分配空间。单独统计首访、再访上传阶段大于等于 10 MB 的 `transferToFixedLength` 调用，粤海每次从 3 次变为 1 次，伦敦从 2 次变为 0 次。减少的目标长度分别为 46.03 和 43.73 MB、37.64 和 21.37 MB。这些是转换请求，不能累加为进程节省量。预留远山余量会增加 360,448 字节的暂存容量。超出预留时改用独立空间，按实际长度合并。
- 伦敦的碰撞快照、街道与地图仍被使用时保留布局。离开后允许回收，下次访问可能重建，缺少 WeakRef 的环境继续保留原缓存。单独各跑一次两圈，每图结束后强制回收，V8 已用堆与后备存储之和的 16 图次中位数从 120.28 降至 101.29 MB。离开伦敦后的七图从 126.92 降至 106.68 MB，再进伦敦时为 130.24 和 130.35 MB。这组数不参与自然回收的峰值比较。
- 安装版和局域网房主共用一份压缩脚本快照，按需流式解压，编辑器仍取原始内容。启动测试核对两种响应的解码内容，桌面和便携包均通过。
- 放弃了未显著降低进程峰值的拆批上传与驱动参数试验。16 位索引分块虽能缩小部分缓冲，却使粤海平均每帧绘制从约 43 增至 73 次，超过原有预算。保留原画质、车流、可见距离、碰撞精度和切图失败时恢复上一场景的能力。

### 一致性与性能代价

- 八图首访与再访的 16 组分块、打包数据、远近景索引、实例、每图每次 65,536 处地形高度和体素光照图集摘要一致。用 Node 屏蔽 WeakRef、ArrayBuffer 的 resize、transfer 和 transferToFixedLength 再比一次，结果一致。桌面雨天 360 帧、8 次键盘操作，响应 P95 从 13.1 到 9.5 ms，帧间隔 P95 均为 5.1 ms。
- 粤海晴天和伦敦夜间对齐截图时钟，栖霭湖四骑雨天另验。三处各三个机位共九对 1600 × 900 画面 RGB 一致。四骑雨天每版交错六次，绘制次数、三角形数不变，帧间隔 P95 均为 5.1 ms，P99 从 5.20 到 5.25 ms，首轮最慢 1% 帧折算帧率从 183.49 到 152.68 FPS。换序后每版再测六次，最慢 1% 帧折算帧率从 128.62 到 130.51 FPS，尾部帧率没有稳定的变化方向。两轮均通过九项原有门槛，第二轮的三个机位仍一致。
- 手机离线版在 Chrome 高像素密度触屏模拟下完成 16 次旅行和 3 次 WebGL 恢复，隐藏时受测渲染目标字节数均归零。此处不推算手机真机内存。
- 原工作区已合并同文字、同配色的路牌纹理。触屏专项现在分别检查实际牌面与独立图层。武理的 97 块牌对应 76 层，广工、郑大各 13 块牌对应 12 层。保留牌面数量、分辨率、R8、完整 mip 链和切图释放要求，按文字和纸墨颜色还原每块牌的预期图层，逐顶点检查配色和层号，并检查三角形索引。 两份标准开发版各跑一次三趟香港与武理往返，每次回收后取主页面 V8 已用堆和后备存储之和。香港三次的中位数从 97.63 到 84.57 MB，武理从 105.87 到 92.80 MB。

### 本轮复测

在项目根目录执行。使用干净、独立的桌面构建，`before` 还保留原工作区的 `src`。独立窗口补充工具保存在本机 `dist-v2/peak-601`，需要 64 位 Windows、Python 3、Node 和 Chrome。工具从项目性能脚本生成临时测试入口，沿用原驾驶路线，替换采样器与打开方式。给每个输出取新名称，原始采样保留在同目录。交错顺序为旧、新、新、旧、旧、新，`memory.html` 可离线逐次检查。项目自带的性能命令可独立运行。

```powershell
$root = 'dist-v2/peak-601'
node "$root/measure.mjs" dist-v2/optimized-6.0.1/desktop repeatOld1 2
node "$root/measure.mjs" "$root/local/desktop" repeatNew1 2
node "$root/report.mjs" repeatOld1 repeatNew1
node "$root/transfers.mjs"
node scripts/verify-whut-browser.mjs "--build=$root/before" --platform=mobile --memory "--out=$root/repeat-before-touch"
node scripts/verify-whut-browser.mjs "--build=$root/merged" --platform=mobile --memory "--out=$root/repeat-after-touch"
node scripts/compare-scene-queries.mjs "--baseline=$root/before" --uploads --active
node scripts/verify-map-assets-perf.mjs --uploads --harbor
foreach ($build in 'before','merged') {
  $env:FORZERO_RELEASE_DIR = "$root/$build/desktop"
  $env:FORZERO_PERF_OUTPUT = "$root/repeat-$build.json"
  node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input
  $env:FORZERO_PERF_OUTPUT = "$root/repeat-$build-ret.json"
  node scripts/verify-performance.mjs --hardware --route --cycles=2 --retained-heap
}
Remove-Item Env:FORZERO_PERF_OUTPUT,Env:FORZERO_RELEASE_DIR
$env:FORZERO_BUILD_DIR = "$root/merged"
node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target "--baseline=$root/before/desktop"
$pair = "--baseline=$root/before/desktop","--candidate=$root/merged/desktop","--traffic-seed=dc1-1-1273","--traffic=sparse","--observe"
node scripts/compare-ride-rendering.mjs @pair --map=yuehai --course=wenshan --start=35 --weather=day --images-only --fixed-prelude "--out=$root/repeat-day"
node scripts/compare-ride-rendering.mjs @pair --map=bloomsbury --course=quad --start=100 --weather=night --images-only --fixed-prelude "--out=$root/repeat-night"
node scripts/compare-ride-rendering.mjs @pair --map=shunde2 --weather=rain --riders=4 --reverse --gate "--out=$root/repeat-rain"
```

---

## 上轮场景内存对照

2026-12-17，同一份 6.0.1 开发工作树，保留本地天气、联机与平板摇杆修改。对照版与实测版使用相同的 HUD 样式、Node 22.23.3、esbuild 0.28.2 和标准开发构建。两份桌面脚本 SHA-256 前缀分别为 `6a6cabe2fa38` 和 `82cbe72f7d53`。压缩发行包另验启动和内存。测试机为 Windows、Chrome 159.0.8154.59、RTX 5070 Ti Laptop、ANGLE D3D11。

## 实测范围

同机依次跑旧、新、新、旧、旧、新六次。每次启动独立浏览器，从香港出发，按顺峰山、栖霭湖、广工、郑大、武理、粤海和伦敦的顺序跑两圈。每次进图预热 30 帧，沿赛线采样 300 帧，包含 GL 同步。视窗 1280 × 720，画布 960 × 540，快渲染、FXAA、晴天，沿用默认车流。每次 15 次旅行，每版共 14,400 个骑行帧间隔。以下取每版三次运行结果的中位数。

| 统计项 | 修改前 | 修改后 | 变化 |
| --- | ---: | ---: | ---: |
| Chrome 全进程工作集中位数 MiB | 1490.84 | 1497.69 | +0.46% |
| Chrome 全进程工作集采样峰值 MiB | 1672.00 | 1664.10 | −0.47% |
| Windows GPU 已提交中位数 MiB | 191.14 | 191.31 | +0.09% |
| Windows GPU 已提交采样峰值 MiB | 434.80 | 422.09 | −2.92% |
| 骑行 JS 中位数 MiB | 215.34 | 174.03 | −19.19% |
| 骑行 JS 采样峰值 MiB | 337.73 | 280.92 | −16.82% |
| 切图 JS 采样峰值 MiB | 525.04 | 309.84 | −40.99% |
| 各图帧间隔 P95 中位数 ms | 5.70 | 5.70 | 持平 |
| 切图耗时中位数 ms | 269.0 | 274.7 | +5.7 ms |
| 点击到油门响应中位数 ms | 278.2 | 286.2 | +8.0 ms |

骑行 JS 每图取 300 次 `performance.memory.usedJSHeapSize` 的中位数，再对 16 次进图取中位数。切图从点击开始，在大块静态缓冲上传和帧回调等时机采样。三次切图峰值为 525.04、523.58、526.36 MiB 和 308.83、309.84、309.92 MiB。浏览器 JS 读数受引擎回收时机影响。

每次运行 Windows 采到 40 至 47 个样本。新版第一轮有一次计数器命令失败，保留该轮其余 40 个样本。工作集包含浏览器服务、驱动和可能重复计算的共享页。三次工作集峰值范围为 1654.93–1717.55 MiB 和 1656.65–1664.54 MiB。差异在运行间波动范围内，未证实全进程内存稳定下降。独立启动同参数空白页，12 个进程的六次工作集读数为 784–809 MiB，已高于全进程 10% 目标。保留浏览器开销，未扣除空白页。三类读数不能相加，采样可能漏掉瞬时峰值。桌面数据无法推算手机真机内存。

对照源码再用 `node scripts/build.mjs --minify --out=control-min` 构建，与 6.0.1 压缩发行包的桌面目录各单独跑一次同参数八图两圈。骑行 JS 中位数从 213.51 降至 170.58 MiB，骑行峰值从 337.91 降至 280.55 MiB，切图峰值从 524.79 降至 309.98 MiB。Chrome 工作集中位数从 1501.54 到 1470.18 MiB，采样峰值从 1693.54 到 1633.98 MiB。仅作交叉核对，未纳入上表。

## 单独测留存

各图骑行结束后通过 CDP 回收垃圾，读取主页面 V8 已用堆与后备存储之和。两版各跑八图一轮，单独记录以免干扰上表。单位为 MiB。

| 地图 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 香港 | 98.86 | 78.18 |
| 顺峰山 | 97.70 | 79.00 |
| 栖霭湖 | 104.04 | 83.42 |
| 广工 | 109.80 | 89.62 |
| 郑大 | 114.40 | 93.53 |
| 武理 | 115.68 | 95.59 |
| 粤海 | 150.97 | 101.30 |
| 伦敦 | 148.67 | 122.64 |
| 平均 | 117.51 | 92.91 |

## 改动与边界

- 地形索引先核对每个格子的坐标、共享角点高度、绕序与对角线。符合条件时只存原双精度高度，按原三角形顺序检查边界。粤海 63,296 个三角形只需 32,005 个高度值，占 256,040 字节。其他生成地形保存三角形位置与分桶顺序。栖霭湖的只读网格仍借用已有通道。
- 粤海与伦敦铺面在首次读取道路网格时才展开，保留地形前缀和后续标线的顺序。粤海的规则网格坐标和高度可以精确表示为 Float32。树冠与嫩枝先记下生成参数，实体提交后才展开。按图复用文字和配色完全相同的路牌来源。
- 伦敦的街道与建筑查询推迟到首次使用。两座测绘校园沿用各自的多边形查询，首次读取通用建筑索引或回放折线时再生成副本。可编辑地图继续在创建时保存独立快照。
- 光照在路灯写入后按层压紧非空体素，仍保留全部颜色位与覆盖优先级。八图的光照数组容量合计从 56,625,152 降到 8,604,068 字节，分属不同的旅行，实际不会同时常驻。此项不计 Map、JS 对象或驱动资源。

## 一致性与性能

- 在役八图首访和再访共 16 组。检查原始分块顶点、打包结果、近远景索引、实例、每图每次 65,536 处地形高度和分区光照图集，前后摘要一致。原生光照构建另验八图网格与近远景索引。栖霭湖 24 万处地表与高程、两条各 5,000 帧的跟车相机轨迹通过。未重采资产或物理基线。
- 1600 × 900 同机读回。伦敦夜间、武理晴天和栖霭湖四骑雨天的九对画面 RGB 完全一致。粤海晴天的转动标记受进入场景前等待时间影响。初测三帧最大 RGB 平均绝对误差为 0.094，旧版与自身对拍也有差异。加 `--images-only --fixed-prelude` 对齐截图前的时钟后，首轮三帧误差为 0。第二轮与旧版自身对照出现相同差异，最大平均绝对误差均为 0.0211（0–255），三处骑手状态、相机矩阵与太阳方向相同。截图检查不能覆盖所有机位。
- 栖霭湖四骑雨天按原性能门槛每版跑六次，每次预热 60 帧、采样 360 帧。三角形数和绘制次数相同，P95 均为 5.1 ms，P99 均为 5.3 ms。主线程回调从 1.29 增到 1.43 ms，GPU 从 0.55 降到 0.49 ms，最慢 1% 帧折算帧率从 141.0 降到 119.1 FPS，均在原门槛内。此轮与部分源码检查时间重叠。独立键盘输入对照各 360 帧、8 次操作，P95 帧间隔从 5.2 到 5.1 ms，油门响应从 13.0 到 9.2 ms。没有据此认定整体提速。

- 同一四骑雨天场景单独复测，每版再跑六次，九项门槛仍全部通过，三帧 RGB 仍完全一致。P95 同为 5.1 ms，P99 从 5.20 到 5.45 ms，主线程回调从 1.10 到 1.14 ms，最慢 1% 帧折算帧率从 128.8 到 149.0 FPS。两轮尾部帧率变化方向相反，无法确认有稳定改善或退化。

## 复测

准备同工具链的两份工作树。分别在各自根目录用 `npm run build -- --out=<目录>` 输出标准版。下列示例中的 `control` 包含修改前的 src 与构建，`after` 为新构建。保留各自清单。测硬件时关闭其他测试负载。

```powershell
node scripts/compare-scene-queries.mjs --baseline=control --uploads --active
node scripts/compare-scene-queries.mjs --baseline=control --uploads
node scripts/compare-scene-queries.mjs --baseline=control
node scripts/verify-map-assets-perf.mjs --uploads --harbor
node scripts/verify-all.mjs --skip-build --checks=six,six-hlod,terrain-transition,runtime-architecture,mobile-lifecycle --summary
foreach ($job in 'control-1','after-1','after-2','control-2','control-3','after-3') {
  $build=$job.Split('-')[0]
  $env:FORZERO_RELEASE_DIR="$build/desktop"
  $env:FORZERO_PERF_OUTPUT="$job.json"
  node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input
}
foreach ($build in 'after','control') {
  $env:FORZERO_RELEASE_DIR="$build/desktop"
  $env:FORZERO_PERF_OUTPUT="$build-retained.json"
  node scripts/verify-performance.mjs --hardware --route --memory --retained-heap
}
$env:FORZERO_BUILD_DIR='after'
node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target --baseline=control/desktop
$pair='--baseline=control/desktop','--candidate=after/desktop','--traffic-seed=dc1-1-1273','--traffic=sparse','--observe'
node scripts/compare-ride-rendering.mjs @pair --map=yuehai --course=wenshan --start=35 --weather=day --images-only --fixed-prelude --out=day
node scripts/compare-ride-rendering.mjs @pair --map=bloomsbury --course=quad --start=100 --weather=night --images-only --out=night
node scripts/compare-ride-rendering.mjs @pair --map=whut --course=morning --start=924 --weather=day --images-only --out=whut
node scripts/compare-ride-rendering.mjs @pair --map=shunde2 --weather=rain --riders=4 --reverse --gate --out=rain
```
