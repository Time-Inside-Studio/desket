# Desket 桌面发布与性能

## 平台图标

`assets/icon.png` 用于管理界面、托盘和默认桌宠徽章。`assets/icon.ico` 用于 Windows 安装器和应用程序，更新后运行 `go generate ./cmd/desket-go` 同步可执行文件的图标资源。`assets/icon.icns` 用于 macOS 应用包。

## Windows 安装包

```powershell
bun run build:mygo:portable dist/mygo-release/windows-x64
$env:MAKENSIS = 'C:\Program Files (x86)\NSIS\makensis.exe'
bun run build:mygo:installer dist/mygo-release/windows-x64
```

`MAKENSIS` 可指向 NSIS 3.11 的编译器，默认从 PATH 查找 `makensis.exe`。安装包构建器接受第二个参数来指定输出文件。便携构建随目标系统和架构发布，JS 依赖、第三方许可声明、QuickJS WASM 和 Koffi 原生模块位于 `dist/vendor`。

安装版使用与便携目录相同架构的 Windows 构建环境（x64 或 ARM64），需要 Rust stable MSVC 工具链、Visual Studio C++ 生成工具、Windows SDK 和 Windows PowerShell。安装包构建器从 `desket-portable.json` 核对架构和资源包打开能力，按 `tools/petpkg-thumbnail/Cargo.lock` 编译原生缩略图组件。`art.ps1` 使用应用图标和微软雅黑生成安装器插图及类型角标，生成物位于 `dist/petpkg-thumbnail`。组件随附的依赖声明位于安装目录的 `thumbnail-notices.json`。

`dist/vendor/notices.json` 汇总 JS 依赖的许可资料，`dist/vendor/native-notices.json` 按桌面可执行文件的构建信息收集 Go 工具链及依赖模块的许可文件。MyGo 的 MIT 许可同时保存在 `assets/ui/licenses/mygo-0.9.2/LICENSE` 并显示在「关于」中。最终候选版的 native inventory 含 Go 1.27.3 和 6 个模块；模块版本、可识别的 LICENSE、NOTICE、COPYING、PATENTS 文件由构建过程写入清单。

便携包构建时从固定的 Bun 提交下载上游许可说明并核对 SHA-256。`dist/vendor/bun-license.md` 和「关于」提供离线原文，`dist/vendor/bun-runtime.json` 记录 Bun、WebKit 的源码提交与许可原文摘要；构建使用与记录匹配的 Bun 版本。构建从该原文解析静态链接库表，输出 `dist/vendor/bun-static-components.json`，逐项记录组件名、上游声明许可、可取得的源码和许可链接，以及源码修订、许可原文路径、重链接材料路径和审核状态。清单生成会校验静态库章节和 `bun sync-webkit-source`、`bun run build:local` 两项重链接说明；条目审核状态初始为 `pending`，由发布审核记录逐项更新。

### 正式发布许可审核

`dist/vendor` 提供 JS 依赖与 Go 模块的声明、Bun 许可原文和运行时来源记录。Bun 1.4.4 的原文包含 54 行静态组件及衍生项目记录。审核记录以最终待发布目录为输入，逐项核实下列材料并将凭证留档：

| 范围 | 可重复核对内容 | 发布记录凭证 |
| --- | --- | --- |
| JS 依赖 | `notices.json` 的包名、版本、SPDX 声明与随附原文；对照实际打包的依赖目录和打包清单 | 依赖清单摘要、许可原文路径及逐项结论 |
| Go 原生组件 | `native-notices.json` 中可执行文件嵌入的工具链、模块版本和收集到的声明文件 | 对应源码标签或提交、完整许可文件及附加声明适用性 |
| Bun 静态组件 | `bun-static-components.json` 与同目录 `bun-license.md` 的版本、提交和摘要；核对表中每个静态组件及许可链接 | 上游源码修订、对应许可全文路径、差异或补充声明、审核人和结论 |
| 重新链接材料 | Bun 上游记录的 WebKit 修订、`bun sync-webkit-source` 与 `bun run build:local` 步骤 | 可获取的对象文件或等效材料位置、工具链与重建步骤记录 |

