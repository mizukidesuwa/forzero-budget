# FORZERO 界面开发

先在发车区完成选图、选赛道、看预算与发车。进入骑行后，中间区域留给视线和转向。完赛后保留成绩、分段练习与走线对比的直接入口。

## 配装和走线的选择

车库展示换件的收益、代价和剩余预算。完赛建议可以根据这次骑行的路面、坡度和分段说明哪一件值得试，保留玩家自己比较、换件和重跑的选择。避免把推荐配装标为唯一最优，或把偏离参考线直接判为失误。

复盘时让玩家能比较同一段路的时间和出弯速度，自己判断走外线保速、晚刹压弯心或穿过草地的得失。便宜的二手件、专门应对碎石的配装和意料之外的合法捷径都可以成为有竞争力的选择。

## 修改入口

| 任务 | 结构与行为 | 样式 |
| --- | --- | --- |
| 发车、导航、赛制 | `src/index.html`、`launch-menus.js`、`race-options.js` | `launch.css` |
| 通用输入、确认、退出 | `control-groups.js`、`settings-dialog.js` | `base.css`、`dialogs-and-travel.css` |
| 车库、配装、预览 | `workshop-layout.js`、`workshop-vehicle-view.js`、`workshop-ui.js`、`workshop-skin-*.js` | `bike-workshop.css` |
| 骑行与触屏 | `drive-input.js`、`hud-controls.js`、`scene-hud.js`、`mode-hud.js`、`race-hud.js`、`projected-labels.js` | `hud-compact.css` |
| 旅行、小地图、工坊 | `course-trace.js`、`medal-travel.js`、`minimap.js`、`map-controls.js` | `route-map.css`、`dialogs-and-travel.css` |
| 联机、友人、成绩与复盘 | `../online/client.js`、`friend-duel.js`、`race-review-ui.js`、`map-review.js` | `online.css`、`friend-board.css`、`results.css` |

脚本路径相对本目录，样式从 [main.css](../styles/main.css) 导入。`app.js` 负责装配控制器、帧循环与阶段同步。骑行阶段调用 [advanceRideFrame](../runtime/ride-frame.js) 处理长帧暂停、控制采样和玩法时钟。[presentationUpdates](presentation-updates.js) 根据阶段变化和刷新期限选择 HUD、场景与地图。追捕以活动编号管理，骑手可以处于自由移动阶段。改标题先看 `language.js` 的 `courseTitle` 和 `app.js` 的 `rebuildCourseHud`，改物理或成绩规则回到对应领域模块。

## 视觉与操作

- [base.css](../styles/base.css) 统一背景、分隔、文字与控件尺寸。深灰衬底上用品牌橙标主操作和选中状态，青色标辅助数据。失效、超预算、违禁与风险还要有文字或形状区别。时间、速度、价格用等宽数字。
- 保留发车、车库、地图与旅行、挑战与联机四个入口。常驻按钮直接放在 HTML 的最终位置，原生控件保留 `id`、`label` 和 `hidden`。显示抽屉用 `aria-expanded`，互斥选择用 `aria-pressed`，均从同一状态导出。浮层覆盖赛道，开关抽屉不改变画布尺寸。
- 同组按钮用 `bindGroupKeys` 支持方向键、Home 和 End。移动焦点不提交变更，Enter 或空格执行。主菜单按向下键进入已选抽屉，Esc 关闭并归还焦点。新设置放进现有分组，输入留在原节点上，避免切页丢失编辑内容。
- 发车简图和旅行站共用 `drawTrace`。发车取当前变体，旅行取目的地首条固定赛道。读取起终点和路段采样，排除终点后的缓冲段，不读取 GPU、不创建第二个三维场景。里程、天气、爬升和金牌目标沿用游戏数据。
- 车库预选仅计算候选整车。对照表显示当前、换装后与差值，百分比之差按百分点计算。不限预算比较总价，有限预算比较余额。确认安装才向既有配件控件发出变更。皮肤草稿校验、预览和应用是三个独立步骤。
- 运行时文字用 `bindText`、`setText` 或 `setLabel`，静态中文与 `../data/english-text.js` 同步。名称、路线码、皮肤诊断和联机消息只写文本节点。保持长名称、英文多圈反向赛道和异常内容可读。

## 骑行开销与窄屏

仪表、计时、导航各自锚定屏幕边缘。HUD 与触屏按键独立缩放，热区包含按键外扩部分。小横屏让重开和暂停与主菜单共用一行，结算改成左右分栏。调整控件时检查极限尺寸下的油门上滑、方向滑移、计时与地图返回。

仅按事件重建赛道和车库面板。滑条预览不在每帧保存偏好。高频文字先比较新旧值，位置只改 `transform`。不要在逐帧写入后同步读取布局。应用内地图、名牌和操作区用 CSS 像素定位，渲染分辨率独立调整。

投影名牌在 `labels.begin` 后按优先级提交。`place` 用相机矩阵投影，读取 `ResizeObserver` 缓存的尺寸避让已有名牌。`labels.end` 隐藏本帧未提交的节点。姓名、技能和距离文案继续由骑行状态生成。

## 验收

1. 运行 `npm run build`、`npm run lint`、`npm run typecheck` 与 `npm run verify:hygiene`。
2. 运行 `node scripts/verify-ui.mjs --screenshots`。默认读 `dist-v2/`，指定 `FORZERO_BUILD_DIR` 后读对应构建。截图写入该目录的 `ui-screenshots/`，省略参数时只做断言。浏览器使用临时上下文。
3. 查看中英文发车、键盘焦点、反向赛道、车库差值、模型预览、地图、联机、勋章和结算。触屏覆盖 320×568、390×844 及对应横屏，检查普通和 AI 赛制，再将两项缩放同时调到 150%。结算页用构造的分段成绩测试排版。
4. 涉及玩法时追加 `node scripts/verify-browser.mjs`，存档与多人流程按改动追加 `verify-save.mjs` 和 `verify-four-player.mjs`。浏览器触屏模拟只验证布局与交互。仍需在真实设备检查手指遮挡、输入响应、连续转向和帧时。

## 设计参考

[Gran Turismo 7 的赛前菜单](https://www.gran-turismo.com/ie/gt7/manual/race/01)将赛道图、环境与发车放在同一决策流程。[Zwift 的爬坡显示](https://news.zwift.com/en-WW/236781-reach-new-fitness-heights-with-new-features-landing-this-season-on-zwift/)按骑行上下文突出路线信息。[Forza Motorsport 的辅助设置](https://support.forza.net/hc/en-us/articles/46524064744851-Forza-Motorsport-Accessibility-Support)提供多种显示和驾驶选项。FORZERO 沿用自己的品牌、预算玩法和低模赛道，赛线图标、控件与排版均在仓库内实现。
