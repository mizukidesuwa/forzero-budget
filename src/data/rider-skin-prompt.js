// @ts-check
import sharedRules from './shared-rules.cjs';

const {
  schemaVersion, rig, maxTriangleBudget, maxModelParts, maxLabelLength, maxIdLength,
  maxPaletteEntries, maxAccessories, maxUnresolvedEntries, modelTriangleCosts, accessories, vehicles,
} = sharedRules.SKIN_CONSTANTS;
const { ellipsoid, tube, box, 'bevel-box': bevelBox } = modelTriangleCosts;
const fixedFields = JSON.stringify({
  schemaVersion, class: 'model', rig, animationProfile: 'seated-soft', allowedVehicles: vehicles,
  triangleBudget: maxTriangleBudget, unlock: null,
});

/** @typedef {'low' | 'medium' | 'high'} SkinPromptFreedom */
/** @typedef {'refine-face' | 'complete-body'} SkinRefineMode */

const freedomGuides = {
  low: {
    zh: '低自由度。请先以坐姿参考骨架定位躯干、四肢、手脚，并套用下方外部服饰/护具/鞋靴锚点完整做出外套层次、衣领、腰带扣、袖口、护肘护膝、袜口与双色鞋底鞋带（非 head 部件不少于 26 个）；再用 12–20 个薄 box 与细 tube 分层刻画五官与刘海/侧发/后发，绝不因画脸而删减外部细节，也绝不用两个黑点敷衍脸部。',
    en: 'Low freedom. Anchor torso, limbs, hands and shoes using the sitting reference rig AND the exterior outfit/guard/shoe templates below (at least 26 non-head parts total including collar, jacket panels, belt/buckle, cuffs, elbow/knee pads, socks and multi-part shoes); then spend 12–20 thin boxes and slim tubes on layered facial features plus bangs/side/back hair. Never strip exterior gear for the face, and never reduce the face to two plain dots.',
    caps: { ellipsoid: 2, tube: 12, box: 32, bevelBox: 8 },
  },
  medium: {
    zh: '中自由度。外部服饰与面部五官必须双双精美：在坐姿参考骨架上充分刻画衣领、外套前片、腰带、袖口、护肘/护膝、靴尖/鞋带等外部细节，同时给头部与分层五官（眼白+虹膜/瞳孔+高光、双眉、鼻、嘴、腮红、刘海与发束）留足 16–24 个图元。建议配额可在总面数和总图元上限内互换。',
    en: 'Medium freedom. Keep BOTH exterior styling and facial detail rich: build full layered clothing (collar, jacket panels, belt, cuffs, elbow/knee guards, boot toes/laces) on the sitting rig AND reserve 16–24 parts for layered facial features (sclera + iris/pupil + highlight, brows, nose, lips, blush, bangs and hair locks). Trade suggested slots within the total triangle and part caps.',
    caps: { ellipsoid: 4, tube: 16, box: 38, bevelBox: 12 },
  },
  high: {
    zh: '高自由度。自主组合比例和图元，建议把 ellipsoid 控制在 2–5 个以把面数留给 box、bevel-box 和 tube。必须同时兼顾高精度外部装备剪影（服饰分层、护具、鞋靴、标志配饰）与立体分层五官表情，使全身远景与面部特写两个视角都能一眼认出角色。',
    en: 'High freedom. Design proportions and combine primitives freely, keeping ellipsoids around 2–5 so triangles remain abundant for boxes, bevel-boxes and tubes. Deliver BOTH intricate exterior outfit/gear silhouettes (layered jacket, guards, detailed shoes, signature props) and expressive multi-layer facial features so the character reads cleanly in both full-body and face close-up views.',
    caps: null,
  },
};

/** @param {NonNullable<(typeof freedomGuides)[SkinPromptFreedom]['caps']>} caps */
function promptQuota(caps) {
  // Reserve inexpensive details so the shared budget covers both rich exterior gear and layered facial features.
  const boxes = Math.min(caps.box, maxModelParts, Math.floor(maxTriangleBudget / box));
  const tubes = Math.min(caps.tube, Math.max(0, maxModelParts - boxes), Math.floor((maxTriangleBudget - boxes * box) / tube));
  const details = boxes * box + tubes * tube;
  const bevelBoxes = Math.min(caps.bevelBox, Math.max(0, maxModelParts - boxes - tubes), Math.floor((maxTriangleBudget - details) / bevelBox));
  const ellipsoids = Math.min(
    caps.ellipsoid,
    Math.max(0, maxModelParts - boxes - tubes - bevelBoxes),
    Math.floor((maxTriangleBudget - details - bevelBoxes * bevelBox) / ellipsoid),
  );
  const cost = ellipsoids * ellipsoid + bevelBoxes * bevelBox + details;
  return { boxes, tubes, ellipsoids, bevelBoxes, cost };
}

/** @param {'zh' | 'en'} language @param {SkinPromptFreedom} freedom @returns {string} */
export function riderSkinPrompt(language, freedom) {
  const guide = freedomGuides[freedom];
  const quota = guide.caps ? promptQuota(guide.caps) : null;
  const designZh = quota
    ? `${guide.zh}\n- 建议配额为 ellipsoid ≤ ${quota.ellipsoids}、tube ≤ ${quota.tubes}、box ≤ ${quota.boxes}、bevel-box ≤ ${quota.bevelBoxes}。全部用满为 ${quota.cost} 个三角面（总图元上限 ${maxModelParts} 个）。`
    : guide.zh;
  const designEn = quota
    ? `${guide.en}\n- Suggested caps are ellipsoid ≤ ${quota.ellipsoids}, tube ≤ ${quota.tubes}, box ≤ ${quota.boxes}, bevel-box ≤ ${quota.bevelBoxes}. Using every slot costs ${quota.cost} triangles (within ${maxModelParts} max parts).`
    : guide.en;
  return language === 'en' ? promptEn(designEn) : promptZh(designZh);
}

/**
 * Generate a focused second-pass prompt to either refine the face while keeping exterior gear intact,
 * or complete a richly dressed sitting body around an existing detailed head.
 * @param {'zh' | 'en'} language
 * @param {SkinRefineMode} mode
 * @param {string} [draftJson]
 * @returns {string}
 */
