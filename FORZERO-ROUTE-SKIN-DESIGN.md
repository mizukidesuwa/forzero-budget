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

## QSS 2 骑手皮肤

6.0.2 的车库默认生成第二代 JSON，仍可选 v1。下文第 3、4 节的格式上限与固定人体要求只适用于 v1。两代都使用米制骑手局部坐标，+X 朝前、+Y 向上、+Z 为骑手右侧。车型只改变挂点和姿态，皮肤不改变驾驶物理。

### 从短配方开始

```json
{
  "schemaVersion": 2, "id": "reed", "label": "苇岸",
  "base": {"kind":"animal","species":"red-panda","outfit":"raincoat","ears":"fold-right","tail":"rings"},
  "palette": {"coat":"#E8B146","trim":"#FFF2B3"},
  "paint": {"left_shoe":"trim","right_shoe":"trim"},
  "parts": [
    {"id":"bead","primitive":"ellipsoid","anchor":"head","material":"trim","center":[0.085,1.71,-0.15],"size":[0.015,0.018,0.015],"sides":8}
  ]
}
```

- `node scripts/skin-studio.mjs bases` 列出选项。human、chibi、animal、plush、robot 和 alien 为六类起点。species 调整部分毛色、面部和耳尾特征，多种动物共享轮廓。custom 只生成手脚链。可用 limbs 选择 full、arms、legs 或 none。省略 base 时完全自行建模。
- `palette` 是颜色名到不透明 #RRGGBB 的映射。未覆盖的基础颜色保留。使用 `omit` 数组移除基础零件。根级 parts 中同 ID 完整替换基础件，新 ID 增加部件。可加 `mirror` 指定镜像的新 ID，沿 Z 轴对称并交换左右挂点。最后 `paint` 按 ID 重设已有部件的材质。局部编辑前宜先展开，查看具体 ID、坐标与颜色。
- `node scripts/skin-studio.mjs prompt auto` 打印极低档提示词，另有 low、medium、high，可追加 en。档位提供建模建议，全部使用相同的导入标准。AI 可以直接写 JSON，也可以用外部建模程序生成。游戏只执行自身的几何构建逻辑。
- `node scripts/skin-studio.mjs check reed.json` 显示件数、实际面数、四肢绑定和字节数。用 `node scripts/skin-studio.mjs expand reed.json` 获得完整模型。先构建，再执行 `node scripts/skin-studio.mjs views reed.json --all --out=dist-v2/reed` 输出四车六视图。可一次传入多份文件，避免使用同名文件。浏览器只打开本地开发构建。
- 车库保存、影子和联机会使用展开后的 `class="model"`、`rig="shared-rider-v2"`、`model={version:2,parts,joints}`。导入接受裸规范或带 confidence 的旧式 spec 包装。需使用同代客户端才能展示 v2。转换 v1 时烘焙缩放、保留挂点并生成 -v2 后缀副本。无法通过新版安全范围的 v1 作品仍可使用原格式。

### 几何和动作

每件给出 id、primitive、material。anchor 取 body、head、back、neck、leftHand、rightHand、leftFoot、rightFoot。可选 finish 取 matte、metal、glow 或 glass。金属用固定高光，发光按总投影包络限亮，玻璃采用有限覆盖的网点透视。车库和道路光照不同，最终效果需实骑复核。表中所有点共享原点。

