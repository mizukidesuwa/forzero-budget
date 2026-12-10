# FORZERO 路线代码与骑手皮肤

本文记录当前运行时、桌面服务端和地图作者套件使用的路线与皮肤契约。地图内容包的格式和赛线布置见[地图制作指南](src/world/maps/README.md)与[地图内容包规范](src/world/maps/UGC.md)。

## 1. 路线代码与 RouteRef

发车区的「路线代码」可复制或导入当前地图的路线。深大和 UCL 在「每周挑战／种子」中提供同一输入框。点选路线从全屏俯视地图进入工坊，生成后可在发车区选择方向，闭环可选 1–3 圈。

| R1 类型 | 示例 | 重建依据 |
| --- | --- | --- |
| `fixed` | `R1.shunde.f.qingyun-lake.forward.1` | 地图和固定赛道 ID |
| `seed` | `R1.szu.s.S2-326.forward.1` | 地图和种子生成器版本 |
| `network` | `R1.shunde2.n.shunde2-network-v1.forward.1.e11~1,e14~1` | 路网修订与有序道路边，每边带方向 |

`RouteRef` 的 `schemaVersion` 为 1，包含 `campus`、`source`、`variant`，以及与类型对应的 `id`、`seed` 或 `networkRevision` 和 `edges`。完整引用可以附带 `mapRevision` 和 `layout`。R1 字符串编码路线与变体，地图修订和布局由房间、备份或影子元数据另行携带。只提供字符串时按当前地图修订解析。网络路线的边序列始终定义正向底线，路线的反向和多圈由重建后的赛道变体应用。

共享地图目录为每个地图修订登记固定赛道、工坊、种子生成器和房间支持的路线类型。深大和 UCL 的单机与联机均支持 `fixed`/`seed`/`network` 三类路线。栖霭湖山道支持固定赛道、单机路线工坊以及 `Q1-...` 种子规则，联机房间固定仅支持 `fixed` 赛线。顺峰山和导入的 JSON 地图包仅提供固定赛道，各地图的房间资格由共享目录决定。工坊最多串联 64 段、3000 米，分享码最多 1024 字符。发布过的边 ID 由道路顺序确定。

`route-code.js` 和 `server/route-rules.cjs` 共用 `src/data/shared-rules.cjs` 中的规范 `R1` 编解码与边/方向归一化逻辑，并依据 `src/data/maps.cjs` 校验能力范围。客户端 `route-validation.js` 复核网络修订、边 ID、连接顺序和路线长度，`route-resolver.js` 重建对应赛道并核对实际方向、圈数和布局。布局指纹来自赛线采样点及计时门的里程、方向、升高量和通行宽度。投影界面、文件名和皮肤外观独立于这一身份。成绩还按地图修订、物理修订、车辆和环境归档。

## 2. 联机与影子

联机使用协议 **v4**。桌面服务端入口是 `server/server.mjs`，浏览器入口是 `src/online/client.js`。建房时，服务端根据共享目录核对地图修订、路线类型和路线码，房间状态带规范路线码、方向、圈数和布局指纹。参与者解析同一引用、重建几何并核对布局，再按房间轮次身份发车。骑手姿态使用 WebRTC DataChannel，房间控制和信令由 HTTP 与 SSE 处理。

本地骑手、旧档、影子和房间配置使用同一标准身份 `default`，当前显示蓝色短袖和短檐头盔的山地骑手。内置头盔由客户端绘制，既有皮肤声明与规范哈希继续用于识别自定义模型。旧内置候选身份 `yellow-orb` 和 `forzero-club-rider` 也使用默认外观。自定义皮肤随低频 rider profile 传输。配置可带 `skinId`、`skinVersion`、自定义 `skinSpec` 和 `skinSpecHash`。客户端与服务端规范化模型并重新计算哈希，接收端可据此选择模型和缓存。

