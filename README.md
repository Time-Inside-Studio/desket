<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo/desket-b1-framed-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo/desket-b1-framed-light.png">
  <img src="docs/assets/logo/desket-b1-framed-light.png" height="72" alt="Desket">
</picture>

简体中文 · [English](README.en.md)

Windows 与 macOS 桌面角色陪伴平台，支持多角色桌宠、衣柜换装、单人与多人对话、集合场景、多设备同步及 `.petpkg` 资源包管理。

[使用快速上手](#使用快速上手) · [制作游戏资源包](#制作游戏资源包) · [开发快速上手](#开发快速上手) · [相关仓库](#相关仓库)

</div>

## 使用快速上手

运行角色需要准备 Desket 资源包（v4 `.petpkg`）。如需自制角色或作品合集，可先查看[制作游戏资源包](#制作游戏资源包)。

1. **启动应用**。Windows 安装版从开始菜单启动，便携版运行 `desket.exe`；macOS 打开 `Desket.app`。源码用户可按[开发快速上手](#开发快速上手)启动。
2. **导入资源包**。将 `.petpkg` 拖入主窗口，或在「资源包」点击「导入包文件」。核对包名、版本与依赖预览后点击「确认安装」。支持同时导入角色包与所属集合包。
3. **启动角色**。在「角色库」选中已安装的角色，点击「启动角色」。角色显示在桌面后，可拖动调整位置，右键打开日常互动、衣柜与角色菜单。
4. **配置在线聊天（可选）**。本地台词与换装支持离线使用。如需自由对话，在「设置 → AI 聊天」填写模型服务地址和密钥并保存，再于「模型设置」指定文字聊天模型。右键角色即可打开「快速聊天」。

关闭主窗口后，可通过系统托盘（macOS 菜单栏）重新打开窗口、管理运行中的角色或退出平台。更多功能见[使用手册](docs/user-guide.md)，故障排查与日志导出见[日志与故障排查](docs/logging.md)。

## 制作游戏资源包

Desket 使用 v4 `.petpkg` 格式封装角色、作品集合（世界书、共享场景、人物关系、原作时间线与界面主题）、素材扩展及功能插件。平台推荐使用自带 Skill 配合 `runtime package` CLI（可直接由 AI 助手调用，或接入 MCP 工具链）完成制包，也支持在角色编辑器或命令行中手工制作。

### 使用自带 Skill 与 Runtime CLI / MCP 制作（推荐）

Desket 随程序提供一组制包 Skill（位于 `docs/package-skills/`）和离线制包命令 `runtime package`。`runtime package` 接收标准参数并返回结构化 JSON，适合作为 AI 助手的本地命令工具或封装为 MCP 工具调用。

1. **获取引导指令**。在桌面端打开「资源包 → 制作包」，点击「复制 AI 制包指令」；或在安装目录运行：

   ```sh
   # macOS / Linux
   ./runtime package guide

   # Windows (PowerShell)
   .\runtime.exe package guide
   ```

   该命令会输出本机引导 Skill 路径、`runtime package` 调用参数数组以及起始提示词。
2. **交给 AI 助手执行**。将提示词粘贴到具备本地文件读写与命令执行（或 MCP 工具调用）能力的 AI 助手中，并说明现有素材（立绘、原作文本、工程目录或已有 `.petpkg`）与目标范围。也可直接将 `docs/package-skills/` 下的技能目录接入所用 Agent 工具。
3. **自动建工程与校验**。AI 助手会按 `desket-guide` 逐步确认需求，按需读取专项 Skill 生成可编辑工程，并通过 `runtime package` 执行 `init-character`、`init-collection`、`unpack`、`check`、`check-pair`、`pack`、`verify` 等命令完成校验与打包。
4. **导入核对**。将校验通过的 `.petpkg` 拖入 Desket 安装，启动角色检查锚点、图层与对话表现。

内置 Skill 列表：

| Skill | 用途 | 路径 |
| --- | --- | --- |
| `desket-guide` | 总引导流程，按步骤协作制作角色卡、世界书、时间线或升级旧包 | [SKILL.md](docs/package-skills/desket-guide/SKILL.md) |
| `desket-pack` | 角色包、集合包与资源扩展的工程构建、检查、打包与校验 | [SKILL.md](docs/package-skills/desket-pack/SKILL.md) |
| `desket-story-extract` | 从原作脚本、对话表或设定资料提取可追溯的人物与剧情证据 | [SKILL.md](docs/package-skills/desket-story-extract/SKILL.md) |
| `desket-character-card` | 生成角色资料、人设、本地互动与分阶段剧情状态 | [SKILL.md](docs/package-skills/desket-character-card/SKILL.md) |
| `desket-worldbook` | 整理日常集合世界书与按剧情解锁的时间线世界书 | [SKILL.md](docs/package-skills/desket-worldbook/SKILL.md) |
| `desket-timeline` | 编排共通线、分支节点与角色知情边界的时间线数据 | [SKILL.md](docs/package-skills/desket-timeline/SKILL.md) |
| `desket-story-review` | 复核跨包引用、人物还原度、知情隔离与分支一致性 | [SKILL.md](docs/package-skills/desket-story-review/SKILL.md) |

### 手工制作（角色编辑器与命令行）

如果不使用 AI 助手，可以通过桌面端图形界面或命令行手工完成制作：

- **角色编辑器**：打开「资源包 → 制作包 → 角色编辑器」，新建角色并填写稳定角色 ID，导入透明背景站姿 PNG，配置脚底与气泡锚点、服装/表情图层和默认人设，保存可编辑工程后导出 `.petpkg`。
- **工程文件与 CLI**：参考[资源包格式规范](docs/character-pack-format.md)与[可编辑示例](docs/package-examples/README.md)编写 `project.json` 与 `payload/`，通过 `runtime package` 执行初始化、校验与导出（源码工作区先执行 `bun tools/build-host.cts`，再用 `bun tools/manage-packages.cts` 调用相同子命令）：

  ```sh
  # 查看全部子命令与参数
  ./runtime package help

  # 初始化角色或集合工程
  ./runtime package init-character --directory=<char-dir> --id=<char-id> --name=<name> --image=<standing.png> --collection=<collection-id>
  ./runtime package init-collection --directory=<col-dir> --id=<collection-id> --name=<name> --members=<char-id-1>,<char-id-2>

  # 单包检查、跨包关联检查、打包与归档校验
  ./runtime package check --project=<project>/project.json
  ./runtime package check-pair --character=<char-dir>/project.json --collection=<col-dir>/project.json
  ./runtime package pack --project=<project>/project.json --output=<out>.petpkg
  ./runtime package verify --archive=<out>.petpkg
  ```

详细流程、图片导出预设、集合配置及插件接口见：[资源包制作与管理](docs/package-management.md) · [格式规范](docs/character-pack-format.md) · [制包参考](docs/package-skills/desket-pack/references/authoring.md) · [可编辑示例](docs/package-examples/README.md) · [插件 SDK](docs/package-plugin-sdk.md)。

## 开发快速上手

构建与运行依赖：Git LFS、Go 1.27.3 及以上、Bun 1.4.4 及系统 WebView（Windows 为 WebView2 Runtime，macOS 为 WKWebView）。完整测试还会用到 Node.js 24。

```sh
git clone https://github.com/Time-Inside-Studio/desket.git
cd desket
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

启动并看到「我的空间」后即可导入测试角色。默认开发资料目录为 `output/platform-dev-data-mygo-v5`。修改 React 界面与样式可直接生效；修改 Go 或 Bun 运行时代码后需重新执行 `bun run dev`。

提交前运行：

```sh
bun run check
```

架构划分、测试与发布流程见[开发指南](docs/contributing/README.md)和[打包发布](docs/contributing/release.md)。

## 相关仓库

| 仓库 | 说明 |
| --- | --- |
| [desket-core](https://github.com/Time-Inside-Studio/desket-core) | 跨端共享的 TypeScript 核心库（角色运行时、对话、记忆与表现协议） |
| [desket-pocket-apple](https://github.com/Time-Inside-Studio/desket-pocket-apple) | Apple 平台客户端（iPhone / iPad） |
| [desket-pocket-android](https://github.com/Time-Inside-Studio/desket-pocket-android) | Android 客户端 |
