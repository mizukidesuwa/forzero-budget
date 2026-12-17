# Security Policy（过时）

## Supported Versions

| Version | Supported |
| --- | --- |
| 3.1.x | Yes |
| < 3.1.0 | No |

## Scope & Design Notes

- 浏览器游玩端为纯前端静态页面（WebGL 2 / IndexedDB / `localStorage`），不主动上传任何玩家存档或遥测数据。
- 桌面应用壳（`server/server.mjs --app`，即 `start-game.bat`）的本地存档与网页服务固定监听环回地址 `127.0.0.1`（默认端口 `18787`），仅当房主在界面点击启动房间时按配置开放联机端口；独立命令行房主服务（不传 `--app`）默认监听 `0.0.0.0`（可通过环境变量 `HOST` / `PORT` 覆盖，默认端口 `8787`）以供局域网/虚拟局域网玩家连接。

## Reporting a Vulnerability

如发现存档读写、联机房间规则校对或 HTTP 服务边界存在安全问题，请通过仓库 GitHub Issues（非敏感问题）或联系仓库维护者私信反馈，并附带最小复现步骤与预期影响范围。
