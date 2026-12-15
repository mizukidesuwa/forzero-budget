# FORZERO: BUDGET 5.7.1 场景性能对照

2026-12-14，在同一台 Windows 电脑上冻结修改前的 5.7.1 工作树，以同一版 Node 和 esbuild 压缩两份客户端。比较 SHA-256 为 `4beea655496e6f45027c72a989ee7b345dd295c08f2b95cab766df8c22cb5f73` 和 `efd1a8433bb82f8a83a890f8ce09d73714640b7a81f277df4d783ae2d8eab04d` 的桌面脚本。工作树包含本地开发中的改动，仅检出本地 HEAD 不能还原这份对照。

硬件为 Ryzen 9 9955HX、RTX 5070 Ti Laptop、驱动 32.0.15.9649。浏览器为 Chrome 158.0.8127.108，使用 ANGLE D3D11。Node v22.23.3。以下耗时仅反映这台机器。触屏检查使用浏览器模拟。

## 哪些内存省下来了

下表的进程和显存来自 Windows 计数器，JS 来自浏览器。各自的峰值可能出现在不同时间，不能相加。两版各跑两轮七张内置图及香港地图，共 16 次进图。1280 × 720 视窗、fast、FXAA、晴天，每图预热 30 帧后沿赛线取 300 帧。跨图脚本含 GL 同步，独立于下文的骑行时间。两版各采到 46 个进程样本，均未报告 WebGL 错误。

| 采样指标 | 原版 MiB | 优化版 MiB | 降幅 |
| --- | ---: | ---: | ---: |
| Chrome 全部进程工作集峰值 | 1,499.00 | 1,411.23 | 5.9% |
| Chrome 工作集中位数 | 1,346.91 | 1,257.35 | 6.6% |
| Chrome 进程 GPU 已提交峰值 | 376.74 | 250.86 | 33.4% |
| GPU 专用内存峰值 | 314.39 | 217.79 | 30.7% |
| GPU 共享内存峰值 | 61.40 | 41.55 | 32.3% |
| 切图窗口 JS 峰值 | 408.16 | 300.51 | 26.4% |
| 骑行窗口 JS 峰值 | 335.54 | 277.42 | 17.3% |

切图 15 次的中位数从 294.7 降至 292.7 ms，点击到油门响应从 304.4 降至 301.3 ms。不同地图间有增有减。跨图脚本沿用游戏默认车流，未像下文的骑行对照那样指定种子。进程峰值取实测样本中的最大值，采样间隔中的瞬时分配和回收可能遗漏。工作集包括浏览器服务和驱动开销，进程间还可能计入共享页。整组进程仍占用约 1.38 GiB，离原来的十分之一相当远。

另开一轮，在每张图骑完后通过 CDP 对主页面执行一次垃圾回收，读取 `Runtime.getHeapUsage`。八图的 V8 已用堆与后备存储之和平均从 81.10 降到 53.83 MiB。此轮单独运行，避免人工 GC 影响上表峰值。

| 地图 | 已用堆 MiB，前 → 后 | 后备存储 MiB，前 → 后 | 分块顶点 MiB，前 → 后 |
| --- | ---: | ---: | ---: |
| 深大 | 52.16 → 45.37 | 26.51 → 10.43 | 21.01 → 14.81 |
| UCL | 44.42 → 37.78 | 26.51 → 10.43 | 16.46 → 13.80 |
| 顺峰山 | 43.33 → 36.69 | 26.52 → 10.43 | 5.06 → 3.43 |
| 栖霭湖 | 65.95 → 36.83 | 26.56 → 11.65 | 13.39 → 6.82 |
| 广工 | 54.66 → 44.39 | 26.76 → 10.68 | 15.97 → 11.15 |
| 郑大 | 58.08 → 47.68 | 27.02 → 10.94 | 14.99 → 10.37 |
| 武理 | 60.08 → 49.85 | 27.50 → 11.43 | 9.70 → 7.58 |
| 香港 | 55.22 → 44.67 | 27.51 → 11.42 | — |

最后一列按 Node 中实际生成的 GL 上传字节统计，独立于 V8 采样。七图分别建一次的分块顶点合计 96.58 → 67.96 MiB，原有索引合计 39.53 MiB。验收逐个还原近、远景索引所读的顶点属性。额外测试包为港湾，香港随附包走浏览器跨图验收。

