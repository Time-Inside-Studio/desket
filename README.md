<div align="center">

<img src="assets/icon.png" width="104" alt="Desket">

# Desket

**把喜欢的游戏角色带到 Windows 和 macOS 桌面。**

从一张立绘开始做桌宠，给角色换装、聊天，或让同一作品里的角色一起出场。

[使用快速上手](#使用快速上手) · [制作游戏资源包](#制作游戏资源包) · [开发快速上手](#开发快速上手)

</div>

## 使用快速上手

准备一份 Desket 角色包（`.petpkg`）。手头有角色立绘时，可以先[制作自己的角色包](#制作游戏资源包)。

1. **打开 Desket**。Windows 安装后从开始菜单启动，便携版运行 `desket.exe`。macOS 打开 `Desket.app`。源码用户从[开发快速上手](#开发快速上手)启动。
2. **导入角色**。将 `.petpkg` 拖入主窗口，或在「资源包」点「导入包文件」。核对角色名和版本，点「确认安装」。
3. **启动陪伴**。在「角色库」选中角色，点「启动角色」。角色出现在桌面后，拖动调整位置，右键打开日常互动和衣柜。
4. **按需开启在线聊天**。在「设置 → 链接」保存模型服务地址和密钥，在「用途配置」选择文字聊天模型并保存。右键角色打开「快速聊天」。

关掉主窗口后，可以从托盘找回角色或退出平台。查看[使用手册](docs/user-guide.md)了解多人聊天、人物关系和设备同步。遇到问题时，按[日志与故障排查](docs/logging.md)导出诊断信息。

## 制作游戏资源包

先做一个能在桌面上互动的角色，再添加同伴、背景和故事。下面用虚构游戏《雾港》的灯塔守夜人米拉做例子。

### 从一张立绘做出角色

准备一张你有权使用的透明背景站姿 PNG。角色编辑器可以直接把这张图做成静态桌宠。

1. 打开「资源包 → 制作包 → 角色编辑器」，在「新建角色」填写「米拉」。角色 ID 可以留空自动生成，也可以填 `harbor.mira`。
2. 点「选择站姿 PNG」，在「合成预览」里把「脚底锚点」放到鞋底，把「气泡锚点」放在头部附近。
3. 在「默认人设」写下角色的身份和说话方式，例如「米拉负责守灯塔，习惯先报天气，再问来客从哪里来」。
4. 点「另存可编辑工程」保留素材和工程文件，再点「导出 .petpkg」。把导出的包拖回主窗口，安装并启动米拉，检查站位和气泡位置。

### 把一款游戏做成一组角色

| 你想加的内容 | 下一步 |
| --- | --- |
| 雨衣、帽子和眨眼动作 | 在角色编辑器复制服装、添加图层或替换眼睛帧。查看[立绘与动画](docs/character-pack-format.md#必需入口与素材绑定) |
| 第二个角色和共同场景 | 为每个角色保留独立 ID，按[双角色制包示例](docs/package-management.md#给同一款游戏做两个角色和一个集合)把米拉和诺亚加入同一个集合，再添加[共享场景](docs/character-pack-format.md#共享场景) |
| 地名、阵营和剧情进度 | 把共享设定写进[集合世界书](docs/character-pack-format.md#集合世界书)，按[时间线](docs/story/story-timeline.md)安排剧情节点 |

也可以在「资源包 → 制作包」点「复制 AI 制包指令」，粘贴到能读写本地文件、执行命令的 AI 助手，再说明已有素材和目标。生成后按[资源包制作与管理](docs/package-management.md)检查并导入。

[可编辑示例](docs/package-examples/README.md) · [制包参考](docs/package-skills/desket-pack/references/authoring.md) · [插件 SDK](docs/package-plugin-sdk.md)

## 开发快速上手

准备 Git LFS、Go 1.27.3 或更高版本、Bun 1.4.4 和系统 WebView。Windows 使用 WebView2 Runtime，macOS 使用 WKWebView。源码和运行所需的共享模块都在本仓库里。

```sh
git clone https://github.com/Time-Inside-Studio/desket.git
cd desket
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

看到「我的空间」后即可导入角色。开发资料默认保存在 `output/platform-dev-data-mygo-v5`。修改 React 组件或样式后可直接查看效果，修改 Go 或 Bun 业务代码后重新运行 `bun run dev`。

提交前运行 `bun run check`。模块划分、测试和分发分别见[开发指南](docs/contributing/README.md)与[打包发布](docs/contributing/release.md)。
