# Desket 桌面发布与性能

先按[开发指南](README.md#准备与启动)准备桌面环境。按目标平台选择 [Windows 安装包](#windows-安装包)或 [macOS 磁盘映像](#macos-发布准备)，构建后用独立资料目录验证启动和资源导入。

## GitHub Releases

在桌面仓更新 `package.json` 的版本和更新日志，推送对应的 `v` 前缀 tag，例如 `v0.2.0-dev`。[发布工作流](../../.github/workflows/release.yml) 分别构建 Windows 和 macOS 的 x64、arm64 版本。Windows 代码签名通过仓库 Actions Secrets 提供 Base64 编码的 `DESKET_WIN_SIGN_PFX_BASE64` 和 `DESKET_WIN_SIGN_PFX_PASSWORD`，macOS 默认采用本地签名。

全部任务成功后，工作流从 `docs/changelog.md` 提取当前版本条目，上传两个安装器、两个便携 ZIP 和两个 DMG 后公开 Release。带 dev、alpha、beta 或 rc 后缀的版本标记为预发布。客户端按版本、平台、架构和安装方式匹配附件，完成 SHA-256 校验后可打开文件位置。

## PC 端打包范围

PC 端发布产物（Windows 便携版/安装版与 macOS `.app`/`.dmg`）仅打包运行、合规与离线 AI 制包必需的文件，规则集中由 `tools/package-privacy.cts`、`tools/package-mygo.ts` 与 `tools/distribution-documents.cts` 校验：

- **纳入打包**：
  - 主程序与平台壳：`desket(.exe)`、`runtime(.exe)`、`desket-portable.json`；Windows 安装版另含 `uninstall.exe`、`desket-thumbnail-<hash>.dll`、`thumbnail-notices.json`、`assets/icon.ico`；macOS `.app` 另含 `Contents/Info.plist` 与 `Contents/Resources/Desket.icns`。
  - 编译后的宿主、运行时与前端产物：`dist/host/*.cjs`、`dist/runtime/`（含编译并入的 `dist/runtime/platform/package-privacy.cjs` 及运行时直接依赖的共享 `.js`）、`dist/renderer/{platform,relationship-graph,scene-ui,windows}/`（含各产物完整性清单 `*-manifest.json` 与前端许可声明 `*.LICENSE.txt`/`*-NOTICES.txt`）。
  - 第三方依赖与合规文件：`dist/vendor/`（`desket-host.cjs`、`quickjs.wasm`、仅当前平台/架构的 `koffi`、生产依赖打包文件、`notices.json`、`native-notices.json`、`bun-license.md`、`bun-runtime.json`、`bun-static-components.json`）。
  - 运行配置与基础静态资源：仅保留元信息的精简 `package.json`（`name`、`productName`、`version`、`description`、`author`、`desketBuildId`）、`src/desktop/{platform-window,renderer-pages}.json`、`src/renderer/main/platform/components/shadcn-LICENSE.txt`、`assets/release.json`、`assets/icon.png`、`assets/ui/{fonts/*,ui-frame.svg,licenses/mygo-0.9.2/LICENSE}`。
  - 精简 AI 制包套件：`docs/package-skills/**`（含各自 `references/`，离线自包含）、`docs/package-schemas-v4.json`、`docs/package-examples/{character,collection}/**` 及 `docs/package-examples/LICENSE`。
- **明确不打包**：
  - 整个 `tools/` 目录与未编译源码（`cmd/`、`internal/`、`sidecar/`、`test/`、`node_modules/`、`output/`、`.git/` 及 `src/` 下其余 `.ts`/`.cts`/`.d.ts`/`.css` 源文件）。
  - 线上/仓库文档与扩展样例：`README*.md`、`docs/contributing/**`、`docs/user-guide.md`、`docs/logging.md`、`docs/character-pack-format.md`、`docs/package-management.md`、`docs/package-plugin-sdk.md`、`docs/package-sdk/`、`docs/story/`、`docs/story-examples/` 及其余 11 个插件/扩展示例。
  - 纯前端依赖在 `dist/vendor/` 中的重复副本（如 `qrcode.react`）、仅浏览器使用且已输出至 `dist/renderer/windows/` 的 `dist/runtime/*.js` 重复脚本、跨平台错配图标（如 macOS 中的 `assets/icon.ico`）、系统元数据文件（`.DS_Store`、`Thumbs.db`、`Desktop.ini`）以及任何用户隐私/本地档案/预置角色素材。

## 平台图标与文件属性

`assets/icon.png` 保留透明底，用于管理界面、Windows 托盘、安装器品牌栏和默认桌宠徽章。`assets/icon.ico` 用于 Windows 主程序和安装器。`runtime.exe` 单独使用线稿版 `assets/runtime.ico`，源图为 `assets/runtime.png`，内嵌尺寸为 16、24、32、48、64、128 和 256 像素。`go generate ./cmd/desket-go` 同步直接使用 `go build` 时的图标资源。`assets/icon.icns` 用于 macOS 应用包。macOS 菜单栏使用内嵌的单色模板图标 `internal/desktop/menubar.png`，由系统按外观自动着色。

Windows 构建脚本通过 `tools/windows-brand` 在签名前写入图标和文件属性。`desket.exe`、`runtime.exe`、`DesketSetup.exe`、`uninstall.exe` 的文件描述分别为 Desket、Desket Runtime、Desket Installer、Desket Uninstaller。产品名和公司名取自构建目录 `package.json` 的 `productName` 和 `author.name`。产品版本保留完整构建版本，文件版本使用四段数字，例如 `0.1.0-dev-4c5face` 对应 `0.1.0.0`。安装器沿用便携版的图标和版本，发布文件名可以附带版本和架构。

Windows 正式构建需通过 `tools/windows-sign.ts` 配置 Authenticode 代码签名，避免未签名且低信誉的 `runtime.exe` 在解压或安装资源包时触发杀毒软件或勒索软件防护误报。构建脚本在未配置签名环境变量时会输出提示并生成未签名产物；配置以下任一方式后，会按 `desket.exe`、`runtime.exe` → `desket-thumbnail-*.dll`（计算哈希并打包前）→ `uninstall.exe`（压缩前）→ `DesketSetup.exe`（附加 PE Overlay 和 72 字节尾部索引后）的顺序调用 `signtool`：

- `DESKET_WIN_SIGN_PFX`：`.pfx`/`.p12` 证书路径（可选配合 `DESKET_WIN_SIGN_PASSWORD`，勿提交或写入日志）
- `DESKET_WIN_SIGN_SHA1`：Windows 证书存储中的 40 位十六进制指纹（适用于硬件令牌 / HSM）
- `DESKET_WIN_SIGN_ARGS`：传递给 `signtool sign` 的自定义 JSON 字符串数组（适用于云端签名 / Trusted Signing）

可选环境变量：`DESKET_WIN_SIGN_TOOL`（`signtool.exe` 路径，默认从 `PATH` 查找）、`DESKET_WIN_SIGN_TIMESTAMP_URL`（RFC 3161 时间戳地址，默认 `http://timestamp.digicert.com`，设为 `""` 可禁用）、`DESKET_WIN_SIGN_DESCRIPTION`（签名描述）。

## Windows 安装包

```powershell
# 一键构建便携版 + Windows 安装包到固定目录 dist/mygo-release/
bun run build:mygo:release

# 也可分步执行（无参均默认使用 dist/mygo-release/windows-<arch> 并自动覆盖旧构建）
bun run build:mygo:portable
bun run build:mygo:installer
```

`build:mygo:portable` 与 `build:mygo:installer` 仍支持显式传入目标路径（显式路径默认防误覆盖，传入 `--force` 可覆盖）。便携构建随目标系统和架构发布，JS 依赖、第三方许可声明、QuickJS WASM 和 Koffi 原生模块位于 `dist/vendor`。

安装版使用与便携目录相同架构的 Windows 构建环境（x64 或 ARM64），需要 Go、Rust stable MSVC 工具链、Visual Studio C++ 生成工具与 Windows PowerShell。安装包构建器从 `desket-portable.json` 核对版本、架构和资源包打开能力，按 `tools/petpkg-thumbnail/Cargo.lock` 编译原生缩略图组件（`art.ps1` 生成资源包通用图标与类型角标），按 `tools/setup/Cargo.lock` 编译纯 Rust 原生安装/卸载程序，并将全部文件以 Zstd 整块流式压缩后附加为 PE Overlay（尾部 72 字节 `DSKTPK01` 索引与 SHA-256 校验，兼容 Authenticode 代码签名）。组件随附的依赖声明位于安装目录的 `thumbnail-notices.json`。

`dist/vendor/notices.json` 汇总 JS 依赖的许可资料，`dist/vendor/native-notices.json` 按桌面可执行文件的构建信息收集 Go 工具链及依赖模块的许可文件。MyGo 的 MIT 许可同时保存在 `assets/ui/licenses/mygo-0.9.2/LICENSE` 并显示在「关于」中。最终候选版的 native inventory 含 Go 1.27.3 和 6 个模块；模块版本、可识别的 LICENSE、NOTICE、COPYING、PATENTS 文件由构建过程写入清单。

便携包构建使用 Bun >= 1.4.4。版本和提交匹配已登记发行版（如 1.4.4）时，构建脚本从 tools/licenses/ 读取上游许可原文并校验固定的 SHA-256。其他版本或提交通过 GitHub 获取对应许可说明并记录 SHA-256。dist/vendor/bun-license.md 和「关于」提供离线原文，dist/vendor/bun-runtime.json 记录 Bun、WebKit 的源码提交与许可原文摘要。构建从该原文解析静态链接库表，输出 dist/vendor/bun-static-components.json，逐项记录组件名、上游声明许可、可取得的源码和许可链接，以及源码修订、许可原文路径、重链接材料路径和审核状态。清单生成会校验静态库章节和 bun sync-webkit-source、bun run build:local 两项重链接说明；审核状态通过发布审计报告维护。

### 正式发布许可审核

`dist/vendor` 提供 JS 依赖与 Go 模块的声明、Bun 许可原文和运行时来源记录。Bun 1.4.4 的原文包含 54 行静态组件及衍生项目记录。审核记录以最终待发布目录为输入，逐项核实下列材料并将凭证留档：

| 范围 | 可重复核对内容 | 发布记录凭证 |
| --- | --- | --- |
| JS 依赖 | `notices.json` 的包名、版本、SPDX 声明与随附原文；对照实际打包的依赖目录和打包清单 | 依赖清单摘要、许可原文路径及逐项结论 |
| Go 原生组件 | `native-notices.json` 中可执行文件嵌入的工具链、模块版本和收集到的声明文件 | 对应源码标签或提交、完整许可文件及附加声明适用性 |
| Bun 静态组件 | `bun-static-components.json` 与同目录 `bun-license.md` 的版本、提交和摘要；核对表中每个静态组件及许可链接 | 上游源码修订、对应许可全文路径、差异或补充声明、审核人和结论 |
| 重新链接材料 | Bun 上游记录的 WebKit 修订、`bun sync-webkit-source` 与 `bun run build:local` 步骤 | 可获取的对象文件或等效材料位置、工具链与重建步骤记录 |

当前候选版已完成第三方许可工程审计。bun tools/audit-third-party-licenses.ts 逐项核对 56 个 JS 依赖、10 组 Go 许可证文件和 54 个 Bun 静态组件，审计结果保存于 docs/compliance/third-party-license-audit.json。报告记录上游提交、许可证链接、响应摘要和逐项工程复核状态，重建清单时通过 SHA-256 对比保证输入一致。

安装器默认将程序放在 `%LOCALAPPDATA%\Programs\Desket`（可在「安装位置与高级选项」抽屉中自定义目录），并添加开始菜单快捷方式和 Windows 应用卸载入口。安装窗口自动识别首次安装、版本升级与修复重装，保留上次的组件选择，并在检测到运行中的 Desket 时提供一键安全关闭与继续。安装与卸载共用同一套纯 Rust Direct2D/DirectWrite 原生界面，自动跟随 Windows 深浅色外观、系统语言（简中/英文）与 PerMonitorV2 高 DPI。卸载器按 `.desket-install-manifest.json` 清单仅清理受管文件，用户的 `%APPDATA%\Desket\profile-v5` 档案默认保留（卸载页提供打开档案目录入口及默认关闭的显式清除选项）。

### 安装器定制

| 层次 | 入口 | 适用范围 |
| --- | --- | --- |
| 视觉与主题 | `tools/setup/src/theme.rs`、`tools/setup/src/ui.rs`、`tools/setup/setup.manifest` | 白底品牌栏与自适应深浅色的工作区、Direct2D 双栏布局、高 DPI、键盘导航与动效 |
| 多语言文案 | `tools/setup/src/i18n.rs` | 跟随系统语言（简中 / 英文）的安装、升级、修复、卸载与错误文案 |
| 归档与引擎 | `tools/setup/src/archive.rs`、`tools/setup/src/engine.rs` | PE Overlay Zstd 流式解压、SHA-256 校验、同卷 staging 原子替换、失败回滚与进程优雅关闭 |
| 系统集成 | `tools/setup/src/system.rs` | 当前用户注册表、`IShellLinkW` 快捷方式、`.petpkg` 关联、COM 缩略图与 WebView2 预检 |
| 封装 | `tools/package-mygo-installer.ts`、`tools/windows-brand/main.go` | 编译并签名品牌化 `DesketSetup.exe` / `uninstall.exe`，打包 Solid Zstd PE Overlay |

安装器运行时直接只读打开自身流式解压到目标卷的临时 staging 目录，不再向 `%TEMP%` 释放嵌套安装包可执行文件。校验通过后通过同卷目录重命名完成原子切换，异常时自动回滚旧版本；若资源管理器正占用旧版缩略图 DLL，保留该文件并登记重启后清理，不阻塞升级。

命令行支持自动化与后续应用内热更新：`/S`（静默安装/升级）、`/DIR="<路径>"`、`/DESKTOP=0|1`、`/PACKAGES=0|1`、`/LAUNCH=0|1`、`/NO-LAUNCH`、`/WAIT-PID=<pid>`、`/UNINSTALL`（配合 `/S` 与 `--purge-profile`）、`--lang=zh|en`。退出码 `0` 表示成功，`1` 表示取消，`10` 表示已有进程占用文件，`11` 表示目标目录存在非受管文件冲突，`12` 表示归档校验失败、磁盘空间不足或读写异常。

### 资源管理器集成

文件关联使用当前用户的 `Desket.PetPackage` 打开方式。Windows 保留已有默认应用，可通过「打开方式」选择 Desket。双击资源包会唤起管理窗口，显示与拖入文件相同的导入预览，安装由用户确认。资源管理器开启缩略图时，中、大、超大图标视图可显示资源包封面；列表视图使用应用图标。

缩略图组件通过 Windows 提供的文件流读取 v4 ZIP 中的 `manifest.json`，按 `contentKind` 在左下角显示类型，右下角显示 Desket 标识。角色包通过 `contentManifest` 定位角色清单，`presentation.avatar` 相对于 `payload/` 解析。推荐使用正方形头像；竖向立绘按上半身取景。头像预览上限为 2 MiB、宽高各 2048 像素。其余类型及缺少可用头像的角色包使用通用资源包图案。缩略图仅展示内容，完整性、签名和权限由导入流程核对。

可通过 `cargo test --locked --release --manifest-path tools/petpkg-thumbnail/Cargo.toml --target-dir dist/petpkg-thumbnail` 测试流式读取和位图交付。设置 `DESKET_PREVIEW_DIR` 为本地包目录，再给命令追加 `-- --include-ignored --nocapture` 可导出实际缩略图样张。使用 `DESKET_INSTALL_ID=Desket-test-xxxxxxxx`（八位小写十六进制）构建测试安装器时，文件关联登记位于 `HKCU\Software\<安装 ID>\Classes`，与系统默认应用隔离。

macOS 菜单栏和 Windows 通知区域的 Desket 图标可重新打开管理窗口。点击管理窗口的关闭按钮会在托盘可用时把应用留在后台，托盘菜单中的「退出」会结束应用。Windows 可将图标收进任务栏的「显示隐藏的图标」菜单。

托盘按运行中的角色分组提供显示、隐藏、定位、聊天、窗口控制和保存停止入口，每个角色使用独立子菜单。全局窗口隐藏与 `Ctrl+Alt+H` 共用窗口状态记录，恢复时按角色实例还原原有状态。角色外观衣柜和按住试穿由 MyGo 原生窗口绘制，预览图层按角色素材权限合成，确认应用后写入该角色的外观设置。

开发模式的内存面板展示衣柜缩略图与合成图缓存的估算用量和上限；运行诊断记录衣柜打开、应用的耗时与结果。

## macOS 发布准备

`tools/package-mygo.ts` 在 macOS 构建 `Desket.app`，入口为 `Contents/MacOS/desket`，业务进程为同目录的 `runtime`。应用数据和图标位于 `Contents/Resources`，用户资料保持在原目录。宿主使用系统 WebView，凭据存储通过 `sidecar/safe-storage.ts` 接入钥匙串。

正式版应用标识为 `app.desket.desktop`，运行时为 `app.desket.desktop.runtime`。升级时先退出旧版。正式版继续使用 `~/Library/Application Support/Desket/profile-v5` 及原钥匙串服务 `Desket Go Safe Storage`。更改签名标识后，macOS 可能重新请求局域网或钥匙串访问权限。

运行 `bun run build:mygo:dmg --debug` 或 `bun run build:mygo:portable --debug` 可构建独立的 `Desket Debug.app`。默认输出目录为 `dist/mygo-release/darwin-<arch>-debug`，应用和运行时标识分别为 `app.desket.desktop.debug` 和 `app.desket.desktop.debug.runtime`。调试版使用 `~/Library/Application Support/Desket Debug/profile-v5` 和钥匙串服务 `Desket Debug Go Safe Storage`，需单独配对。两种构建沿用相同的 Bonjour 服务与同步协议。

在装有 uv（提供 `uvx`）的 macOS 上运行 `bun run build:mygo:dmg`，会构建并验证应用，再通过 dmgbuild 1.6.5 生成磁盘映像并校验。默认产物为 `dist/mygo-release/darwin-<arch>/Desket.app` 和同目录的 `Desket-<version>-<arch>.dmg`。只需要应用时运行 `bun run build:mygo:portable`。两条命令会替换同一输出目录。打包工具会分别签名原生组件、运行时和应用，再严格验证整包。默认使用本机临时签名。要在多次调试构建之间保持稳定的本地网络权限身份，构建时可设置 `DESKET_MAC_SIGN_IDENTITY` 为本机钥匙串中的 Apple Development 签名身份。开发签名仅供本地测试，正式分发仍需 Developer ID 签名和公证。

Windows 安装器品牌栏使用从 `desket-core/brand-kit/svg/wordmark/desket-nobg-light.svg` 同步的官方文字标 `tools/branding/desket-wordmark-light.svg`，生成 PNG 后内嵌到安装器和卸载器。Windows 安装器与 DMG 的底图共用 `tools/branding/landscape.svg` 和制作组 Standard 标志 `tools/branding/studio-standard-light.svg`。安装器截取全景中央 232 点，DMG 使用整幅全景和 1× / 2× 背景，Finder 布局在 `tools/branding/dmg.py`。安装器深浅主题色与 PC 默认主题保持一致；更新默认主题时同步检查安装器配色与两端画稿。常规打包直接使用已生成的文件。更改画稿时，在 macOS 仓库根目录依次执行：

```sh
mkdir -p output/branding
test -f output/branding/package.json || printf '{"private":true}\n' > output/branding/package.json
bun add --cwd output/branding --ignore-scripts sharp@0.34.5
NODE_PATH="$PWD/output/branding/node_modules" bun tools/branding/render.mjs
go generate ./cmd/desket-go
```

发布检查按以下顺序进行：

1. 在目标架构的 macOS 环境构建完整应用，核对 Bun、Koffi 原生模块、Worker、WebView 资源协议和角色包加载。Go 交叉编译覆盖宿主的编译与链接，整包运行结果由 macOS 环境记录。
2. 完善 `Info.plist` 的版本、系统要求及 `.petpkg` 文档类型，接入 Finder 文件打开、已有实例转发、Dock 激活与退出流程。核对多屏缩放、跨空间、窗口置顶、鼠标穿透、全局快捷键和菜单栏操作。
3. 规划完整应用替换和回滚。现有引擎更新契约使用 Windows x64 与固定 NTFS 卷，macOS 需要独立的签名验证、应用替换及资料兼容流程。
4. 为内嵌可执行文件、原生模块和应用包配置 Developer ID 签名与 Hardened Runtime，核对 Bun 运行权限，完成公证与票据装订。通过 ZIP、DMG 或 PKG 交付，在全新环境验证下载后的首次启动、升级和卸载。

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

发布目录使用 `desket` 桌面宿主、`runtime` 业务进程和 `dist/vendor` 中的第三方依赖；Windows 的两个程序均带 `.exe` 后缀。QuickJS WASM、Worker 和 Koffi 原生模块保留独立边界。依赖清单及许可随发行版提供。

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

Windows 打包还会以临时空档案启动真实 WebView。验证检查首次数据刷新、管理页标题可见、Windows 托盘注册，以及关闭窗口后托盘继续可用。GitHub 的 Windows ARM64 发布任务在系统托盘不可用时验证关闭窗口后最小化到任务栏。可用 `--verify-startup --profile-root <空档案的绝对路径>` 单独运行启动验证，输出从 Go 进程启动到管理页就绪的耗时。

```powershell
./tools/measure-mygo-startup.ps1 -AppDirectory dist/mygo-release/windows-x64 -Runs 5
bun tools/verify-mygo-runtime.ts dist/mygo-release/windows-x64 docs/package-examples/character/payload --runs=5
```
