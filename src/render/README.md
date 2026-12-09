# FORZERO 美术与渲染指南

本文档面向 **FORZERO 4.0.0**，说明渲染管线分工、风格化美学红线、材质与光影参数边界、核显硬件预算和后续打磨。项目强制开发规则见 [AGENTS.md](../../AGENTS.md)，源码索引与测试入口见 [FORZERO-WORK-GUIDE.md](../../FORZERO-WORK-GUIDE.md)，地图与共享资产规范见 [地图制作指南](../world/maps/README.md)。

---

## 1. 美学标杆与核心红线

以 **《Lonely Mountains: Downhill》（LMD）** 的「看似粗糙，但不粗制滥造」为核心美学目标：**体块简练雕塑感、光影冷暖对比克制鲜明、微地景疏密有呼吸感、零第三方依赖与低带宽高流畅**。

### 要坚持的做法（DO）
1. **高对比但克制的色彩脚本**：晴天保留 26° 左右低斜暖金阳光对照清冷天蓝/靛蓝暗部，在线性空间与 AgX 色调映射（线性饱和度克制在约 `1.15`）下呈现干净通透的沙盘微缩质感。
2. **明确体块与接地重量感**：通过 2 级天气同步动态 CSM 软影 + 解析车身接触阴影（`uRiderPos` Contact AO）+ 道具底座顶点压暗，确保骑手、树干、长椅与石块牢牢“扎根”地面，尤其避免雨天漂浮感。
3. **宏观地貌节奏，零视觉噪点**：草坡通过 15–40 m 大尺度色区与 `dFdx/dFdy` 半硬折面法线塑造雕塑起伏，微地景只在弯道外侧、树根脚和路肩边缘克制成组出现，让大块草坪保持干净呼吸感。
4. **上传层非侵入式重塑**：涉及旧地图共享树木或景观几何重构时，优先在上传阶段（如 `foliage-sculpt.js`）处理，不改动 `src/world/` 原始构建顺序与物理随机流，保持 `scripts/verify-assets.mjs` 快照哈希零退化。

### 明确避坑（DON'T）
1. **严禁全图铺设高频单株草海**：密集重复小草簇极易触发“密恐”视觉噪点，且主线程采样会拖慢切图加载（曾使 `travelMs` 飙升至 ~8.9 s）。
2. **严禁高频写实照片贴图与重型全屏后处理**：禁止靠粗糙凹凸噪点贴图、全屏重型 SSR 或过曝 Bloom 救画面，避免破坏低模统一感并打穿 AMD Radeon 610M 带宽预算。
3. **严禁开阔草坪无逻辑随机撒豆**：零散单石/孤灌木在平滑草坡上会显“麻点/程序味”。
4. **严禁晴天灰白过曝雾霾与水泥灰水体**：注意 `skyLow`、`sunGlow` 与水体 `deep/shallow` 在 AgX 下的非线性压白特性，必须保留清澈空气透视与青蓝水色。

---

## 2. 渲染管线与核心源码分工

