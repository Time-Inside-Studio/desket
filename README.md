<div align="center">

<img src="docs/assets/logo/desket-b1-framed-bg-light.png" height="80" alt="Desket">

将传统桌宠与角色扮演（RP）深度融合的桌面陪伴平台，支持低门槛自制同人角色包、多端无感同步与原生低占用

**简体中文** · [English](README.en.md)

[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-1D1815?style=flat-square)](#获取与安装)
[![Stack](https://img.shields.io/badge/stack-Go%20%C2%B7%20Bun%20%C2%B7%20React-4A423C?style=flat-square)](#架构与工程设计)
[![Package](https://img.shields.io/badge/package-.petpkg%20v4-766D66?style=flat-square)](#制作资源包)
[![License](https://img.shields.io/badge/license-MITNC--1.0-1D1815?style=flat-square)](LICENSE)

[核心体验](#核心体验) · [架构与工程设计](#架构与工程设计) · [获取与安装](#获取与安装) · [快速上手](#快速上手) · [制作资源包](#制作资源包) · [从源码构建](#从源码构建)

</div>

## 核心体验

面向日常使用与同人创作，无需了解底层技术即可上手：

- **传统桌宠与角色扮演（RP）深度融合**：不只是桌面上的静态摆件，也不只是纯文字聊天框。支持在桌面同时运行多位角色，自由拖动、贴边探头、窗口置顶、鼠标穿透、专注模式，以及可视化衣柜换装与按住对比；内置台词与互动完全离线可用，接入 AI 聊天服务后进一步解锁长期记忆、角色手记、背景资料、故事进度、主动关心，以及 2–4 人桌面气泡、纯文字群聊与合集多人舞台，还支持通过 Bot 连接接入外部聊天平台。
- **低门槛自制同人角色包**：不会写代码也能把喜欢的角色带到桌面与手机。应用内提供图形化角色编辑器，更支持「一键复制 AI 制包指令」：只需把立绘、人设、原作文本或已有素材交给 AI 助手，配合内置制包引导与离线命令即可自动建工程、校验并打包为 `.petpkg`。
- **方便无感的跨设备同步**：与 Android / Apple 端 Desket Pocket 扫码组成设备组，在局域网或私人网络下点对点自动同步角色包、聊天记录、长期记忆、相处设定与衣柜搭配。换台设备打开就能接着聊，数据直连流转，不经过公共云端服务器。

## 架构与工程设计

面向关注性能、底层架构与生态扩展的开发者：

- **原生宿主与相对更低的资源占用**：桌面端没有采用纯 Electron 捆绑完整 Chromium 的方式，而是以 **Go 原生宿主与桌宠渲染（MyGo）+ 系统 WebView（Windows WebView2 / macOS WKWebView）+ Bun 轻量业务进程**协作运行，常驻内存与分发体积相比传统 Electron 应用更为克制；Android（Kotlin + Jetpack Compose）与 Apple（SwiftUI）移动端亦全部为原生实现。
- **统一的 Core 设计理念与可扩展性**：三端共享同一套平台无关的 TypeScript 核心库 [`@desket/core`](https://github.com/Time-Inside-Studio/desket-core)（桌面以源码快照编译并核验摘要，移动端内置单文件脚本），通过 Host Protocol v1、Platform Adapter 与 Presentation IR / Plan 协议统一角色实例生命周期、状态推进、对话编排、记忆召回与世界书规则；同时开放 `.petpkg` v4 规范（角色包、合集包、扩展包、插件 SDK）、Ed25519 来源验证与结构化 JSON 输出的 `runtime package` CLI + Agent Skill，便于接入 MCP 工具链与二次扩展。

## 获取与安装

从 [GitHub Releases](https://github.com/Time-Inside-Studio/desket/releases) 获取预编译发行版，或按[从源码构建](#从源码构建)自行打包。

| 平台 | 分发形式 | 说明 |
| --- | --- | --- |
| Windows 10 / 11 | 安装版（`DesketSetup.exe`）或便携版（`.zip`），支持 x64 与 ARM64 | 需要系统 WebView2 Runtime；安装版集成开始菜单快捷方式、`.petpkg` 关联与资源管理器缩略图 |
| macOS | 应用包（`Desket.app`）或磁盘映像（`.dmg`），支持 Apple Silicon 与 Intel | 使用系统 WKWebView；拖入「应用程序」后即可运行 |

**Windows 便携版与安装版**

安装版默认安装至 `%LOCALAPPDATA%\Programs\Desket`，用户数据保存在系统配置目录的 `Desket/profile-v5`（卸载时默认保留档案）。便携版解压后直接运行 `desket.exe`。

**macOS 首次启动与辅助功能**

未经过 Apple 公证的构建在首次打开时可能受到系统拦截，可在「系统设置 → 隐私与安全性」中选择「仍要打开」。若希望在使用截图工具框选时自动让位桌宠置顶状态，需在「系统设置 → 隐私与安全性 → 辅助功能」中允许 Desket 并重启应用。

**托盘与后台运行**

关闭主窗口后，Desket 会保留在 Windows 系统托盘或 macOS 菜单栏中，可随时重新打开主窗口、控制运行中的角色、切换桌面免打扰或退出程序。

## 快速上手

运行角色需要准备 Desket 资源包（v4 `.petpkg`）。如需自制角色或作品合集，可先查看[制作资源包](#制作资源包)。

1. **启动应用**：Windows 安装版从开始菜单启动，便携版运行 `desket.exe`；macOS 打开 `Desket.app`。源码用户可按[从源码构建](#从源码构建)启动。
2. **导入资源包**：将 `.petpkg` 拖入主窗口，或在「资源包」点击「导入包文件」，核对名称、版本、来源验证与依赖预览后点击「确认安装」。支持同时导入角色包与所属合集包。
3. **启动角色**：在「角色库」选中已安装的角色，点击「启动角色」。角色显示在桌面后，可拖动调整位置，右键打开日常互动、衣柜与角色菜单。
4. **配置在线聊天（可选）**：本地台词与换装完全离线可用。如需自由对话，在「设置 → 聊天与智能 → AI 聊天服务」填写服务地址与访问密钥并保存，指定聊天模型后即可右键角色打开「快速聊天」。

更多功能说明见[使用手册](docs/user-guide.md)，日志与故障排查见[日志与故障排查](docs/logging.md)。

## 制作资源包

Desket 使用 v4 `.petpkg` 格式封装角色包、合集包（背景资料、共享场景、人物关系、故事进度与界面主题）、扩展包及功能插件。推荐使用内置 Skill 配合 `runtime package` CLI（可直接由 AI 助手调用，或接入 MCP 工具链）完成制包，也支持使用图形化角色编辑器或命令行手工制作。

### 使用自带 Skill 与 Runtime CLI / MCP（推荐）

Desket 随程序提供一组离线制包 Skill（位于 `docs/package-skills/`）和命令行工具 `runtime package`。所有命令均接收标准参数并返回结构化 JSON，适合作为 AI 助手的本地工具或封装为 MCP 工具调用。

1. **获取引导指令**：在桌面端打开「资源包 → 制作包」，点击「复制 AI 制包指令」；或在安装目录运行：

   ```sh
   # macOS / Linux
   ./runtime package guide

   # Windows (PowerShell)
   .\runtime.exe package guide
   ```

   该命令会输出本机引导 Skill 路径、`runtime package` 调用参数数组以及起始提示词。
2. **交给 AI 助手执行**：将提示词粘贴到具备本地文件读写与命令执行（或 MCP 工具调用）能力的 AI 助手中，并说明现有素材（立绘、原作文本、工程目录或已有 `.petpkg`）与目标范围；也可直接将 `docs/package-skills/` 下的技能目录接入所用 Agent 工具。
3. **自动建工程与校验**：AI 助手会按 `desket-guide` 逐步确认需求，按需读取专项 Skill 生成可编辑工程，并通过 `runtime package` 执行 `init-character`、`init-collection`、`unpack`、`check`、`check-pair`、`pack`、`verify` 等命令完成校验与打包。
4. **导入核对**：将校验通过的 `.petpkg` 拖入 Desket 安装，启动角色检查锚点、图层与对话表现。

| Skill | 用途 | 入口 |
| --- | --- | --- |
| `desket-guide` | 总引导流程，按步骤协作制作角色卡、背景资料、故事进度或升级旧包 | [SKILL.md](docs/package-skills/desket-guide/SKILL.md) |
| `desket-pack` | 角色包、合集包与扩展包的工程构建、检查、打包与校验 | [SKILL.md](docs/package-skills/desket-pack/SKILL.md) |
| `desket-story-extract` | 从原作脚本、对话表或设定资料提取可追溯的人物与剧情证据 | [SKILL.md](docs/package-skills/desket-story-extract/SKILL.md) |
| `desket-character-card` | 生成角色资料、人设、本地互动与分阶段剧情状态 | [SKILL.md](docs/package-skills/desket-character-card/SKILL.md) |
| `desket-worldbook` | 整理日常合集背景资料与按剧情解锁的时间线世界书 | [SKILL.md](docs/package-skills/desket-worldbook/SKILL.md) |
| `desket-timeline` | 编排共通线、分支节点与角色知情边界的故事进度数据 | [SKILL.md](docs/package-skills/desket-timeline/SKILL.md) |
| `desket-story-review` | 复核跨包引用、人物还原度、知情隔离与分支一致性 | [SKILL.md](docs/package-skills/desket-story-review/SKILL.md) |

### 手工制作（角色编辑器与 CLI）

- **角色编辑器**：打开「资源包 → 制作包 → 角色编辑器」，新建角色并填写稳定角色 ID，导入透明背景站姿 PNG，配置脚底与气泡锚点、服装/表情图层和默认人设，保存可编辑工程后导出 `.petpkg`。
- **工程文件与 CLI**：参考[资源包格式规范](docs/character-pack-format.md)与[可编辑示例](docs/package-examples/README.md)编写 `project.json` 与 `payload/`，通过 `runtime package` 执行初始化、校验与打包（源码工作区先执行 `bun tools/build-host.cts`，再用 `bun tools/manage-packages.cts` 调用相同子命令）：

  ```sh
  # 查看全部子命令与参数
  ./runtime package help

  # 初始化角色或合集工程
  ./runtime package init-character --directory=<char-dir> --id=<char-id> --name=<name> --image=<standing.png> --collection=<collection-id>
  ./runtime package init-collection --directory=<col-dir> --id=<collection-id> --name=<name> --members=<char-id-1>,<char-id-2>

  # 单包检查、跨包关联检查、打包与归档校验
  ./runtime package check --project=<project>/project.json
  ./runtime package check-pair --character=<char-dir>/project.json --collection=<col-dir>/project.json
  ./runtime package pack --project=<project>/project.json --output=<out>.petpkg
  ./runtime package verify --archive=<out>.petpkg
  ```

延伸阅读：[资源包制作与管理](docs/package-management.md) · [格式规范](docs/character-pack-format.md) · [制包参考](docs/package-skills/desket-pack/references/authoring.md) · [可编辑示例](docs/package-examples/README.md) · [插件 SDK](docs/package-plugin-sdk.md)。

## 从源码构建

需要 Git LFS、Go 1.27.3 及以上、Bun 1.4.4 与系统 WebView（Windows 为 WebView2 Runtime，macOS 为 WKWebView）。完整测试还会用到 Node.js 24。

```sh
git clone https://github.com/Time-Inside-Studio/desket.git
cd desket
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

启动并看到「我的空间」后即可导入测试角色。默认开发资料目录为 `output/platform-dev-data-mygo-v5`；修改 React 界面与样式可直接生效，修改 Go 或 Bun 运行时代码后需重新执行 `bun run dev`。

| 场景 | 命令 | 额外说明 |
| --- | --- | --- |
| 提交前检查 | `bun run check` | 依次校验 Core 快照、TypeScript 类型与 Oxlint |
| Windows 发布打包 | `bun run build:mygo:release` | 需 Rust MSVC 工具链与 VS C++ 生成工具，输出至 `dist/mygo-release/` |
| macOS 磁盘映像 | `bun run build:mygo:dmg` | 需在 macOS 上安装 `uv`（`uvx`），同时生成 `Desket.app` 与 `.dmg` |

架构划分、测试与发布流程见[开发指南](docs/contributing/README.md)与[打包发布](docs/contributing/release.md)。

## 相关仓库

| 仓库 | 说明 |
| --- | --- |
| [desket-core](https://github.com/Time-Inside-Studio/desket-core) | 跨端共享的 TypeScript 核心库（角色运行时、对话、记忆与表现协议） |
| [desket-pocket-android](https://github.com/Time-Inside-Studio/desket-pocket-android) | Desket Pocket Android 原生客户端 |
| [desket-pocket-apple](https://github.com/Time-Inside-Studio/desket-pocket-apple) | Desket Pocket Apple 原生客户端（iPhone / iPad） |

## 支持与反馈

给仓库点一个 Star 是支持项目最直接的方式。问题排查与脱敏诊断报告导出见[日志与故障排查](docs/logging.md)，Bug 反馈与功能建议请提交至 [GitHub Issues](https://github.com/Time-Inside-Studio/desket/issues)。

## 许可证

本项目自有代码采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)。随项目提供的第三方组件及资源分别适用其各自的许可条款。
