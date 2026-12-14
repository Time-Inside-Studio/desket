# Desket

Desket 是一个现代化桌宠平台。

可以导入独立角色包，在桌面同时运行多个角色，使用本地互动、聊天、角色档案和人物关系网。模型和 Bot 连接在平台设置中配置。

## 安装与使用

Go 版便携目录在 Windows 上通过 `desket-go.exe` 启动，在 macOS 上通过 `Desket.app` 启动。角色包与素材独立分发。

Go + Bun 版通过便携目录启动，角色包与素材独立分发。

- [配置机器人连接](docs/bot-connections.md)
- [配置模型接口](docs/companion-api-settings.md)、[模型日志](docs/model-logs.md)
- [日志与故障排查](docs/logging.md)
- [多人聊天与自动闲聊](docs/shared-chat.md)、[角色档案](docs/character-archive.md)
- [资源导入、制包与更新](docs/package-management.md)、[角色包格式](docs/character-pack-format.md)、[插件 SDK](docs/package-plugin-sdk.md)

## 从源码运行

桌面迁移版使用 Go 1.27.3 或更新版本、Bun 1.4.4，以及系统 WebView。Windows 使用 WebView2 Runtime，macOS 使用 WKWebView。通过 Git 克隆时，使用 Git LFS 获取仓库登记的字体和合成媒体。

角色包、附加素材和外部连接组件按各自来源准备。

在项目根目录构建并运行桌面迁移版。

```sh
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

`bun run dev` 构建 Go 宿主和 Bun 业务进程，再启动带热更新的 Rsbuild 前端。React 和样式改动由 Rsbuild 热更新，旧版窗口脚本改动会刷新页面。Go 和 Bun 业务改动通过重新运行 `bun run dev` 生效。

`bun run build:mygo` 在 `dist/mygo` 生成静态前端、Go 宿主和 Bun 业务进程，`bun run start` 启动该构建。开发资料默认位于 `output/platform-dev-data-mygo-v4`。使用既有开发资料时，可按[迁移说明](docs/dev-migration-to-v4.md)生成 v4 目录，再通过 `bun run start --profile-root <绝对路径>` 启动。

桌宠的悬浮快捷菜单由 MyGo 原生绘制，徽章可使用集合主题或角色包内的图片，展开后的按钮使用应用统一样式。桌宠右键菜单使用系统原生样式。台词气泡和快捷输入框使用系统 WebView，支持文字排版、输入法、动态高度和流式状态同步。

`bun run test:mygo` 运行 Bun 兼容层和 Go 宿主的单元测试。

## 分别打包

| 版本 | 命令 | 默认输出 |
| --- | --- | --- |
| Go + Bun 桌面版 | `bun run build:mygo:portable` | `dist/mygo-release/` 下的便携目录 |
| Windows 安装版 | `bun run build:mygo:installer <便携目录>` | `dist/mygo-release/` 下的 Setup.exe |
| 桌面宿主 引擎候选 | `bun run build:desktop host` | `dist/desktop host-release/Desket-win32-x64/` |
| 桌面宿主 引擎便携版 | `bun run build:desktop host:portable` | `dist/desktop host-release/` 下的便携 ZIP、SHA-256 |

Go 便携版面向当前系统和架构，在临时目录构建并检查 Bun 入口、示例角色导入、首帧输出和 QuickJS worker 启动。命令支持追加一个新目录作为发布目标。便携版默认将配置保存在系统用户配置目录下的 `Desket/profile-v4`。

Windows 安装版使用 NSIS。构建时可通过 `MAKENSIS` 指定编译器路径。发布流程、档案保留策略和启动测量见[桌面发布说明](docs/mygo-release.md)。

Go + Bun 版使用 `dist/mygo`、`dist/runtime` 和 `dist/renderer` 构建。
