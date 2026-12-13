# AGY 灵动桌宠 (`agy-dsh-pet`) v1.3.3

面向 Google Antigravity 的**零侵入内置桌面宠物插件**（致敬 [`PC2005-cloud/dsh-pet`](https://github.com/PC2005-cloud/dsh-pet)，原生直连 [`hunmer/aboutme-pets`](https://github.com/hunmer/aboutme-pets) 5 位精选 Q 版模型娘 640 个动画）。零第三方 npm 依赖，全包仅 ~380 KB。

## 核心特性

### 零侵入内置挂载
- **零托盘、零修改源码**：零独立托盘进程、不修改 Antigravity `app.asar`，以原生内置浮层形式运行。
- **短期 CDP 自动注入**：由原生 Sidecar（`pet_studio`）通过短期 CDP 连接自动挂载至 Antigravity 主窗口，与 `agy-wallpaper-prism` 等插件互不冲突。

### 输入栏 Token 速率与缓存遥测胶囊
- **速率与缓存全景**：实时展示流式速率（`tok/s`）、整场加权平均速率（含步数）、上一轮速率对比，以及整场与本步缓存命中率（含进度条与 Token 统计）。
- **真实后端模型路由透视**：显示实际命中的后端路由型号与内部枚举编号，直观识别灰度或路由切换。
- **轻量化防干扰交互**：点击胶囊在简略/详情视图间切换；空白新会话页自动清空防串台，自适应避让右侧按钮防重叠。

### 原生直连 5 位精选模型娘 640 动作
- **5 位干净高质感角色收录**：内置 `gemini`（墨璃）、`qwen`（Qwen）、`claude`（Claude）、`dsh1`（蓝毛女仆·新）、`dsh`（蓝毛女仆）。
- **实时去绿边与一键预缓存**：12fps Canvas 渲染透明 WebP 精灵图，内置半透明边缘绿幕去溢色（Despill）；支持 jsDelivr / GitHub Raw 双源回退、30 天本地缓存，以及控制台一键预缓存当前角色（4 并发断点续传、随时取消或清空）。
- **零闪烁热切换、专属人设与多宠同屏**：支持右键菜单或控制台零闪烁热切换角色、卡片内联改名与按角色分流的专属台词自称，支持多宠同屏活动与弹性互撞。

### 丝滑动作与物理互动
- **像素级穿透与物理手感**：像素级 Alpha 精准鼠标穿透；支持左键戳一戳、连戳傲娇生气、连续摸头杀（摸太久会害羞跳开），以及拖拽悬空反馈与 Q 弹甩抛碰撞挤压。
- **贴脚帧同步平滑漫游**：小碎步专属步速匹配，具备完整的起势、平滑位移与刹停回正过渡。
- **贴边缩边偷看**：靠近边缘可缩边隐藏，仅露半个脑袋暗中观察，绝不挡屏。
- **精准闭眼沉眠循环**：通过 `loopRange` 锁定无缝闭眼飘 `ZZZ` 帧段，周期触发说梦话，双击迷糊叫醒并伸懒腰。
- **轻音效与自定义台词**：可选开启 Web Audio 合成轻音效与动作原声，支持静默防刷屏气泡与自定义台词热重载。

### Antigravity 深度联动（Hooks + Language Server）
- **跨平台 Hooks 联动**：通过便携 `hooks.json` 响应 `SessionStart / PreInvocation / PostToolUse / PostInvocation / Stop`，工具报错时炸毛提醒，长任务或连招完成触发吃 Token、转圈、叉腰等奖励动画。
- **Language Server 状态与额度同步**：只读查询 Language Server 同步思考、忙碌、等待审批与回合完成状态及系统通知；按 5h 剩余额度 6 档触发余额动画与额度回满庆祝。

### 实时天气、内置 Sidecar 体检医生与本地 API
- **免 Key 实时天气**：接入 Open-Meteo，支持 IP 自动定位或城市覆盖查询。
- **内置「插件体检」页**：控制台按需扫描运行中的 Antigravity Sidecar 活跃连接，一键刷新卡死面板或重启清理僵死连接。
- **本机 HTTP API**：监听 `127.0.0.1` 并支持 `X-Sidecar-Token` 认证，供外部脚本与 `agy-dsh-pet` Skill 联动控制。

## 目录结构

```text
agy-dsh-pet/
├── plugin.json                       # 插件清单与元信息 (v1.3.3)
├── hooks.json                        # 跨平台便携 Hooks 配置
├── scripts/
│   └── hook-bridge.cjs               # Hooks 事件桥接脚本
├── skills/
│   └── agy-dsh-pet/
│       └── SKILL.md                  # Skill 引导与本地 HTTP API 参考
└── sidecars/
    └── pet_studio/
        ├── server.cjs                # Sidecar HTTP 服务与核心调度入口
        ├── cdp-injector.cjs          # 短期 CDP 窗口发现与浮层注入
        ├── sidecar-doctor.cjs        # Sidecar 活跃连接体检与恢复
        ├── overlay.js                # 桌宠 Canvas 渲染、物理与交互主逻辑
        ├── ui.html                   # 控制台与「插件体检」页面
        ├── ui.css                    # 控制台界面样式
        ├── overlay-modules/          # 浮层功能模块（5 个）
        │   ├── lines.js              # 内置默认台词集合
        │   ├── pose-scheduler.js     # 工作姿态停留防抖与轮换调度
        │   ├── sfx.js                # Web Audio 合成轻音效播放器
        │   ├── styles.js             # 注入样式表构建
        │   └── token-speed.js        # 输入栏 Token 速率与缓存遥测胶囊
        └── lib/                      # 服务端业务模块（7 个）
            ├── aboutme-assets.cjs    # aboutme-pets 资源缓存与双源回退
            ├── antigravity-model.cjs # 会话真实模型路由与内部枚举解析
            ├── config-store.cjs      # 插件配置校验与原子持久化
            ├── custom-quotes.cjs     # 自定义台词加载与热重载
            ├── hook-state.cjs        # Hooks 状态聚合与报错/连招触发
            ├── transcript-stats.cjs  # 会话速率、均速与缓存命中统计
            └── weather-rpc.cjs       # Language Server 只读 RPC、额度解析与天气查询
```

## 快速开始

### 1. 安装与启用
- **手动安装**：将仓库克隆或放入 `~/.gemini/config/plugins/agy-dsh-pet`，然后在 Antigravity 的 **Customizations** 中启用 **AGY 灵动桌宠**。
- **市场 / URL 安装**：在 **AGY Market** 搜索安装，或通过插件管理器的 GitHub URL 导入。

### 2. CDP 端口要求
- 桌宠自动挂载依赖 Antigravity 启用远程调试端口 **`9339`**（启动参数包含 `--remote-debugging-port=9339`）。Sidecar 仅在注入与状态同步时建立短期 CDP 连接，完成后即断开释放。

### 3. 控制台与 API 调用
- 启用后可在对话中直接唤起「灵动桌宠控制台」，或访问 `sidecar://agy-dsh-pet/pet_studio/` 管理角色、物理手感与「插件体检」。
- 运行中的 `host`、`port` 与认证 `token` 记录于 `runtime_server.json`，调用 `http://127.0.0.1:<port>/api/*` 时附带请求头 `X-Sidecar-Token: <token>` 即可（完整接口见 `skills/agy-dsh-pet/SKILL.md`）。
