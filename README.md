# Desket

Desket 是一个现代化桌宠平台。

可以导入独立角色包，在桌面同时运行多个角色，使用本地互动、聊天、角色档案和人物关系网。模型和 Bot 连接在平台设置中配置。

## 安装与使用

Go 版便携目录在 Windows 上通过 `desket.exe` 启动，在 macOS 上通过 `Desket.app` 启动。角色包与素材独立分发。

- [使用手册](docs/user-guide.md)：首次启动、模型、机器人、多人聊天与角色档案。
- [日志与故障排查](docs/logging.md)：系统诊断、模型日志和诊断包。
- [资源导入与创作](docs/package-management.md)：资源包管理、离线制包、信任和恢复。
- [角色、集合与外观格式](docs/character-pack-format.md)和[插件 SDK](docs/package-plugin-sdk.md)：创作规范与接口。
- [开发与架构](docs/source-sharing.md)、[桌面发布与性能](docs/mygo-release.md)：开发环境、模块边界与分发。
- [公开示例](docs/package-examples/README.md)、[创作技能](docs/package-skills/desket-pack/SKILL.md)与[制包参考](docs/package-skills/desket-pack/references/authoring.md)：离线创作与样例工程。

## 从源码运行

桌面迁移版使用 Go 1.27.3 或更新版本、Bun 1.4.4，以及系统 WebView。Windows 使用 WebView2 Runtime，macOS 使用 WKWebView。通过 Git 克隆时，使用 Git LFS 获取仓库登记的字体和合成媒体。

角色包、附加素材和外部连接组件按各自来源准备。

在项目根目录构建并运行桌面迁移版。

```sh
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

`bun run dev` 构建 Go 宿主和 Bun 业务进程，再启动带热更新的 Rsbuild 前端。React 和样式改动由 Rsbuild 热更新，旧版窗口脚本改动会刷新页面。Go 和 Bun 业务改动通过重新运行 `bun run dev` 生效。

`bun run build:mygo` 在 `dist/mygo` 生成静态前端、Go 宿主和 Bun 业务进程，`bun run start` 启动该构建。开发资料默认位于 `output/platform-dev-data-mygo-v5`，也可通过 `bun run start --profile-root <绝对路径>` 指定独立的空目录或新版资料目录。新版从默认设置和空白用户记录开始，旧资源通过资源包导入。

桌宠的悬浮快捷菜单由 MyGo 原生绘制，徽章可使用集合主题或角色包内的图片，展开后的按钮使用应用统一样式。桌宠右键菜单使用系统原生样式。台词气泡和快捷输入框使用系统 WebView，支持文字排版、输入法、动态高度和流式状态同步。

桌宠右键提供快速聊天、独立聊天、日常互动、外观、桌面行为和窗口控制。托盘集中管理角色阵容、窗口和平台设置；开启鼠标穿透或专注模式后，可从托盘的角色菜单恢复鼠标交互。「隐藏桌宠」收起该角色的桌面附属窗口，独立聊天和角色概览继续保留；托盘的「隐藏所有角色窗口」和 `Ctrl+Alt+H` 共用恢复记录，再次操作会还原先前的窗口状态。托盘中的桌面免打扰暂停自动散步、桌面主动提示和自动共同互动，手动聊天与远端消息继续运行。

右键的「切换衣服」「切换表情」和「姿态」默认打开原生衣柜 Beta 的对应标签，衣服、配件和表情共用一份角色草稿。选择候选项后可按住「试穿」，松开即可回到角色的实时画面；确认后整套应用，默认沿用当前活动方式，也可在姿态标签选择固定姿态。角色忙碌时可选择稍后应用，在右键或托盘撤销；待应用搭配保留至该角色本次运行结束。平台设置的桌面交互区域提供「传统模式」和「衣柜模式 Beta」全局切换。

`Ctrl+Alt+C` 打开焦点角色的快速聊天，在穿透或专注状态下打开独立聊天；`Ctrl+Alt+F` 切换焦点角色的专注状态，`Ctrl+Alt+R` 恢复普通外观。

`bun run test:mygo` 运行 Bun 兼容层和 Go 宿主的单元测试。

`bun run test:wardrobe` 构建桌面版，并运行原生窗口、右键入口、衣柜草稿和角色生命周期的自动自测；测试范围见[桌面发布说明](docs/mygo-release.md)。

## 分别打包

| 版本 | 命令 | 默认输出 |
| --- | --- | --- |
| Go + Bun 桌面版 | `bun run build:mygo:portable` | `dist/mygo-release/windows-<arch>`（或 `darwin-<arch>`） |
| Windows 安装版 | `bun run build:mygo:installer` | `dist/mygo-release/Desket-<版本>-<arch>-Setup.exe` |
| Windows 一键发布 | `bun run build:mygo:release` | 依次构建上述便携目录与 Setup.exe |

Go 便携版面向当前系统和架构，在临时目录构建并检查 Bun 入口、示例角色导入、首帧输出和 QuickJS worker 启动。命令支持追加一个新目录作为发布目标。便携版默认将配置保存在系统用户配置目录下的 `Desket/profile-v5`。

Windows 安装版使用 NSIS。构建时可通过 `MAKENSIS` 指定编译器路径。发布流程、档案保留策略和启动测量见[桌面发布说明](docs/mygo-release.md)。

Go + Bun 版使用 `dist/mygo`、`dist/runtime` 和 `dist/renderer` 构建。
