# AGY 灵动桌宠 (`agy-dsh-pet`)

专为 **Google Antigravity** 打造的**零侵入内置桌面宠物插件**（玩法致敬 [`PC2005-cloud/dsh-pet`](https://github.com/PC2005-cloud/dsh-pet)，原生直连 [`hunmer/aboutme-pets`](https://github.com/hunmer/aboutme-pets) 全套 9 位 Q 版模型娘、共 **1040** 个透明动画）。

- **零外部依赖、体积 ~270 KB**：纯 Node.js（Node 20+）+ 原生 WebSocket Ephemeral CDP，无需安装 Electron 或 FFmpeg。
- **内置于 Antigravity 窗口**：零独立桌面进程、零系统托盘图标、零修改 `app.asar`；Antigravity 自动升级不丢失，与 `agy-wallpaper-prism` 等视觉插件完美共存。
- **像素级点击穿透**：人物以外的透明像素 100% 穿透，绝不遮挡按钮、输入框或代码编辑区；戳猫或松手拖拽自动抑制误触底层按钮。

---

## ✨ 核心特性

- **原生直连 9 位模型娘 1040 动作**：
  - 默认领养 **Gemini 猫耳娘（100 动作）**，在侧边栏控制台一键切换或同屏多开 **蓝毛小女仆 (`dsh` / `dsh1`)、Claude、GPT、Qwen、GLM 蓝狐耳娘、Grok 金发小魔女、Kimi 星芒小女仆**。
  - Canvas 12fps 脏检查硬件加速直绘透明 WebP 精灵图（仅在帧号变化时重绘，隐藏时自动暂停 RAF，LRU 限 4 张省内存），支持 CDN 双源回退与本地磁盘缓存，可选开启 M4A/AAC 动作原声。
- **完整 `dsh-pet` 物理与交互**：
  - **窗口内自由漫步 & 权重动作链**：待机呼吸、转向、螃蟹走路/漂浮踏步漫游、玩耍/吃喝/才艺/节日随机表演、周期碎碎念。
  - **Q 弹拖拽甩抛 & 多宠互撞**：拖起切 `被鼠标拖拽悬空反馈`，松手带重力、反弹、摩擦与撞击动画，多开同屏两只碰撞按动量守恒弹开；支持在控制台微调全部物理参数。
  - **右键快捷点播菜单**：内置关键词搜索 + 手风琴分类胶囊，100+ 动作随点随演；支持碎碎念、查额度、查天气、开关漫游/原声、回到原位与一键隐藏。
  - **三段式睡觉 & 梦话**：右键「去睡觉」播放入睡 → 沉眠循环（屏蔽打扰 + 周期说梦话）→ 点击或右键叫醒。
- **Antigravity 实时工作状态 & 额度联动**：
  - 只读联通本地 Language Server：思考中自动在 `思考冒泡 / 写代码 / 吃Token / 忙碌点按 / 清点归档` 间轮番干活；等待审批时切换 `原地踱步张望` + 琥珀提示气泡；回合结束自动 `雀跃庆祝`。
  - 实时读取模型 5h / 每周剩余额度，按剩余比例分 6 档触发 `余额-*` 动画并支持定时播报。
- **实用小工具 & 本地 HTTP API**：
  - **实时天气**（自动 IP 定位或自定义城市 + Open-Meteo，免 API Key）。
  - **桌面待办提醒**（支持设置到期时间，越临近到期冒泡提醒越密）。
  - 开放本机 `127.0.0.1` HTTP API 与配套对话 Skill（`/api/play`、`/api/say`、`/api/sleep`、`/api/wake`、`/api/todos` 等）。

---

## 📦 安装方式

### 方式一：通过 AGY Market 一键安装（推荐）

在 Antigravity 中打开 **AGY Market** 侧边栏，点击顶部 **「链接添加」**，粘贴本仓库地址：

```text
https://github.com/luxiya233/agy-dsh-pet
```

或使用 CLI 安装：

```bash
npx --yes github:azwosile/agy-market add https://github.com/luxiya233/agy-dsh-pet
```

### 方式二：手动安装

将本仓库克隆或解压至 Antigravity 全局插件目录：

- **Windows**: `%USERPROFILE%\.gemini\config\plugins\agy-dsh-pet`
- **macOS / Linux**: `~/.gemini/config/plugins/agy-dsh-pet`

```bash
git clone https://github.com/luxiya233/agy-dsh-pet.git ~/.gemini/config/plugins/agy-dsh-pet
```

重启 Antigravity（或直接打开侧栏 `[灵动桌宠控制台](sidecar://agy-dsh-pet/pet_studio/)`）即可使用。

---

## ⚙️ 前置要求

1. **Node.js 20+**（需支持原生 `WebSocket` 与 `fetch`，且 `node` 命令在系统 `PATH` 中可用）。
2. **Antigravity 开启本地 CDP 调试端口（默认 `9339`）**：
   - 若你已安装并启用了 `agy-wallpaper-prism` 的快捷方式自动加载，CDP `9339` 已自动就绪，**零额外配置**。
   - 否则可在 Antigravity 启动快捷方式的目标参数末尾加上：`--remote-debugging-port=9339`。

---

## 🎮 日常交互速查

| 操作 | 效果 |
| :--- | :--- |
| **左键轻戳桌宠** | Q 弹挤压 + 粒子特效 + 随机点击回应动画与冒泡台词（睡觉时点一下叫醒） |
| **按住拖拽并甩出** | 触发悬空反馈动画，松手按重力/弹性/摩擦在窗口四壁碰撞反弹 |
| **右键点击桌宠** | 打开内置菜单（带搜索的 `🎬 点播动作`、碎碎念、查额度、查天气、睡觉/叫醒、开关漫游/原声、回原位、隐藏） |
| **左键点击气泡** | 立即关闭当前气泡（鼠标悬停在气泡上时自动暂停倒计时） |
| **侧栏控制台** | 对话中喊「打开灵动桌宠控制台」或点击 `sidecar://agy-dsh-pet/pet_studio/` |

---

## 📁 目录结构

```text
agy-dsh-pet/
├── plugin.json                      # Antigravity 插件元信息
├── package.json                     # 包清单（零外部依赖）
├── LICENSE                          # MIT 代码协议与第三方素材声明
├── assets/
│   └── logo.png                     # 插件图标
├── skills/
│   └── agy-dsh-pet/SKILL.md         # 对话内操控桌宠的 Agent Skill
└── sidecars/
    └── pet_studio/
        ├── sidecar.json             # Antigravity AUX_PANE Sidecar 注册清单
        ├── server.cjs               # 本地大脑服务：遥测、额度、天气、待办、素材代理、SSE 与 API
        ├── cdp-injector.cjs         # 短生命周期 Ephemeral CDP 内置挂载器
        ├── overlay.js               # Antigravity 主窗口内置桌宠舞台、物理与 12fps 精灵图引擎
        └── ui.html                  # Sidecar 侧栏可视化控制台
```

---

## 🙏 致谢与许可声明

- **代码许可**：本仓库全部源码基于 [MIT License](./LICENSE) 开源。
- **玩法灵感致谢**：[`PC2005-cloud/dsh-pet`](https://github.com/PC2005-cloud/dsh-pet)（DeepSeek Harness 桌面宠物插件，MIT License）。
- **动画素材与图标致谢**：运行时按需加载的 9 位模型娘透明 WebP 精灵图与音轨以及 `assets/logo.png` 源自 [`hunmer/aboutme-pets`](https://github.com/hunmer/aboutme-pets)（基础立绘形象源自 [`lokicorvus/crosspet`](https://github.com/lokicorvus/crosspet)）。**上述美术与动画素材遵循 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 协议：仅供个人学习与非商业性使用，公开传播或二创须署名上游仓库。**