当前交付物已提供 Bun 上游组件表和重链接说明；组件源码逐项审阅、全部许可原文与适用声明核对、面向用户的重新链接材料验证属于正式发布记录中的待完成项目。只有在审核记录补齐对应凭证与结论后，发布记录才将相应项目标记为完成。重建清单可通过重新打包生成，SHA-256 对比确保输入的 Bun 许可原文与固定提交一致。

安装器将程序放在 `%LOCALAPPDATA%\Programs\Desket`，并添加开始菜单快捷方式和 Windows 应用卸载入口。组件页可选择桌面快捷方式和 `.petpkg` 文件关联，升级沿用上次的选择。卸载器按清单清理程序文件、快捷方式及 Desket 登记项。用户的 `%APPDATA%\Desket\profile-v5` 档案独立保存。

### 资源管理器集成

文件关联使用当前用户的 `Desket.PetPackage` 打开方式。Windows 保留已有默认应用，可通过「打开方式」选择 Desket。双击资源包会唤起管理窗口，显示与拖入文件相同的导入预览，安装由用户确认。资源管理器开启缩略图时，中、大、超大图标视图可显示资源包封面；列表视图使用应用图标。

缩略图组件通过 Windows 提供的文件流读取 v4 ZIP 中的 `manifest.json`，按 `contentKind` 在左下角显示类型，右下角显示 Desket 标识。角色包通过 `contentManifest` 定位角色清单，`presentation.avatar` 相对于 `payload/` 解析。推荐使用正方形头像；竖向立绘按上半身取景。头像预览上限为 2 MiB、宽高各 2048 像素。其余类型及缺少可用头像的角色包使用通用资源包图案。缩略图仅展示内容，完整性、签名和权限由导入流程核对。

可通过 `cargo test --locked --release --manifest-path tools/petpkg-thumbnail/Cargo.toml --target-dir dist/petpkg-thumbnail` 测试流式读取和位图交付。设置 `DESKET_PREVIEW_DIR` 为本地包目录，再给命令追加 `-- --include-ignored --nocapture` 可导出实际缩略图样张。使用 `DESKET_INSTALL_ID=Desket-test-xxxxxxxx`（八位小写十六进制）构建测试安装器时，文件关联登记位于 `HKCU\Software\<安装 ID>\Classes`，与系统默认应用隔离。

Windows 通知区域的 Desket 图标可重新打开管理窗口。点击管理窗口的关闭按钮会在托盘可用时把应用留在后台，托盘菜单中的「退出」会结束应用。Windows 可将图标收进任务栏的「显示隐藏的图标」菜单。

托盘按运行中的角色分组提供显示、隐藏、定位、聊天、窗口控制和保存停止入口，每个角色使用独立子菜单。全局窗口隐藏与 `Ctrl+Alt+H` 共用窗口状态记录，恢复时按角色实例还原原有状态。角色外观衣柜和按住试穿由 MyGo 原生窗口绘制，预览图层按角色素材权限合成，确认应用后写入该角色的外观设置。

开发模式的内存面板展示衣柜缩略图与合成图缓存的估算用量和上限；运行诊断记录衣柜打开、应用的耗时与结果。

## 原生衣柜自测

在具备图形桌面会话的环境中执行：

```powershell
bun run test:wardrobe
```

流程会构建桌面版，在屏幕外创建原生桌宠和衣柜窗口，检查角色归属、预览合成、缩略图更新时的连续性、失效清理及再次打开。素材使用临时生成的图片。

运行时旅程以临时角色档案启动业务进程，通过桌宠右键的「切换衣服」进入衣柜，验证服装和表情标签共用草稿以及关闭流程。原生窗口探针与运行时旅程分别覆盖 Go 宿主和业务进程的真实入口。随后运行衣柜、单角色和多角色托盘菜单、角色生命周期、Bun 桥接和 Go 包测试，覆盖键盘操作、小窗口关闭、预览复用及权限变更。