## 省内存的机制

- **栖霭湖**。路面和地形共用的角点、法线、颜色和 UV 各有不同的重复规律。Worker 对每一类独立去重，逐项比较双精度值。两个网格含原始索引由 25,611,996 降至 7,878,213 字节。另传 15,301 个裁切后三角面的平面坐标和材质，共 856,856 字节，主线程直接建立材质查询。地形查询沿用原三角面顺序，直接访问双精度位置，省去每面一个含 14 个数字字段的对象。代价是实际命中时需要重算系数。
- **分块上传**。再次进图时只记住各层所需的顶点数。独占场景缓冲足够大时，向前依次把双精度缩为单精度，腾出的尾部存放临时顶点映射。只合并着色器所读属性逐位一致的顶点。近、远景仍沿用原三角面和分块边界。
- **路牌**。双色不透明文字只需存一张覆盖率纹理。沿用原画布尺寸、字形、各级缩小纹理和各向异性过滤，取样后按纸色和墨色还原。武理 97 张路牌首层的理论载荷，桌面为 79.65 → 19.91 MiB，触屏为 18.95 → 4.74 MiB。其他画布继续用 RGBA。两种取样顺序的舍入可能略有差异。
- **校园路网**。许多相邻格子的候选道路和顺序完全一致。三个校园用不可变列表共享相同前缀。在生成地势后释放仅用于山坡和岸线过渡的索引。地图修订、模拟实例和 GL 资源仍独立。

## 骑行与画面

标准档、sharp、FXAA、第三人称、1534 × 648 实际画布。两端车流种子均为 `dc1-1-1273`。各轮预热 60 帧后记录 360 帧。栖霭湖从 1,395 米开始，稀疏车流。四骑含三个固定姿态对手。武理和深大采首条赛线四分之一处的早高峰车流。前、后两组交错取中位数。GPU 计时从首次绘制到回调结束，和主线程时间有重叠。

| 场景 | 每版轮次 | rAF 均值 ms | 主线程回调 ms | GPU 查询 ms | 每帧三角面 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 栖霭湖晴天单骑 | 6 | 4.967 → 4.949 | 0.661 → 0.610 | 3.015 → 3.279 | 175,299 → 174,795 |
| 栖霭湖雨天四骑 | 6 | 4.972 → 4.973 | 1.022 → 0.972 | 2.619 → 2.599 | 205,624 → 205,078 |
| 武理晴天单骑 | 6 | 4.994 → 4.982 | 0.810 → 0.740 | 3.528 → 3.360 | 402,778 → 261,362 |
| 深大晴天单骑 | 3 | 4.961 → 4.960 | 0.698 → 0.633 | 2.965 → 3.235 | 187,153 → 183,280 |

各组 P95、P99 均为 5.1 ms，约 200 FPS。三个六轮场景通过了全部相对门槛。栖霭湖晴天和深大测得 GPU 时间增加。此前同一构建的晴天 A/A 试跑，GPU 中位数也曾相差 0.47 ms。没有证据说明 GPU 时间普遍下降。栖霭湖晴天切图中位数 509 → 399 ms，雨天四骑 572 → 417 ms。

武理的实例分布最密集。进入原有可见分块后，按每个原型的旋转、风摆、缩放范围检查实例，额外保留背后投向画面的阴影。仅在可见序列变化时重写缓冲区前部，保持原有密度、顺序和淡出。早高峰每帧绘制调用从 132.63 降至 121.95。上述四组另取 12 对原尺寸图，栖霭湖 6 对逐像素相同。其余 6 对中最大 RGB 平均绝对误差 0.000033 以内，通道值范围 0–255。抽样画面不能覆盖所有机位。

补充的清晰档武理下穿路段每六帧捕获一次，在 640 像素宽的 60 对图中有 59 对逐像素相同。清晰档深大夜间关闭多绘制扩展，以及节能档广工黄昏，另测各 3 对原尺寸图。广工差异最大的一对有 2 个像素的最大通道差超过 8，平均绝对误差 0.000421。桌面和触屏模拟均检查路牌实际上传格式、纹理释放及换图。

重新解码这 78 对 PNG 核对 RGB，18 对原尺寸中 11 对完全相同，连同下穿路段共 70 对完全相同。除广工黄昏外，所有样本单通道误差至多 1。广工最大单通道误差为 37。

