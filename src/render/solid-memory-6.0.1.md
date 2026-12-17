# 6.0.1 触屏旅行的建筑加载内存

2026-12-17，接续[首轮实测](ios-performance-6.0.1.md)及[运行时计划](../runtime/PLAN.md#ios-骑行与跨图性能计划)。**在伦敦和粤海，建筑阶段可追踪的几何暂存采样峰值均降至上轮的一半以内。** 整次切图的最大值还会落在道路或树木上。浏览器总内存、切图时间与真机稳定性分别判断。

## 实验条件

- 同机 Windows，Node 22.23.3，Chrome 159.0.8154.59，ANGLE D3D11，NVIDIA GeForce RTX 5070 Ti Laptop GPU。手机视口 390 × 669，DPR 3，画布 1170 × 2007。触屏标准、原生、自动抗锯齿与帧率，切图晴天，实骑保留碰撞和车流。
- 下文 D 指本机 `dist-v2/solid-peak-617/`。本轮动工前的工作树、锁、脚本、开发构建在 D/before，含上一轮优化。交付构建在 D/checked，和 `npm run build` 一致。两版手机包 SHA-256 前缀分别为 `ed93af6b4a20` 和 `1c84fee93d73`，10,169,506 → 10,183,583 字节。所有试验和回归均未刷新历史基线。
- 这里的“一半”以同图、同画质、同阶段旧版峰值为分母。建筑阶段从开始构建到树木展开前，计入当时还活着的其他图层。全程取建图至上传完成间所有检查点的最大值。两者都按底层 ArrayBuffer 身份去重，单位 MiB。重访为同一修订后四次的中位数。
- D/verified.log 和复跑 D/full.log 来自两棵源码树按轮交换顺序，每图每版一次首访、四次重访。Node 实际运行地图生成、分格、近远景索引、属性压紧和分层回收，模拟接收端同步取走上传字节。补采原记录点之间的树木展开、道路前后段合并和分批写入。因而香港和栖霭湖等图的旧峰值可高于首轮报告。数值覆盖图层写入区、延迟队列、已记录的索引和打包缓冲，不覆盖普通 JS 对象、所有函数内部瞬时副本、分配器、驱动或 GPU。以实际浏览器数据另作交叉检查。

## 八图结果

| 地图 | 首访建筑阶段 | 重访建筑阶段 | 首访全程 | 重访全程 | 新版首访最高点 |
|---|---:|---:|---:|---:|---|
| 伦敦 | 56.65 → 21.02 | 54.56 → 19.47 | 56.65 → 24.88 | 54.56 → 23.86 | 道路合并 |
| 粤海 | 104.45 → 51.78 | 98.25 → 46.65 | 104.45 → 51.78 | 98.25 → 50.01 | 建筑索引合并 |
| 广工 | 30.12 → 17.75 | 28.39 → 16.09 | 34.28 → 26.45 | 32.38 → 25.42 | 树木展开 |
| 郑大 | 29.93 → 15.00 | 28.32 → 13.23 | 29.93 → 22.00 | 28.32 → 20.91 | 树木展开 |
| 武理 | 22.78 → 11.97 | 21.79 → 10.82 | 22.78 → 11.97 | 21.79 → 10.82 | 建筑分批写入 |
| 香港 | 24.74 → 24.74 | 23.79 → 23.79 | 24.89 → 24.74 | 23.79 → 23.79 | 建筑打包 |
| 顺峰山 | 19.82 → 19.82 | 15.77 → 15.77 | 19.82 → 19.82 | 15.77 → 15.77 | 建筑开始 |
| 栖霭湖 | 12.79 → 12.79 | 11.32 → 11.32 | 17.73 → 12.79 | 16.09 → 12.30 | 建筑打包 |

伦敦、粤海首访建筑阶段分别减少 62.9% 和 50.4%。按全程计，伦敦首访、重访均降过一半。粤海重访最高点变成树木展开，50.01 MiB 相当于旧峰值 50.9%，尚未过半。香港和顺峰山改善集中在树木打包，整次峰值基本持平。

## 逐项对照

各步与其紧邻的上一步对比。表中为首访对应时点的全部暂存 MiB，阶段有重叠，各行减少量不能相加。

| 改动 | 伦敦 | 粤海 | 数据 |
|---|---:|---:|---|
| 延后粤海可视地形，碰撞直接读原始等距高程格，建筑打包 | 不涉及 | 104.45 → 95.13 | terrain.log |
| 完整模型分批写入同一顶点缓冲，建筑峰值 | 56.65 → 21.02 | 95.13 → 51.78 | pages.log |
| 独占双精度数组转为单精度后收缩，树木打包 | 18.62 → 14.52 | 55.48 → 39.23 | trim.log、verified.log |
| 树木原始顶点移到扩展区尾部，按原顺序展开 | 18.70 → 18.01 | 69.09 → 51.47 | expand.log |
| 道路后段移到最终数组尾部，前段就地补齐 | 30.38 → 24.88 | 63.50 → 49.75 | joined.log |

- 树木打包在香港 24.38 → 21.07、顺峰山 11.62 → 7.07、栖霭湖 12.53 → 7.50、广工 30.50 → 18.79、郑大 22.03 → 15.35、武理 10.28 → 8.96。可编辑或共享的存储保留原身份。浏览器缺少转移能力时沿用复制路径。
- **关闭数组转移和伸缩的 Node 对照。** D/legacy.log 中伦敦首访建筑阶段 56.86 → 21.22，粤海 111.08 → 57.85（保留约 52.1%）。首访全程分别为 56.86 → 30.75、111.08 → 75.16。分批写入仍有效，树木和道路无法取得同样的复用收益。这是功能回退模拟，不对应指定 iOS 版本。
- [建筑分批](solid-pages.js)只在[触屏单人旅行](../ui/riding-scenes.js)、标准或节能、启用远近景、无需体积光照且地图声明了安全边界时运行。五图均从生成器的完整模型边界写入。分批时保留紧凑局部索引，按原空间格和图层顺序恢复索引，最后统一判断远景节省阈值。取消或失败释放未提交资源。桌面、联机、需要体积光照的画质、恢复时同步重建和其余地图保留整层建筑路径。
- 伦敦 22 批、粤海 23 批，实际打包顶点字节为 22,432,760 → 22,433,404 和 26,763,604 → 26,764,976。批之间不跨界合并顶点，GPU 还会按容量提示预留少量空位，仍为一套整层顶点和索引缓冲。广工、郑大、武理分别 10、12、10 批。索引总字节不变。此处没有采用近景按需缺省、减面、分辨率降档或删减模拟。
- **停止固定预分配试验。** D/fixed.log 对照 D/checked，每次写入后立即预留下一批顶点和索引，首访建筑峰值广工 17.75 → 19.62、郑大 15.00 → 16.09、武理 11.97 → 13.39，伦敦和粤海首访无改善。已撤掉。

## 浏览器实测

D/upload.json 在日志检查点及 WebGL 每次至少 256 KiB 的 bufferData、bufferSubData 调用前采样 `performance.memory.usedJSHeapSize`。这里包含其他 JS 分配和垃圾回收节奏。每个版本单独启动三个浏览器，按旧、新、新、旧、旧、新交错。每轮依次从香港到伦敦、返港、到粤海、返港、再到伦敦、最后到粤海。以下取每轮峰值的中位数，单位 MiB。增量按各轮建筑阶段采样峰值减同轮 build 标记时的读数后取中位数。

| 路径 | 建筑阶段 JS 读数 | 建筑期间增加量 | 整次旅行 JS 峰值 | 提交后 CDP usedSize |
|---|---:|---:|---:|---:|
| 伦敦首次 | 184.38 → 145.17 | 109.75 → 69.97 | 184.38 → 149.42 | 107.04 → 111.94 |
| 粤海首次 | 263.26 → 199.10 | 142.35 → 75.27 | 263.26 → 219.45 | 152.97 → 157.76 |
| 伦敦重访 | 233.05 → 207.47 | 65.63 → 33.81 | 233.05 → 213.01 | 166.39 → 173.77 |
| 粤海重访 | 294.51 → 254.10 | 102.81 → 70.73 | 294.51 → 255.51 | 170.97 → 187.23 |

- 两地首次建筑阶段的浏览器 JS 读数分别下降约 21% 和 24%。提交后的 CDP usedSize 反而上升，最后一次粤海的 backingStorageSize 为 22.19 → 21.72 MiB。两个 API 的统计口径不同，不相加。未强制 GC，未证实长期驻留下降。
- 从 ready 起跟踪同一实例启动时的 13 个 Chrome 进程，每轮 31–41 个工作集样本，采样间隔中位数约 124–139 ms。六次旅行整组峰值的中位数为 1555.02 → 1540.39 MiB。较早 D/memory.json 的分帧实验包反向变化，1521.84 → 1558.43 MiB。工作集合计包含浏览器、GPU 等进程，可能重复计算共享页或漏过瞬时峰值。**进程层面未见稳定降幅。**

### 分帧的代价

D/steps-travel.json 单独交错测了原版、同步发射分批写入版 D/final、可中断版 D/steps，各三次。伦敦首访的最长 rAF 间隔依次为 229.3、315.0、114.4 ms，粤海为 315.3、391.0、247.3 ms。为避免把打包时间全叠在一次回调上，保留分帧版。每次恢复前先核对旅行状态，只在模型边界交回帧循环。D/checked 额外限定只有独占存储可以收缩，保留原共享存储身份。下表使用最终构建 D/travel.json，同序各三轮，计时未开工作集或逐缓冲插桩。

| 路径 | 点击至第一帧提交 ms | 最长相邻 rAF 间隔 ms |
|---|---:|---:|
| 香港 → 伦敦 | 599.3 → 684.8 | 228.7 → 126.7 |
| 伦敦 → 香港 | 107.0 → 113.4 | 26.2 → 26.6 |
| 香港 → 粤海 | 882.7 → 881.5 | 321.5 → 251.7 |
| 粤海 → 香港 | 99.2 → 92.7 | 27.1 → 25.5 |
| 香港 → 伦敦重访 | 375.0 → 396.7 | 123.6 → 98.1 |
| 伦敦 → 粤海重访 | 769.6 → 738.9 | 281.5 → 193.5 |

两地的最长回调间隔缩短，伦敦首访端到端多花 85.5 ms，粤海首访基本持平。启动至 ready 的中位数为 1499.4 → 1672.0 ms，对应 CDP 堆为 58.72 → 74.69 MiB。本轮优先压低建筑内存和单次停顿，不把整体加载说成提速。采样不足以把冷启动差异归因到某一项改动。首帧提交也不代表屏幕已呈现或输入已生效。

## 画面与可靠性

- [逐索引对拍](../../scripts/verify-solid-pages.mjs)对五张图各取整层路径及两次分批路径，按每个索引还原 28 字节顶点属性，核对近景、远景、墙面、包围盒、顺序、索引长度、其他图层和实例，逐图比对 65,536 个高程探针。另验道路容量不足、随机流恢复、资源单次释放，关闭 ArrayBuffer 转移与伸缩能力再跑一次。八张图首访、重访的原版与新版几何、查询、上传和光照切换对拍均通过，包含禁用 WeakRef 与缓冲转移的回退路径。
- 触屏原生、FXAA、相同轨迹和标准车流种子 `dc1-1-30986`，伦敦晴、粤海雨各三帧，全部像素一致。见 D/image-bloomsbury、D/image-yuehai 下的 comparison.json 和截图。未锁定车流时的对照也保留在 D/img-*，其中伦敦有一帧差值超过 8 的像素占 5.26%。保留原断言，固定车流后复测。未遍历所有天气和机位。
- 最终手机离线构建通过香港至伦敦首次申请失败、写入两批后失败、部分写入时取消、整层建筑后取消、丢失上下文后恢复与重试。检查地图、骑手身份、可见画面、旧大缓冲回收和 WebGL 错误。另过十轮 80 次旅行、冻结、恢复和 3 次上下文丢失，见 D/checked/mobile-lifecycle.json。保留原画质、原生尺寸、天气、车流、碰撞和游戏规则。

## 原生分辨率骑行

使用 D/checked 和 D/before 的手机、平板离线构建。每个视口每版各跑一轮八图，每图从车站推摇杆 4 秒、暂停继续再推 4 秒。取 ride-*-native-*.json 中 WebGL flush 时间差的最近秩分位数，含脚本暂停切换。检查真实画布尺寸和骑手位移。没有直接测量显示屏或设备输入延迟。

| 视口和版本 | 间隔数 | P95 ms | P99 ms | 最长 ms | 超过 100 ms |
|---|---:|---:|---:|---:|---:|
| 手机 1170 × 2007 原 | 3883 | 17.5 | 18.2 | 19.5 | 0 |
| 手机 1170 × 2007 新 | 3892 | 17.8 | 20.2 | 23.9 | 0 |
| 平板 2388 × 1668 原 | 3887 | 17.6 | 18.3 | 19.7 | 0 |
| 平板 2388 × 1668 新 | 3889 | 17.6 | 18.3 | 21.9 | 0 |

手机视口 P99 增加 2.0 ms，平板视口 P95、P99 持平，两个视口的最长帧均增加。 两版均未出现超 100 ms 的实骑提交间隔。短测不足以证明长期帧率变化。

统计至少 1 MiB 的静态顶点缓冲，纳入按字节数申请的空缓冲。手机视口伦敦 30,823,132 → 30,826,212 字节，粤海 50,967,136 → 50,972,428 字节。增加来自顶点容量预留。检查第一块新缓冲申请时旧大缓冲已释放。未计索引、纹理、交换链、物理显存及驱动副本。

## 复测

下列命令从仓库根执行。保留原目录，复测前将旧构建复制到新目录并把下方旧版路径指向副本，避免覆盖旧版实骑记录。阶段测量用各阶段的源码，`--baseline-pages` 仅用于原目录也支持分批时。浏览器计时、工作集及实骑依次运行，避免相互争用。

```powershell
$d = 'dist-v2/solid-peak-617'
node scripts/build.mjs --out=$d/retest
node scripts/measure-scene-transfer.mjs --baseline=$d/before --touch-standard --overlap --pages
node scripts/compare-scene-queries.mjs --baseline=$d/before --uploads --active --lighting-cycle
node scripts/verify-solid-pages.mjs
node --input-type=module -e "for(const k of ['resize','transfer','transferToFixedLength'])delete ArrayBuffer.prototype[k];await import('./scripts/measure-scene-transfer.mjs')" -- cli --baseline=$d/before --touch-standard --overlap --pages --maps=bloomsbury,yuehai
node scripts/measure-touch-travel.mjs $d/heap-retest.json $d/before $d/retest $d/retest $d/before $d/before $d/retest --working-set --upload-memory
node scripts/measure-touch-travel.mjs $d/travel-retest.json $d/before $d/retest $d/retest $d/before $d/before $d/retest
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --london --ride-seconds=5 --fail-page
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --london --resolution=auto --ride-seconds=6 --fail-upload
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --london --ride-seconds=5 --interrupt
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --rounds=10
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --london --all-maps --ride-seconds=8
node scripts/verify-mobile-lifecycle.mjs --build=$d/retest --london --all-maps --ride-seconds=8 --tablet
node scripts/verify-mobile-lifecycle.mjs --build=$d/before --london --all-maps --ride-seconds=8 --measure-only --tablet
node scripts/verify-mobile-lifecycle.mjs --build=$d/before --london --all-maps --ride-seconds=8 --measure-only
node scripts/compare-ride-rendering.mjs --baseline=$d/before/desktop --candidate=$d/retest/desktop --map=bloomsbury --weather=day --images-only --fixed-prelude --touch-images --observe --traffic=standard --traffic-seed=dc1-1-30986 --out=$d/retest-london
node scripts/compare-ride-rendering.mjs --baseline=$d/before/desktop --candidate=$d/retest/desktop --map=yuehai --weather=rain --images-only --fixed-prelude --touch-images --observe --traffic=standard --traffic-seed=dc1-1-30986 --out=$d/retest-yuehai
```

**真机验收仍开放。** iPhone 13 Pro 和 iPad Pro M1 的 Safari、Chrome 均未测。沿用[原计划](../runtime/PLAN.md#接手与验收)的标准原生、自动分辨率两组。分别记录香港直达伦敦和粤海首次可见与可控时刻、内存峰值、白屏或重载、八图往返、至少 30 分钟骑行、输入响应、暂停继续及前后台恢复。没有据此认定 iOS 进程降至一半、帧率提升或白屏已修复。
