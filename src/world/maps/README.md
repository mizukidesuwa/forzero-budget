# FORZERO 地图制作指南

6.0 深圳大学重制版从 [yuehai.js](yuehai.js) 注册，见[粤海校区底图、赛道与复测](campus-plan/YUEHAI.md)。下文以 `szu` 和 `ucl` 为路径的旧例只供历史对照。

先用一条短赛道跑通进图、自由骑行、计时和路线码，再扩展地图范围和所需玩法。本文用 `harbor`（港湾）作为新地图的示例 ID，并用深大、UCL、顺峰山的现有实现作为参考。项目开发规则见 [AGENTS.md](../../../AGENTS.md)。

通过设置导入独立的 JSON 地图时，参阅 [地图内容包制作](UGC.md)。用 `node scripts/build-map-author-kit.mjs` 生成含同版本资产目录、建模源码和离线摆放器的套件。

## 武汉理工大学老校区

武理用 `survey.speedBumps` 开启黄黑减速带。宽度、位置与六段截面来自 `src/data/campus-survey.js` 的 `speedBumpStyle`。路网在 `campuses/layout.js` 生成共用坐标，`emitSpeedBump({x,y,z,dx,dz,tiles},{pavement})` 从前向单位向量和两侧分块数构造拱面。它只在内部使用，无阻挡碰撞体。物理经地图查询 `speedBumpAt` 和 `terrain-contact.js` 分别采样前后轴，穿过中心时按垂直于减速带的速度决定起跳。用 `node scripts/assets.mjs preview emitSpeedBump` 检查立体轮廓。

[勘图记录及实骑命令](campus-plan/WHUT.md) 列出两条下穿和校园照片依据。`src/data/whut.js` 的 `link` 以两个端点登记 `tunnel`。保留对应 `city` 地面路段，两层投影交叉处不建公共节点。`campuses/underpass.js` 建局部坐标、路床和盖板，`emitUnderpass(bore,{road,masonry,scenery,lamp})` 经资产索引接入。底面沿 cut 裁切。计时、标线、交通和复位分别传行驶方向或所处高度，避免仅靠平面投影推断层级。

原生地块由 `campuses/landmarks.js` 绑定 `emitBoxueHall`、`emitNanhuLibrary`、`emitJianhuHall`、`emitEastTeachingFour`、`emitPegasusSquare`、`emitBaigangMall`、`emitMafangshanGate` 和 `emitCampusStation`。它们接受 CampusLot 和 `{masonry,scenery,footprint,inscription,lamp}`，经 localModel 共用变换。住宅用单独窗材质接收剧情的断电参数。内部发射器不作为地图包 public ID。站台和载客车分离，后者复用 `emitCampusCommuter`，只在有效的单人任务中渲染。

第二轮的 `campuses/whut-grounds.js` 通过 `transitSites` 分发标准原型。`emitCampusStreetLife({mode,index},{scenery})` 支持 plane、tower、shelter、rack、notice、locker、seat、parterre。坐标、高程、旋转和缩放由实例提供。远景与街旁组分开剔除。架棚按每组六车布置，装饰不增加逐车碰撞。建筑及棚柱保留实际足迹。宅前便道在 `campusEdges.whut.walks` 用调查坐标配置，与车行道共用铺面裁切。通道的标线和墙带分割同一横截面，禁止共面叠画。

街机专用的 `emitDilaCorner({sign},{scenery})` 和 `emitDilaLights({t,pose},{scenery})` 共用 `src/data/whut-arcade.js` 的八个环形触点。机身在同一静态场景中成对布置，左右灯效分别跟随两名角色的动作，手部、按键和屏幕使用同一个局部坐标系。仅在单人过场内按需上传，退出后释放。上述发射器均为内部模型。

## 香港随附地图包

从 5.0.1 起，`src/entry.js` 在恢复玩家地图包前调用 `registerBundledMapPackage`，网页、桌面和手机离线版均在旅行站直接显示香港。JSON 随客户端一起打包，不依赖网络。内置副本不写入玩家存档。原四图的 24 条 ESM 快照继续单独核对，新增四线通过地图包生成器和浏览器验收。

[大潭笃水塘与柏架山道](packs/tai-tam-tuk.json) 在仓库根目录用 `node scripts/generate-tai-tam-tuk.mjs` 再生成。加 `--check` 只读核对，包含净空、岸线、桥上下层、四线双向单人和三对手完赛。路网与地形由生成器维护，通用石构件和水务建筑见 [masonry-arch.js](../assets/masonry-arch.js) 和 [mountain-scenery.js](../assets/mountain-scenery.js)。`scripts/build-manifest.mjs` 统一登记独立下载和作者套件的地图包。新增内容不能沿用已经交付的修订号。