**压力测试**　单独传入 `--uncapped` 请求 Chrome 关闭帧率限制和 GPU 垂直同步。武理同一早高峰路线每版 3 轮中位数，GPU 0.512 → 0.478 ms，主线程 0.485 → 0.508 ms，rAF 均值 0.618 → 0.634 ms，P95 0.8 → 0.9 ms。减少实例提交仍要支付 CPU 筛选成本。此条件下整帧略慢。离屏压力测试的回调频率不能视为显示器实际帧率。

**真实按键**　优化版在栖霭湖雨天、fast、FXAA 的桌面测试中，360 个帧间隔 P95 为 5.1 ms，P99 为 5.5 ms。8 次按键到物理响应和随后首次绘制提交的 P95 分别为 11.7 和 12.2 ms。提交时间不含显示器出光延迟。

## 独立查询

对两个源码目录加载独立的世界查询，预热后各做 6 轮，交错取整批耗时中位数。相机沿整条赛线取 5,000 步，核对眼位和目标坐标。高程沿主路取 60,000 步，按四种横向正弦振幅采样，共 24 万点，同时核对网格、地形高度和材质。全部摘要一致。

| 一批查询 | 原版 ms | 优化版 ms | 加速 |
| --- | ---: | ---: | ---: |
| 深大跟车镜头 | 200.1 | 43.0 | 4.65 倍 |
| 栖霭湖跟车镜头 | 672.0 | 214.5 | 3.13 倍 |
| 栖霭湖主路中心 | 184.9 | 42.6 | 4.34 倍 |
| 横向振幅 3 米 | 193.4 | 45.1 | 4.29 倍 |
| 横向振幅 24 米 | 204.3 | 127.7 | 1.60 倍 |
| 横向振幅 55 米 | 171.7 | 113.6 | 1.51 倍 |

深大按障碍索引先排除空格，再检查校界。栖霭湖只在能证明没有桥面、候选路段同属一支且查询点在该路段核心范围内时直接读取设计高程，遇到回头弯、宽度过渡或其他分支时保留完整求解。局部查询的倍数不能推算整帧加速。

## 复测

保留旧版源码目录和构建。两端分别运行 `npm run build -- --minify --out=<各自输出目录>`。以下路径示意中，`before` 和 `after` 为两份构建目录，`old-source` 含原版 src。浏览器脚本使用当前工程中的验证工具。

```powershell
node scripts/compare-scene-queries.mjs --baseline=old-source
node scripts/verify-map-assets-perf.mjs --uploads --harbor
node scripts/verify-render-visibility.mjs --benchmark
$pair = '--baseline=before/desktop','--candidate=after/desktop','--traffic-seed=dc1-1-1273'
node scripts/compare-ride-rendering.mjs @pair --weather=day --traffic=sparse --gate --out=day
node scripts/compare-ride-rendering.mjs @pair --weather=rain --riders=4 --traffic=sparse --reverse --gate --out=rain
node scripts/compare-ride-rendering.mjs @pair --map=whut --weather=day --traffic=rush --gate --out=whut
node scripts/compare-ride-rendering.mjs @pair --map=szu --weather=day --traffic=rush --reverse --out=szu
node scripts/compare-ride-rendering.mjs @pair --map=whut --weather=day --traffic=rush --uncapped --out=stress
node scripts/compare-ride-rendering.mjs @pair --map=whut --course=morning --start=924 --quality=clear --weather=day --traffic=rush --images-only --motion --out=motion
node scripts/compare-ride-rendering.mjs @pair --map=szu --weather=night --no-multi-draw --quality=clear --traffic=rush --images-only --out=night
node scripts/compare-ride-rendering.mjs @pair --map=gdut --weather=sunset --quality=economy --traffic=rush --images-only --out=economy
foreach ($build in 'before','after') {
  $env:FORZERO_RELEASE_DIR = "$build/desktop"
  $env:FORZERO_PERF_OUTPUT = "$build-mem.json"
  node scripts/verify-performance.mjs --hardware --route --gpu-memory --cycles=2 --travel-input
  $env:FORZERO_PERF_OUTPUT = "$build-gc.json"
  node scripts/verify-performance.mjs --hardware --route --retained-heap
}
$env:FORZERO_BUILD_DIR = 'after'
node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target
```
