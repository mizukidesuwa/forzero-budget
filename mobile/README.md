# FORZERO 6 移动开发版

沿用同一个骑行核心和 WebGL 渲染器。App 与 PWA 都显式声明 `mobile-6`，用开发包名 `io.forzero.six.dev`。本地验证不发布文件。若仅想在电脑试用，在仓库根目录执行 `node mobile/pwa.mjs --serve`，打开 [本机移动版](http://127.0.0.1:6176/forzero-6/)。服务只监听本机，按 Ctrl+C 结束。已有输出可直接用，干净检出需先构建。

## 触屏试骑

左手按住摇杆，按下处就是中心。上推加速、下拉刹车，横拖精细转向，斜推可同时转向和调速。要在直线上调整姿势，左手保持前推，右手在重心横条上左拖后移、右拖前倾。松开横条会回中。用独立技能键冲刺或发动当前车辆的技能。点右上角视角键切到 SIDE 可持续侧面跟拍。

在「设置 → 操作与声效」中，开启「左右手互换」可以把摇杆换到右手，横条和技能键换到左手，操作方向保持不变。关闭「触屏摇杆」可以切回双键与踏板，这时不显示重心横条。

「HUD 信息量」可选自动、简略或详细。详细模式显示前后轮载荷、路况和抓地读数。仪表缩放和触屏按键大小各自可调。

## 可重复构建

在仓库根目录使用 Node 22，在新检出运行前两步安装依赖。默认构建输出仍归原工程，App 只取客户端三件套。

```powershell
npm ci
npm ci --prefix mobile --ignore-scripts
npm run build
node mobile/verify.mjs --all
```

- `node mobile/build.mjs` 生成 `www/`，限本地 HTML、CSS、游戏脚本、平台脚本、项目许可和第三方声明。当前模型、香港包及栖霭湖 Worker 已含在原客户端中，无外置纹理或 WASM。美术与物理实验仍由各自入口验证。
- `node mobile/build.mjs --sync` 从锁定的 Capacitor 模板创建或更新 `android/`，同步 `android/app/src/main/assets/public/` 并比较各文件哈希。原生定制源是 `native/` 和 `build.mjs`。请勿直接维护生成目录。没有 Android SDK 时也能跑到这里。
- `node mobile/verify.mjs --all` 依次跑子包类型检查、同步、Android 内网页的浏览器测试、PWA 测试。根构建变化时先重跑 `npm run build`。`reports/checks.json` 列出原始日志和退出码，遇错即停。单验用 `node mobile/verify.mjs --android-assets` 或 `node mobile/pwa.mjs --verify`。完整日志、哈希和截图留在 `reports/`。
- 浏览器用新建配置和临时端口。验证横竖屏、全屏、触屏转向加速、断网切栖霭湖、前后台、WebGL 丢失恢复、禁桌面服务、合成旧档隔离、备份往返和重启续档。原生文件导出的 JS 成功和取消回调在桌面由测试替身触发。真实文件选择、写入、拒绝权限与系统回收需设备验证。
- `node mobile/pwa.mjs` 复用现有 Pages 生成器，产物在 `pwa/pages/`。首次加载需要网络或本机服务器。测试断开服务器后重开、读取新档、触控驾驶和服务请求绕开缓存。Chromium 的可安装和离线验证不能替代 Safari 真机。

## Android

已在 Windows 采用 Java 21、Gradle 8.14.3、平台 36 和 Build Tools 36.0.0 生成调试 APK。系统栏默认隐藏，支持横竖屏和安全区。本机 SDK 与 Gradle 缓存位于忽略目录内。

`mobile/build.mjs --apk` 使用 ANDROID_HOME 或 ANDROID_SDK_ROOT，也能识别本工程 `mobile/.tools/sdk`。全新环境可从 [Android SDK 下载页](https://developer.android.com/studio#command-line-tools-only)获取工具，阅读并接受许可后安装 `platforms;android-36` 和 `build-tools;36.0.0`。设备调试另需 `platform-tools`。APK 编译及签名验证不涵盖设备性能、升级和真实触控。

```powershell
node mobile/build.mjs --apk
node mobile/device.mjs emulator-5554
```

第一条写 `reports/apk.json`，缺环境退出 3，成功时记录调试 APK 的 SHA-256，目标为 `android/app/build/outputs/apk/debug/app-debug.apk`。第二条只接受明确指定的全新测试模拟器。示例序列号替换为实际值。使用独立 ADB 端口 5046，拒绝已有安装或保留数据，安装后测试原生桥可用、断网触屏、切后台、终止进程和续档，保留安装和 `reports/device.json`。Android 镜像、签名升级、长时间骑行、温度与性能单验。

`mobile-6` 拒绝读取桌面安装 ID，关闭本机建房、桌面音效清单和磁盘存档服务。可手填 HTTPS 房主，远端联机仍待实测。玩家存储前缀为 `forzero-install:mobile-6:`，友人归档 IndexedDB 为 `szu-litchi-friends-mobile-6`。浏览器实验 `lab-6` 使用自己的前缀和数据库。两者可交换 `forzero-6-save` 格式的开发备份，拒绝旧版 `litchi-save`。Android 导出通过[系统文档选择器](https://developer.android.com/training/data-storage/shared/documents-files)选择新文件，只写一次该 URI，无外部存储权限。进程被回收时可以从本地存档重新导出。

## 工具和许可

[Capacitor 8](https://capacitorjs.com/docs/v8/updating/8-0) 匹配工程 Node 22 和 JDK 21。Capacitor CLI、Android 和 Core 固定 8.7.1，App 固定 8.1.2，均为 MIT，tslib 2.9.1 为 0BSD。锁文件记录传递依赖和来源、完整性。构建核对运行包白名单、版本、许可证、安装目录与资源清单，`npm audit --prefix mobile` 另验 npm 安全公告。Gradle Wrapper 和发行文件按[官方校验值](https://gradle.org/release-checksums/)核对。调试 APK 的资源和签名随构建验收。正式分发前还需复核 Maven 依赖许可。原项目许可不变。

## iOS

当前保留 PWA。日后在 [macOS 托管环境](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)选择 `macos-26` 并检查 Xcode 版本。[Capacitor 8 iOS](https://capacitorjs.com/docs/v8/ios) 要求 Xcode 26 及以上，支持 iOS 15 起。计划先审计同版本 `@capacitor/ios` 并更新白名单，在独立分支执行 `cap add ios` 和 `cap sync ios`，使用 Swift Package Manager 与 iOS Simulator 做无签名 Debug 构建。确认 WKWebView、回收恢复、文件分享、触控和安全区后再评估签名分发。本轮没有创建签名、证书、收费项目或线上工作流。