界面效果评审可结合真实角色素材检查不同缩放、多屏位置、键盘焦点和按住试穿的连贯性。

## 启动流程与测量

Go 宿主校验资料目录并启动 Bun 业务进程。业务进程取得资料写入锁后，宿主预建管理 WebView；核心服务和窗口页面并行准备，插件恢复结束后推送界面更新。角色列表复用经校验的资源指纹，角色启动时执行完整资源检查。

启动日志使用共享运行标识关联宿主、业务进程和渲染进程。`durationMs` 基于各进程或页面的起点，渲染事件的 `sourceEpochMs` 记录页面事件产生时间。

| 指标 | 含义 |
| --- | --- |
| `host.runtime.started`、`host.profile.owned` | Bun 进程启动与资料写入锁就绪 |
| `host.window.created`、`host.window.visible` | 原生管理窗口创建与显示 |
| `host.window.preload-started`、`host.window.preload-finished`、`host.window.loaded` | 页面预加载、导航完成与业务进程接管 |
| `platform.startup.core-ready`、`platform.startup.services-ready` | 核心服务与后台服务就绪 |
| `platform.startup.paint`、`platform.startup.data-ready`、`platform.startup.interactive` | 启动画面绘制、首页数据加载与可交互 |
| `platform.startup.page-ready` | 子页面首次完成加载，`stage` 标识页面 |

`bun tools/verify-mygo-runtime.ts dist/mygo --runs=10` 使用隔离临时资料和模拟宿主测量业务进程。追加 `docs/package-examples/character/payload` 可测量样例角色安装和启动。`tools/measure-mygo-startup.ps1` 使用隔离资料测量实际 WebView 页面就绪时间；历史对比需记录系统、构建版本、角色数量与缓存条件。

Windows x64 历史实验中，空资料的管理窗口创建请求中位数从 221.6 ms 降至 136.1 ms；包含 8 个角色与 1 个集合的另一组测试中，首次角色列表请求中位数从 2701 ms 降至 150 ms。上述数值来自模拟宿主，真实绘制时间以宿主及渲染事件为准。

发布目录使用编译后的 `desket-runtime` 和 `dist/vendor` 中的第三方依赖；QuickJS WASM、Worker 和 Koffi 原生模块保留独立边界。依赖清单及许可随发行版提供。

## Windows 启动基线

在 Windows 10.0.26300 x64、AMD Ryzen 7 9700X 上，以 `46d631d` 为基准构建原便携版与初版瘦身版。交替运行两轮，每轮五次，每次启用独立的空档案。下表的历史窗口指标计至窗口出现。初版瘦身版存在预加载桥接故障，该批窗口耗时仅用于追溯启动过程。操作系统文件缓存沿用日常桌面环境。

| 指标 | 原便携版 | 瘦身版 |
| --- | ---: | ---: |
| 发布文件数 | 2,016 | 610 |
| 发布目录体积 | 185.2 MiB | 149.3 MiB |
| 管理窗口可见中位数，10 次 | 700 ms | 727 ms |
| 管理窗口可见范围 | 641–6,820 ms | 618–1,323 ms |
| Bun 业务进程准备完成中位数，5 次 | 263 ms | 232 ms |
| 样例角色 ready 中位数，5 次 | 193 ms | 186 ms |

业务进程和样例角色指标来自 RPC 测试，角色计时从已安装样例角色收到启动请求开始。最终便携版加入本文后共有 611 个文件，Setup.exe 约 53.0 MiB。

Windows 打包还会以临时空档案启动真实 WebView。验证检查首次数据刷新、管理页标题可见、Windows 托盘注册，以及关闭窗口后托盘继续可用。可用 `--verify-startup --profile-root <空档案的绝对路径>` 单独运行同一项验证，输出从 Go 进程启动到管理页就绪的耗时。

```powershell
./tools/measure-mygo-startup.ps1 -AppDirectory dist/mygo-release/windows-x64 -Runs 5
bun tools/verify-mygo-runtime.ts dist/mygo-release/windows-x64 docs/package-examples/character/payload --runs=5
```