| 模块 | 职责与核心机制 |
| :--- | :--- |
| [post-process.js](post-process.js) | `R11F_G11F_B10F`（支持回退）线性 HDR 缓冲、`DEPTH_COMPONENT24` MSAA 解析、半分辨率 Depth-Only SSAO（带 `curbMask` 路缘台阶防黑边）+ 交叉双边滤波、4 级 Dual Kawase Bloom。FXAA 用全分辨率 `RGB10_A2` 缓存复用 AgX（`1.15` 饱和）像素中心，亚像素边缘继续按 HDR、AO 与 Bloom 的原公式计算 |
| [webgl-renderer.js](webgl-renderer.js) | 2 级天气同步动态 CSM（近景 22m 随车锚定 + 远景 145m 按 10m 阈值增量刷新）、按需裁剪水面平面反射（30 Hz 节流）、96m 分块实例微地景裁剪、`uRiderPos` 实时接触阴影、3D 雨丝与晴空飘浮光尘 |
| [shaders.js](shaders.js) | 线性 GGX + 天空半球补光、15–40m 宏观暖黄绿/冷鼠尾草绿草坡 + 42% `dFdx/dFdy` 半硬折面法线、清澈青蓝水体与浅岸白浪、`fwidth` 抗锯齿路面标线与车辙微暗、雨天纵向车辙水膜与掠射 Fresnel 反光、`uRiderPos` 车身椭圆 Contact AO |
| [atmosphere.js](atmosphere.js) | `day` / `sunset` / `night` / `rain` 四天气太阳角度、冷暖天光、高度雾、`exposure`/`aoStrength` 参数表，以及 2D 风斜细雨叠加（`drawRainOverlay`） |
| [foliage-sculpt.js](foliage-sculpt.js) | 上传阶段将孤立球状树冠重塑为 5 档和谐色相云团（暖橄榄、青玉绿、深松绿、暖鼠尾草、微赭石点缀）并叠加顶暖底冷垂直渐变；将悬空碎三角棕榈叶片重建为连贯 V 形弯折羽叶；原生阔叶树保留垂直暖冷分层 |
| [roadside-props.js](roadside-props.js) | `96m×96m` 空间分块实例化 6 类纯视觉带底座 AO 微地景（`boulder`、`fernShrub`、`meadowGrass`、`wildflowers`、`roadPebbles`、`trailBollard`），按曲率外弯锚点、树根基座与克制路缘分布 |
| [scene-upload.js](scene-upload.js) 与 [road-mesh.js](../world/maps/shunde2/road-mesh.js) | 网格分块上传并即时释放 `Shape` 数组；路面覆盖三角化同步插值横纵 UV，按 `vUv.y` 约定区分渲染模式：<br>• `vUv.y > 0.5`：标线绿道（中心奶油虚线 + 双侧白边线）<br>• `vUv.y < -1.5`：无标线铺装支路/接驳口（保留车辙与边缘柔化，避免跨线）<br>• `-1.5 <= vUv.y <= -0.5`：碎石步道<br>• `abs(vUv.y) <= 0.5`：旧图兼容路径（`szu`/`ucl`/`shunde` 无路面 UV 时自动回退，零标线误伤） |
| 默认骑手与载具（[everyday-rider.cjs](../data/everyday-rider.cjs)、[everyday-rider-mesh.js](../ride/everyday-rider-mesh.js)、[models.js](../ride/models.js)） | 默认骑手采用 `~1:5` 二次元双马尾水手服比例与层次背面轮廓；单车细节涵盖左盘碟刹、金属气嘴、后飞轮齿盘、紧凑后拨、刹车拉线与坐垫下尾包红灯（兼容车库 72 图元自定义皮肤管线） |

---

## 3. 色彩脚本与材质调校准则

- **晴天（`day`）**：避免 `skyLow` 超过 `[0.55, 0.78, 0.90]` 或 `sunGlow` 过强导致远山与云边泛惨白；雾效维持淡青蓝（`[.38, .62, .86]`）与低密度高度衰减，令远山与城市轮廓自然分层。
- **雨天（`rain`）**：关闭强方向硬影转为 0.78 阴天柔遮蔽；路面反光优先服务**沿车行方向的纵向车辙高光**与**低视角掠射天光 Fresnel 水膜**，禁止出现大块均匀糊白噪点或高亮圆斑；叠加 `uRiderPos` 加强版接地阴影（压暗至 `0.78` 倍并同步衰减车底反射）。
- **微地景色值**：所有岩石、灌木、木桩的地面接触底圈顶点必须主动压暗 15%–25%，保证阴雨天仍具稳定 Contact AO。

---

## 4. 硬件性能、内存与工程硬预算

1. **标杆核显实测（`AMD Radeon(TM) 610M` · Chrome 158 · `shunde2-lake` · `1534×648` `sharp 125%` / `FXAA`）**：
   - 红线目标：单帧 `gpuMs ≤ 12.0 ms`、切图耗时 `travelMs ≤ 2.2 s`、`glError === 0`；
   - 当前 V8.0 实测：晴天 `76.6–79.8 FPS`（`gpuMs 11.25–11.62 ms`，`113.7` Draws，`travelMs 1.20–1.25 s`）；雨天 `74.5–75.8 FPS`（`gpuMs 11.51–11.69 ms`，`111.0` Draws，`travelMs 1.22–1.24 s`），`glError = 0`。