旧 `litchi-ghost` 文件仍可导入。缺少皮肤字段时使用默认骑手。已有赛线布局与可用地图修订匹配时，可正常复跑。只有档案数据可用时，友人回放保留原用时和分段。皮肤字段独立于路线、成绩和环境标识。

## 3. 皮肤创作与接入

在车库的骑手皮肤区复制提示词，导入 JSON 文本或模型文件并预览。共享白名单与规范哈希（`computeSkinSpecHash`，统一将缺失的 `unlock` 归一为 `null`）位于 `src/data/shared-rules.cjs`；`src/ride/rider-skin.js` 与 `server/server.mjs` 复用同一单源哈希函数，`src/ride/rider-skin.js` 还负责校验与本地注册，`src/ride/models.js` 与 `src/ride/skin-animation.js` 负责网格、四种载具挂点和四肢姿态。游戏内三档双语提示词由 `src/data/rider-skin-prompt.js` 提供。

（注：`SKIN_CONSTANTS` 校验器硬上限为 `palette` 最多 16 键、`model.parts` 最多 72 个图元、`triangleBudget` 上限 4000 面、`label` 最多 64 字、单个模型 JSON 最大 50 KB；下文第 4.2 节提示词模板中的 8 键 / 32 图元 / 2400 面为推荐给外部 AI 的保守安全生成配额，以确保稳定通过导入检验。）

### 3.1 `SkinModelSpec` 标准字段

```js
{
  schemaVersion: 1,
  id: 'yellow-creature',
  label: '黄色圆腹骑手',
  class: 'model',
  rig: 'shared-rider-v1',
  palette: {
    body: '#e6b84f',
    belly: '#f2dfaa',
    eye: '#172719',
    accent: '#6e7b39'
  },
  proportions: {
    heightScale: 1.00,
    bodyWidthScale: 1.14,
    bodyDepthScale: 1.12,
    headWidthScale: 1.06,
    headHeightScale: 1.04,
    limbRadiusScale: 0.92,
    handScale: 0.96,
    footScale: 0.90,
    neckWidthScale: 1.08,
    neckLengthScale: 0.08
  },
  model: {
    version: 1,
    parts: [
      { id: 'body', primitive: 'ellipsoid', center: [0, 1.15, 0], size: [.22, .30, .20], material: 'body' },
      { id: 'head', primitive: 'ellipsoid', center: [0, 1.55, 0], size: [.18, .20, .16], material: 'body' }
    ]
  },
  headMode: 'separate' | 'integrated',
  limbMode: 'full' | 'simplified' | 'hidden',
  animationProfile: 'seated' | 'seated-soft' | 'upright',
  accessories: [],
  allowedVehicles: ['bike', 'ebike', 'chair', 'trail'],
  bounds: {
    width: 1.10,
    height: 1.82,
    depth: 0.86
  },
  triangleBudget: 2400,
  unlock: null
}
```

### 3.2 标准骑手坐标和挂点

所有皮肤遵循同一个局部坐标约定。

- 皮肤图元采用标准骑手局部坐标，各车使用自己的座位和髋部挂点。
- `+X` 指向车辆前方。
- `+Y` 指向上方。
- `+Z` 表示左右方向。
- 声明式 parts 必须存在 `body` 和 `head`，需要表达的部位使用唯一 id 和局部坐标。可选挂点使用 `body`、`head`、`neck`、`back`、`leftHand`、`rightHand`、`leftFoot`、`rightFoot`。
- 车辆模型负责车架、轮组、方向和车辆姿态。
- 皮肤模型负责身体轮廓、配色和可见配饰。

非人类角色可以使用共享动作，不要求具备完整人类骨骼。没有明显脖子的生物使用 `headMode: 'integrated'`，头部和躯干通过重叠体积连接，避免出现硬切缝。

### 3.3 比例与几何校验

这些范围由客户端与服务端按同一规则校验。比例字段是相对标准骑手的倍率，不是米数，默认值为 `1.00`。声明式图元先按比例缩放，再参与最终外包络校验。

