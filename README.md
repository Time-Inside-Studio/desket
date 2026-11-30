# Desket

Desket 是一个现代化桌宠平台。

可以导入独立角色包，在桌面同时运行多个角色，使用本地互动、聊天、角色档案和人物关系网。模型和 Bot 连接在平台设置中配置。

## 安装与使用

完整便携 ZIP 内含 Desket 引擎和安装器，角色包与素材独立分发。解压后运行安装器，选择新的程序目录和外部资料目录。

- [配置机器人连接](docs/bot-connections.md)
- [配置模型接口](docs/companion-api-settings.md)、[模型日志](docs/model-logs.md)
- [多人聊天与自动闲聊](docs/shared-chat.md)、[角色档案](docs/character-archive.md)
- [资源导入、制包与更新](docs/package-management.md)、[角色包格式](docs/character-pack-format.md)、[插件 SDK](docs/package-plugin-sdk.md)

## 从源码运行

需要 Bun 和 Electron 安装脚本所需的 Node.js。通过 Git 克隆时，先运行 `git lfs install`，并用 `git lfs pull` 获取仓库登记的字体和合成媒体。

角色包、附加素材和外部连接组件按各自来源准备。

在仓库根目录执行：

```sh
bun install
bun run dev
```

`bun run dev` 使用开发服务器，`bun run start` 使用构建后的前端。检查、测试、打包与源码分享步骤见[从源码安装、运行与构建](docs/source-sharing.md)。
