# AGY 灵动桌宠 (`agy-dsh-pet`)

专为 Google Antigravity 打造的**零侵入透明置顶桌面宠物插件**（灵感与玩法致敬 [`PC2005-cloud/dsh-pet`](https://github.com/PC2005-cloud/dsh-pet)，原生直连 [`hunmer/aboutme-pets`](https://github.com/hunmer/aboutme-pets) 全套 9 位 Q 版模型娘 1040 个动画）。

## 核心特性
- **零侵入设计**：完全不修改 Antigravity `app.asar`，通过原生 Sidecar（`pet_studio`）+ 独立透明 Electron 悬浮窗运行，与 `gemini-neko-cockpit`、`agy-wallpaper-prism` 等插件完全互不冲突。
- **像素级 Alpha 鼠标穿透**：透明背景完全穿透不挡操作，指针落在人物或气泡上自动响应左键戳一戳、按住拖拽、右键原生菜单。
- **全桌面漫步 & Q 弹物理抛掷**：拖拽悬空反馈、甩抛惯性反弹、四壁与任务栏碰撞挤压形变、支持多只桌宠同屏自由漫游与弹性互撞。
- **原生直连 `aboutme-pets` 9 位模型娘**：无需 FFmpeg 转码，Canvas 12fps 硬件加速直绘透明 WebP 精灵图（自动本地磁盘缓存 + CDN 双源回退），可选开启 M4A/AAC 动作原声。
- **Antigravity 实时工作状态 & 额度联动**：只读查询 Language Server，思考 / 忙碌 / 等待审批 / 回合完成自动切换工作动画并可弹原生系统通知；按 5h 剩余额度 6 档触发余额动画与气泡。
- **睡觉三段式 & 梦话**：右键「去睡觉」或悬停按 `S` 触发入睡 → 沉眠循环（周期说梦话，屏蔽打扰）→ 点击/右键叫醒。
- **天气与 HTTP 对外控制接口**：免 Key 查实时天气（Open-Meteo），开放本机 HTTP API 供其他脚本与 Skill 联动。