| 参数 | 校验范围 | 目的 |
|---|---:|---|
| `heightScale` | 0.94–1.06 | 控制相对髋部的整体高度 |
| `bodyWidthScale` | 0.88–1.14 | 控制身体左右宽度，避免横向遮挡 |
| `bodyDepthScale` | 0.88–1.14 | 控制身体前后深度，避免穿入车架 |
| `headWidthScale` | 0.90–1.12 | 只额外影响 head/eye 图元的横向尺寸 |
| `headHeightScale` | 0.90–1.12 | 只额外影响 head/eye 图元的高度 |
| `limbRadiusScale` | 0.85–1.12 | 只影响 tube 的半径 |
| `handScale` | 0.85–1.15 | 标准身体路径的手部倍率 |
| `footScale` | 0.85–1.15 | 标准身体路径的脚部倍率 |
| `neckWidthScale` | 0.88–1.14 | 标准身体路径的颈部宽度倍率 |
| `neckLengthScale` | 0.04–0.22 | 标准身体路径的颈部长度倍率 |
| `bounds.width` | 0.76–1.10 米 | 限制最终横向外包络 |
| `bounds.height` | 1.42–1.92 米 | 限制最终高度外包络 |
| `bounds.depth` | 0.60–0.96 米 | 限制最终前后外包络 |

坐标单位是米。座位髋部的参考点为 `[-0.222, 0.990, 0]`。正 X 朝车把，Y 向上，负 Z 为左，正 Z 为右。`ellipsoid` 的 `size` 是三个半径，`box` 和 `bevel-box` 的 `size` 是完整长宽高，`tube` 的 `from`、`to` 是端点而 `radius` 是实际半径。`body` 中心必须位于 `x=-0.35–0.15、y=1.05–1.30、z=-0.10–0.10`，`head` 中心必须位于 `x=-0.05–0.20、y=1.45–1.72、z=-0.10–0.10`。`body` 和 `head` 可用 `ellipsoid`、`box` 或 `bevel-box`，并遵守提示词中的每轴尺寸范围。缩放后的所有图元合并外包络还必须满足 `depth 0.45–0.96`、`height 1.08–1.90`、`width 0.40–1.10`，body 最大跨度为 `0.26–0.78`，head 最大跨度为 `0.18–0.56`，并且完全落在 `bounds` 内。客户端和联机服务端都会重新计算这些值。声明式模型的手、脚和颈部使用图元本身的坐标和尺寸。
生成器还必须模拟客户端导入和联机服务端的同一套髋部偏移检查。缩放后合并外包络相对 hip 的 x 最大绝对偏移不得超过 `max(bounds.depth × 0.72, 0.76)` 米，y 最大绝对偏移不得超过 `bounds.height × 0.75` 米，z 最大绝对值不得超过 `bounds.width × 0.72` 米。手部可以到达车把参考点 `[0.43, 1.052, ±0.238]`，但不能因此突破这组三轴偏移限制。任意一项失败都应重新生成 JSON。客户端和服务端使用同一数值规则，任一端失败都会拒绝模型。

### 3.4 皮肤类型和复杂度

| 类型 | 内容 | 复杂度边界 |
|---|---|---|
| `palette` | 身体、服装和配色 | 低，主要增加数据和缓存项 |
| `accessory` | 腹部、围巾、反光背心、尾部或触须 | 低到中，使用标准挂点 |
| `model` | 非人类完整身体轮廓、头躯干连接和部位图元，共享动作挂点 | 中，限制图元、坐标和面数 |

声明式模型使用共享骑手动作和四车座位挂点。身体网格按规范模型复用。

## 4. 图片识别到 `SkinSpec` 的标准流程

### 4.1 离线创作流程

