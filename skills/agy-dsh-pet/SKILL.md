---
name: agy-dsh-pet
description: 打开并控制 AGY 灵动桌宠（零托盘内置于 Antigravity 窗口，原生直连 aboutme-pets 9 位模型娘 1040 动作）：挂载/隐藏桌宠、热切换角色、点播动作、立刻漫步、缩边偷看、说话或睡觉、查询天气与模型额度。
---

# AGY 灵动桌宠 (`agy-dsh-pet`)

零侵入（零独立托盘进程、不修改 `app.asar`）的 Antigravity 内置桌面宠物插件，随 Sidecar 通过短期 CDP 自动挂载至 Antigravity 主窗口，支持贴脚帧同步漫步、Q 弹拖拽甩抛、多宠互撞、摸头杀、贴边缩边偷看、Hooks 报错炸毛，以及 Antigravity 思考 / 等待确认 / 回合完成 / 剩余额度联动。

## 1. 打开可视化控制台面板

当用户希望调整桌宠、切换模型娘角色、点播动作或调节物理手感时，直接提供一键侧栏胶囊：

- [灵动桌宠控制台](sidecar://agy-dsh-pet/pet_studio/)
- 管理插件开关：[AGY 灵动桌宠](customization://agy-dsh-pet)

## 2. 通过本地 HTTP API 直接指挥桌宠

服务端运行地址与认证令牌记录在插件目录的 `runtime_server.json`（或侧栏数据目录的 `server_info.json`，含 `host`、`port`、`token`）。调用 `/api/*` 时需在请求头携带 `X-Sidecar-Token: <token>`（当 `token` 非空时）。

常用接口（均监听 `127.0.0.1`）：
- `GET /api/state` — 查看桌宠挂载状态、配置、Antigravity 遥测、最近 Hook 事件与额度
- `POST /api/desktop/start` / `POST /api/desktop/stop` / `POST /api/desktop/toggle-visible` — 挂载、卸载或显示/隐藏内置桌宠浮层
- `POST /api/play` — 点播动作：`{"animId": "吃Token", "petId": "pet-1"}`
- `POST /api/say` — 让桌宠头顶冒泡说话：`{"text": "写完代码记得喝水！"}`
- `POST /api/sleep` / `POST /api/wake` — 让桌宠进入三段式睡觉或叫醒
- `POST /api/command` — 支持动作：`whisper`（碎碎念）、`roam-now`（立刻走两步）、`toggle-peek`（缩边偷看/出来活动）、`reset-pos`（回到初始位置）、`check-balance`（查额度并播余额档位动画）、`check-weather`（查实时天气）
- `POST /api/pets/add` / `POST /api/pets/update` — 领养或热切换角色：`{"pack": "claude"}`（支持 `gemini`, `dsh1`, `dsh`, `claude`, `gpt`, `qwen`, `glm`, `grok`, `kimi`）
