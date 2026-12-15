# FORZERO 美术与渲染指南

本文档面向 **FORZERO 5.0.0**，说明渲染管线分工、风格化美学红线、材质与光影参数边界、核显硬件预算和后续打磨。项目强制开发规则见 [AGENTS.md](../../AGENTS.md)，源码索引与测试入口见 [FORZERO-WORK-GUIDE.md](../../FORZERO-WORK-GUIDE.md)，地图与共享资产规范见 [地图制作指南](../world/maps/README.md)。

---

[共享预览绘制](preview-mesh.js) 供车库与地图作者工具使用。[三维资产预览](../ui/asset-preview.js) 从实际发射器取得独立网格，按包围盒取景。预览只用顶点色和方向光，不执行完整的地形材质、树冠重塑、阴影及天气通道。用 `node scripts/assets.mjs preview emitLeapingCarp` 生成离线页面。最终造型仍要进图复核。

## 1. 美学标杆与核心红线

以 **《Lonely Mountains: Downhill》（LMD）** 的「看似粗糙，但不粗制滥造」为核心美学目标：**体块简练雕塑感、光影冷暖对比克制鲜明、微地景疏密有呼吸感、零第三方依赖与低带宽高流畅**。

[《极限国度》的世界设计访谈](https://news.ubisoft.com/en-us/article/38It3kpo4GJgTLP6S3SdNA/the-wild-world-of-riders-republic)启发了地貌压缩和地标串联。[《孤山速降》的关卡制作访谈](https://80.lv/articles/level-game-production-lonely-mountains-downhill)强调线路可读性、低模轮廓与空间分块。实际检查用连续骑行，弯道出入口要能提前读出方向，树冠与建筑在中景形成层次，远处山脊与塔楼承担定位。素材只用于观察，交付的几何与纹理均由本地代码生成。

### 要坚持的做法（DO）
1. 晴天用约 39° 的暖阳、青蓝天光和暖白云层表现自然的日光。场景用线性光照和 AgX 的基础色彩输出，让黄绿植被和橙红砖墙保留层次。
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
| [post-process.js](post-process.js) | `R11F_G11F_B10F`（支持回退）线性 HDR 缓冲、`DEPTH_COMPONENT24` MSAA 解析、长宽各四分之一的 Depth-Only SSAO（含路缘遮罩和交叉双边滤波）与从同一尺寸开始的 Dual Kawase Bloom。FXAA 的边缘采样复用全分辨率 `RGB10_A2` 色调缓存，缓存不可用时使用原始 HDR 采样。小画布采用单次高光预滤、定向投影和材质接触阴影 |
| [webgl-renderer.js](webgl-renderer.js) | 2 级天气同步动态 CSM（近景 22m 随车锚定，标准档按画布短边用 640 或 1024 阴影图，远景 145m 按 10m 阈值增量刷新）、按需裁剪水面平面反射（按画质以 20 / 30 / 60 Hz 为刷新目标，视角突变时即时更新）、96m 分块实例微地景裁剪、`uRiderPos` 实时接触阴影、3D 雨丝与晴空飘浮光尘 |
| [shaders.js](shaders.js) | 线性 GGX + 天空半球补光、15–40m 宏观暖黄绿/冷鼠尾草绿草坡 + 42% `dFdx/dFdy` 半硬折面法线、清澈青蓝水体与浅岸白浪、`fwidth` 抗锯齿路面标线与车辙微暗、雨天纵向车辙水膜与掠射 Fresnel 反光、`uRiderPos` 车身椭圆 Contact AO |
| [atmosphere.js](atmosphere.js) | `day` / `sunset` / `night` / `rain` 四天气太阳角度、冷暖天光、高度雾、`exposure`/`aoStrength` 参数表，以及 2D 风斜细雨叠加（`drawRainOverlay`） |
| [foliage-sculpt.js](foliage-sculpt.js) | 上传阶段将孤立球状树冠重塑为 5 档和谐色相云团（暖橄榄、青玉绿、深松绿、暖鼠尾草、微赭石点缀）并叠加顶暖底冷垂直渐变；将悬空碎三角棕榈叶片重建为连贯 V 形弯折羽叶；原生阔叶树保留垂直暖冷分层 |
| [range-drawer.js](range-drawer.js) | 先拼接相邻索引，再按 VAO、模型变换、材质和纹理边界合并零散范围。WebGL 扩展可用时每组最多 64 段，缺少扩展时逐段绘制，保持原始顺序 |
| [roadside-props.js](roadside-props.js) | `96m×96m` 空间分块实例化 6 类纯视觉带底座 AO 微地景（`boulder`、`fernShrub`、`meadowGrass`、`wildflowers`、`roadPebbles`、`trailBollard`），按曲率外弯锚点、树根基座与克制路缘分布 |
| [static-vertices.js](static-vertices.js) | 包围盒和远景索引生成后，保留 Float32 位置、道路里程及立面 UV。法线用 SNORM8，颜色用 UNORM8，第四通道存原法线算出的立面种子。地形、铺地及普通树冠省去未使用的 UV，每顶点 20 字节，其余 28 字节。利用原缓冲区尾部合并相同顶点，保持两个 LOD 的三角面次序。超出编码范围的网格保留浮点格式。 |
| [frontage-material.js](frontage-material.js) | 立面 UV 与类型来自地图资产。窗框、拱顶、窗洞视差、遮阳和夜灯在同一着色路径完成，屏幕导数抑制远处闪烁 |
| [ground-cover.js](ground-cover.js) | 深大和栖霭湖在装配时烘焙一张 1024² R8 纹理，1 米一个样本。128 为中性，低值表示树下遮蔽，高值表示压实路肩。栖霭湖读取裁切后的外侧路缘，路肩覆盖树荫。高程网格任一边超过 33 点的地图包按整图加两侧各 4 米留白选择 512² 或 1024²，超出则停用。香港使用 256 KiB。随场景释放，不改变骑行地表 |
| [mesh-resources.js](mesh-resources.js) | 同图微地景按原型共用顶点与索引缓冲，整张地图共用一个实例缓冲。每个分块 VAO 记录自己的实例偏移，供主画面与近景阴影使用。路牌正反面按绘制来源共用 GPU 贴图，最后一个使用者离开时释放。上下文恢复后在原页面重新上传 |
| [distant-detail.js](distant-detail.js) | 为有远景候选的树冠和地形一次预留连续索引。近景写在前半段，远景只在确有简化时写入后半段。上传使用有效长度，各远景分块保留相邻偏移，供绘制合批使用 |
| [scene-upload.js](scene-upload.js) 与 [road-mesh.js](../world/maps/shunde2/road-mesh.js) | 网格分块上传并即时释放 `Shape` 数组。路面覆盖三角化同步插值横纵 UV。专用路面使用里程加 1 或负值标签。<br>• `vUv.y > 1.0001`：标线绿道，绘制中心虚线和两侧边线。<br>• `vUv.y < -1.5`：无标线铺装支路和接驳口，渲染车辙和路缘。<br>• `-1.5 <= vUv.y < -0.5`：碎石步道。<br>• 普通网格的 `vUv.y` 落在 `[0, 1]`，使用路面基础着色及地图自带的几何标线。 |
| 默认骑手与载具（[everyday-rider.cjs](../data/everyday-rider.cjs)、[everyday-rider-mesh.js](../ride/everyday-rider-mesh.js)、[models.js](../ride/models.js)） | 默认山地骑手由 890 个三角面组成。头盔有短帽檐和两道凹入的通风槽，脸部留白。蓝色短袖、炭灰及膝短裤与裸露四肢使用平面法线。服装色板和关节挂点位于 [rider-skin-trail.js](../data/rider-skin-trail.js)。仅内置模型及同一份规范使用该美术网格，声明式导入按原始比例显示。单车细节涵盖左盘碟刹、金属气嘴、后飞轮齿盘、紧凑后拨、刹车拉线与坐垫下尾包红灯（车库与联机共用 72 图元、4,000 三角面的单皮肤上限） |

主相机与两级阴影按上传顺序为静态网格每 16 个绘制范围建立一个联合包围盒。整组进入视锥时直接沿用原有顺序，跨越边界的网格只检查与组相交的平面。单个网格仍按自己的包围盒距离选择 LOD。索引由渲染器弱引用，切图和切换赛线时随已释放的列表回收。地图或 UGC 上传后如需移动静态网格，应提供带新包围盒的新列表。使用 `node scripts/verify-render-visibility.mjs --benchmark` 可以在四张地图上对照逐网格扫描的可见对象、索引范围顺序及剔除耗时。 [分组剔除](static-visibility.js)

[路牌绘制](../core/sign-source.js) 将文字、颜色和逻辑尺寸保留到第一次上传。每个渲染器复用一张画布，触屏宽度最多 512 像素。缓存键是每块牌的绘制来源。临时画布只在同步上传期间有效。现有图片直接上传。树冠重塑在 [SceneShape](../core/shape.js) 中预留双精度顶点，按原顺序装入分块。上传完成后，支持转移缓冲区的浏览器可立即清空独占的暂存数组。多次使用的山道路面、动态模型和旧场景资源沿用原归属。触屏启动和打开旅行菜单都不预生成其他地图。

场景着色程序在链接时分配固定纹理单元，在天气预设变化时更新光照与雾的 uniform。开始主场景或水面反射绘制时重新绑定该阶段的阴影、反射和地表噪声纹理。主相机、骑手和动态灯光继续随帧更新。 [场景渲染器](webgl-renderer.js)

单车将手部锁在当前车把、鞋底锁在踏板，起身、收身和重刹只改变骑姿。路边回放从最近八秒的本机实骑采样还原骑手和车姿，复用主视口及当前车型与皮肤。可从自由骑行的设置或完赛复盘进入。 [骑姿](bicycle-presentation.js) · [路边取景](ride-camera.js) · [录制与插值](../replay/ride-clip.js)

### 画质档与资源

[移动端稳定性实测](mobile-stability.md) 给出了旋转、旅行、后台冻结、上下文恢复和同机对拍的验证入口。触屏布局变化时等到连续两帧尺寸相同再改画布，持续变化最多等 120 ms。调整尺寸先缩后扩。停止 MSAA 即释放采样附件，关闭抗锯齿即释放色调缓存。解析后丢弃已不用的多采样内容，SSAO 关闭时跳过深度解析。默认帧缓冲保留深度，以便 HDR 附件不足时直接绘制。

触屏切图前归还可再生的屏幕附件、倒影及阴影，旧场景网格保留至新场景上传成功。隐藏时停止提交帧并收缩触屏画布。恢复页面和恢复 WebGL 可按任意顺序到达，统一由 [帧循环](../ui/render-loop.js) 启动绘制。丢失上下文后按当前地图重新生成视觉几何，恢复原碰撞索引和车流引用，再创建 GPU 资源。保留同一局和已暂停状态。

首次建图在支持原地增长和转为固定长度的浏览器上按块扩展临时顶点，后续按地图提供者记住长度。只有提供者明确声明的纯显示层能提前用 Float32。树冠重塑将保留的顶点按原映射原地交换，先压紧索引再追加新树冠和棕榈叶。普通检查路径保留输入不变。

| 画质 | 近 / 远阴影边长 | 倒影缩放与长边上限 | 微地景淡出区间 | 实例 |
| --- | --- | --- | --- | --- |
| 节能 | 384 / 896 | 0.33，384 px | 46–62 米 | 50% |
| 标准 | 640 或 1024 / 1536 | 0.44，640 px | 64–84 米 | 全部 |
| 清晰 | 1792 / 2048 | 0.625，960 px | 96–128 米 | 全部 |

触屏设备的自动分辨率从约 1 个渲染像素对应 1 个 CSS 像素起步，自动抗锯齿从 FXAA 起步。帧间隔稳定后逐步提高清晰度。单次慢帧不会立即触发画布重设，连续慢帧可直接降档。降档后留出恢复时间，避免反复分配 WebGL 缓冲。手动指定的分辨率与抗锯齿分别生效。诊断读取真实的 rAF 间隔，模拟仍使用原有时钟。

当触屏分辨率和抗锯齿都为自动、已到常规最低档时，连续两帧间隔达到 100 ms 或采样窗口平均间隔达到 75 ms，会暂时把三维视口宽高减半。画布、HDR 附件与色调缓存保持原尺寸，镜头比例、HUD、输入和模拟不变。每帧继续绘制完整视野，使用远景阴影、材质接触阴影与三维雨线，暂缓近景阴影、平面反射、叠加雨幕、SSAO、Bloom 和 FXAA。AgX 只处理实际绘制的区域，再线性放大至整个画布。缓存不匹配时走常规路径。连续采样窗口平均间隔低于 28 ms、累计至少 4 秒才恢复，暂停会中断这段计时。

`src/data/display-resolution.js` 统一管理，GPU 纹理上限仍生效。切档只调整受影响的附件，远景阴影图尺寸改变时必须重绘。微地景着色器和 CPU 剔除半径要一起调整。陡坡用地形场生成沿世界坐标倾斜的岩层，顺峰山独立基岩用实体层 UV=(2,0) 标识，普通墙面不启用。远处淡出细裂纹，避免骑行时出现闪烁。

深大在发射三座湖池时用各自的 144 段旋转岸线生成反射边界。仅清晰档在视锥与湖面相交时绘制镜像。两张顺德地图沿用各自的反射范围。经裁剪的镜像保留 275 米内的可见原始网格。`verify-render-visibility.mjs` 逐池核对水位和边界，按赛道对拍矩阵裁剪、距离、顺序及多绘制回退。

同一地图修订按标准场景种子生成时，微地景可复用已计算的 Float32 实例变换与批次边界。布局以已注册的 provider 为弱键。场景变体和未提供布局标识的调用继续计算摆放位置。每次进入地图独立创建批次的 GPU 资源并在离开时释放。批次先沿用原画质的实例数量，再保留主视图和近影所需实例的并集，顺序不变。单个原型的边界覆盖旋转、风摆和淡出的整个范围。实例变化时只重写当前批次占用区间的前部。 [微地景](roadside-props.js) · [场景上传](scene-upload.js) · [地图制作](../world/maps/README.md)

栖霭湖 Worker 按位置、法线、颜色和 UV 分别建立二进制精度不变的字典。四个通道共用哈希槽和编号暂存，用首个源顶点比较，按唯一值数量分配最终字典。地形查询只引用双精度位置，场景上传直接写入 Float32 分块缓冲。只有编辑或检查时才展开完整双精度顶点。普通场景独占的 SceneShape 可在最后一次读取时原地缩窄，借用层和赛线不可这样处理。双色不透明路牌用原尺寸 R8 字形覆盖率和两种颜色，其他画布保留 RGBA。修改材质对 UV 的读取、实例摆动幅度或路牌绘制方式时应同步核对这些条件。复测方法见[场景性能对照](scene-performance.md)。

主场景的地形使用世界坐标和固定材质的专用程序。相机附近 256 × 256 米范围内，六次静态噪声采样的结果写入一张 512 × 512 的 RGBA8 纹理。相机离开中央区域时才重新生成，采样网格始终对齐半米世界坐标。陡坡岩层用缓存中的起伏、宏观色斑与细纹控制走向和风化强度，无须另采贴图。纹理外、帧缓冲不可用或烘焙程序创建失败时，地形直接计算同一组噪声。面法线、日照、云影、雨天和骑手接触阴影继续逐帧求值。[地形材质缓存](terrain-field.js) · [后处理](post-process.js) · [实机报告](performance-study.md)

---

### 5.5.0 车流与路侧设施

[车流绘制](traffic.js) 统一使用实例不透明度和视锥，查询外径取三档最大值。两轮 164–204 米、通勤机动车 184–226 米、外围机动车 188–232 米渐隐。全档共享识别距离。提示在预计冲突前至多 6.5 秒出现，按车辆的未来路径、骑手当前方向及速度计算，保留深度遮挡，近身渐隐。镜头、天气与提示开关均不写回碰撞状态。用 node scripts/verify-traffic-sight.mjs 查看 4.5、4、2 秒实际取景。遮挡路段仍需提前减速。

沿街设施由 [roadside-props.js](roadside-props.js) 复用原实例缓冲，按 192 米分区并独立剔除，236–324 米为远景过渡。节能档不抽掉实体。复核 node scripts/verify-map-assets-perf.mjs --uploads 的原型、实例字节和释放计数。

### 驾驶近景与上下文恢复

`rider-view.js` 只为本地第一人称构造手臂、握把和控件。`src/ride/skin-animation.js` 的 `emitGripSkin` 从左右手臂各自的部件取出手、近腕配饰和前臂，将手中心或臂端放到握点。默认骑手复用 `trailRiderLimbs`，没有手臂的皮肤只显示车辆控件。轮椅摇杆独立绘制，右手跟随杆顶。近景沿相机局部坐标绘制，横竖屏单独定比例，沿用道路投影和水平地平线。只在场景完成后压缩近景深度范围，绘制后恢复，不写入阴影或倒影。换车型、外观或皮肤时释放旧网格，WebGL 恢复时由 `createRideModels` 重建缓存。用 `node scripts/verify-ride-presentation.mjs --out=dist-v2/ride-v7-preview` 检查近景和深度复位，另跑 `node scripts/verify-mobile-lifecycle.mjs`。

## 3. 色彩脚本与材质调校准则

- **晴天（`day`）**采用低密度青灰高度雾，保留湖对岸和城市轮廓的层次。`skyLow` 提供偏暖的地平线，青蓝天顶和暖白云层保留色差。草坡沿用地图顶点色，岸边裸土由地图着色定义。
- **雨天（`rain`）**：关闭强方向硬影转为 0.78 阴天柔遮蔽；路面反光优先服务**沿车行方向的纵向车辙高光**与**低视角掠射天光 Fresnel 水膜**，禁止出现大块均匀糊白噪点或高亮圆斑；叠加 `uRiderPos` 加强版接地阴影（压暗至 `0.78` 倍并同步衰减车底反射）。
- **微地景色值**：所有岩石、灌木、木桩的地面接触底圈顶点必须主动压暗 15%–25%，保证阴雨天仍具稳定 Contact AO。

---

## 4. 硬件性能、内存与工程硬预算

先执行 [5.0 分层验收](next-performance.md)，更换设备时在同一浏览器重跑对照版和候选版。历史数据用于追踪低端目标。

1. **历史核显实测（`AMD Radeon(TM) 610M` · Chrome 158 · `shunde2-lake` · `1534×648` `sharp 125%` / `FXAA`）**：
   - 红线目标：单帧 `gpuMs ≤ 12.0 ms`、切图耗时 `travelMs ≤ 2.2 s`、`glError === 0`；
   - V8.0 历史实测：晴天 `76.6–79.8 FPS`（`gpuMs 11.25–11.62 ms`，`113.7` Draws，`travelMs 1.20–1.25 s`）；雨天 `74.5–75.8 FPS`（`gpuMs 11.51–11.69 ms`，`111.0` Draws，`travelMs 1.22–1.24 s`），`glError = 0`。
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
node scripts/compare-ride-rendering.mjs --baseline=<基准桌面目录> --candidate=dist-v2/desktop --weather=day --riders=1 --gate --out=dist-v2/slice-compare-day
node scripts/compare-ride-rendering.mjs --baseline=<基准桌面目录> --candidate=dist-v2/desktop --weather=rain --riders=4 --gate --out=dist-v2/slice-compare-rain

# 60 Hz 玩家真实输入与四图切图堆内存门禁
node scripts/verify-player-performance.mjs --hardware --desktop-only --require-target
node scripts/verify-performance.mjs --hardware --repeat-maps --route --memory
```

---

## 6. 后续打磨与发行验收

### 发版必做收口
- **几何接缝与中景微调**：消除 `shunde2` 起点/桥头近景路宽突变 90° 矩形台与支路平切缝；微调开阔草坡中景宏观对比度，适度增强雨天轮胎正下方接地阴影。
- **跨图与全天气实机巡检**：深大晴天、UCL 黄昏、顺峰山雨天及栖霭湖晴雨夜间已有同机位对拍。扩展覆盖时可继续检查各图剩余天气组合，并在手机真机复核离线单文件。
- **二级设置画质与硬件验收**：标准档按画布尺寸选择近景阴影与后处理，节能档释放 SSAO/Bloom 缓冲、缩小近景阴影图并降低微地景的绘制距离与实例数，清晰档优先使用完整的阴影与光效。用 `verify-player-performance.mjs --hardware --desktop-only --require-target --quality=economy` 验收节能档，`--quality=standard` 与 `--quality=clear` 可对照相同路线。切图内存用 `verify-performance.mjs --repeat-maps --route --memory` 验收。稳态 JS 堆逼近 640 MiB 时，先定位构建与回收开销，再决定静态网格的压缩范围。

## 7. 骑行视觉（原 4.1 计划）

- `tire-effects.js` 读取本车轮胎位置与路面。碎石颗粒、尘团和雨天水花经 WebGL2 Transform Feedback 推进，粒子池上限 128。急刹和滑移时分别记录前后轮或两侧驱动轮的路径，车辙 7 秒渐隐。切图清除上一场景的效果，减弱动态选项关闭移动粒子。
- `local-lights.js` 在黄昏和夜间挑选至多四盏近处场景灯，通过 UBO 提交光源和覆盖范围，范围外跳过灯光计算。车头灯和随制动增强的尾灯进入 HDR 与 Bloom。
- `bicycle-presentation.js` 以车轮接地为基准计算前叉收缩，碟刹盘随轮转动。起步与爬坡以踏频和身体高度表现踩踏，肩部姿态随过弯倾角调整。车库刹车预览复用前叉装配。
- 运行 `node scripts/verify-ride-presentation.mjs` 检查轮轴、上下层接地，以及桌面和手机离线单文件里的粒子、车辙、黄昏夜灯与减弱动态。硬件对照固定 `sharp 125%` 和 FXAA。