| 形状 | 参数 |
| --- | --- |
| box、bevel-box、ellipsoid | center、size，盒为全尺寸，椭球为半径。椭球 sides 5–24，纬度段数为 sides × 0.6 向上取整。roll 绕 Z 再 yaw 绕 Y。 |
| tube、cylinder、cone、prism、capsule | from、to、radius、可选 radius2、sides 3–24。prism 取较少侧面。 |
| ring、arc | center、radius、width 管半径，span 是弧度，steps 是路径段数。默认在 XY 平面，支持 roll 和 yaw。 |
| sweep | path 为 2–48 行 [x,y,z,半径,第二半径,扭角]，最后两项可省略。steps 1–6 细分平滑路径，最多 64 段。截面沿切线连续旋转。 |
| loft | sections 自下向上给 2–32 行 [x,y,z,X半径,Z半径,倾斜高度,扭角]，最后两项可省略。sweep 与 loft 默认封端，capped=false 可开放。 |
| wedge、extrude | center 和 size。extrude 的 outline 是按边界顺序给出的凸 XY 轮廓，单位尺寸乘以 size，沿 Z 挤出。 |
| patch、decal | 依次给出 corners 四角，bend 控制中心偏移。可用 pixels 指定最多 32 × 32 的内嵌色键矩阵，按格构建色面。贴花需手工贴近表面。 |
| mesh | vertices 为局部三维点，faces 为零起始三角形索引。按绕序计算面法线，vertexColors 可逐顶点指定调色板键。每件至多 1,152 个输入顶点、2,048 面。 |

曲面支持 bands 色键列表及 pattern 为 bands、stripe、check 的分区。原始网格按面序取色。沿相同肢体挂点用两段 tube 和末端盒分别指定 bind 为 upper、lower、end，沿用第 4.3 节接点和方向要求。未命中链时使用通用动作，缺肢不强制补齐。独立造型只需保留位于座位上方且有足够厚度的不透明躯干，可将头身合一。

装饰可加 `"motion":{"axis":"z","pivot":[-0.12,1.4,0],"amount":0.08,"phase":0}`，按骑行相位摆动。也可按父节点在先的顺序提供 joints，每项在 motion 的字段上增加 id 及可选 parent，部件用 joint 引用。最多 24 个节点、5 层、单节点 0.25 弧度，累计位移余量不超过 0.19 米。关节装饰使用身体、头、背或颈挂点。动画是受限的程序化运动。

### 验收与预算

- 可见骑手空间按 XYZ 取 [−0.86, 0.72]、[0.14, 2.16]、[−0.64, 0.64]，总深最多 1.36 米、总宽最多 1.2 米。姿态由四车控制，旋转后几何和装饰运动余量均计入。手脚件另限跨度和高度。
- 输入与展开的单个模型各限 128 KiB，最多 192 件、64 色、6,000 面，其中活动零件最多 1,800 面，像素图案合计 2,048 格。表面图案和镜像计入预算。玻璃各部件的最大轴向投影包围面积之和至多 0.14 平方米。发光超过该面积按比例减弱。远处对手按 24 米、节能档按 12 米降低可简化曲面的径向采样，显式网格保持原样。
- 桌面和服务端复用 [skin-v2.cjs](src/data/skin-v2.cjs)。服务端只接收展开模型，重算规范哈希。对异常模型回退默认骑手。可隐藏联机对手的自制皮肤。校验不判断造型的语义。
- `node scripts/verify-rider-skins.mjs` 覆盖两代协议，`node scripts/verify-skin-studio.mjs` 验创作界面、锁定、对照、四骑画面和第一人称。追加 `--mobile=dist-v2/forzero-budget-mobile.html --out=dist-v2/studio-touch` 验触屏模拟。配合 `node server/verify.mjs` 验真实房间的 v2 接收和拒绝。

## 3. 皮肤创作与接入

在车库的骑手皮肤区复制提示词，导入 JSON 文本或模型文件并预览。共享白名单与规范哈希（`computeSkinSpecHash`，统一将缺失的 `unlock` 归一为 `null`）位于 `src/data/shared-rules.cjs`；`src/ride/rider-skin.js` 与 `server/server.mjs` 复用同一单源哈希函数，`src/ride/rider-skin.js` 还负责校验与本地注册，`src/ride/models.js` 与 `src/ride/skin-animation.js` 负责网格、四种载具挂点和四肢姿态。游戏内三档双语提示词由 `src/data/rider-skin-prompt.js` 提供。

