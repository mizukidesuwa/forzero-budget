import { installDebugBridge } from './debug-bridge.js';
import { getAppBridge, run } from './ui/app.js';
import { installMapPackageControls } from './ui/map-package-controls.js';
import { registerBundledMapPackage, restoreInstalledMapPackages } from './world/map-packages.js';
import taiTam from './world/maps/packs/tai-tam-tuk.json';

registerBundledMapPackage(taiTam);
restoreInstalledMapPackages();
installMapPackageControls();
installDebugBridge(getAppBridge());
run();