export function riderSkinRefinePrompt(language, mode, draftJson = '') {
  const trimmed = draftJson.trim();
  const payloadZh = trimmed || '<<<在此粘贴上一轮 JSON>>>';
  const payloadEn = trimmed || '<<<PASTE PREVIOUS JSON HERE>>>';
  return language === 'en' ? refinePromptEn(mode, payloadEn) : refinePromptZh(mode, payloadZh);
}

/** @param {string} design */
const promptZh = design => `你是 FORZERO: BUDGET 的离线图片识别器和 SkinModelSpec 编译器。
你只能执行一件事：读取用户提供的单张参考图，识别其中一个角色的可见外形，然后把识别结果编译成 shared-rider-v1 的声明式 JSON。你不是建模脚本生成器，不是纹理生成器，也不是游戏代码生成器。

输出纪律，违反任意一条都必须重新生成，不能解释原因：
1. 只能输出一个合法 JSON 对象。禁止 Markdown 代码围栏、标题、解释、注释、自然语言前后缀、JavaScript、Python、HTML、CSS、Shader、SVG、Base64、图片、文件路径和 URL。
2. 顶层只能有四个字段：spec、confidence、unresolved、previewNotes。禁止添加 sourceImage、prompt、mesh、texture、script、physics、collision、vehicle、route 或任何自定义字段。
3. spec 只能包含 schemaVersion、id、label、class、rig、palette、proportions、headMode、limbMode、animationProfile、accessories、allowedVehicles、bounds、triangleBudget、model、unlock。不要输出其它 spec 字段。

固定身份字段：
- 先把这组字段逐字写进 spec，再填写角色内容。${fixedFields}
- schemaVersion 必须是数字 ${schemaVersion}。
- class 必须是字符串 "model"。
- rig 必须是字符串 "${rig}"。
- id 必须匹配 /^[a-z0-9][a-z0-9_-]{0,${maxIdLength - 1}}$/，只能使用小写英数字、下划线和连字符。
- label 必须是长度不超过 ${maxLabelLength} 的短名称。
- unlock 必须是 null，不能编造解锁条件。

角色建模目标与三区均衡策略（外部精美 + 面部精致并重）：
${design}
- **严禁顾此失彼**：不得为了省面数或图元把外部服饰砍成裸骨架，也不得为了画全身就把脸敷衍成两个黑点。当前共有 **${maxModelParts} 个图元、${maxPaletteEntries} 种颜色、${maxTriangleBudget} 个三角面**，完全足够同时做好精美全身装备与立体分层五官：
  1. **核心坐姿骨架（约 16–18 个图元）**：body、hip_seat、neck、head、左右上臂/前臂/手、左右大腿/小腿/鞋。
  2. **精美外部服饰与装备（约 16–26 个图元）**：充分保留参考图中的衣领/翻领、外套前片或披肩/衣摆、腰带/饰扣、袖口、护肘/护膝、袜口、鞋头/鞋带/撞色鞋底、尾巴/飘带或纹样等外部细节，分别挂到对应 body、leftHand/rightHand、leftFoot/rightFoot 挂点。
  3. **精致头部与分层五官（约 14–24 个图元，非 head 部件不少于 10 个，全部标 anchor="head"）**：必须用薄 box（12 面）或细 tube（40 面）分层做出眼白 + 虹膜/瞳孔 + 高光、双眉、鼻梁、嘴唇、腮红/面纹、耳廓以及前刘海/鬓角/后发/头饰。**禁止用 ellipsoid（288 面）画眼睛或小五官**。
- 思考顺序：先规划头/脸与发型的局部细节（确认不少于 10 个头部零件），再对照下方坐姿参考骨架落位身体、四肢与精美服饰/护具/鞋靴，最后核对总图元 ≤ ${maxModelParts} 与总三角面 ≤ ${maxTriangleBudget}。
- **头像 / 半身照补全规则**：若参考图是全身像，严格还原全身服饰与五官；若参考图只拍到头肩或半身，**头部与五官严格忠实参考图，未拍到的躯干、服饰、护具、鞋靴与完整四肢必须按参考图的画风、主辅色系补全为同样精美的完整骑行全身造型**（严禁只输出头或省略四肢），并将补全部位写入 unresolved。
- 不能用换色、头盔、背包或人类默认骑手代替角色本体。
- 非人类角色或头躯干相连角色必须使用 headMode="integrated"，普通拟人/人型角色可用 "separate"。有可见颈部时用 neck 部件表达，不得新增骨骼。
- limbMode 必须默认使用 "full"，不要使用 "hidden" 隐藏应当存在的四肢。
- animationProfile 必须是 "seated-soft"，不得改成其它动作配置。
- 不得自动添加安全帽或背包。accessories 中禁止 helmet 和 backpack，model.parts 的 id 也禁止包含 helmet 或 backpack。

palette 规则（**硬上限 ${maxPaletteEntries} 色，≥ ${maxPaletteEntries + 1} 个键会直接报错失败！**）：
- palette 必须是对象，最多 **${maxPaletteEntries}** 个键（键名匹配 /^[a-z][a-zA-Z0-9_-]{0,23}$/），**每个值必须是以 # 开头的 6 位 #RRGGBB 颜色（如 "#ffcc99"、"#ffffff"，绝不能漏写 # 号，禁止 3 位简写或透明度）**。
- model.parts 的每个 material 必须精确引用 palette 中已有的键，且声明的每个颜色都要在 parts 中使用。
- **合并同色避免超限**：纯白 #ffffff 共用于眼白、高光、白袜、白袖口、白护具条和鞋带（只写 1 个 "white" 键，不要拆成 "eyewhite"/"sock"/"pad_white"/"shoe_white"！）；深灰/黑只写 1 个 "dark" 键；同色系上衣/短裤尽量复用。推荐分配：肤色、腮红、white、dark、虹膜色、唇色、发色、发饰，加 5–7 个服饰护具鞋靴主副色，总数控制在 12–16 个键。

proportions 必须一次性提供以下全部 10 个字段（相对标准骑手的倍率）：前 9 项默认使用 1.00，**唯独 neckLengthScale 必须写在 0.04–0.22（默认 0.08，绝对不能填 1.00）**。为避免重复缩放错位，除非有明确理由，前 9 项保持 1.00：
- heightScale 0.94–1.06、bodyWidthScale 0.88–1.14、bodyDepthScale 0.88–1.14
- headWidthScale 0.90–1.12、headHeightScale 0.90–1.12（只额外影响 id 含 head 或 eye 的图元 z/y 尺寸）
- limbRadiusScale 0.85–1.12（只影响 tube 的 radius 和 radius2）
- handScale 0.85–1.15、footScale 0.85–1.15、neckWidthScale 0.88–1.14、neckLengthScale 0.04–0.22（默认 0.08，绝对不能填 1.00）

bounds 必须一次性提供 width、height、depth（分别限制在 0.76–1.10、1.42–1.92、0.60–0.96，且必须 ≥ 所有图元合并后的实际尺寸）。**建议直接填写 {"width": 1.04, "height": 1.80, "depth": 0.96}**。allowedVehicles 必须精确写成 ${JSON.stringify(vehicles)}。

标准坐姿骨架参考与面部三层贴面公式（全部单位为米，+X 朝车把正前方，+Y 向上，-Z 左侧，+Z 右侧）：
- 重要区分：**ellipsoid 的 size 是三个半径（半尺寸），box 和 bevel-box 的 size 是完整长宽高，tube 的 from/to 是两端点、radius/radius2 是半径**。
- 可直接复用的**标准坐姿骨架基线**（确保四肢精准握把与踩踏，在其上自由叠加袖口、护肘、外套、腰带、护膝、袜口与鞋带细节）：
  - body（ellipsoid, anchor="body"）: center=[-0.12, 1.22, 0], size=[0.155, 0.265, 0.17]
  - hip_seat（bevel-box, anchor="body"）: center=[-0.21, 1.01, 0], size=[0.24, 0.16, 0.28]
  - neck（tube, anchor="neck"）: from=[-0.02, 1.40, 0], to=[0.055, 1.52, 0], radius=0.055, radius2=0.048
  - head（ellipsoid, anchor="head"）: center=[0.08, 1.60, 0], size=[0.12, 0.145, 0.115]
  - 左/右手臂（anchor="leftHand" 一律用负 Z / "rightHand" 一律用正 Z）：上臂 tube from=[-0.06, 1.37, ±0.13] to=[0.16, 1.22, ±0.20] (r=0.058, r2=0.046)，前臂 tube from=[0.15, 1.22, ±0.20] to=[0.40, 1.06, ±0.23] (r=0.044, r2=0.032)，手 bevel-box center=[0.41, 1.055, ±0.23] size=[0.072, 0.046, 0.056]
  - 左/右腿脚（anchor="leftFoot" 一律用负 Z / "rightFoot" 一律用正 Z）：大腿 tube from=[-0.21, 1.01, ±0.10] to=[0.05, 0.76, ±0.135] (r=0.084, r2=0.058)，小腿 tube from=[0.05, 0.76, ±0.135] to=[-0.09, 0.56, ±0.142] (r=0.058, r2=0.040)，鞋 bevel-box center=[-0.07, 0.525, ±0.142] size=[0.17, 0.060, 0.086]
- 可直接叠加的**精美外部服饰与护具模板**（请按参考图配色调整并至少保留其中 10 项，确保非 head 部件总数 ≥ 26）：
  - 上衣拼肩/前襟 (bevel-box, body): center=[-0.07, 1.35, 0] size=[0.27, 0.12, 0.32]；拉链/前片 (box, body): center=[0.032, 1.24, 0] size=[0.024, 0.22, 0.022]；衣领左右 (box, body): center=[0.01, 1.425, ±0.055] size=[0.08, 0.045, 0.06]
  - 腰带与腰扣 (box, body): waist_belt center=[-0.16, 1.075, 0] size=[0.26, 0.040, 0.30]；belt_buckle center=[-0.02, 1.075, 0] size=[0.022, 0.044, 0.052]
  - 护肘与白条 (leftHand=-Z / rightHand=+Z): elbow_pad center=[0.15, 1.22, ±0.21] size=[0.082, 0.076, 0.088]；袖口 cuff tube from=[0.32, 1.11, ±0.22] to=[0.38, 1.07, ±0.228] r=0.046
  - 短裤裤脚 (leftFoot=-Z / rightFoot=+Z): tube from=[-0.21, 1.01, ±0.10] to=[-0.07, 0.87, ±0.12] r=0.092 r2=0.082；护膝 knee_pad (bevel-box): center=[0.065, 0.76, ±0.135] size=[0.088, 0.105, 0.11]
  - 袜口与双色鞋底/鞋带 (leftFoot=-Z / rightFoot=+Z): 袜子 tube from=[-0.02, 0.66, ±0.138] to=[-0.088, 0.56, ±0.142] r=0.052；鞋底 sole (box): center=[-0.068, 0.491, ±0.142] size=[0.178, 0.016, 0.090]；鞋带/鞋舌 (box): center=[-0.025, 0.556, ±0.142] size=[0.068, 0.014, 0.052]
- **脸部朝 +X 的三层贴面公式**（全部使用车辆绝对坐标，**面部/头发 y 必须围绕头心 hy=1.60 落在 1.45–1.84 米，绝不能省掉 hy 写成 0.008 或负数**；设 head 中心 [hx, hy, hz]、前半深 rx，以默认头 [0.08, 1.60, 0]、rx=0.12 为例）：
  - 底层（眼白/腮红）：\`x = hx + rx * 0.90\`（≈ 0.188），薄 box \`size[0]=0.015\`；例：左右眼白 y=1.608 (hy+0.008), z=±0.036, size=[0.015, 0.034, 0.036]；腮红 y=1.572 (hy-0.028), z=±0.058, size=[0.014, 0.016, 0.026]。
  - 中层（虹膜瞳孔/鼻梁/唇部）：\`x = hx + rx * 0.98\`（≈ 0.197），\`size[0]=0.014\`；例：虹膜/瞳孔 y=1.607 (hy+0.007), z=±0.033, size=[0.014, 0.028, 0.022]；鼻梁 tube from=[0.194, 1.605, 0] to=[0.210, 1.574, 0], radius=0.010, radius2=0.014；嘴部 y=1.546 (hy-0.054), z=0, size=[0.014, 0.014, 0.036]。
  - 表层（瞳孔高光/眉毛/睫毛/镜框）：\`x = hx + rx * 1.04\`（≈ 0.205），\`size[0]=0.010\`；例：高光 y=1.616 (hy+0.016), z=±0.025, size=[0.010, 0.010, 0.010]；眉毛 y=1.638 (hy+0.038), z=±0.037, size=[0.012, 0.010, 0.040]。
  - **完整立体发型（不得只用一个光球配额头方块，全部标 anchor="head"）**：头顶发冠 (bevel-box) center=[0.05, 1.69, 0] size=[0.22, 0.11, 0.24]、后脑头发 (bevel-box) center=[-0.03, 1.57, 0] size=[0.11, 0.22, 0.24]、左右侧发 (box/tube) center=[0.04, 1.57, ±0.118] size=[0.11, 0.19, 0.05]、左右前刘海 (box/tube) center=[0.175, 1.675, ±0.055] size=[0.045, 0.068, 0.092]（垂于眉上覆盖额头）、耳廓 center=[0.075, 1.59, ±0.115] size=[0.03, 0.045, 0.02]。

硬性几何包围盒校验（必须逐项满足）：
- body 中心必须落在 x=-0.35–0.15、y=1.05–1.30、z=-0.10–0.10。body 用 ellipsoid 时半径 x=0.15–0.27、y=0.21–0.35、z=0.14–0.29；用 box/bevel-box 时完整尺寸 x=0.30–0.54、y=0.42–0.70、z=0.28–0.58。
- head 中心必须落在 x=-0.05–0.20、y=1.45–1.72、z=-0.10–0.10。head 用 ellipsoid 时每轴半径 0.11–0.22；用 box/bevel-box 时每轴完整尺寸 0.22–0.44。旋转缩放后 head 包围盒最长边 ≤ 0.56 m。
- 所有图元合并后必须落在安全坐标盒内：
  - **x ∈ [-0.44, +0.45]**：背部衣摆、发辫、尾巴等后部部件的端点或外沿 **x 不得小于 -0.38**，手部可伸至 x ≈ 0.40–0.42。
  - **y ∈ [0.48, 1.84]**：鞋底 ≥ 0.48（注意 center.y - size.y/2 ≥ 0.48），头顶/耳朵/发饰顶面 ≤ 1.84。
  - **z ∈ [-0.45, +0.45]**：左右手臂/护具/饰物不超过 ±0.45。

model 规则：
- model.version 必须是数字 1。
- model.parts 必须是 2–${maxModelParts} 个对象，有且只能有一个 id="body" 和一个 id="head"。
- primitive 只能是 ellipsoid、tube、box、bevel-box（bevel-box 是全边倒角盒，size 与 box 一样用完整长宽高，适合护甲、衣摆、靴子、耳机和发饰）。
- 每个图元必须有唯一小写 id（/^[a-z][a-z0-9_-]{0,31}$/，不得重复，不得含 helmet 或 backpack）、primitive、material。
- ellipsoid、box、bevel-box 用 center、size 及可选 anchor、yaw、roll；tube 用 from、to、radius 及可选 radius2、anchor、yaw、roll。
- 所有坐标在 -2.5–2.5，ellipsoid 半径与 box 尺寸在 0.004–1.2，tube 半径在 0.004–0.45；yaw、roll 为有限弧度且 |值| ≤ 4π（先绕 z 轴 roll，再绕 y 轴 yaw）。
- anchor 只能是 body、head、neck、back、leftHand、rightHand、leftFoot、rightFoot。头部/五官/发型挂 head，左侧手臂/袖口/护肘挂 leftHand（负 Z），右侧挂 rightHand（正 Z），左侧腿/护膝/袜/鞋挂 leftFoot（负 Z），右侧挂 rightFoot（正 Z）。不要生成车架、车轮、道路或碰撞盒。

面数和配饰：
- 每个 ellipsoid 按 ${ellipsoid} 个三角面、tube 按 ${tube} 个、box 按 ${box} 个、bevel-box 按 ${bevelBox} 个计算。总三角面硬上限为 **${maxTriangleBudget}**，**triangleBudget 填写 ${maxTriangleBudget}**。
- accessories 最多 ${maxAccessories} 个，只能是 ${accessories.join('、')}。anchor 只能是 body、head、back、leftHand、rightHand，scale 只能是 0.5–1.5，color 只能是 #RRGGBB。

固定生成步骤（只在内部执行，不输出过程）：
A. 分析参考图风格、配色、服饰装备细节与面部五官特征；若为半身/头像，规划同风格的精美完整服饰与坐姿四肢补全方案。
B. 分配头部五官/发型零件（不少于 10 个非 head 部件，按 +X 三层贴面公式对齐）、坐姿骨架零件与外部服饰/护具/鞋靴零件。
C. 逐个检查：id 唯一且小写、palette 中声明的每个颜色均已在 model.parts 实际使用（总色数 ≤ ${maxPaletteEntries} 且均为 6 位 #RRGGBB）、非 head 部件不少于 26 个（包含服饰/护具/鞋靴）、anchor="head" 零件不少于 12 个、图元总数 ≤ ${maxModelParts}、总面数 ≤ ${maxTriangleBudget}、leftHand/leftFoot 为负 Z 且 rightHand/rightFoot 为正 Z、全部极值落在 x∈[-0.44,0.45], y∈[0.48,1.84], z∈[-0.45,0.45] 内、neckLengthScale ∈ [0.04, 0.22]。
D. 只输出一个合法 JSON 对象（顶层含 spec、confidence、unresolved、previewNotes），**unresolved 与 previewNotes 必须是字符串数组 \`["..."]\`（禁止写成单个字符串）**。`;