车库和联机共享单模型上限，最多 16 个色键、72 个图元、4000 面、64 字符的模型名称。车库对整个输入、联机对发送的规范分别限制为 50,000 个 UTF-8 字节。重命名另有 32 字符的输入限制。

### 3.1 `SkinModelSpec` 标准字段

车库接受完整规范或 `{"spec":…,"confidence":0.8,"unresolved":[],"previewNotes":[]}` 包装。置信度范围为 0～1，后两项分别保存未确定特征和预览建议，各保留最多 12 条字符串。复制提示词中的示例可以直接导入。以下命令输出同一份有效的起始模型。

```powershell
node --input-type=module -e "import {riderSkinTemplate} from './src/data/rider-skin-prompt.js'; console.log(JSON.stringify(riderSkinTemplate()))"
```

- `schemaVersion: 1`、`class: "model"`、`rig: "shared-rider-v1"`、`model.version: 1` 保持不变。导入新角色先设置独立的 `id`。已保留的名称会在预览时标出，同名自定义皮肤保存后会更新该模型。
- `palette` 以 `#RRGGBB` 表示不透明颜色。每件图元的 `material` 都引用已定义的色键。可见装备与服饰直接放在 `model.parts`，保留 `accessories: []`。
- `headMode`、`limbMode`、`animationProfile` 描述设计意图。声明式模型以实际提供的图元绘制。需要一体式头身时，分别放置 `head` 和 `body` 并留出合理重叠。没有手脚的角色可以省去对应图元。
- `allowedVehicles` 控制可用车型，建议保留示例四项。预览会显示可选车型、图元与声明面数使用量、精确绑定的肢体数。手脚少于四条的设计仍可导入。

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

这些范围由客户端与服务端按同一规则校验。比例字段默认值为 `1.00`，其中 `neckLengthScale` 例外，默认为 `0.08`。声明式图元先按比例缩放，再参与最终外包络校验。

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

### 4.2 生成与局部编辑

中英文提示词由同一个模板生成。用 `riderSkinPrompt('zh','medium')` 导出生成指令，`riderSkinRefinePrompt('en','refine-face',draftJson)` 导出带草稿的局部编辑指令。车库不连接外部模型。复制动作只准备文字，向外部工具提交前应自行核对参考图和草稿内容。

| 入口 | 推荐用法 |
|---|---|
| 低自由度 `low` | 沿用已验证模板的体型和挂点，靠配色、发型或领口体现身份。支持无五官设计。 |
| 中自由度 `medium` | 保留关节链，调整衣装层次、装备、体型和发束。低、中档的分配建议均按真实面数求和。 |
| 高自由度 `high` | 自行设计轮廓和图元分配，包括动物、机械角色或简化四肢。仍遵守同一协议。 |
| 精修头部 `refine-face` | 修改 `id=head` 或 `anchor=head` 的部件，保留身体、姿态、服装和它们使用的色键。 |
| 补全全身 `complete-body` | 锁定上行定义的头部区域，从颈部接点延伸身体与衣装。 |

局部编辑会扣除锁定区占用的图元、面数和不同色键，返回剩余可用量。共享色键需要分离时只改编辑区，保持锁定区引用不变。返回完整 JSON 后再次预览，检查侧后方轮廓、头颈接缝与转向动作。若浏览器无法读写剪贴板，含草稿的输入框会保留原文，提示词另放在只读框中供手动复制。

### 4.3 精确绑定与兼容

所有坐标共享骑手原点，挂点表示动画分组。以下为可选的精准手脚绑定约定。以左侧为例，右侧将 `left` 换成 `right` 并镜像 Z。

| 挂点 | 零件和要求 |
|---|---|
| `leftHand` | `left_sleeve`、`left_forearm` 使用相接的两段 tube，肩、肘、手沿 X 增大。腕端对齐 `left_hand` 盒中心。 |
| `leftFoot` | `left_upper_leg`、`left_lower_leg` 使用相接的两段 tube，髋、膝、踝沿 Y 降低。踝端接 `left_shoe` 盒，鞋中心不高于踝端，距离小于 0.12 米且 yaw 为 0。 |

