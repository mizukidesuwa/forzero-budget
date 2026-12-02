// @ts-check
import sharedRules from './shared-rules.cjs';

const {
  schemaVersion, rig, maxTriangleBudget, maxLabelLength, maxIdLength, maxPaletteEntries, maxAccessories,
  maxUnresolvedEntries, modelTriangleCosts, accessories, vehicles,
} = sharedRules.SKIN_CONSTANTS;
const { ellipsoid, tube, box, 'bevel-box': bevelBox } = modelTriangleCosts;
const fixedFields = JSON.stringify({
  schemaVersion, class: 'model', rig, animationProfile: 'seated-soft', allowedVehicles: vehicles,
  triangleBudget: maxTriangleBudget, unlock: null,
});

/** @typedef {'low' | 'medium' | 'high'} SkinPromptFreedom */

const freedomGuides = {
  low: {
    zh: '低自由度。每个主体用一个大图元，矩形头壳可直接用倒角盒。可见的每条手臂或腿各用两段相接的细管。优先用小盒保留脸部明暗、标志色和清晰的脚尖，重复装饰可以省略。',
    en: 'Low freedom. Use one large primitive for each core mass and a bevel-box for a rounded rectangular shell. Give each visible arm or leg two joined tubes. Reserve small boxes for face contrast, signature accents and readable toes. Omit repeated decoration first.',
    caps: { ellipsoid: 2, tube: 8, box: 10, bevelBox: 3 },
  },
  medium: {
    zh: '中自由度。先做可辨认的头和躯干轮廓，再用两段管连接肘膝。用倒角盒做头壳、护板或靴尖，让颜色分块和轮廓服务于角色。建议配额可在总面数和 32 个图元内互换。',
    en: 'Medium freedom. Establish a recognisable head and torso silhouette, then connect elbows and knees with paired tubes. Use bevel-boxes for shells, armour or boot toes and use the reference’s distinctive colour blocks. Trade suggested slots within the overall triangle and 32-part limits.',
    caps: { ellipsoid: 6, tube: 8, box: 14, bevelBox: 4 },
  },
  high: {
    zh: '高自由度。自主组合比例和图元。优先把面数花在剪影和关键表面，从正面和侧面都应认得角色。在添加小件前给可见关节和主要附属轮廓预留图元。',
    en: 'High freedom. Design proportions and combine primitives freely. Spend triangles on the silhouette and signature surfaces so the character reads from the front and the side. Reserve parts for visible joints and major appendages before adding small details.',
    caps: null,
  },
};

/** @param {NonNullable<(typeof freedomGuides)[SkinPromptFreedom]['caps']>} caps */
function promptQuota(caps) {
  // Reserve inexpensive details so a smaller shared budget can still describe a whole rider.
  const boxes = Math.min(caps.box, Math.floor(maxTriangleBudget / box));
  const tubes = Math.min(caps.tube, Math.floor((maxTriangleBudget - boxes * box) / tube));
  const details = boxes * box + tubes * tube;
  const bevelBoxes = Math.min(caps.bevelBox, Math.floor((maxTriangleBudget - details) / bevelBox));
  const ellipsoids = Math.min(caps.ellipsoid, Math.floor((maxTriangleBudget - details - bevelBoxes * bevelBox) / ellipsoid));
  const cost = ellipsoids * ellipsoid + bevelBoxes * bevelBox + details;
  return { boxes, tubes, ellipsoids, bevelBoxes, cost };
}

