---
name: agy-dsh-pet
description: 打开并控制 AGY 灵动桌宠（零侵入内置于 Antigravity 窗口的桌面宠物，致敬 dsh-pet 并原生直连 aboutme-pets 9 位模型娘 1040 动作）：挂载/隐藏桌宠、切换角色、点播动作、让桌宠说话或睡觉、查询天气与模型额度、管理待办提醒。
---

# AGY 灵动桌宠 (`agy-dsh-pet`)

零侵入（不修改 `app.asar`、零独立进程、零系统托盘图标）的 Google Antigravity 内置桌面宠物插件，通过短生命周期 Ephemeral CDP 直接挂载于 Antigravity 主窗口内，实时联动思考 / 等待确认 / 回合完成 / 剩余额度。

## 1. 打开可视化控制台面板

当用户希望调整桌宠、切换模型娘角色、点播动作、调节物理手感或管理待办时，提供一键侧栏胶囊：

- [灵动桌宠控制台](sidecar://agy-dsh-pet/pet_studio/)
- 管理插件开关：[AGY 灵动桌宠](customization://agy-dsh-pet)

## 2. 通过本地 HTTP API 控制桌宠

服务端运行地址记录在：
`~/.gemini/config/plugins/agy-dsh-pet/runtime_server.json`（含 `host`、`port` 与可选 `token`）。

常用本机接口（监听 `127.0.0.1`）：
- `GET /api/state` — 查看挂载状态、配置、Antigravity 遥测与额度
- `POST /api/desktop/start` / `POST /api/desktop/stop` / `POST /api/desktop/toggle-visible` — 挂载、卸载或显示/隐藏内置桌宠
- `POST /api/play` — 点播动作：`{"animId": "吃Token", "petId": "pet-1"}`
- `POST /api/say` — 让桌宠头顶冒泡说话：`{"text": "写完代码记得喝水！"}`
- `POST /api/sleep` / `POST /api/wake` — 让桌宠进入三段式睡觉或叫醒
- `POST /api/command` — 触发 `whisper`（碎碎念）、`check-balance`（查额度并播余额档位动画）、`check-weather`（查实时天气）
- `POST /api/pets/add` — 领养一只新角色同屏多开：`{"pack": "claude"}`（支持 `gemini`, `dsh1`, `dsh`, `claude`, `gpt`, `qwen`, `glm`, `grok`, `kimi`）
- `POST /api/todos` — 添加带可选到期时间的待办：`{"text": "提交代码", "dueAt": "2026-12-04T20:00"}`