肘、膝和腕的端点偏差控制在缩放后的 3 毫米内。手鞋中心位于对应一侧。单车复用标准骑手的肘膝解算，手随转向，鞋底跟随踏板。电单车与越野摩托的鞋底落在踏板或脚蹬上。轮椅左右手分别对齐扶手和控制杆。附加袖口、绑带与对应肢体共享挂点。每条链独立识别，未匹配的旧模型继续使用通用动作。

### 4.4 预算和验证

- `src/data/shared-rules.cjs` 提供图元、色键、挂点、各轴范围、外包络、面数和规范哈希。椭球 288 面、管 40 面、盒 12 面、倒角盒 44 面。累计面数不得超过这一份模型自己的 `triangleBudget`。
- 总预算保留 4000 面。四人同时使用上限模型时，角色图元合计最多 16,000 面，车辆另计。静态网格按需为当前载具创建，同一皮肤换回同一车型时复用，皮肤缓存淘汰时一起释放。
- 车库由 `inspectSkinImport` 检查 JSON、保留 ID、图元与几何约束。程序只读取白名单字段，未知字段不会成为可执行内容。联机服务端重新校验和计算哈希。未更改规范版本、哈希输入、存档或影子格式。

### 4.5 参考案例和可复现评估

`scripts/fixtures/rider-skin-reference.mjs` 保存按公开照片的特征手工建模的独立样本。照片只供目视研究，游戏资源和测试不依赖网络。人物发型和简化装备由作者设计。