地图按骑行尺度重排，选景参考香港水务署的[水务文物径](https://www.wsd.gov.hk/filemanager/common/pdf/monuments/tai_tam.pdf)、[抽水站资料](https://www.wsd.gov.hk/filemanager/sc/share/pdf/TaiTamTukPS_a.pdf)与渔护署的[大潭郊野公园导览](https://www.afcd.gov.hk/english/country/cou_vis/cou_vis_cou/cou_vis_cou_tt/cou_vis_cou_tt.html)。全部几何由代码生成。

## 内置地图最小接入清单

Harbor 测试地图用一条道路和一条固定赛道演示接入。`installHarbor()` 由验收脚本加载，正式内置图由场景入口加载。 [Harbor 测试地图](../../../scripts/fixtures/harbor-map.mjs) · [场景入口](../scene-builder.js)

1. **登记地图。** 在共享地图目录声明稳定的 `id`、`mapRevision`、地图名、站名、到达位置、朝向、边界和 `fixedCourses`。Harbor 的地图 ID 为 `harbor`，固定赛道 ID 为 `ring`。 [共享地图目录](../../data/maps.cjs)
2. **注册并加载场景。** 在 `src/world/maps/<id>.js` 中调用 `registerCampus(id, provider, mapRevision)`，并从 `src/world/scene-builder.js` 导入该模块。先提供地形、道路、可骑区域和底图路线，从出生点能骑到起点。 [场景、碰撞和自由骑行](#2-接入场景和自由骑行)
3. **做一条固定赛道。** 用实际道路中心线生成赛线，设起点、中途门和终点，给发车和冲线留出空间。用 `getCourses()` 提供赛道，并让赛道 ID 与 `fixedCourses` 一致。 [固定赛道和检查点](#4-制作固定赛道检查点和成绩键)
4. **验证旅行、完赛和路线码。** 运行 `npm run build`，从「地图与旅行」进新图，按顺序骑过各门并确认结算。在「挑战与联机」打开「路线代码」，复制当前赛道的 R1 码再粘贴导入，确认能重新选中同一赛道。同样的流程可用 `node scripts/verify-map-registration.mjs --browser` 在 Harbor 上复现。 [Harbor 浏览器验收](../../../scripts/verify-map-registration.mjs)

首条固定赛道跑通后，可按需要加路线工坊、种子赛、联机或定点闪送。 [路线与联机接入](#5-接入路线码工坊和联机) · [闪送地标](../../data/courier-sites.js)

## 1. 规划道路和场景

1. 确定地图 ID、站名、旅行到达点、朝向和地图边界。道路节点使用 `[x, z]`，车辆和场景坐标使用 `[x, y, z]`，单位为米。用短而稳定的 ID，例如 `harbor`，界面名称单独维护。
2. 画出第一条赛道的道路中心线，留好起点前、终点后的通行空间。先标出几个需要实骑的位置，例如临水边缘、桥头、护栏、路面接缝和检查点。俯视图、赛道和工坊尽量使用同一份道路几何。
3. 在地图模块装配数据、共享资产和场景。可参考现有地图，把道路与地标数据和固定赛道拆到各自模块。测试地图 `harbor` 由验证脚本加载，使用与内置地图相同的登记和骑行入口。新增玩法参数放在 `src/data/`。 [顺峰山布局](shunde/layout.js) · [顺峰山赛道](shunde/courses.js)

### 校门、校园道路与庭院

- 深大校门位置参考[校方地图](https://www.szu.edu.cn/xxgk/xydt.htm)，造型参考[校方校园照片](https://sfl.szu.edu.cn/xysh/xyfg.htm)。以 [layout.js](szu/layout.js) 的路网为基准，[entrances.js](szu/entrances.js) 将门体、门前铺装与碰撞统一到同一局部坐标系。正 v 朝街。门体形式和退距见 [szuEntrances](../../data/map-assets.js)。游戏按骑行比例概化，部分门体的对应关系、南区新入口位置和步道宽度为估计值。
- 通过 [资产索引](../assets/index.js) 调用 `emitCampusEntrance({name,form,accent,yaw,point}, {scenery,foliage,solid,plaque})`。地图负责门牌绘制与实体登记。`emitPlantedMedian(spec, {scenery,foliage,footprint})` 读取按 z 递增的断面，每行依次填写 z、左缘 x、右缘 x。用同一组断面切割铺装、描绘路缘和布置碰撞。
- [createPavingSurface()](../ground-paving.js) 每次构建场景时创建。按优先顺序提交分隔带、车道、门前广场与步道，已占用的区域从后续多边形中裁掉。`indexGroundSurfaces(asphaltSpans)` 同时登记裸露沥青，防止交叉处被误判为草地。
- UCL 主庭院与日式庭园的布局见 [uclCourts](../../data/map-assets.js)。`emitUclQuadSeating` 与 `emitUclJapaneseGarden` 接收对应布局和 `{scenery,foliage,footprint}`。主庭参考[改造竣工照片](https://neilcott.co.uk/project-completion-ucl-main-quad-wilkins/)，日式庭园参考[校方介绍](https://magazine.ucl.ac.uk/the-choshu-five/)与[庭园航拍和纪念碑](https://www.ucl-japan-youth-challenge.com/about-2/history/)。`emitFloweringTree` 的可选参数 `cherry: true` 生成春季花冠。保留主庭中轴与学生中心的步行通道。

### 动态交通与沿街设施

同层通勤线在 [commute.js](../../data/commute.js) 登记。扩展 [traffic-sites.js](campuses/traffic-sites.js) 时，sites 使用真实同层长边与站点比例，allow 指定临停或养护。trips 按夜间、早课、课间、午间、下午、傍晚、晚归登记连续节点。gates 填写共享进口的可选路径，路径先在 buildNetwork 检查连接与高架。狭路只允许单列跟行。新增种类先写 [事件数据](../../data/campus-events.js)，再验证路面、净宽、站点离路口和检查门的距离、预告与冷却。验证用 node scripts/verify-dynamic-campus.mjs。

内部资产 emitTransitBay({x,z,yaw,mode,index,accent,collides},{scenery,footprint}) 生成 stop、parking、shops、fence、skyline。地图记录 transitSites 与 transitFootprints，按模式共享网格，实际占地用一个组合碰撞体，远景无碰撞。emitCampusSignal({kind},{shape}) 给接驳车和勤务车装灯或生成单个 cone。emitTrafficChevron({lateral},{shape}) 只作可关闭的方向提示。三个发射器均从资产索引导出，不是地图包公开 ID。原公开目录和包哈希不变。

### 大学城与河园

[两校校准与街道](campus-plan/SURVEY.md) 使用 [共用坐标定义](../../data/campus-survey.js)，在 [layout.js](campuses/layout.js) 按有序节点构造道路、投影和计时路线。桥上与桥下不共享节点。新道路应追加到表尾，改变已有边的起终点时复核路网修订。

[林坡地形](campuses/upland.js) 将校图控制点拟合到地表。用 `rise(u,v,rx,rz,h)` 设山体，再用 `trail(id,name,description,[[u,v,米制高度],…],[[控制点下标,门名],…])` 指定游戏碎石线，首末点与街道同层，计时留出双向起步空间。比赛路径的 Y 保持 ROAD_Y，由地图查询叠加一次地形。实骑地面、碎石边界和渲染面共用网格对角线。路线单独加入固定赛列表，避免改变工坊边和种子顺序。

[山溪](../assets/water-basin.js) 的内部发射器 `emitRockCascade({sections},{water,scenery})` 接收按 z 递增的世界坐标截面 `{x,z,half,y}`。水位沿下游降低，岸线与落水查询使用相同半宽。此发射器依赖地图整地和危险区数据，未登记为地图包公开 ID。高处亭台使用 `pavilions` 定义中心与平台高度，再以 `emitParkPavilion` 放置。运行 `node scripts/verify-campuses.mjs` 可同时检测亭柱落地和水面遮挡。

[校园建筑](../assets/campus-architecture.js) 的 `emitAcademicWing({x,z,w,depth,floors,wall,trim,yaw,base,storey,bay,glass,shade},{masonry,footprint})` 支持旋转和挑檐。底边 base 默认为 0，抬高的楼体不在地面登记整块障碍，需由组合另外登记实际支柱。`emitCampusArcade({x,z,y,yaw,scale,collides},{scenery,footprint})` 沿局部 X 轴连续拼接 12 米的格栅顶廊。开碰撞后仅六处支脚占地。公开目录 9 使用 [campus-arcade](UGC.md#校园连廊)，运行 `node scripts/assets.mjs example campus-arcade --map` 查看可导入的完整放置示例。目录 9 同时提供 `cycle-shelter`，用 `emitCycleShelter({x,z,yaw,scale,collides},{scenery,footprint})` 放置六车位停车棚。`emitCourtyardDeck({x,z,span,level,phase},{scenery})` 和 `emitReflectingPool({x,z,w,depth,jets},{scenery,footprint})` 用于内部架空平台天井及有边石的浅水景，前者需另配承重柱。运行 `node scripts/verify-campuses.mjs` 和构建后的 `node scripts/verify-campuses.mjs --browser --views` 复查。

### UCL 沿街建筑

[街段装配](ucl/streetscape.js) 负责 IOE、Grafton Way、Gower Street 和 Russell Square 的地标组合。[建筑构件](../assets/architectural-frontage.js) 的 `emitSashWindow`、`emitCantedBay`、`emitSteppedGable` 从资产索引导入，接收底边中点 `x/y/z`、弧度 `yaw`、米制 `width/height` 和 `{ masonry }` 网格。颜色、凸窗挑出深度见各函数的 JSDoc。游戏坐标的 y 为绝对高度，地图内容包会先加上放置点的地面高程。[内容包用例](UGC.md#建筑立面构件)

围界使用 `emitBoundaryRail({from,to,style},{scenery})`，端点为地图平面坐标。UCL 将碰撞边界与栏杆内缘对齐。

Gower Street 的门楣参考[伦敦影像档案中的街屋](https://www.londonpicturearchive.org.uk/view-item?i=110276)。用 `emitFanlight({x,y,z,yaw,width,height,stone},{masonry})` 把扇窗底边中点放在门头，局部 +Z 朝街，`stone` 为拱券颜色。主楼圆顶、采光亭和庭院参考 [Wilkins 主楼历史影像](https://historicengland.org.uk/images-books/photos/item/MBW02/027) 与 [UCL 主庭修缮实景](https://www.ucl.ac.uk/news/2026/may/ucl-completes-main-quad-and-wilkins-building-transformation-part-bicentennial-physical-legacy)。

[UoL 校园模型](ucl/university-precinct.js) 使用 [SOAS 校园图](https://www.soas.ac.uk/about/visit-soas)、[College Buildings 登录资料](https://historicengland.org.uk/listing/the-list/list-entry/1379007)、[Brunei Gallery 建筑师实景](https://www.nicholashare.co.uk/projects/view/brunei-gallery-soas)、[Birkbeck 校园实景](https://www.bbk.ac.uk/prospective/our-campus/campus-buildings) 和[伦敦大学 North Quad 实景](https://www.london.ac.uk/about/estate)作为参考。普通街坊按压缩后的地块组合伦敦街屋构件。


### 校园立面、湖岸和天桥

内置地图通过[资产索引](../assets/index.js)调用下列发射器。地图内容包可用的资产 ID 以[公开目录](UGC.md)为准。尺寸用米，角度用弧度。

深大以[校园地图](https://www.szu.edu.cn/xxgk/xydt.htm)核对图书馆与文山湖的相对方位，结合[图书馆楼层分布](https://www.lib.szu.edu.cn/about/floor-plan)和[汇典楼照片](https://commons.wikimedia.org/wiki/File:Shenzhen_University_Library_%28Huidian_building%29.jpg)组织入口台阶、阅览露台和遮阳构件。沿用游戏内教学地块与通行范围。

`emitFrontageCourse(spec, { masonry })` 用两个三角形绘制一段墙面。`face` 提供 `point(u,y,v)` 和 `normal`，`left/right` 指定左右边界，`base/top` 沿用该立面的高度坐标。`bays/floors` 是开间数和层数，开间数须小于 `familyStride`。`color` 指定底色，`family` 取自 [frontageMaterial](../../data/map-assets.js)。UCL 的窄拱窗、拱廊分别用 `roundHead`、`arcade`，深大教学楼与玻璃幕墙用 `classroom`、`curtainWall`。窗洞、窗格和夜间窗光由[立面着色器](../../render/frontage-material.js)生成。凸窗、门廊和烟囱另建实体。

| [校园资产](../assets/campus-architecture.js) | 参数与接入 |
| --- | --- |
| `emitShadedCourse(spec, { masonry })` | 沿用墙段的 `face/base/top/bays/floors/family/color`，从 `face.width` 和可选的两端退距 `inset` 求墙宽。`trim` 控制檐色，`projection` 控制挑出量。每层增加六个三角形，适合学院檐带和图书馆遮阳板。 |
| `emitTeachingWing(spec, { masonry, faceAt })` | [深大](szu.js)无旋转的教学楼用 `x/z/w/depth/floors` 定位。宽度和进深各至少容纳一个 `teachingWing.bay`，楼层为正整数。按墙面、收边、底层、屋顶的顺序传入四种 `palette` 颜色。`faceAt(side)` 从同一地块调用 `facadeOf(lot, side)`，四面按 0 至 3 编号。碰撞仍由地块登记。 |
| `emitLakeGarden({ bank, angle, index }, { scenery })` | `bank(angle, inset)` 返回从岸向水内退入指定距离后的 `[x,y,z]`，`y` 为水位。文山湖沿已有芦苇选点，`index` 用于荷叶大小与颜色变化。 |
| `emitBridgePlanters(bridge, { scenery })` | 白石路天桥将 `createCycleFootbridge()` 的同一份布局交给桥体、通行查询和桥外花篮。花篮避开转弯平台，无额外碰撞。 |

### 查找和接入地图资产

先用 `node scripts/assets.mjs search 长椅` 缩小范围，再用 `node scripts/assets.mjs describe park-bench --json` 读取参数、单位、原点、朝向、地形、碰撞、源码和调用行号。`public` 是地图包 ID，`internal` 是源码发射器，`helper` 是几何工具。搜索词取交集，例如 `search public crane`、`search helper 截面`。不带关键词列出全部。脚本在仓库根目录运行。机读输出加 `--json`。

**只摆放现有资产**　用第一条命令生成可导入的直路示例。发布自己的地图前修改地图 ID 和修订。第二条复验实文件，也可给 `check -` 传入标准输入中的单条放置记录或完整地图。独立放置记录使用示例地图边界，超出时请改用完整地图。

```powershell
node scripts/assets.mjs example campus-portal --map | Set-Content -Encoding utf8 portal.json
node scripts/assets.mjs check portal.json --json
node scripts/assets.mjs preview portal-crane
```

**组合一件新模型**　先找 `localModel` 的调用。它用同一个局部坐标变换生成盒子和足迹。所有尺寸用米，Y 向上，正 yaw 从 +X 转向 −Z，角度用弧度。局部原点设在两脚中心的地面上。`box` 取中心和全尺寸，`solid(u,v,宽,深,顶高)` 仅在 `collides: true` 且传入 `footprint` 时生效。给两脚各一个足迹，中间留空。以下命令会打印可复制的 ES 模块，末条直接在 Node 运行。

```powershell
node scripts/assets.mjs example localModel
node scripts/assets.mjs example localModel | node --input-type=module -
```

新增实现放在对应的资产分类，经 `index.js` 导出。为内部发射器在 [recipes](../../../scripts/lib/asset-examples.mjs) 加一条真实调用。示例把各层几何收进私有网格，标牌文字等依赖使用无界面替身，实际地图仍需注入对应回调。公开资产由 [mapAssetDefinitions](../../data/map-authoring.js) 生成默认示例，导入类型、版本白名单与装配分派仍须显式接入。示例的自动填参只用于新建，导入已有 JSON 时不会补齐必填项。

**贴坡与方向**　用 `localFrame(site).ground(u,v,sample)` 将脚部位置转到地图平面再取高度。公园椅在内置地图可传绝对 `groundAt`，此时 `y` 是额外偏移。地图包由装配器把相对 `groundOffset` 传给椅脚，最后只加一次中心高程。庭院椅默认面向局部 +Z，原有 UCL 布置使用 `reverse:true` 保留朝向。门机应放在平坦地面，四块支座可选碰撞。

**多截面与缓存**　运行 `node scripts/assets.mjs example loftRings | node --input-type=module -`。每行输入为 `[x,y,切线法向半径,Z半径]`。`ellipseSections` 沿 XY 平面路径生成等点数椭圆环，半径为正，避免重合点或折返零切线。`loftRings` 也接受自定义环，首尾点不重复，按边序号与段号配色。端面由造型者封口。`appendModel` 用正比例缩放，把独立缓存网格追加到已有层，保留法线、颜色、UV 与索引顺序。双鲤沿用旧的相反旋向，在发射器边界转换 yaw。可运行 `node scripts/assets.mjs preview emitLeapingCarp` 查看实物。

**验收**　`node scripts/assets.mjs check all` 覆盖全部样例。指定 `check park-bench --json` 也会运行接地专项。遇到非零退出，按诊断中的 `asset`、`part`、`input`、`actual`、`expected` 和 `hint` 定位问题。结构检查只对已声明部件语义的模型生效。完整验收再跑 `node scripts/verify-asset-authoring.mjs` 及下方资产、地图和预算检查。

公共目录 6 增加 `park-pavilion`。将 `{ "id": "park-pavilion", "x": 20, "z": 18, "yaw": 0 }` 放在已整平的地块上，四面预留 4.65 米屋檐净空。六根柱脚有碰撞，亭中可骑。同目录的 `flowering-tree`（宫粉紫荆）和 `reed-clump`（蒲苇）均支持 `x`、`z`、`yaw`。树干参与碰撞。内置顺峰山的整平台地和石板入口见 `shunde/overlook.js`。公共目录 7 新增 `hillside-tree`（复用 `emitMountainTree`）、`masonry-arch` 与 `stone-parapet`（`src/world/assets/masonry-arch.js`），以及 `colonial-house`、`tree-grove`、`cliff-outcrop`、`coastal-palm`、`trail-arch`、`road-chevron`、`valve-tower`、`brick-chimney`、`timber-jetty`、`mountain-pine`（`src/world/assets/mountain-scenery.js`），并将地图包地形网格上限放宽至 `97`、资产上限放宽至 `640`。

在仓库根目录运行下面的命令，列出当前公开的资产发射器。新资产经 `src/world/assets/index.js` 重导出后，这条命令就会列出它。 [资产导出入口](../assets/index.js)

```powershell
node --input-type=module -e "import * as assets from './src/world/assets/index.js'; console.log(Object.keys(assets).sort().join('\n'))"
```

1. 从导出入口找到对应模块，核对 `spec` 的坐标、尺寸与朝向，并查看 `dependencies` 需要哪些网格或碰撞接收函数。例如公园座椅发射器接收 `scenery`，施工围挡发射器还可以接收 `footprint`。 [公园座椅](../assets/street-furniture.js) · [施工围挡](../assets/barriers.js)
2. 新增可复用资产时，在对应分类实现 `emitXxx(spec, dependencies)`，经 `index.js` 重导出，再由地图调用。地图传入实际使用的网格和碰撞接收函数。对参与阻挡的资产，核对放置后的碰撞范围与可见尺寸。 [资产模块约定](../../../AGENTS.md)
3. 改动共享资产时，按发射器名称查找现有地图调用和验收用例。检查改动后的模型、碰撞与面数预算。在新增资产分类或改变接入方式时，同步更新本节中受影响的用法。 [资产回归](../../../scripts/verify-assets.mjs) · [面数和分块预算](../../../scripts/verify-map-assets-perf.mjs)

### 栖霭湖岸线、山林和地标

[栖霭湖山道](shunde2.js)用 [shoreline(lake, canal)](shunde2/shore.js) 拼合湖渠外岸。此函数只适用于当前两条按 XZ 逆时针排列、渠口有两处交点的轮廓。沿用当前起点和交点顺序，再用 `emitShallows(bank, triangulatePoly2D, water)` 一次绘制岸带与深水，避免在渠口横铺浪线。[shunde2Road.shoreline](../../data/shunde2-road.js) 管理浅滩宽度、窄岸收缩、材质坐标、植被间距和独立种子。改岸线时同步核对水域查询和铺装豁口。

| 资产 | 参数、依赖与碰撞 |
| --- | --- |
| [山林](../assets/trees.js) | `emitMountainTree({ x, y, z, height, habitat, roadside, withTrunk }, { scenery, foliage, trunkFootprint })` 以树根高程定位。`habitat` 可选林地 `grove`、山脊 `ridge` 或岸边 `bank`。路旁大树开启 `roadside`，低灌木关闭 `withTrunk`。与 `emitDeciduous`、`emitLowTree` 共用可选的 `trunkFootprint(root, top, radius)`，由地图在可骑区域按实际树干登记圆形足迹。 |
| [莎草与林下蕨丛](../assets/trees.js) | `emitSedgeBank` 和 `emitWoodlandFloor` 都接收 `{ x, y, z, yaw, size }` 与 `{ foliage }`。莎草的 `y` 取水位，局部 X 轴沿岸线。蕨丛取地形三角面高度。摆放时避开铺装，两者均无碰撞。 |
| [杜鹃花丛](../assets/trees.js) | `emitAzaleaBed({x,y,z,size,yaw,flowering},{foliage})` 沿局部 X 轴成片种植，`flowering` 控制是否开花。根部取地形三角面高度，摆放前检查两端坡差、临水距离和路缘净空。 |
| [山脊、楼群与民居](../assets/park-backdrop.js) | 均写入 `scenery`。`emitParkBackdropHill` 用 `x/z/rx/rz/height/color/yaw` 定位，可用 `axis` 指定局部脊线方向，传 `towards:{x,z}` 指向湖心，让迎湖坡加密、背坡减面。`emitParkBackdropBuilding`、`emitParkBackdropHouse` 共用 `x/z/base/width/depth/height/color/yaw`。可骑街区的民居开启 `inhabited`，在依赖中传入 `groundAt(x,z)` 使石基贴坡。地图用返回的屋脊标高和墙体范围登记碰撞，留出院巷。 |
| [支路标线和长椅](../assets/street-furniture.js) | `emitMergeHatching(shunde2Road.mergeApron,{scenery,point})` 的 `point(d,lateral)` 从支路终点回退 d 米，沿道路侧向量横移后返回标线绝对坐标。导流区沿用铺装和碰撞边界。`emitParkBench` 可在依赖中接收 `groundAt(x,z)`，按每只脚的四角确定脚长，保持座面水平。此时 `y` 只传额外偏移。 |
| [苇汐桥](../assets/canal-bridge.js) | `emitCanalBridge({ rail, supports }, { masonry, frameAt, heightAt, footprint })` 使用 `shunde2Road.bridgeRail` 与 `bridgeSupports`。按桥上里程给出 `frameAt(d)` 的位置和侧向量、`heightAt(d)` 的桥面高程。路面由铺装网格生成，栏杆按 `footprint(x,z,width,depth,yaw,top,base)` 登记。 |
| [雾楹门](../assets/park-gate.js)、[双塔](../assets/pagodas.js)与[湖心雕塑](../assets/lake-sculpture.js) | 均写入 `masonry`。`emitParkGate` 接收 `x/z/yaw/base`，用 `campusFixtures` 登记柱脚，可传 `lamp(position)` 登记灯位。`emitPagodaBase` 接收 `x/z/base`，`emitPagoda` 的 `base` 取台基顶面，另传 `floors` 和依赖中的 `palette`，色板见 `pagodaPalettes`。`emitLeapingCarp` 接收 `x/y/z/yaw/size`，`y` 取水位。 |

路肩微地景沿 `getReplayPaths()` 有序中线取样，变宽路段可用 `roadsideHalfWidth(path, distance)` 返回该里程的单侧宽度。深大和栖霭湖在地图提供者上设置 [groundCover](../../data/map-assets.js)，用 `x/z` 指定[地表覆盖图](../../render/ground-cover.js)原点。树位默认取 `treeSites`，也可由 `groundCoverTrees()` 逐个提供 `{ x, z, r }`。只有具备专用路缘 UV 的地图才开启 `shoulders`。

栖霭湖是虚构地图。丘陵和林缘取材于[广东地貌与植被研究](https://stxb.ijournals.cn/stxb/article/html/stxb202510262788)，水乡的榕荫、石埠和镬耳山墙参考[广东文史资料](https://www.gdwsw.gov.cn/wsbl/content/post_32983.html)与[广东工业大学逢简村实景](https://lncl.gdut.edu.cn/lngclgk/yz/fssdxtzfjc.htm)。沿湖高层按组团调整退距和屋顶，骑行视线保留山脊与双塔之间的空隙。

### 顺峰山湖面和岩壁

[顺峰山](shunde.js)参考[公园实景](https://www.foshannews.net/h/5026/20230310/589361.html)安排牌坊、湿地和沿湖种植。原有湖岸在桥头多次回折。[湖盆发射器](../assets/water-basin.js) `emitWaterBasin({bank,...shundeLakeStyle},{water,opening})` 接收首尾重复的闭合 XZ 轮廓，按奇偶规则填充岸间水域。`opening(x,z)` 从完整岸线的 0 过渡到桥下通水口的 1。[浅滩参数](../../data/map-assets.js)控制宽度与深浅水材质坐标。改岸后用 [verify-maps](../../../scripts/verify-maps.mjs) 对照水面三角形与水域查询。

神步山的岩壁写入 `scenery`，单个岩面三个顶点均使用 `UV=(2,0)` 标记。建筑、铺装等其他表面应避开该值。[资产回归](../../../scripts/verify-assets.mjs)检查岩壁标记、四图有序几何和树位，[几何快照](../../../scripts/fixtures/campus-architecture-5.json)的 `landscapes` 保存本轮数据。参考照片只用于观察空间和构件，所有模型由代码生成。

### 其他公共资产

切石料块由 `emitQuarryBlock()` 输出倒角网格，经 `scenery.quad` 接收，并可通过 `footprint` 登记同尺寸、同朝向的碰撞。公开地图包通过资产目录 2 的 `quarry-block` 使用它，游戏将几何和碰撞抬到放置点的地面高程。 [切石料块](../assets/quarry-block.js)

目录 8 的[岩壁、输送带与仓组、门机、厂房、船闸](../assets/industry.js)使用 `emitXxx({x,z,y,yaw,scale,collides},{scenery,footprint})`，统一变换局部几何和足迹。地图包由装配器补地面高度，内置图可传入绝对高度 y。碰撞默认关闭。设施应选平坦台地，按实际支脚和闸叶留出通道。 · [地图包指南](UGC.md)

目录 2 的 `park-bench` 和 `street-lamp` 复用 `emitParkBench()` 与 `emitStreetLamp()`。可将地图包的弧度朝向转为路灯方向后交给发射器。两者经随地形抬升的 `scenery` 输出视觉几何。 [长椅](../assets/street-furniture.js) · [路灯](../assets/lamps.js)

路灯和伦敦灯笼可通过可选的 `lamp(position)` 接收灯的三维位置。内置图用 `addLampSite` 登记，内容包把灯位与模型一起抬到路灯底座高程。灯位随场景切换，并在黄昏和夜间参与近处照明。

## 2. 接入场景和自由骑行

地图默认用双精度构建。只有 `masonry`、`scenery`、`urban` 三层都只供显示，且写入后不再参与高程、碰撞、改色或顶点变换时，提供者才可声明 `visualSolids: true`。实骑上传时这三层可直接写入最终的 Float32 格式。深大的山坡抬升、顺峰山的实体地形及未声明的地图包保留双精度。普通 `buildRidingScene(id)`、作者检查和独立模拟继续用双精度。修改后用 `node scripts/verify-map-assets-perf.mjs --uploads --harbor` 对拍两种构建路径。

驾驶规则 v7 保留三类基础路面和既有地图包格式。地图提供者可选实现 `detailAt(x, z, kind, scene)`，根据本图道路与铺面轮廓返回 `tiles`、`curb`、`shoulder`、`mud` 或 `undefined`。桥上跳过桥下材质。细分类影响接触反馈、滚阻和抓地，路线合法性仍读 `surfaceKindAt`。路口、坡道和过街口需留出通行空间，装饰物不增加碰撞。地图包和栖霭湖通过 `inBounds(x, z)` 区分界外与图内落差。越界立即复位，飞越图内落差时等落地再判危险区。用 `verify-ride-controls`、`verify-shunde2`、`verify-map-packages --browser` 核对落地、复位和地图修订。

独立模拟在构建场景后调用 `captureSimulationWorld(campus, revision)` 保留本图查询。依赖场景索引的地图提供者需把最后一个可选的 `scene` 参数传到碰撞和路面查询。参数顺序见 [createWorldQuery](../query.js) 的 `safeToRide`、`buildingAt`、`cityWallAt` 和 `surfaceAt`。默认实时查询继续使用当前场景。切换地图后复查旧实例的地表、高度和障碍，运行 `node scripts/verify-runtime-architecture.mjs`。


深大和公开资产目录 3 共用骑行天桥、行道树花坛及校门门架。用 `createCycleFootbridge()` 生成一次桥面、坡脚和桥墩布局，再将同一份布局交给 `emitCycleFootbridge()` 和地图的 `flyoverAt()`。地面查询使用实际道路和坡脚铺装。已有树木可向 `emitStreetTreeBed()` 传入 `includeTree: false` 并登记花坛足迹。`scripts/lib/verify-cycle-crossing.mjs` 验证上下层通行。[天桥](../assets/cycle-footbridge.js) · [花坛与门架](../assets/street-furniture.js)

| 接入位置 | 新地图提供的内容 |
| --- | --- |
| 地图注册 | 在双端共用目录登记稳定 ID、`mapRevision`、显示与旅行信息、固定赛道 ID。按需声明 `workshop.revision`、`seed` 和 `online`。浏览器在构造赛道前调用 `registerCampus(id, provider, mapRevision)`，提供 `buildScene`、`getCourses`、`rideElevation`、`safeToRide` 和 `surfaceAt`。 [共享目录](../../data/maps.cjs) · [注册与查询](../registry.js) |
| 场景与赛道列表 | `refreshPlayableMaps()` 读取已安装的当前修订并校对固定赛道 ID，初始化赛道基准成绩。首条固定赛道是默认赛道。`buildRidingScene(id)` 调用注册的 `buildScene`，统一构建场景并索引地形。 [场景构建](../scene-builder.js) |
| 障碍和旅行 | 核对障碍索引取的是新地图的建筑和设施。地图信息提供 `name`、`station`、`arrival`、`heading` 和 `bounds`。旅行选项、地图标题和标签使用登记信息。骑出站台并切回其他地图，检查场景、碰撞、路线和到达点是否同步切换。 [障碍索引](../collision-index.js) · [旅行与标签](../../ui/medal-travel.js) |
| 俯视地图 | 声明底图边界和旋转角，使用 `getReplayPaths()` 提供底图道路。通用底图用 `project()` 定位道路、骑手和检查点，用 `unproject()` 还原点击坐标。复盘通过 `resolveMap(id, mapRevision)` 打开绑定指定修订的只读投影、底图与高程。 [小地图](../../ui/minimap.js) · [地图注册](../registry.js) |

`safeToRide()` 管可通行性，`surfaceKindAt()` 返回铺装、碎石或草地。只有旧式 `surfaceAt()` 的地图会把布尔值映射成铺装或草地。只要地图允许，草地也可以通行。处理 `skipHazard` 时仍检查地图边界、建筑和栏杆，物理会独立查询水域与落崖。先骑通一段直路和一个弯道，再做危险区。 [物理移动](../../ride/physics.js)

### 实体地形

在 `buildScene` 中用 `emitTerrain()` 绘制地面和山体。引擎在场景构建完成后，从最终绘制的三角形生成索引，车辆碰撞和镜头避让自动使用它。 [地形入口](../geometry.js) · [共用索引](../collision-index.js)

道路影响范围已知时，可用 `indexStreets(paths, reach)` 直接把线段放进可能受影响的网格。以米计的 `reach` 需覆盖最大半路宽、路肩和地形过渡带。通过 `streetCell(x, z)` 取出候选后，再用该点到线段的实际距离和所在里程的宽度判定。顺峰山与栖霭湖的静态高程使用 `cacheLastElevation(sample)`，碰撞、坡崖和骑行查询连续访问完全相同的坐标时共用一次采样。缓存属于单个高度场，每个地图修订单独创建。 [道路网格](../spatial-grid.js) · [高程查询](../query.js)

```js
import { emitTerrain } from '../geometry.js';

function buildHarborWorld() {
  emitTerrain(ground => {
    ground.quad([-100, 0, -100], [100, 0, -100], [100, 0, 100], [-100, 0, 100], '#869873');
  });
}
```

把 `buildHarborWorld` 注册为 `buildScene`。如需像顺峰山一样把山体随场景分块渲染，调用 `emitTerrain(draw, scenery)`。普通景物和水面分别写入各自的渲染网格。 [顺峰山山体](shunde.js)

地形查询按 X/Z 取最高的地面三角形。场景加载后，默认用该高度作为车辆支撑面。需要自定义骑行标高，或需要在场景加载前计算高度时，可以提供 `rideElevation(x, z)`。桥面等上下重叠的骑行层使用 `flyoverAt()` 等通行查询。 [世界查询](../query.js) · [深大高架](szu/terrain.js)

栖霭湖山道在 `buildScene` 中通过 `emitTerrain()` 输出山体和路基。外围街道以主线参考里程、桥面里程或已有支路节点作为连接点。导览、复位、道路表面和路肩高程共用接入后的路线。赛线与桥面的支撑高度沿用 `rideElevation()`，山体阻挡和镜头避让可查询实际绘制的三角形。 [栖霭湖山道](shunde2.js) · [专项验收](../../../scripts/verify-shunde2.mjs)

栖霭湖从铺装网格提取外边界，再按地形三角面和苇汐渠岸线分段。路基侧面连接铺装和草坡的实际绘制高度，法线倾角与分段长度无关。 [道路网格](shunde2/road-mesh.js)

松弦里路牌附近，苇汐桥南接入口与环线之间的草坪用 `southLanding` 定义坡面和过渡距离。西侧弯内从实际铺装边缘接上草坡。入口附近的护栏按发射器提供的尺寸和朝向登记碰撞。晴天和雨天都从两侧铺装横切或斜切草坪，覆盖低速切入和四种车型。 [南接入口参数](../../data/shunde2-road.js) · [专项验收](../../../scripts/verify-shunde2.mjs)

骑行场景从近处到地图边界使用同一套地形和树冠三角面。道路、铺地和水面共用一次上传，各自保留分区、材质和原始索引顺序。碰撞索引始终从原始三角形建立。栖霭湖的道路和地形在独立工作线程中按当前构建生成，桌面和手机离线包使用相同入口。

实骑上传期间，独占的 `SceneShape` 使用二进制索引缓冲。发射器可以继续通过 `indices.push(...)` 写入。增长后应重新读取顶点和索引视图，分块装配完成就可归还缓冲。重复进图按修订复用容量信息，不持有上一张图的写入缓冲。铺装裁剪的中间多边形仅在一次发射期间有效，后续裁剪仍使用原始轮廓。

整层道路或地形可以用 `appendPrepared({ vertices, indices })` 接入预生成的 `Float64Array` 顶点与 `Uint32Array` 索引。源缓冲在借用期间以及后续复用时须保持只读。空图层直接借用这两个数组，上传分块时才按 GPU 顶点布局转换为 Float32。要读取原精度几何，使用 `readShapeGeometry(shape)`。直接访问 `shape.vertices` 或 `shape.indices` 会取得可编辑的普通数组，并与源缓冲脱离。含有既有几何的图层会按顶点偏移追加。重复进入同一地图时，只有完整且无额外地形片段的不可变地形可以复用碰撞索引。 [网格与借用生命周期](../../core/shape.js) · [地形碰撞索引](../collision-index.js)

## 3. 接入落水、落崖和路面

### 落水和复位

用同一份湖岸数据绘制水面和判断水域。桥面、栈道和湖边铺装路需要在水域判定中明确留出通行范围。物理会先查询水域，再处理普通障碍。希望护栏挡住骑手的位置，应让障碍先接触到车，水域边界从护栏外侧开始。栖霭湖用铺装覆盖范围确定渠面的可骑区域，并用可见路缘石的端点和宽度登记栏杆。 [苇汐桥](shunde2.js) · [顺峰山水域与伏波桥](shunde.js) · [深大文山湖](szu.js)

给地图同时接上 `waterHazardAt(x, z)` 和 `nearestSafeRoad(x, z)`。复位查询返回 `{ p: [x, y, z], heading }`，自由骑行会恢复到该点、沿道路方向摆正并将车速清零。单层道路可复用 `nearestPathSpot(safeRoads, x, z, heightAt)`，先选一组确认可骑的候选道路。上下层重叠时，再核对复位点的实际支撑高度。计时赛已有按当前进度回赛道并加 **2 秒**的逻辑。 [复位实现](../../race/time-trial.js) · [道路采样工具](../geometry.js) · [罚时常量](../../core/clock.js)

用同一处湖边做三项验收。沿桥或栈道骑行可以通过，驶出栈道进水后能在自由骑行复位，同一位置在计时赛触发回赛道与罚时。再从两个方向试过桥头和护栏开口。 [栈道落水回归](../../../scripts/verify-maps.mjs)

### 其他地形和环境能力

| 能力 | 接入和验收 |
| --- | --- |
| 落崖与地形断面 | 用 `cliffHazardAt(x, z, y)` 结合原位置高度和山路可骑带判定落崖。从高处驶出山路应复位。从崖脚向上进入标记悬崖应被挡住，并能倒车退开。沿边滑动按实际落点判定危险区。地形阻挡和镜头避让自动读取 `emitTerrain()` 绘制的地形。 [顺峰山山路](shunde.js) · [地形过渡回归](../../../scripts/verify-terrain-transition.mjs) |
| 碎石、草地与坡度 | 用 `surfaceKindAt()` 表达 `paved`、`gravel`、`grass`，由 `rideElevation()` 和 `riderGrade()` 描述地形。草地连续上坡受地形坡度上限约束，小台阶沿用断面判定。物理、发车、复位和基准配速共用路面查询。桥面为铺装，桥下沿用地面材质。 [坡度参数](../../data/surfaces.js) · [物理](../../ride/physics.js) · [复位](../../race/time-trial.js) · [基准配速](../../race/records.js) |
| 多层立交 | `flyoverAt(x, z)` 返回桥面世界高度，桥面范围外返回 `null`。用 `makeCourse(..., { flyover: true })` 指定桥面赛线，赛线和场景标记跟随连续坡道，计时门与复位使用赛线所在层。分别骑过桥上下两层并验证同坐标跨层过门。 [赛道高度](../geometry.js) · [赛道坐标](../query.js) |
| 雨天积水与车流 | 积水的位置按地图、赛道 ID 和沿路线距离配置。基础车流用地图提供的 `buildTraffic()` 接入场景。内置图的[通勤线路](../../data/commute.js)另由 [buildCommute](../commute.js) 装配，`via` 填连续路口或本图回放路径索引，`counts` 依次为稀疏、标准、高峰，`stop` 为停车位置占路线总长的比例。`emitCampusCommuter({kind,paint,detail,phase},{shape})` 只供内置动态渲染，远景与踏板姿态共享网格。地图包仍只用公开资产。新增车流时核对道路方向、发车区净空和碰撞设置。 [积水配置](../../data/environment.js) · [UCL 车流](ucl/traffic.js) |

## 4. 制作固定赛道、检查点和成绩键

`street(nodes, halfWidth)` 从节点生成道路中心线，`joinTrack()` 将道路区间接成赛道。下方沿用 Harbor 测试地图的接法，在直路两端留出发车和冲线后的空间。道路半宽为 3.5 米，检查点半宽为 3 米。

```js
import { joinTrack, makeCourse, street } from '../../geometry.js';

const road = street([[0, 0], [120, 0], [240, 0]], 3.5);
const path = joinTrack([{ path: road, start: 20, end: 220 }], []);

export const harborStraight = makeCourse(
  'harbor-straight', '港湾直道', '从码头沿堤岸骑行。',
  path, [[0, '码头', 3], [100, '堤岸中段', 3], [path.length, '防波堤', 3]],
  path.length, { campus: 'harbor', absolute: true },
);
```

`absolute: true` 表示检查点距离以米为单位。按路线顺序写入 `[距离, 名称, 可选过线半宽]`，由 `makeCourse()` 生成起终点、`01` 等编号、发车位置和朝向。把门布置在能沿正确方向穿过的路段，并在实骑中检查漏过一门时的提示。反向与闭环多圈使用现有赛道变体，开放路线按一圈验收。 [赛道构造](../geometry.js) · [检查点计时](../../race/time-trial.js) · [反向与圈数](../../race/course-variants.js)

武理、广工、郑大的固定赛道通过 [campusGateStations](campuses/checkpoints.js) 给弯内切草留出回线距离。按原编号传入沿途里程，起终点和直道门保留原位。转向达到 5° 时，沿骑行方向在出弯后最多 24 米内选较直的位置，短路段给下一门留出间距。阈值见 [campusGeometry.exitGate](../../data/campus-survey.js)。种子赛和周赛沿用各自的选点结果。

`makeCourse` 的可选参数 `gateStations(path, anchors)` 返回按原门序排列的 `forward` 和 `reverse` 两组米数。正向从起点量，反向从终点量。反跑和多圈按对应方向取值，再计算门的朝向、标高和分段。用 `node scripts/verify-campuses.mjs` 和追加 `--whut` 的同一命令检查固定赛与工坊双向切草、过门和整圈完赛。

赛道 ID 用于识别固定赛道，检查点编号用于过线顺序，道路边 ID 用于重建工坊路线。新地图的成绩键默认使用其稳定 ID，已发行的前缀沿用原值。固定 `R1` 按地图和路线 ID 查找赛道，带修订的 RouteRef 可请求原修订。联机和影子用路线层生成的布局指纹复核实际几何。改动计时门、道路或骑行条件时核对地图修订，并保留旧定义供旧记录使用。 [成绩键](../../race/records.js) · [影子布局](../../replay/ghost.js)

## 5. 接入路线码、工坊和联机

### 复制与导入 R1

地图 ID、固定路线、工坊和种子能力由双端共用目录提供。本地 `R1` 编解码和服务端校验都核对已声明的能力。 [共享目录](../../data/maps.cjs) · [路线类型与编码](../../race/route-code.js)

用 `routeRefForCourse(event, event.variant)` 生成路线码，用 `resolveRouteRef()` 导入并重建赛道，然后交给现有选赛道流程。发车区可在「路线代码」或「每周挑战 / 种子」中复制和导入当前地图的路线。每周挑战和随机种子由该图的种子能力控制。现有面板会核对路线属于当前地图。 [路线重建与编码入口](../route-resolver.js) · [粘贴入口](../../ui/seed-dialog.js)

| 类型 | 现有路线码示例 | 重建所需数据 |
| --- | --- | --- |
| 固定赛道 `f` | `R1.shunde.f.qingyun-lake.forward.1` | 地图 ID、赛道 ID、方向和圈数 |
| 种子赛 `s` | `R1.szu.s.S2-326.forward.1` | 地图对应的种子和确定性生成器 |
| 道路路线 `n` | `R1.szu.n.szu-network-v1.forward.1.e20~1,e21~1,e3~1,e4~1` | 路网修订号、有序道路边和边方向 |

### 路线工坊和种子赛

1. 为实际道路上的路口定义节点 ID，用共享道路中心线和有方向的道路边连成路网。桥上和桥下的路段按真实连接关系设边。链路要能在重建时首尾相接。
2. 用目录中的 `workshop.revision` 声明工坊，在地图提供者中用 `buildNetwork()` 提供对应路网。种子赛单独声明，工坊在仅开放路网时也可用。工坊每圈道路总长最多 **20000 米、1024 段**，R1 码最多 **12288 字符**。最短距离取本地图的路网参数。 [路网和重建](../seed-courses.js) · [边链校验](../../race/route-validation.js) · [共用限制](../../data/shared-rules.cjs)
3. 保持已发行的边 ID 含义稳定。现有 `seedRoadNetwork()` 按道路声明顺序产生 `e0`、`e0r` 等 ID，插入或重排道路可能让后续旧 ID 指向别处。边的身份、连接或重建几何变化时，同步更新客户端与服务端使用的路网修订号。导入时会比对当前修订号。 [边 ID 生成](../seed-courses.js) · [共享修订号](../../data/shared-rules.cjs)

六图工坊由 [workshopLayout](../workshop-course.js) 生成预览和实赛门位。[检查点参数](../../data/routes.js) 定义常规间距、连续转弯合并和出弯距离。手选点决定道路顺序，检查点按实际赛线布置。中途门相隔至少 45 米，首尾各留 40 米，反跑保持门数并重新寻找出弯点。预览和计时使用平滑、内缩后的距离。伦敦、粤海和栖霭湖的种子赛及每周挑战仍按发布时的接缝布门。

栖霭湖山道的 `shunde2-network-v1` 直接复用环线、苇汐桥和街巷中心线。道路数组顺序决定已分享的边 ID。开放路线在端点内留出发车距离，闭环在接缝处合拢，起终线优先落在附近直路。该地图房间仍用固定赛道。 [栖霭湖路网](shunde2/workshop.js) · [道路节点和边顺序](../../data/shunde2-road.js)

### 每周挑战接入规范

周赛沿用深大和 UCL 的确定性种子路线。同一地图修订和同一种子得到同一条路线、同一组检查点和同一套周赛环境。地图模块交付道路和参数，公共引擎负责把它们变成一场周赛。

| 负责方 | 交付内容 |
| --- | --- |
| 地图目录 | 在共用目录登记稳定的 `id`、`mapRevision` 和 `seed`。种子前缀为单个大写字母，版本为一位数字。已有深大 `S2`、UCL `U2` 的标识和重建结果需要保留。 |
| 地图提供者 | 从实际可骑道路交付稳定的路口 ID、各道路上依次经过的路口、可作为起终点的路口和距离范围。道路、地形与碰撞沿用地图本身的查询。坡道、桥面及校外道路等规则由地图提供者参数化。 |
| 公共周赛生成器 | 按 `weeklySeed()` 生成周码，用固定种子选择连通路段，检查骑行净空及转弯可行性，再统一生成发车位置、计时门、基准、授牌时间和周赛环境。 |
| 路线与成绩模块 | 通过现有发车面板和 `R1` 种子路线重建赛道。路线分享和影子携带地图修订、布局指纹及环境，成绩按实际使用的赛道和规则分组。 |

用现有 `seedRoadNetwork(points, roadSpecs, endpoints, minimum, maximum)` 组织地图数据。`points` 以路口 ID 对应 `[x, z]`，`roadSpecs` 的每项为 `[道路中心线, 道路名称, 路口 ID, ……]`，`endpoints` 以可用起终点 ID 对应显示名，`minimum` 和 `maximum` 以米计。跨道路的实际路口使用同一 ID，不同层的桥路各有独立 ID。先保证存在多条连续、长度合格且至少四段的候选线路，并为发车、冲线和计时门留出可骑空间。保持 `roads` 和路口的声明顺序稳定，以便同一种子重建同一布局。 [路网与路线搜索](../seed-courses.js) · [地图查询](../query.js)

深大和 UCL 使用程序搜索。栖霭湖的 `Q1` 从地图提供者的 `getSeedRoutes()` 获取已验收的路网边链，用共享种子函数选路线和方向，再通过工坊路径构建计时门及发车点。路网边与候选表顺序决定已发布种子的布局，需要改变时提高种子版本。局域网能力另由地图目录的 `online` 字段声明。JSON 地图包继续使用固定赛道。 [地图目录](../../data/maps.cjs) · [栖霭湖候选表](../../data/shunde2-road.js) · [种子赛道生成](../seed-courses.js)

地图目录登记的种子前缀与版本由共享种子规则识别，周赛环境、好友排行和路线重建使用同一套周码校验。增加候选路线后验证两端发车净空、路口转弯、计时门宽和实际完赛，并确认周码和 R1 可重建同一布局。 [提供者注册](../registry.js) · [周码生成](../../race/seed-code.js) · [发车面板](../../ui/seed-dialog.js) · [好友排行](../../ui/friend-duel.js)

验收时用同一地图修订和周码在两次独立加载中生成路线，对照 `R1`、布局指纹、检查点坐标及环境键。再测试周切换、错误前缀、缺少对应修订，以及没有有效连通候选的路网。实骑过门并结算一场，在另一个客户端导入周赛码或影子。对深大 `S2` 和 UCL `U2` 运行既有种子用例，确认旧码仍能重建原有路线。 [路线重建](../route-resolver.js) · [布局指纹](../../race/route-layout.js) · [地图验证](../../../scripts/verify-maps.mjs) · [浏览器验收](../../../scripts/verify-browser.mjs)

### 联机地图与版本

外部地图的局域网房间可由房主上传游戏内已导入的地图包，客机加入时临时载入。房间在固定赛道按修订、规范化内容 SHA-256 和布局指纹校验。格式 2 支持上下层通行与定点投递。 [作者套件与联机操作](UGC.md)

通过目录的 `online` 声明服务端安装的修订支持哪些路线类型。选择框读取已安装并准入联机的地图。服务端核对路线身份、编码和修订，客户端使用对应本机地图重建并对比赛道 ID 和布局指纹。验收时，在两个客户端选择或导入同一条路线并发车，再检查版本或布局不同的情形是否给出明确提示。 [联机地图选择](../../index.html) · [服务端验码](../../../server/server.mjs) · [客户端重建](../../online/client.js)

## 6. 验收与基线

从一条短赛道开始记录可重复的验收点。每个点注明地图、坐标或沿赛道距离、进入方向、骑行模式和预期结果。

| 检查项 | 验收结果 |
| --- | --- |
| 进图与旅行 | 正确加载地图。从到达点能骑上第一段道路。切换地图后，场景、小地图、障碍和赛道一致。 |
| 路面与边界 | 双向过桥和过接缝。栏杆、石柱和门洞的碰撞符合可见边界。落水、落崖分别覆盖自由骑行复位和计时赛罚时。 |
| 地形与镜头 | 从坡脚贴近陡坡并倒车退出。沿坡肩骑行时切换 1P、2P、3P，核对视线与山体的位置。切图后，在新图复查地面碰撞和镜头避让。 |
| 固定赛道与成绩 | 按顺序过检查点并结算。核对反向、闭环圈数、独立成绩键和影子布局。 |
| 路线码与联机 | 固定或工坊路线经过复制、导入和本机重建。覆盖错误地图、旧路网版本、断边和超限。开启联机时用不同客户端验证选图、同步路线和发车。 |

改动 2.x 源码后，在仓库根目录运行 `npm run build`、`npm run lint` 和 `npm run typecheck`，再按改动面选择验收脚本。

- 地图和资产用 `node scripts/verify-data.mjs`、`node scripts/verify-assets.mjs` 和 `node scripts/verify-maps.mjs`。为新图补测试入口、道路采样、代表赛道和地图快照。只有地图支持种子赛时才加入种子探针。地图回归从当前地图目录枚举。各图的道路采样和代表路线需要可重复的用例，缺少基线会报出地图 ID。用 `node scripts/verify-maps.mjs harbor` 验证最小测试图。 [地图快照与探针](../../../scripts/verify-maps.mjs) · [地图基线](../../../scripts/fixtures/map-regression.json)
- 地形和路线用 `node scripts/verify-terrain-transition.mjs`、`node scripts/verify-route-builder-chase.mjs`。再用 `node scripts/verify-browser.mjs` 验收旅行、小地图、落水提示和路线导入。涉及联机则运行 `node server/verify.mjs` 和 `node scripts/verify-four-player.mjs`。 [验证速查](../../../FORZERO-WORK-GUIDE.md)
- 地图资产改动还要运行 `npm run verify:map-assets-perf`，核对已有地图的面数、网格分块和硬件性能基线。为新图记录同口径的几何与浏览器性能数据。性能脚本按历史快照中已有的地图运行，新图需要自己的测量和验收。用 `node scripts/verify-map-assets-perf.mjs --harbor` 对比最小测试图的几何预算，用 `node scripts/verify-map-registration.mjs --browser` 验证旅行、路线码、实骑完赛和帧耗时。 [资产性能脚本](../../../scripts/verify-map-assets-perf.mjs) · [浏览器性能脚本](../../../scripts/verify-performance.mjs)
- 验证通过后，在 `CHANGELOG.md` 记下地图功能、关键路径、实际跑过的命令和基线变动原因。 [收尾与基线规则](../../../AGENTS.md)