/** @param {'zh' | 'en'} language @param {SkinPromptFreedom} freedom @returns {string} */
export function riderSkinPrompt(language, freedom) {
  const guide = freedomGuides[freedom];
  const quota = guide.caps ? promptQuota(guide.caps) : null;
  const designZh = quota
    ? `${guide.zh}\n- 建议配额为 ellipsoid ≤ ${quota.ellipsoids}、tube ≤ ${quota.tubes}、box ≤ ${quota.boxes}、bevel-box ≤ ${quota.bevelBoxes}。全部用满为 ${quota.cost} 个三角面。`
    : guide.zh;
  const designEn = quota
    ? `${guide.en}\n- Suggested caps are ellipsoid ≤ ${quota.ellipsoids}, tube ≤ ${quota.tubes}, box ≤ ${quota.boxes}, bevel-box ≤ ${quota.bevelBoxes}. Using every slot costs ${quota.cost} triangles.`
    : guide.en;
  return language === 'en' ? promptEn(designEn) : promptZh(designZh);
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

角色建模目标：
${design}
- 必须表达完整、可辨认的角色本体。主体轮廓、头部、躯干连接，以及图中可见的四肢和主要附属轮廓必须写入 model.parts。眼睛等小细节可以写入 model.parts，也可以使用白名单 accessory。
- 不能用换色、衣服、头盔、背包、单个配饰或人类默认骑手代替角色本体。
- 非人类角色或头躯干相连角色必须使用 headMode="integrated"。有可见颈部时用 neck 部件和 neckWidthScale、neckLengthScale 表达，不得新增骨骼。
- limbMode 默认使用 "full"。只有参考图确实无法判断四肢时才使用 "simplified"，不要使用 "hidden" 隐藏应当存在的部位。
- animationProfile 必须是 "seated-soft"，不得改成其它动作配置。
- 不得自动添加安全帽或背包。accessories 中禁止 helmet 和 backpack，model.parts 的 id 也禁止包含 helmet 或 backpack。

palette 规则：
- palette 必须是对象，最多 ${maxPaletteEntries} 个键。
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

bounds 必须一次性提供 width、height、depth，单位是米，分别限制在 0.76–1.10、1.42–1.92、0.60–0.96，且必须大于等于所有图元合并后的实际尺寸。为避免在写 model.parts 前估小导致报错，**建议直接填写 {"width": 1.04, "height": 1.80, "depth": 0.96}**。allowedVehicles 必须精确写成 ${JSON.stringify(vehicles)}。

坐标和尺寸的唯一含义：
- 全部数值单位都是米。座位髋部参考点是 hip=[-0.222,0.990,0]。坐标直接使用车身基准，避免重复叠加髋部偏移。
- x 正方向朝车把，y 正方向向上，z 正方向朝骑手一侧，左右使用 ±z。车把参考点约为 [0.43,1.052,±0.238]。
- center 是图元中心。ellipsoid 的 size 是三个半径，不是直径；box 的 size 是完整长宽高，不是半尺寸；tube 的 from/to 是两端点，radius 和 radius2 是实际半径。
- body 中心必须落在 x=-0.35–0.15、y=1.05–1.30、z=-0.10–0.10。body 使用 ellipsoid 时每轴半径必须为 x=0.15–0.27、y=0.21–0.35、z=0.14–0.29，使用 box 时每轴完整尺寸必须为 x=0.30–0.54、y=0.42–0.70、z=0.28–0.58。
- head 中心必须落在 x=-0.05–0.20、y=1.45–1.72、z=-0.10–0.10。head 使用 ellipsoid 时每轴半径必须为 0.11–0.22，使用 box 时每轴完整尺寸必须为 0.22–0.44。
- head 缩放、旋转后，沿 x、y、z 三轴测得的包围盒边长最大为 0.56 米。默认倍率下，圆头 size=[0.20,0.20,0.20] 且 roll=0.05 时，最大边长仍为 0.40 米。
- 四肢和颈部 tube 的 radius、radius2 推荐 0.025–0.11，手脚图元的实际尺寸推荐 0.04–0.20。不要使用接近全局上限的尺寸。
- 所有图元缩放、旋转后必须严格满足以下**安全坐标盒**（含每个图元的实际包围盒），即可一次性通过外包络和 hip 偏移校验：
  - **x 总包络必须在 [-0.44, +0.45]**：特别注意尾巴或背部部件的端点 x **不得小于 -0.38**（半径 ≤ 0.06），手部可伸至车把 x ≈ 0.40–0.42（半尺寸 ≤ 0.03），这样 maxX - minX ≤ 0.89 ≤ 0.96 且相对 hip=[-0.222,0.990,0] 的 x 偏移 ≤ 0.68 ≤ 0.76。
  - **y 总包络必须在 [0.48, 1.84]**：脚部底面 ≤ 0.62、头顶/耳朵顶面 ≥ 1.74，确保总高度在 1.12–1.36 米（稳落 1.08–1.90 米内，且相对 hip 的 y 偏移 ≤ 0.85 ≤ 1.80×0.75）。
  - **z 总包络必须在 [-0.45, +0.45]**：手臂或躯干左右至少伸到 ±0.22，确保总宽度在 0.44–0.90 米（稳落 0.40–1.10 米内，且 |z| ≤ 0.45 ≤ 1.04×0.72）。
- 若未直接采用上面的安全 bounds 推荐值，则在输出前必须计算全部图元极值，确保 actualDepth ∈ [0.45, 0.96]、actualHeight ∈ [1.08, 1.90]、actualWidth ∈ [0.40, 1.10]，且 bounds 三轴均 ≥ actual 并落在 [0.76–1.10, 1.42–1.92, 0.60–0.96] 内；同时相对 hip 偏移满足 x ≤ max(bounds.depth×0.72, 0.76)、y ≤ bounds.height×0.75、|z| ≤ bounds.width×0.72。

model 规则：
- model.version 必须是数字 1。
- model.parts 必须是 2–32 个对象，必须有且只能有一个 id="body" 和一个 id="head"。body 表示主体质量，head 表示头部质量，不能把它们省略或改名。
- primitive 可以是 ellipsoid、tube、box、bevel-box。bevel-box 是全边倒角盒，size 与 box 一样使用完整长宽高，尤其适合头壳、护板和靴子。
- 每个图元必须有唯一小写 id、primitive、material。id 必须匹配 /^[a-z][a-z0-9_-]{0,31}$/，不得重复，且不得包含 helmet 或 backpack。
- ellipsoid、box 和 bevel-box 使用 center、size 及可选 anchor、yaw、roll。tube 使用 from、to、radius 及可选 radius2、anchor、yaw、roll。
- center、size、from、to 都必须是恰好三个数字的数组。所有局部坐标每轴必须在 -2.5–2.5，ellipsoid 半径和 box 尺寸每轴必须在 0.004–1.2，radius 和 radius2 必须在 0.004–0.45。实际生成尺寸还必须满足上面的部位推荐范围和最终外包络范围。
- yaw、roll 使用弧度，必须是有限数字，绝对值不能超过 4π。ellipsoid 和 box 先绕 z 轴旋转 roll，再绕 y 轴旋转 yaw。不得使用 NaN、Infinity、字符串数字或数学表达式。
- anchor 只能是 body、head、neck、back、leftHand、rightHand、leftFoot、rightFoot。身体部件应挂到合理挂点，不能发明新挂点。左右手臂与手部部件请优先标 anchor="leftHand"/"rightHand"，左右腿与脚部部件请优先标 anchor="leftFoot"/"rightFoot"，游戏会自动联动车把转向与踩踏动画；无四肢角色可不标这些挂点，不会强行拉伸。
- 静态正脸朝 +X，左侧肢体用负 Z，右侧用正 Z。同一侧的肩甲、手套或靴尖沿用对应肢体的挂点。相邻关节端点接齐，面罩、眼睛和外壳留出少量层次以避免面重叠闪烁。
- 身体原点接近座位髋部，车辆把手参考位置约为 [0.43, 1.052, ±0.238]。手臂和手部可以合法延伸到该把手参考点，不要为了贴近髋部而截断手臂。不要生成车架、车轮、道路、碰撞盒或场景。

面数和配饰：
- 每个 ellipsoid 按 ${ellipsoid} 个三角面、tube 按 ${tube} 个、box 按 ${box} 个、bevel-box 按 ${bevelBox} 个计算。总三角面硬上限为 **${maxTriangleBudget}**。
- **triangleBudget 填写 ${maxTriangleBudget}**。
- accessories 最多 ${maxAccessories} 个，只能是 ${accessories.join('、')}。anchor 只能是 body、head、back、leftHand、rightHand，scale 只能是 0.5–1.5，color 只能是 #RRGGBB。

固定生成步骤，只按此顺序执行：
A. 只识别参考图中的一个角色，不猜测图片外内容。
B. 标出主体、头部、连接部位和所有可见四肢或附属轮廓。
C. 按所选档位的造型建议和安全坐标盒编写每个部位。
D. 填满全部固定字段，按实际图元复核尺寸和总三角面数，逐项检查挂点、材质引用和唯一 id。
E. 检查没有 helmet、backpack、车辆、碰撞、路线、脚本、纹理和未知字段。
F. 只输出最终 JSON，不输出草稿，不输出自检过程。

图片无法确认的背面、关节或动作必须写入 unresolved 字符串数组，最多 ${maxUnresolvedEntries} 项。previewNotes 最多 ${maxUnresolvedEntries} 项且只能是简短预览备注。confidence 必须是 0–1 的数字。任何检查失败都必须修正 JSON 后再输出，不能用解释代替字段。`;

/** @param {string} design */
const promptEn = design => `Act as the offline image recogniser and SkinModelSpec compiler for FORZERO: BUDGET. Read one reference image, identify the visible shape of one character and compile it into declarative ${rig} JSON.

Output one valid JSON object. If any rule fails, regenerate the JSON without giving an explanation. Do not include Markdown code fences, headings, comments, prose outside JSON, code, shaders, SVG, Base64, images, paths or URLs.

- The top-level keys are spec, confidence, unresolved and previewNotes. Do not add any other keys.
- The spec keys are schemaVersion, id, label, class, rig, palette, proportions, headMode, limbMode, animationProfile, accessories, allowedVehicles, bounds, triangleBudget, model and unlock. Do not add any other keys.
- Set schemaVersion to the number ${schemaVersion}, class to "model", rig to "${rig}" and unlock to null. The id must match /^[a-z0-9][a-z0-9_-]{0,${maxIdLength - 1}}$/ and the label must be at most ${maxLabelLength} characters.
- Copy these fixed fields into spec before filling in the character. ${fixedFields}

${design}

Represent the complete, recognisable character using model.parts. Include the head, torso and their connection, visible limbs and major appendages. Eyes and other small details can be parts or allowed accessories. Do not substitute recolours, clothing, accessories or the default rider for the character. For a non-human rider or an integrated head and torso, use headMode="integrated". Model a visible neck with a neck part and the neckWidthScale and neckLengthScale fields, without adding bones. Use limbMode="full" unless limbs cannot be inferred, in which case use "simplified". Do not hide limbs that are present. Set animationProfile to "seated-soft". No helmets or backpacks in accessories or part IDs.

Palette: use at most ${maxPaletteEntries} keys matching /^[a-z][a-zA-Z0-9_-]{0,23}$/ and #RRGGBB colours. All parts must reference an existing palette key. No gradients, transparency, textures, material scripts or paths.

Proportions: provide all 10 fields below as multipliers relative to the stock rider. Default the first 9 fields to 1.00, and **always set neckLengthScale within 0.04–0.22 (default 0.08, NEVER 1.00)**. The declared parts are scaled before being drawn.
- heightScale 0.94–1.06 adjusts y relative to the hip.
- bodyWidthScale 0.88–1.14 adjusts z width, and bodyDepthScale 0.88–1.14 adjusts x depth.
- headWidthScale and headHeightScale 0.90–1.12 additionally adjust z and y respectively for part IDs containing head or eye.
- limbRadiusScale 0.85–1.12 affects tube radius and radius2.
- handScale and footScale 0.85–1.15 are for stock rig compatibility and do not scale declared parts automatically.
- neckWidthScale 0.88–1.14 and neckLengthScale 0.04–0.22 (default 0.08, never 1.00) are for stock rig compatibility. Model the neck with explicit part coordinates and dimensions.

Provide bounds in metres: width 0.76–1.10, height 1.42–1.92 and depth 0.60–0.96, which must be >= the actual combined size of all parts. Use values like {"width": 1.04, "height": 1.80, "depth": 0.96}. Set allowedVehicles to ${JSON.stringify(vehicles)}.

Geometry:
- All dimensions are metres in the vehicle coordinate system. The hip reference is [-0.222,0.990,0]. Positive X points forward, Y points up, negative Z is left and positive Z is right. The handlebar reference is [0.43,1.052,±0.238].
- The body centre must lie within x −0.35 to 0.15, y 1.05 to 1.30 and z −0.10 to 0.10. Body ellipsoid radii must be x 0.15–0.27, y 0.21–0.35 and z 0.14–0.29. Body box dimensions must be x 0.30–0.54, y 0.42–0.70 and z 0.28–0.58.
- The head centre must lie within x −0.05 to 0.20, y 1.45 to 1.72 and z −0.10 to 0.10. Head ellipsoid radii must be 0.11–0.22 on each axis. Head box dimensions must be 0.22–0.44 on each axis.
- After scaling and rotation, the longest side of the head's axis-aligned bounding box may be at most 0.56 m. With default multipliers, a round head with size=[0.20,0.20,0.20] and roll=0.05 still spans 0.40 m.
- Recommended tube radii for limbs and neck are 0.025–0.11, and hand and foot dimensions 0.04–0.20. Avoid the global maximum for these parts.
- Keep ALL parts inside this safe coordinate box, including each part's bounding box after scaling and rotation, so combined geometry (depth ∈ [0.45, 0.96], height ∈ [1.08, 1.90], width ∈ [0.40, 1.10]), bounds and hip offsets (x ≤ max(bounds.depth × 0.72, 0.76), y ≤ bounds.height × 0.75, |z| ≤ bounds.width × 0.72) all pass automatically:
  - **x in [-0.44, +0.45]**: keep rear parts such as tails at x ≥ -0.38 (radius ≤ 0.06), while hands may reach [0.40–0.42, 1.05, ±0.23] (half-size ≤ 0.03).
  - **y in [0.48, 1.84]**: keep feet bottom ≤ 0.62 and head/ears top ≥ 1.74 (total height ~1.12–1.36 m).
  - **z in [-0.45, +0.45]**: extend arms/torso to at least ±0.22 (total width ~0.44–0.90 m).

Model:
- Set model.version to 1. Provide 2–32 objects in model.parts, with exactly one id="body" for the torso and one id="head" for the head.
- Each part needs a unique lowercase id, a primitive and a material. IDs must match /^[a-z][a-z0-9_-]{0,31}$/ and cannot contain helmet or backpack. Use ellipsoid, tube, box or bevel-box. A bevel-box has chamfered edges and the same full dimensions as a box.
- Ellipsoid, box and bevel-box use center and size, plus optional anchor, yaw and roll. Tube uses the endpoints from and to and radius, plus optional radius2, anchor, yaw and roll.
- center, size, from and to each contain exactly three numbers. Local coordinates range from −2.5 to 2.5. Ellipsoid size is three radii. Box size is three full dimensions. Each radius or dimension is 0.004–1.2. Tube radius and radius2 are 0.004–0.45. Apply the narrower body, head and combined limits above.
- yaw and roll are finite numbers in radians with absolute value ≤ 4π. For ellipsoid and box, apply roll about z first, then yaw about y. Do not use NaN, Infinity, strings for numbers or expressions.
- Allowed anchors: body, head, neck, back, leftHand, rightHand, leftFoot, rightFoot. Tag left/right arms and hands with anchor="leftHand"/"rightHand", and left/right legs and feet with anchor="leftFoot"/"rightFoot" so the game animates steering and pedaling automatically; omit limb anchors on limbless characters. Arms may extend to the handlebar reference. Do not generate a bicycle frame, wheels, roads, collision boxes or scenery.
- Point the face towards +X. Attach armour, gloves and toe caps to the same anchor as the limb carrying them. Join adjacent endpoints at joints and leave a slight separation between overlapping visor and eye surfaces to avoid flicker.

Budget each ellipsoid at ${ellipsoid} triangles, tube at ${tube}, box at ${box} and bevel-box at ${bevelBox}. The hard maximum total is **${maxTriangleBudget}**. **Set "triangleBudget": ${maxTriangleBudget}**. Allow at most ${maxAccessories} accessories from ${accessories.join(', ')}. Allowed accessory anchors are body, head, back, leftHand and rightHand. Accessory scale is 0.5–1.5 and colour is #RRGGBB.

Identify only the character shown. Map its shapes to the supported primitives, fill all required fields, calculate the triangle cost and check bounds, hip offsets, dimensions, material references and anchors. List uncertain rear surfaces, joints or poses in unresolved, an array of at most ${maxUnresolvedEntries} strings. previewNotes is an array of at most ${maxUnresolvedEntries} short strings. confidence is a number from 0 to 1. Return only the final validated JSON.`;