/** @param {string} design */
const promptEn = design => `Act as the offline image recogniser and SkinModelSpec compiler for FORZERO: BUDGET. Read one reference image, identify the visible shape of one character and compile it into declarative ${rig} JSON.

Output one valid JSON object. If any rule fails, regenerate the JSON without giving an explanation. Do not include Markdown code fences, headings, comments, prose outside JSON, code, shaders, SVG, Base64, images, paths or URLs.

- The top-level keys are spec, confidence, unresolved and previewNotes. Do not add any other keys.
- The spec keys are schemaVersion, id, label, class, rig, palette, proportions, headMode, limbMode, animationProfile, accessories, allowedVehicles, bounds, triangleBudget, model and unlock. Do not add any other keys.
- Set schemaVersion to ${schemaVersion}, class to "model", rig to "${rig}" and unlock to null. The id must match /^[a-z0-9][a-z0-9_-]{0,${maxIdLength - 1}}$/ and label must be ≤ ${maxLabelLength} chars.
- Copy these fixed fields into spec before filling in the character: ${fixedFields}

Design & Three-Zone Balance (Rich Exterior Gear AND Detailed Face):
${design}
- Never sacrifice exterior outfit/gear richness to afford a face, and never leave the face as two plain black dots to afford the body. With **${maxModelParts} parts, ${maxPaletteEntries} palette colours and ${maxTriangleBudget} triangles**, build ALL three zones cleanly:
  1. **Core sitting rig (~16–18 parts)**: body, hip_seat, neck, head, upper/lower arms & hands, thighs/shins & shoes.
  2. **Rich exterior outfit & gear (~16–26 parts)**: preserve collars/lapels, jacket panels/hem, belt/buckles, cuffs, elbow/knee guards, sock cuffs, two-tone shoe toe caps/soles/laces, tails/ribbons or emblems on the corresponding body/leftHand/rightHand/leftFoot/rightFoot anchors.
  3. **Detailed head & layered face (~14–24 parts, at least 10 non-head parts, all with anchor="head")**: use thin boxes (12 tris) and slim tubes (40 tris) for sclera + iris/pupil + eye highlight, eyebrows, nose bridge, lips, blush/markings, ears, bangs, side locks and back hair/headgear. **Do NOT use ellipsoids (288 tris) for eyes or tiny facial features.**
- Portrait / bust rule: if the reference shows a full body, capture both its full outfit detail and its face. If the reference shows only a head/bust, keep the head & face strictly faithful and **complete a matching, richly detailed cycling outfit, gear and full limbs** using the reference's palette and style (never omit body or limbs), noting the completed areas in unresolved.
- Do not substitute recolours, helmets, backpacks or the default rider for the character. Use headMode="integrated" for non-human/fused-neck characters or "separate" for humanoid characters. Always set limbMode="full" and animationProfile="seated-soft". No helmets or backpacks in accessories or part IDs.

Palette (HARD MAX ${maxPaletteEntries} keys matching /^[a-z][a-zA-Z0-9_-]{0,23}$/, 6-digit hex WITH leading # e.g. "#ffcc99", "#ffffff" — NEVER omit # and ≥ ${maxPaletteEntries + 1} keys fails validation!):
- Reuse shared colours instead of creating duplicate keys (e.g. share ONE "white" key for sclera, highlights, socks, cuffs, white pad stripes and laces, and ONE "dark" key for pupils/eyelashes/soles). Allocate ~6–8 keys to head/face and ~6–8 keys to exterior clothing, guards and shoes. Every part material must exist in palette and every palette key should be used.

Proportions (all 10 multipliers; keep the first 9 at 1.00 unless needed, and **ALWAYS set neckLengthScale in 0.04–0.22, default 0.08, NEVER 1.00**):
- heightScale 0.94–1.06, bodyWidthScale 0.88–1.14, bodyDepthScale 0.88–1.14, headWidthScale 0.90–1.12, headHeightScale 0.90–1.12, limbRadiusScale 0.85–1.12, handScale 0.85–1.15, footScale 0.85–1.15, neckWidthScale 0.88–1.14, neckLengthScale 0.04–0.22.

Bounds: provide width (0.76–1.10), height (1.42–1.92) and depth (0.60–0.96) ≥ actual combined size. **Recommended safe bounds: {"width": 1.04, "height": 1.80, "depth": 0.96}**. Set allowedVehicles to ${JSON.stringify(vehicles)}.

Sitting Reference Rig & 3-Layer Face Surface Formula (metres; +X forward toward handlebar, +Y up, -Z left, +Z right):
- Remember: **ellipsoid size = 3 RADII (half-extents); box / bevel-box size = 3 FULL dimensions; tube from/to = endpoints, radius/radius2 = radii**.
- Ready-to-use sitting rig anchor coordinates (add rich cuffs, guards, jacket layers, belts, socks and shoe details directly on top):
  - body (ellipsoid, anchor="body"): center=[-0.12, 1.22, 0], size=[0.155, 0.265, 0.17]
  - hip_seat (bevel-box, anchor="body"): center=[-0.21, 1.01, 0], size=[0.24, 0.16, 0.28]
  - neck (tube, anchor="neck"): from=[-0.02, 1.40, 0], to=[0.055, 1.52, 0], radius=0.055, radius2=0.048
  - head (ellipsoid, anchor="head"): center=[0.08, 1.60, 0], size=[0.12, 0.145, 0.115]
  - Left/Right arms (anchor="leftHand" ALWAYS negative Z / "rightHand" ALWAYS positive Z): upper arm tube [-0.06, 1.37, ±0.13] to [0.16, 1.22, ±0.20] (r=0.058, r2=0.046); forearm tube [0.15, 1.22, ±0.20] to [0.40, 1.06, ±0.23] (r=0.044, r2=0.032); hand bevel-box center=[0.41, 1.055, ±0.23], size=[0.072, 0.046, 0.056].
  - Left/Right legs (anchor="leftFoot" ALWAYS negative Z / "rightFoot" ALWAYS positive Z): thigh tube [-0.21, 1.01, ±0.10] to [0.05, 0.76, ±0.135] (r=0.084, r2=0.058); shin tube [0.05, 0.76, ±0.135] to [-0.09, 0.56, ±0.142] (r=0.058, r2=0.040); shoe bevel-box center=[-0.07, 0.525, ±0.142], size=[0.17, 0.060, 0.086].
- Ready-to-layer **Exterior Outfit & Guard Templates** (adjust colours/shapes to match the reference and keep at least 10 of these so non-head parts ≥ 26):
  - Jacket yoke (bevel-box, body): center=[-0.07, 1.35, 0], size=[0.27, 0.12, 0.32]; front zip/panel (box, body): center=[0.032, 1.24, 0], size=[0.024, 0.22, 0.022]; collars (box, body): center=[0.01, 1.425, ±0.055], size=[0.08, 0.045, 0.06].
  - Waist belt & buckle (box, body): center=[-0.16, 1.075, 0], size=[0.26, 0.040, 0.30]; buckle center=[-0.02, 1.075, 0], size=[0.022, 0.044, 0.052].
  - Elbow pads & sleeve cuffs (leftHand=-Z / rightHand=+Z): elbow_pad center=[0.15, 1.22, ±0.21], size=[0.082, 0.076, 0.088]; cuff tube [0.32, 1.11, ±0.22] to [0.38, 1.07, ±0.228] (r=0.046).
  - Shorts legs & knee pads (leftFoot=-Z / rightFoot=+Z): shorts tube [-0.21, 1.01, ±0.10] to [-0.07, 0.87, ±0.12] (r=0.092, r2=0.082); knee_pad bevel-box center=[0.065, 0.76, ±0.135], size=[0.088, 0.105, 0.11].
  - Socks, shoe soles & laces (leftFoot=-Z / rightFoot=+Z): sock tube [-0.02, 0.66, ±0.138] to [-0.088, 0.56, ±0.142] (r=0.052); sole box center=[-0.068, 0.491, ±0.142], size=[0.178, 0.016, 0.090]; laces box center=[-0.025, 0.556, ±0.142], size=[0.068, 0.014, 0.052].
- **+X 3-Layer Face Formula** (ALL coordinates are vehicle-space metres; **facial/hair y MUST sit around head center hy=1.60, i.e. 1.45–1.84 m — NEVER omit hy and write 0.008!** For head center [hx, hy, hz] and front half-depth rx, e.g. [0.08, 1.60, 0], rx=0.12):
  - Back layer (sclera, blush): \`x = hx + rx * 0.90\` (~0.188), thin box \`size[0]=0.015\` (sclera y=1.608 [hy+0.008], z=±0.036, size=[0.015, 0.034, 0.036]; blush y=1.572 [hy-0.028], z=±0.058, size=[0.014, 0.016, 0.026]).
  - Mid layer (iris/pupil, nose, lips): \`x = hx + rx * 0.98\` (~0.197), \`size[0]=0.014\` (iris y=1.607 [hy+0.007], z=±0.033, size=[0.014, 0.028, 0.022]; nose tube from [0.194, 1.605, 0] to [0.210, 1.574, 0], r=0.010, r2=0.014; mouth y=1.546 [hy-0.054], z=0, size=[0.014, 0.014, 0.036]).
  - Front layer (eye highlights, eyebrows, lashes, glasses): \`x = hx + rx * 1.04\` (~0.205), \`size[0]=0.010\` (highlights y=1.616 [hy+0.016], z=±0.025, size=[0.010, 0.010, 0.010]; brows y=1.638 [hy+0.038], z=±0.037, size=[0.012, 0.010, 0.040]).
  - **Full Hair & Ears (all anchor="head"; never use only a bald sphere + tiny square)**: crown bevel-box center=[0.05, 1.69, 0] size=[0.22, 0.11, 0.24], back bevel-box center=[-0.03, 1.57, 0] size=[0.11, 0.22, 0.24], side locks center=[0.04, 1.57, ±0.118] size=[0.11, 0.19, 0.05], bangs center=[0.175, 1.675, ±0.055] size=[0.045, 0.068, 0.092] framing the forehead above the brows, ears at [0.075, 1.59, ±0.115] size=[0.03, 0.045, 0.02].

Hard Bounds & Safe Coordinate Box (must pass every check):
- body center in x [-0.35, 0.15], y [1.05, 1.30], z [-0.10, 0.10]; ellipsoid radii x [0.15, 0.27], y [0.21, 0.35], z [0.14, 0.29] (box full size x [0.30, 0.54], y [0.42, 0.70], z [0.28, 0.58]).
- head center in x [-0.05, 0.20], y [1.45, 1.72], z [-0.10, 0.10]; ellipsoid radii [0.11, 0.22] per axis (box full size [0.22, 0.44]); rotated/scaled longest head edge ≤ 0.56 m.
- Keep ALL scaled/rotated parts inside **x ∈ [-0.44, +0.45]** (rear capes/hair/tails must stay at x ≥ -0.38; hands reach x ≈ 0.41), **y ∈ [0.48, 1.84]** (shoe soles ≥ 0.48, hair/ears ≤ 1.84), **z ∈ [-0.45, +0.45]**.

Model & Budget:
- Set model.version to 1 and provide 2–${maxModelParts} unique lowercase IDs matching /^[a-z][a-z0-9_-]{0,31}$/ (no helmet or backpack), with exactly one id="body" and one id="head".
- Primitives: ellipsoid, tube, box, bevel-box (bevel-box has chamfered edges and full size like box). Coordinates in [-2.5, 2.5], box/ellipsoid size in [0.004, 1.2], tube radius/radius2 in [0.004, 0.45], finite yaw/roll radians with |angle| ≤ 4π (roll around Z first, then yaw around Y).
- Allowed anchors: body, head, neck, back, leftHand, rightHand, leftFoot, rightFoot. Tag left/right arms, cuffs & elbow guards with anchor="leftHand"/"rightHand", and left/right legs, knee guards, socks & shoes with anchor="leftFoot"/"rightFoot". Do not generate bicycle frames, wheels, roads or scenery.
- Budget each ellipsoid at ${ellipsoid} triangles, tube at ${tube}, box at ${box} and bevel-box at ${bevelBox}. Hard maximum total is **${maxTriangleBudget}**. **Set "triangleBudget": ${maxTriangleBudget}**.
- Allow at most ${maxAccessories} accessories from ${accessories.join(', ')} (anchors: body, head, back, leftHand, rightHand; scale 0.5–1.5; #RRGGBB).
- unresolved (array of strings, ≤ ${maxUnresolvedEntries}), previewNotes (array of short strings, ≤ ${maxUnresolvedEntries} — NEVER a single string), confidence (0–1). Verify every palette key is actually used, non-head parts ≥ 26, head details ≥ 12, and leftHand/leftFoot use negative Z while rightHand/rightFoot use positive Z. Return ONLY the final validated JSON.`;