```text
参考图片 + 强约束提示词
  ↓
AI 识别完整轮廓、颜色、比例、部位连接和配饰
  ↓
AI 输出 SkinModelSpec JSON/ModelFile
  ↓
`normalizeSkinProposal` 或 `normalizeSkinSpec` Schema 校验
  ↓
图元、比例、挂点、面数、包围盒和车型适配校验
  ↓
车库 JSON/`.json` 导入、声明式模型发射和预览
  ↓
写入本地 custom registry、profile、Ghost 或联机 profile
```

AI 只输出声明式 JSON，不输出 JavaScript、HTML、Shader、外部链接或任意网格脚本。

### 4.2 给其他 AI 使用的提示词模板

```text
你是 FORZERO: BUDGET 的离线图片识别器和 SkinModelSpec 编译器。
你只能执行一件事：读取用户提供的单张参考图，识别其中一个角色的可见外形，然后把识别结果编译成 shared-rider-v1 的声明式 JSON。你不是建模脚本生成器，不是纹理生成器，也不是游戏代码生成器。

输出纪律，违反任意一条都必须重新生成，不能解释原因：
1. 只能输出一个合法 JSON 对象。禁止 Markdown 代码围栏、标题、解释、注释、自然语言前后缀、JavaScript、Python、HTML、CSS、Shader、SVG、Base64、图片、文件路径和 URL。
2. 顶层只能有四个字段：spec、confidence、unresolved、previewNotes。禁止添加 sourceImage、prompt、mesh、texture、script、physics、collision、vehicle、route 或任何自定义字段。
3. spec 只能包含 schemaVersion、id、label、class、rig、palette、proportions、headMode、limbMode、animationProfile、accessories、allowedVehicles、bounds、triangleBudget、model、unlock。不要输出其它 spec 字段。

固定身份字段：
- schemaVersion 必须是数字 1。
- class 必须是字符串 "model"。
- rig 必须是字符串 "shared-rider-v1"。
- id 必须匹配 /^[a-z0-9][a-z0-9_-]{0,47}$/，只能使用小写英数字、下划线和连字符。
- label 必须是长度不超过 64 的短名称。
- unlock 必须是 null，不能编造解锁条件。

角色建模目标：
- 必须表达完整、可辨认的角色本体。主体轮廓、头部、躯干连接，以及图中可见的四肢和主要附属轮廓必须写入 model.parts。眼睛等小细节可以写入 model.parts，也可以使用白名单 accessory。
- 不能用换色、衣服、头盔、背包、单个配饰或人类默认骑手代替角色本体。
- 非人类角色或头躯干相连角色必须使用 headMode="integrated"。有可见颈部时用 neck 部件和 neckWidthScale、neckLengthScale 表达，不得新增骨骼。
- limbMode 默认使用 "full"。只有参考图确实无法判断四肢时才使用 "simplified"，不要使用 "hidden" 隐藏应当存在的部位。
- animationProfile 必须是 "seated-soft"，不得改成其它动作配置。
- 不得自动添加安全帽或背包。accessories 中禁止 helmet 和 backpack，model.parts 的 id 也禁止包含 helmet 或 backpack。

palette 规则：
- palette 必须是对象，最多 8 个键。
- 键只能匹配 /^[a-z][a-zA-Z0-9_-]{0,23}$/。
- 值必须全部是小写或大写均可的 #RRGGBB，不得使用渐变、透明度、纹理、材质脚本或图片。
- model.parts 的每个 material 必须精确引用 palette 中已有的键。

proportions 必须一次性提供以下全部 10 个字段。它们是相对标准骑手的倍率，不是米数：前 9 项默认使用 1.00，**唯独 neckLengthScale 必须写在 0.04–0.22（默认 0.08，绝对不能填 1.00）**。声明式 model 会先按这些倍率缩放，再绘制图元。为避免重复放大，除非有明确理由，前 9 项不要偏离 1.00：
- heightScale 0.94–1.06，影响相对髋部的 y 坐标
- bodyWidthScale 0.88–1.14，影响 z 方向身体宽度
- bodyDepthScale 0.88–1.14，影响相对髋部的 x 方向前后深度
- headWidthScale 0.90–1.12，只额外影响 id 含 head 或 eye 的图元 z 尺寸
- headHeightScale 0.90–1.12，只额外影响 id 含 head 或 eye 的图元 y 尺寸
- limbRadiusScale 0.85–1.12，只影响 tube 的 radius 和 radius2
- handScale、footScale 0.85–1.15，只用于兼容标准身体路径，对声明式 model.parts 不自动改变尺寸
- neckWidthScale 0.88–1.14、neckLengthScale 0.04–0.22（默认 0.08，禁止填 1.00），只用于兼容标准身体路径。声明式 model 的颈部必须直接写入图元坐标和尺寸

bounds 必须一次性提供 width、height、depth，单位是米，分别限制在 0.76–1.10、1.42–1.92、0.60–0.96，且必须大于等于所有图元合并后的实际尺寸。为避免在写 model.parts 前估小导致报错，**建议直接填写安全上限值 `{"width": 1.04, "height": 1.80, "depth": 0.96}`**（绝不要猜 `0.72` 或低于 `1.42` 的紧凑值）。allowedVehicles 必须精确写成 ["bike","ebike","chair","trail"]，不得删减、添加或改名。

坐标和尺寸的唯一含义：
- 全部数值单位都是米。原点是座位髋部 hip=[-0.222,0.990,0]。
- x 正方向朝车把，y 正方向向上，z 正方向朝骑手一侧，左右使用 ±z。车把参考点约为 [0.43,1.052,±0.238]。
- center 是图元中心。ellipsoid 的 size 是三个半径，不是直径；box 的 size 是完整长宽高，不是半尺寸；tube 的 from/to 是两端点，radius 和 radius2 是实际半径。
- body 中心必须落在 x=-0.35–0.15、y=1.05–1.30、z=-0.10–0.10。body 使用 ellipsoid 时每轴半径必须为 x=0.15–0.27、y=0.21–0.35、z=0.14–0.29，使用 box 时每轴完整尺寸必须为 x=0.30–0.54、y=0.42–0.70、z=0.28–0.58。
- head 中心必须落在 x=-0.05–0.20、y=1.45–1.72、z=-0.10–0.10。head 使用 ellipsoid 时每轴半径必须为 0.11–0.22，使用 box 时每轴完整尺寸必须为 0.22–0.44。
- head 缩放、旋转后，沿 x、y、z 三轴测得的包围盒边长最大为 0.56 米。默认倍率下，圆头 size=[0.20,0.20,0.20] 且 roll=0.05 时，最大边长仍为 0.40 米。
- 四肢和颈部 tube 的 radius、radius2 推荐 0.025–0.11，手脚图元的实际尺寸推荐 0.04–0.20。不要使用接近全局上限的尺寸。
- 所有图元缩放、旋转后必须严格满足以下**安全坐标盒**（含每个图元的实际包围盒），即可一次性通过外包络和 hip 偏移校验：
  - **`x` 总包络必须在 `[-0.44, +0.45]`**：特别注意尾巴或背部部件的端点 `x` **不得小于 `-0.38`**（半径 ≤ `0.06`），手部可伸至车把 `x ≈ 0.40–0.42`（半尺寸 ≤ `0.03`），这样 `maxX - minX ≤ 0.89 ≤ 0.96` 且相对 `hip=[-0.222,0.990,0]` 的 x 偏移 ≤ `0.68 ≤ 0.76`。
  - **`y` 总包络必须在 `[0.48, 1.84]`**：脚部底面 ≤ `0.62`、头顶/耳朵顶面 ≥ `1.74`，确保总高度在 `1.12–1.36` 米（稳落 `1.08–1.90` 米内，且相对 hip 的 y 偏移 ≤ `0.85 ≤ 1.80×0.75`）。
  - **`z` 总包络必须在 `[-0.45, +0.45]`**：手臂或躯干左右至少伸到 `±0.22`，确保总宽度在 `0.44–0.90` 米（稳落 `0.40–1.10` 米内，且 |z| ≤ `0.45 ≤ 1.04×0.72`）。
- 若未直接采用上面的安全 `bounds` 推荐值，则在输出前必须计算全部图元极值，确保 `actualDepth ∈ [0.45, 0.96]`、`actualHeight ∈ [1.08, 1.90]`、`actualWidth ∈ [0.40, 1.10]`，且 `bounds` 三轴均 ≥ `actual` 并落在 `[0.76–1.10, 1.42–1.92, 0.60–0.96]` 内；同时相对 hip 偏移满足 x ≤ `max(bounds.depth×0.72, 0.76)`、y ≤ `bounds.height×0.75`、|z| ≤ `bounds.width×0.72`。

model 规则：
- model.version 必须是数字 1。
- model.parts 必须是 2–32 个对象，必须有且只能有一个 id="body" 和一个 id="head"。body 表示主体质量，head 表示头部质量，不能把它们省略或改名。
- primitive 可用 `ellipsoid`、`tube`、`box` 和 `bevel-box`。倒角盒适合硬壳、护板和靴尖。
- 每个图元必须有唯一小写 id、primitive、material。id 必须匹配 /^[a-z][a-z0-9_-]{0,31}$/，不得重复，且不得包含 helmet 或 backpack。
- ellipsoid、box 和 bevel-box 使用 center、size 及可选 anchor、yaw、roll。tube 使用 from、to、radius 及可选 radius2、anchor、yaw、roll。
- center、size、from、to 都必须是恰好三个数字的数组。所有局部坐标每轴必须在 -2.5–2.5，ellipsoid 半径和 box 尺寸每轴必须在 0.004–1.2，radius 和 radius2 必须在 0.004–0.45。实际生成尺寸还必须满足上面的部位推荐范围和最终外包络范围。
- yaw、roll 使用弧度，必须是有限数字，绝对值不能超过 4π。ellipsoid 和 box 先绕 z 轴旋转 roll，再绕 y 轴旋转 yaw。不得使用 NaN、Infinity、字符串数字或数学表达式。
- anchor 只能是 body、head、neck、back、leftHand、rightHand、leftFoot、rightFoot。身体部件应挂到合理挂点，不能发明新挂点。
- 身体原点接近座位髋部，车辆把手参考位置约为 [0.43, 1.052, ±0.238]。手臂和手部可以合法延伸到该把手参考点，不要为了贴近髋部而截断手臂。不要生成车架、车轮、道路、碰撞盒或场景。

面数和配饰：
- 每个 ellipsoid 按 288 个三角面、tube 按 40 个、box 按 12 个、bevel-box 按 44 个计算。总三角面硬上限为 **2400**，最多 32 个图元。
- **直接按以下图元配额编写（无需心算即可稳保 ≤ 2400）**：
  - `ellipsoid` 最多 **6 个**（仅用于 `body`、`head` 等核心圆润主体）
  - `tube` 最多 **8 个**（用于四肢、尾巴等）
  - `box` 最多 **14 个**（用于手、脚、耳朵、口鼻、眼睛等小部位）
  - `bevel-box` 最多 **4 个**（用于头壳、护板和鞋尖）
  （合计 `6×288 + 8×40 + 14×12 + 4×44 = 2392` 面）。
- **`triangleBudget` 请直接固定填写 `2400`**（不要自己猜 `800`、`1200`、`1800` 等偏小数字导致低于实际图元面数）。
- accessories 最多 6 个，只能是 eye、belly、scarf、vest、tail、antenna。anchor 只能是 body、head、back、leftHand、rightHand，scale 只能是 0.5–1.5，color 只能是 #RRGGBB。

固定生成步骤，只按此顺序执行：
A. 只识别参考图中的一个角色，不猜测图片外内容。
B. 标出主体、头部、连接部位和所有可见四肢或附属轮廓。
C. 按所选档位的建议配额和安全坐标盒（`x ∈ [-0.44, +0.45]`、`y ∈ [0.48, 1.84]`、`z ∈ [-0.45, +0.45]`）编写每个部位。
D. 填满全部固定字段：`neckLengthScale` 填 `0.08`、`triangleBudget` 填 `2400`、`bounds` 填 `{"width": 1.04, "height": 1.80, "depth": 0.96}`（或经核验覆盖全部图元的更大合规值），逐项检查范围、挂点、材质引用和唯一 id。
E. 检查没有 helmet、backpack、车辆、碰撞、路线、脚本、纹理和未知字段。
F. 只输出最终 JSON，不输出草稿，不输出自检过程。

图片无法确认的背面、关节或动作必须写入 unresolved 字符串数组，最多 12 项。previewNotes 最多 12 项且只能是简短预览备注。confidence 必须是 0–1 的数字。任何检查失败都必须修正 JSON 后再输出，不能用解释代替字段。
```

