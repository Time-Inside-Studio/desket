# Desket

Desket 是一个现代化桌宠平台。

可以导入独立角色包，在桌面同时运行多个角色，使用本地互动、聊天、角色档案和人物关系网。模型和 Bot 连接在平台设置中配置。

## 安装与使用

Go 版便携目录在 Windows 上通过 `desket-go.exe` 启动，在 macOS 上通过 `Desket.app` 启动。角色包与素材独立分发。

Electron 版完整便携 ZIP 内含引擎和安装器。解压后可用安装器选择程序目录和外部资料目录。

- [配置机器人连接](docs/bot-connections.md)
- [配置模型接口](docs/companion-api-settings.md)、[模型日志](docs/model-logs.md)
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

`bun run build:mygo` 在 `dist/mygo` 生成静态前端、Go 宿主和 Bun 业务进程，`bun run start` 启动该构建。Go 版默认在 `output/platform-dev-data-mygo` 保存开发数据。可以通过 `bun run start --profile-root <绝对路径>` 使用已有开发资料。

Go 版的悬浮菜单使用 MyGo 原生 UI，布局计算、预测热区和业务动作继续复用现有运行时。台词气泡和快捷输入框暂时保留系统 WebView，以便继续使用已有的文字排版、输入法、动态高度和流式状态同步。

`bun run test:mygo` 运行 Bun 兼容层和 Go 宿主的单元测试。

## 分别打包

| 版本 | 命令 | 默认输出 |
| --- | --- | --- |
| Go + Bun 桌面版 | `bun run build:mygo:portable` | `dist/mygo-release/` 下的便携目录 |
| Electron 引擎候选 | `bun run build:electron` | `dist/electron-release/Desket-win32-x64/` |
| Electron 引擎便携版 | `bun run build:electron:portable` | `dist/electron-release/` 下的便携 ZIP、SHA-256 |

Go 便携版面向当前系统和架构，在临时目录构建并检查 Bun 入口、示例角色导入、首帧输出和 QuickJS worker 启动。命令支持追加一个新目录作为发布目标。便携版默认将配置保存在系统用户配置目录下的 `Desket/profile`。

Electron 版使用 `dist/electron`、`dist/runtime` 和 `dist/renderer` 构建。Electron 依赖准备、开发命令和候选产物说明见[源码构建](docs/source-sharing.md)。
