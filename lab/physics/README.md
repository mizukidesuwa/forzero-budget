# FORZERO 6.0 两轮试验场

开发入口打开 `/physics/index.html`。选择 Jolt 或原版 v7，任选试车道、天气和机位。W 加速，S 制动，A / D 转向，R 重新发车，P 暂停，V 换机位。触屏有左右和制动、加速四键。绿点表示车轮接地，橙点表示离地。自动试跑按相同输入先加速 7 秒，再制动。手动输入可接管。换路面、天气和求解器会从起点重来。建议先试飞坡，切到右后视角观察车轮离地，再试湿地制动。

## 运行与复验

在工作树根目录执行。使用根目录开发工具及共用 WebGL2 预览器，物理子包独立锁定。无玩家存档、联网房间和成绩写入。开发服务将 `lab/physics/dist/` 映射为 `/physics/`，并提供正确的 WASM MIME。

```powershell
npm ci --prefix lab/physics --ignore-scripts
node lab/physics/build.mjs
node lab/physics/verify.mjs
node lab/physics/verify-browser.mjs
```

`verify.mjs` 包含依赖与文件哈希、ESLint、类型检查、构建、两种方案 14 个场景的 120 Hz 对拍。比较 30、60、120 FPS 分组及同规则双局交错的每一步。完整输入与遥测保存在 `dist-v2/physics-six/<时间>/*.json.gz`，每行数组为 tick、输入及步后状态。报告在同级 `report.json`。浏览器脚本开临时回环端口，也可把运行中的试验场 URL 作为第一个参数。截图和操作证据在 `dist-v2/physics-six/browser/<时间>/`。

## 结果与边界

原版使用 [createRideSimulation](../../src/simulation/ride.js)，Jolt 路径只用 MotorcycleController。两者共用 [advanceSimulation](../../src/simulation/step.js)、原装小摩托和骑手。道路剖面同时产生高度查询和刚体，地面长宽及坐标共用。原版沿用轴采样与路面规则，Jolt 用圆柱轮胎扫掠、变速箱、后驱差速器、重心偏置及倾角辅助。雨天在 Jolt 中调低路面摩擦系数，未拟合原版积水、动力和胎面。路锥、计时架及场边建筑只作视觉参照。挡墙是碰撞试验目标。

2026-12-16，Ryzen 9 9955HX，Node 22.23.3。两种方案各 14 场景全部通过。以下制动从平地首次达到 15 m/s 后开始，降至 0.15 m/s 计停。界面自动试跑的 7 秒制动是另一组相同输入实验。

| 方案 | 晴天刹距 | 雨天刹距 | 飞坡双轮离地 | 单步主线程 P95 两轮实测 |
| --- | ---: | ---: | ---: | ---: |
| 原版 v7 | 12.08 m | 13.97 m | 93 tick | 10.8 / 5.3 µs |
| Jolt | 21.77 m | 27.25 m | 121 tick | 12.7 / 10.0 µs |

Jolt 首次异步初始化 37.32 ms。单线程 WASM 容量 128 MiB，单局额外分配 10,687,240 字节，释放后恢复至 1,158,344 字节。曾观测同一实例同时建立两个 JoltInterface 后每次残留 2,912 字节，因此并发各用独立 WASM 实例，串行重试共用一个。分配读数来自 Jolt，不能代表浏览器进程常驻大小。主线程微测每轮预热 500 步、采样 4000 步，按 Jolt、原版、原版、Jolt 交替。未计渲染和校园场景查询，暂不作为设备预算结论。

Jolt 首个减速带的前后轮接触相差 11 tick。坡跳着陆、紧急制动与连续反打均可操作。撞墙后可能停留在约 60° 仰角，需 R 重置。轮胎打滑后速度可能超过原版限速。尚无动力标定、正式赛道、真机或盲测结果。保留为独立实验。下一步先校准相同负荷下的制动、撞墙恢复与单轮接地，再评估校园地形。

## 来源

- [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) 1.1.2，MIT，[许可](JOLT-LICENSE.txt)随离线构建保留。2026-11-21 发布至 npm，无运行时传递依赖。参考[官方摩托演示](https://jrouwe.github.io/JoltPhysics.js/vehicle_motorcycle.html)与[资源释放示例](https://jrouwe.github.io/JoltPhysics.js/proper_cleanup.html)。发布包选单线程 `jolt-physics/wasm`，JS 970,094 B，WASM 2,027,832 B。车辆配置和实验道路由本工程定义。
- [Rapier 的车辆接口](https://rapier.rs/javascript3d/classes/DynamicRayCastVehicleController.html)提供射线车轮、制动、悬架和轮胎侧向刚度。两轮倾角控制需另外验证。本轮未接入。
- [Cedar Drop](https://github.com/Ashen00001/cedar-drop/blob/main/src/physics.ts) 的着陆预测可作山地自行车后续对照。未引入代码、关卡或资源。项目自有代码继续采用仓库 [LICENSE](../../LICENSE)。