/** @param {SkinRefineMode} mode @param {string} payload */
const refinePromptZh = (mode, payload) => {
  const goal = mode === 'refine-face'
    ? `本次任务：**保留现有精美外部造型，全面精修头部与面部五官**。
1. **完整保留外部造型（严禁删减）**：将草稿中所有 \`body\`、\`hip_seat\`、\`neck\`、四肢、手脚以及衣领、外套、腰带、护肘/护膝、鞋靴/鞋带等非头部细节 100% 原样保留（仅修正明显越界或报错字段）。
2. **精修头部与分层五官（anchor="head"，至少 12 个零件）**：利用现有 ${maxModelParts} 个图元、${maxPaletteEntries} 种颜色、${maxTriangleBudget} 个三角面的预算，雕出分层五官（眼白 + 虹膜/瞳孔 + 高光、双眉、鼻梁、嘴唇、腮红/面纹、耳廓）与完整发型（发冠、前刘海、左右侧发、后发与头饰）。
3. **必须按草稿实际 head 坐标计算 +X 贴面位置（严禁埋进头内！）**：
   - 先读取草稿 \`head\` 的 \`center=[hx, hy, hz]\` 和 \`size=[sx, sy, sz]\`（若 \`head\` 是 ellipsoid 则 \`rx=sx, rz=sz\`；若是 box/bevel-box 则 \`rx=sx/2, rz=sz/2\`），前端表面在 \`headFront = hx + rx\`。
   - 底层眼白/腮红 \`x = hx + rx * 0.90\`；中层虹膜/鼻/嘴 \`x = hx + rx * 0.98\`；表层高光/眉睫 \`x = hx + rx * 1.04\`；左右耳廓 \`z = ±(rz * 0.95)\`。
   - **算术示例**：若草稿 \`head\` 为 \`ellipsoid center=[0.025, 1.60, 0], size=[0.132, 0.15, 0.123]\`，则 \`headFront = 0.025 + 0.132 = 0.157\`，因此眼白必须在 \`x ≈ 0.025 + 0.119 = 0.144\`、虹膜/鼻/嘴 \`x ≈ 0.154\`、高光/眉 \`x ≈ 0.162\`（**绝对不能填 0.084 或 0.090，否则五官会彻底埋进头球内部看不见！**）。五官一律用薄 box（12 面）或细 tube（40 面），禁止用 ellipsoid（288 面）画眼睛。`
    : `本次任务：**保留现有精致头脸，补全同样精美的完整全身服饰与坐姿四肢**。
1. **完整保留头脸细节**：将草稿中的 \`head\` 与所有 \`anchor="head"\` 的五官、发型与头饰 100% 原样保留（若缺少前刘海或侧发可按同风格补全）。
2. **补全精美全身与服饰（非 head 部件不少于 26 个）**：按头部画风与配色，用坐姿基准锚点补齐 \`body\`、\`hip_seat\`、\`neck\`、左右手臂+手、左右腿+鞋，**并同步加上衣拼肩/衣领、腰带扣、袖口、护肘、短裤裤脚、护膝、袜口与鞋底/鞋带撞色等至少 10 个外部服饰细节**。
3. **严格遵守左右 ±Z 方向**：**所有 \`anchor="leftHand"\` 和 \`anchor="leftFoot"\` 的部件必须使用负 Z（如 \`-0.13\` 至 \`-0.23\`）；所有 \`anchor="rightHand"\` 和 \`anchor="rightFoot"\` 的部件必须使用正 Z（如 \`+0.13\` 至 \`+0.23\`）**，绝不能左右反号。`;

  return `你是 FORZERO: BUDGET 的 SkinModelSpec JSON 二段精修编译器。
请基于下方已有 JSON 草稿（如有参考图请一并对照），在严格满足 shared-rider-v1 全部校验规则的前提下完成本次定向精修，只输出一个最终合法 JSON 对象（禁止 Markdown 代码围栏、注释或额外文字）。

${goal}

必须同时满足的硬约束：
- 顶层仅含 spec、confidence、unresolved、previewNotes，**unresolved 与 previewNotes 必须是字符串数组 \`["..."]\`**；spec 含 schemaVersion(${schemaVersion})、class("model")、rig("${rig}")、animationProfile("seated-soft")、allowedVehicles(${JSON.stringify(vehicles)})、triangleBudget(${maxTriangleBudget})、unlock(null) 及其余标准字段。
- palette 最多 ${maxPaletteEntries} 个 6 位 #RRGGBB 颜色且所有颜色均需被使用；model.parts 总数 2–${maxModelParts}，id 唯一小写且含恰好一个 "body" 和一个 "head"，禁止 helmet/backpack；总三角面 ≤ ${maxTriangleBudget}（ellipsoid=${ellipsoid}、tube=${tube}、box=${box}、bevel-box=${bevelBox}）。
- proportions 中 neckLengthScale 必须写在 0.04–0.22（默认 0.08，绝不能填 1.00）；bounds 建议 {"width": 1.04, "height": 1.80, "depth": 0.96}。
- 全部图元落在安全坐标盒：x ∈ [-0.44, +0.45]（背部/发尾端点 ≥ -0.38），y ∈ [0.48, 1.84]（鞋底 ≥ 0.48，头顶 ≤ 1.84），z ∈ [-0.45, +0.45]。
- 坐姿基准与外部服饰参考锚点（左侧 -Z / 右侧 +Z）：
  - body center=[-0.12, 1.22, 0] size=[0.155, 0.265, 0.17]；hip_seat center=[-0.21, 1.01, 0] size=[0.24, 0.16, 0.28]；neck [-0.02, 1.40, 0]→[0.055, 1.52, 0]；head [0.08, 1.60, 0] size=[0.12, 0.145, 0.115]
  - 手臂：上臂 [-0.06, 1.37, ±0.13]→[0.16, 1.22, ±0.20]、前臂 [0.15, 1.22, ±0.20]→[0.40, 1.06, ±0.23]、手 [0.41, 1.055, ±0.23]；护肘 [0.15, 1.22, ±0.21]、袖口 [0.32, 1.11, ±0.22]→[0.38, 1.07, ±0.228]
  - 腿脚：大腿 [-0.21, 1.01, ±0.10]→[0.05, 0.76, ±0.135]、小腿 [0.05, 0.76, ±0.135]→[-0.09, 0.56, ±0.142]、鞋 [-0.07, 0.525, ±0.142]；护膝 [0.065, 0.76, ±0.135]、鞋底 [-0.068, 0.491, ±0.142]、鞋带 [-0.025, 0.556, ±0.142]
  - 上身服饰：拼肩 [-0.07, 1.35, 0]、前襟 [0.032, 1.24, 0]、衣领 [0.01, 1.425, ±0.055]、腰带 [-0.16, 1.075, 0]、腰扣 [-0.02, 1.075, 0]

待精修的上一轮 JSON：
${payload}`;
};