### 4.3 非人类骑手的处理标准

图中的黄色圆腹生物应归类为 `model`，因为它需要完整身体轮廓和头躯干一体模型。

推荐映射为：

- 圆腹和躯干使用椭球图元，并在 `model.parts` 中分别声明。
- 浅色腹部使用独立 overlay。
- 大眼睛使用标准 `eye` 配饰挂点。
- 手臂使用 `tube` 图元，手部挂到车辆把手。
- 腿部使用 `hidden` 或 `simplified`。
- 头部和躯干使用 `integrated` 模式。
- 使用 `seated-soft`，保持车辆驾驶动作稳定。

AI 无法从一张图片可靠推断背面、关节和完整动作。缺失部分必须回退到共享骨架，不允许通过生成任意新骨骼解决。

### 4.4 规格校验器

当前客户端和联机服务端校验器检查：

- `schemaVersion` 和 `rig` 是否受支持。
- `id` 是否符合白名单格式。
- 比例是否在范围内。
- `headMode`、`limbMode` 和 `animationProfile` 是否受支持。
- body/head 图元、标准挂点和共享动作骨架是否完整。
- 配饰数量、颜色数量和图元数量是否超限。
- 三角面预算是否超限。
- 声明式图元按 emitter 固定成本计算预计三角面，预计值不得超过 `triangleBudget`。
- 包围盒是否超出骑手边界。
- 四种车型是否能找到有效挂点。
- 是否包含外部 URL、脚本字段或未登记的发射器，服务端还校验规范哈希。

## 5. 验证与性能

路线验证使用 `node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-map-packages.mjs --browser` 和 `node scripts/verify-browser.mjs`。顺序核对地图能力、编码回环、同修订重建、错误边链和布局拒绝、正反向过门、环线圈数，以及旧影子的加载。

皮肤与存档使用 `node scripts/verify-rider-skins.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-save.mjs` 和 `node scripts/verify-legacy-replay.mjs`。分别核对四车的挂点、原档恢复、模型白名单和影子复盘。房间验证使用 `node server/verify.mjs`、`node scripts/verify-four-player.mjs --drive` 和 `node scripts/verify-four-player.mjs --shunde2`。

骑手静态身体网格按皮肤 ID 和规范哈希缓存，默认容量为 8。逐帧姿态复用拓扑、颜色和纹理坐标缓冲。地图渲染使用现有场景分块、远景索引和障碍空间索引。栖霭湖工作线程仅预生成地形与道路网格，UCL 赛线校正复用已建的障碍索引。性能复验用同设备顺序交错的构建，分别采集切图、油门响应、帧时和内存。命令及预算见[开发速查](FORZERO-WORK-GUIDE.md)。