| 样本 | 观察重点 | 图元 / 三角面 |
|---|---|---:|
| low | [Showers Pass 通勤骑行](https://showerspass.com/pages/shop-urban-and-commute) 的绿外套、深色长裤，配短发与留白面部 | 19 / 1288 |
| draft → head → medium | [Bike Plus 林地骑行](https://bike-plus.com/blogs/ride-reports/trailadventure-yokohama) 的蓝色骑行衣和反光镜片，分步补入马尾、护目镜、袖口、衣摆和背部色带 | 16 / 1156 → 30 / 2484 → 42 / 2948 |
| high | [史密森尼国家动物园小熊猫](https://nationalzoo.si.edu/animals/news/how-care-red-pandas) 的红褐毛色、浅色耳缘、深色四肢和环纹尾 | 34 / 3632 |

构建后执行 `node scripts/verify-rider-skins.mjs --desktop=dist-v2/desktop --previews=dist-v2/skin-previews`。改用 `--mobile=dist-v2/forzero-budget-mobile.html --previews=dist-v2/skin-mobile` 可在浏览器的触屏模拟模式下检查离线单文件。独立浏览器上下文依次导入五个样本，输出可导入的 JSON、四车、头部和四人同屏截图。四人场景走本地 AI 渲染路径，联机另用房间测试。纯 Node 验证还检查同一角色两次编辑的锁定区、双语模板、实际网格面数、踏板周期、把手跟随、固定支撑、刹车和缓存释放。

外部模型对照可按以下步骤复验。手工样本只证明导入、姿态及预算，没有外部模型首次通过率的统计意义。

1. 分别在 4.1.0 和候选版的车库复制五种提示词。使用同一张原始参考图和相同的玩家要求。局部编辑分别以同一 `draft` 和 `head` 作为起点。
2. 记录服务、模型版本、语言、图片摘要、采样参数和可控种子。每组使用相同次数的全新会话，交替提交两版，保存每次未经修改的首次回复。
3. 用对应版本的 `inspectSkinImport` 逐条检查，同时单独记录可直接 `JSON.parse` 的比例。记录第一次预览成功数 / 总尝试数、首错字段、图元和面数使用率，以及修复到首次通过需要的追加轮数。拒答、截断、无法修复均保留在分母。
4. 隐去版本后对照参考图复查头身比例、侧后方辨识度、服饰、关节和四车动作。局部编辑另核对锁定的图元和色值。不同模型、语言、自由度分别汇总。

### 4.6 首次输出在本地的复查

将模型的原始回复保存在输出目录以外。给预览命令追加一个或多个 `--sample=<文件>`，脚本先用车库导入器检查原文，再在浏览器中导入。固定样本仍会逐个测试。附加样本按参数顺序输出 `sample-1-bike.png`、`sample-1-face.png` 等画面。该专项要求四肢精确绑定，适合有完整四肢、需要跟随车把与踏板的模型。普通导入仍允许静态肢体或无肢体模型。比较首次结果时应先逐份统计可导入性，再比较动作。

本地 5.0 候选用同一 Codex 会话模型的十个独立子任务作对照。每个子任务只收到一版提示词、相同题目的面部和骑行参考截图与简短目标，允许使用 JavaScript 序列化，首次输出前不运行校验器。参考图由上节的手工样本在车库渲染，局部修改题的草稿包含在提示词里。每种任务每版仅一次，未设置模型种子和采样参数，未调用外部模型服务。下列数字仅描述这十份输出。

| 任务与语言 | 4.1.0 首次导入 | 5.0.0 首次导入 | 5.0.0 图元 / 面数 |
| --- | --- | --- | --- |
| 简洁通勤骑手 · 中文 | 通过，绑定 0/4 | 通过，绑定 4/4 | 19 / 1288 |
| 蓝色骑行衣、马尾与护目镜 · 英文 | 未通过 | 通过，绑定 4/4 | 50 / 3144 |
| 环尾小熊猫 · 中文 | 通过，绑定 0/4 | 通过，绑定 4/4 | 35 / 3608 |
| 精修面部 · 英文 | 通过，绑定 4/4 | 通过，绑定 4/4 | 31 / 2780 |
| 补齐服饰与装备 · 中文 | 通过，绑定 4/4 | 通过，绑定 4/4 | 50 / 3724 |

十份原始输出都可直接解析为 JSON。用各自版本的 `inspectSkinImport` 判断导入，用 5.0 的 `analyzeSkinLimbs` 和 `fittedSkinChains` 统一检查动作。两版的局部修改均保持锁定区图元和颜色。4.1.0 中档首错是 `spec.model.parts[0].primitive`，模型写成了 `type`。追加一次纠错后可以导入，精确绑定仍为 0/4。外部服务、纯文本回复和多次随机采样的效果需单独测量。

## 5. 验证与性能

路线验证使用 `node scripts/verify-route-builder-chase.mjs`、`node scripts/verify-shunde2.mjs`、`node scripts/verify-map-packages.mjs --browser` 和 `node scripts/verify-browser.mjs`。顺序核对地图能力、编码回环、同修订重建、错误边链和布局拒绝、正反向过门、环线圈数，以及旧影子的加载。

皮肤与存档使用 `node scripts/verify-rider-skins.mjs`、`node scripts/verify-data.mjs`、`node scripts/verify-save.mjs` 和 `node scripts/verify-legacy-replay.mjs`。分别核对四车的挂点、原档恢复、模型白名单和影子复盘。房间验证使用 `node server/verify.mjs`、`node scripts/verify-four-player.mjs --drive` 和 `node scripts/verify-four-player.mjs --shunde2`。

骑手静态身体网格按皮肤 ID 和规范哈希缓存，默认容量为 8。逐帧姿态复用拓扑、颜色和纹理坐标缓冲。地图渲染使用现有场景分块、远景索引和障碍空间索引。栖霭湖工作线程仅预生成地形与道路网格，UCL 赛线校正复用已建的障碍索引。性能复验用同设备顺序交错的构建，分别采集切图、油门响应、帧时和内存。命令及预算见[开发速查](FORZERO-WORK-GUIDE.md)。