/** @param {SkinRefineMode} mode @param {string} payload */
const refinePromptEn = (mode, payload) => {
  const goal = mode === 'refine-face'
    ? `Task: **Keep ALL existing exterior outfit & gear intact, and upgrade the head & layered facial features**.
1. **Preserve exterior richness**: keep every \`body\`, \`hip_seat\`, \`neck\`, limb, hand, shoe, collar, jacket panel, belt, guard and shoe detail from the draft untouched (fix only invalid bounds/syntax if present).
2. **Upgrade the face & hair (anchor="head", at least 12 parts)**: using the ${maxModelParts}-part, ${maxPaletteEntries}-colour, ${maxTriangleBudget}-triangle budget, add layered features (sclera + iris/pupil + highlight, eyebrows, nose bridge, lips, blush, ears) plus full hair (crown, bangs, side locks, back hair).
3. **Compute +X offsets from the draft's ACTUAL head geometry (NEVER bury features inside the head!)**:
   - Read the draft's \`head.center=[hx, hy, hz]\` and \`head.size=[sx, sy, sz]\` (for ellipsoid \`rx=sx, rz=sz\`; for box/bevel-box \`rx=sx/2, rz=sz/2\`). The front face surface is \`headFront = hx + rx\`.
   - Place back layer (sclera/blush) at \`x = hx + rx * 0.90\`, mid layer (iris/nose/mouth) at \`x = hx + rx * 0.98\`, front layer (highlights/brows) at \`x = hx + rx * 1.04\`, ears at \`z = ±(rz * 0.95)\`.
   - **Worked example**: if draft \`head\` is \`ellipsoid center=[0.025, 1.60, 0], size=[0.132, 0.15, 0.123]\`, then \`headFront = 0.025 + 0.132 = 0.157\`, so sclera MUST be at \`x ≈ 0.144\`, iris/nose/mouth at \`x ≈ 0.154\`, highlights/brows at \`x ≈ 0.162\` (never put them at 0.084!). Use thin boxes (12 tris) or slim tubes (40 tris), never ellipsoids (288 tris) for eyes.`
    : `Task: **Keep the existing detailed head & face intact, and complete a matching, richly dressed sitting cycling body**.
1. **Preserve head & face**: keep \`head\` and every \`anchor="head"\` facial/hair part untouched (add bangs/side hair only if missing).
2. **Complete a rich exterior body (at least 26 non-head parts)**: matching the head's palette and style, add \`body\`, \`hip_seat\`, \`neck\`, two-segment arms + hands, two-segment legs + shoes, **plus at least 10 rich exterior details (jacket yoke/collar, front zip, belt & buckle, cuffs, elbow/knee pads, shorts cuffs, socks and two-tone shoe soles/laces)**.
3. **Strict ±Z sign rule**: **ALL \`anchor="leftHand"\` and \`anchor="leftFoot"\` parts MUST use negative Z (e.g. -0.13 to -0.23); ALL \`anchor="rightHand"\` and \`anchor="rightFoot"\` parts MUST use positive Z (e.g. +0.13 to +0.23). Never swap left/right Z signs.**`;

  return `Act as the second-pass SkinModelSpec JSON refiner for FORZERO: BUDGET.
Using the JSON draft below (and the reference image if provided), perform the targeted refinement while satisfying all ${rig} validation rules. Output ONLY one valid JSON object (no Markdown fences, comments or prose).

${goal}

Hard constraints:
- Top-level keys: spec, confidence, unresolved (string array), previewNotes (string array — NEVER a single string). Fixed spec fields: schemaVersion=${schemaVersion}, class="model", rig="${rig}", animationProfile="seated-soft", allowedVehicles=${JSON.stringify(vehicles)}, triangleBudget=${maxTriangleBudget}, unlock=null.
- Palette ≤ ${maxPaletteEntries} 6-digit #RRGGBB entries (use every declared key); model.parts 2–${maxModelParts} unique lowercase IDs (no helmet/backpack, exactly one "body" and one "head"); total triangles ≤ ${maxTriangleBudget} (ellipsoid=${ellipsoid}, tube=${tube}, box=${box}, bevel-box=${bevelBox}).
- Set neckLengthScale within 0.04–0.22 (default 0.08, NEVER 1.00); recommended bounds {"width": 1.04, "height": 1.80, "depth": 0.96}.
- Keep ALL scaled/rotated parts inside x ∈ [-0.44, +0.45] (rear capes/tails ≥ -0.38), y ∈ [0.48, 1.84], z ∈ [-0.45, +0.45].
- Sitting rig & exterior anchor templates (left = -Z, right = +Z):
  - body [-0.12, 1.22, 0] size=[0.155, 0.265, 0.17]; hip_seat [-0.21, 1.01, 0] size=[0.24, 0.16, 0.28]; neck [-0.02, 1.40, 0]→[0.055, 1.52, 0]; head [0.08, 1.60, 0] size=[0.12, 0.145, 0.115].
  - Arms: upper [-0.06, 1.37, ±0.13]→[0.16, 1.22, ±0.20], forearm [0.15, 1.22, ±0.20]→[0.40, 1.06, ±0.23], hand [0.41, 1.055, ±0.23]; elbow_pad [0.15, 1.22, ±0.21], cuff [0.32, 1.11, ±0.22]→[0.38, 1.07, ±0.228].
  - Legs: thigh [-0.21, 1.01, ±0.10]→[0.05, 0.76, ±0.135], shin [0.05, 0.76, ±0.135]→[-0.09, 0.56, ±0.142], shoe [-0.07, 0.525, ±0.142]; knee_pad [0.065, 0.76, ±0.135], sole [-0.068, 0.491, ±0.142], laces [-0.025, 0.556, ±0.142].
  - Torso outfit: yoke [-0.07, 1.35, 0], front zip [0.032, 1.24, 0], collars [0.01, 1.425, ±0.055], belt [-0.16, 1.075, 0], buckle [-0.02, 1.075, 0].

Previous JSON draft to refine:
${payload}`;
};
