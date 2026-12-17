import './world/bundled-maps.js';
import { installDebugBridge } from './debug-bridge.js';
import { getAppBridge, run } from './ui/app.js';
import { installMapPackageControls } from './ui/map-package-controls.js';
import { restoreInstalledMapPackages } from './world/map-packages.js';

restoreInstalledMapPackages();
installMapPackageControls();
installDebugBridge(getAppBridge());
run();