2. **玩家 60 Hz 输入延迟红线（`1280×720` `fast` / `FXAA`）**：
   - `p95 ≤ 18.67 ms`、`p99 ≤ 35.33 ms`、`inputResponseP95 ≤ 50 ms`、`firstFrameP95 ≤ 66.67 ms`。
3. **JS 堆与发行兼容性**：
   - 四图切图稳态 JS 堆峰值 `≤ 640 MiB`、切图暂态峰值 `≤ 768 MiB`、浏览器工作集 `≤ 3 GiB`；
   - 保持零第三方运行时依赖、`src/` 零 Tarjan SCC 循环、`// @ts-check` 类型检查全绿；兼容 `forzero-budget-mobile.html` 离线单文件、72 图元自定义皮肤与 v1–v6 UGC 地图包。

---

## 5. 视觉与回归验收命令速查

```powershell
# 静态 hygiene、JSDoc 类型检查与打包
npm run lint
npm run typecheck
npm run build

# 核心物理、共享资产与骑手皮肤契约
node scripts/verify-data.mjs
node scripts/verify-assets.mjs
node scripts/verify-rider-skins.mjs
node scripts/verify-esm-parity.mjs
node scripts/verify-shunde2.mjs
node scripts/verify-browser-startup.mjs

# 同显卡 A/B 实机对比（晴天 / 雨天）
node scripts/compare-ride-rendering.mjs --baseline=<基准桌面目录> --candidate=dist-v2/desktop --weather=day --riders=1 --out=dist-v2/slice-compare-day
node scripts/compare-ride-rendering.mjs --baseline=<基准桌面目录> --candidate=dist-v2/desktop --weather=rain --riders=1 --out=dist-v2/slice-compare-rain

# 60 Hz 玩家真实输入与四图切图堆内存门禁
node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target
node scripts/verify-performance.mjs --repeat-maps --route --memory
```

---

## 6. 后续打磨与发行验收

### 发版必做收口
- **几何接缝与中景微调**：消除 `shunde2` 起点/桥头近景路宽突变 90° 矩形台与支路平切缝；微调开阔草坡中景宏观对比度，适度增强雨天轮胎正下方接地阴影。
- **跨图与全天气实机巡检**：补齐 `sunset` / `night` 天气以及 `szu`、`ucl`、`shunde` 另三张内置图的实机截图与光照核对，同时复核手机离线单文件触屏画面。
- **二级设置画质开关与完整硬件/内存验收**：在二级设置加入画质分级（兼容节能档支持关闭 SSAO/Bloom），并跑通 `verify-performance.mjs --repeat-maps --route --memory`（若稳态 JS 堆逼近 640 MiB 红线，则实施 `Shape` 44B → 28B 顶点压缩）及全套发行回归（`verify-browser`、`verify-save`、`verify-map-packages`、`verify-four-player`、`verify-player-performance --hardware`、`build:release:win`）。

## 7. 骑行视觉（原 4.1 计划）

- `tire-effects.js` 读取本车轮胎位置与路面。碎石颗粒、尘团和雨天水花经 WebGL2 Transform Feedback 推进，粒子池上限 128。急刹和滑移时分别记录前后轮或两侧驱动轮的路径，车辙 7 秒渐隐。切图清除上一场景的效果，减弱动态选项关闭移动粒子。
- `local-lights.js` 在黄昏和夜间挑选至多四盏近处场景灯，通过 UBO 提交光源和覆盖范围，范围外跳过灯光计算。车头灯和随制动增强的尾灯进入 HDR 与 Bloom。夜骑盲区使用玩法自己的照明限制。
- `bicycle-presentation.js` 以车轮接地为基准计算前叉收缩，碟刹盘随轮转动。踩踏、坡度和倾角驱动上坡摇车与压弯时的上身姿态。车库刹车预览复用前叉装配。
- 运行 `node scripts/verify-ride-presentation.mjs` 检查轮轴、上下层接地，以及桌面和手机离线单文件里的粒子、车辙、黄昏夜灯与减弱动态。硬件对照固定 `sharp 125%` 和 FXAA。
