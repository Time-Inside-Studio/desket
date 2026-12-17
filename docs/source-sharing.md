# 开发与架构

Desket 使用 Go 宿主、Bun 业务进程和 React 多窗口界面。应用源码、开发工具、测试与公开示例保存在同一仓库。角色作品及运行资料按各自来源管理。

## 准备与启动

准备 Go 1.27.3 或更新版本、Bun 1.4.4、Node.js 24 和系统 WebView。Windows 使用 WebView2 Runtime，macOS 使用 WKWebView。Git LFS 提供仓库登记的字体与合成媒体。

```powershell
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

`bun run dev` 启动热更新前端与桌面宿主。`bun run build:mygo` 构建静态前端、Go 宿主和 Bun 业务进程；`bun run start` 启动构建。开发资料默认位于 `output/platform-dev-data-mygo-v5`，自选目录使用 `bun run start --profile-root <绝对路径>`。

源码开发与桌面发行版使用独立的 v5 资料目录。资料目录版本标记与 SQLite 内部 schema 版本分别管理。新的用户记录、默认设置和资源登记在首次启动时创建；旧作品通过资源包接入。

## 项目边界

| 目录 | 职责 |
| --- | --- |
| `cmd/`、`internal/` | Go 入口、原生窗口、桌宠渲染、系统交互和业务进程监督 |
| `sidecar/` | Bun 进程入口、JSON RPC、宿主兼容层、资料目录校验 |
| `src/shared/` | 进程间契约及运行时与界面共享的领域逻辑 |
| `src/runtime/desktop.cts` | 组装应用服务，管理共享资源、角色实例的创建与整体退出 |
| `src/runtime/platform/` | 管理窗口、托盘菜单、资源登记、设置、插件和数据库访问 |
| `src/runtime/role/` | 单个角色的会话、窗口、动作、外观、对白与命令处理 |
| `src/desktop/` | 窗口预加载桥与桌面共享定义 |
| `src/renderer/` | React 窗口、业务视图、公共组件、翻译资源和窗口样式 |
| `tools/` | 构建、资源包制作、源码分发和工程检查 |
| `test/`、`sidecar/*.test.ts` | 业务、平台契约与进程桥接测试 |
| `docs/package-examples/` | 公开角色、集合、素材和插件示例 |

**追踪一次角色启动。** `desktop.cts` 将实例身份、资料绑定和生命周期交给 `role/runtime.cts`。每个实例拥有自己的 `live` 状态和外观任务表。`restore-profile.cts` 恢复角色状态，`connect-services.cts` 连接陪伴服务，`create-window.cts` 建立窗口与事件处理器，`subscribe-events.cts` 管理显示器、电源和快捷键订阅。`render-commands.cts` 在首帧到达后确认就绪。`commands.cts` 负责实例命令与分步停止。

**修改角色功能。** `role/ipc.cts` 统一核对窗口来源，按功能在 `*-commands.cts` 注册事件。动作逻辑由 `drag-update.cts`、`drag-end.cts`、`edge.cts` 和 `motion.cts` 协作；`transaction.cts` 处理换装提交和恢复，`appearance-tasks.cts` 按令牌管理窗口回执。角色菜单由 `role/menus.cts` 构建，系统托盘由 `platform/tray-menu.cts` 构建。新增模块时在 `tools/runtime-sources.json` 登记编译路径，执行 `bun tools/build-host.cts` 后可在测试中直接调用对应的模块工厂。

Go 与 Bun 通过标准输入输出交换 JSON RPC，两端校验请求、响应和消息标识；窗口调用及资源协议请求在 Sidecar 边界校验载荷，并由相应业务处理器核对调用窗口。窗口、电源和桌宠指针事件使用明确的事件类型，显示器和窗口几何数据经过范围与结构校验后更新运行状态。管理窗口经预加载桥调用业务通道，`src/runtime/platform/command-router.cts` 统一管理来源校验、请求格式、启动等待、操作票据和诊断追踪，退出时释放处理器；创作窗口的加载、来源确认和退出草稿检查由独立协调器管理。角色面板的版本信息与模型日志由 `src/runtime/platform/role-diagnostics.cts` 校验窗口来源和请求类型；资料备份控制器管理操作租约、恢复预览和角色身份校验，并在对话框返回后重新核对运行状态。桌面边缘姿态模块根据当前姿态锁、服装映射和素材隐私判断可用姿态。角色实例持有独立会话和资源，资源对象、身份、依赖与授权由资源服务管理。应用数据组合器创建并持有资料数据库，资源登记和设置使用同一连接；角色停止后依次释放资源服务、内置插件、记忆引擎和数据库，未完成的释放可重试。资源预览、界面语言和通信消息使用 `src/shared/contracts/` 中的共享契约；设置文件的安全读取、版本检查和原子写入位于 `src/runtime/platform/settings-files.cts`。

`platform/builtin-plugins.cts` 组装内置服务，`platform/world-power.cts` 统一管理世界的电源事件。休眠和锁屏分别记录，两个条件都解除后恢复互动。应用退出时取消恢复计时器并释放订阅。宿主断连后，运行时结束待处理的跨进程请求并保存角色状态；完成角色、插件和数据库释放后退出。关闭流程设有超时并记录故障，窗口中的编辑草稿按各自的保存状态处理。

用户资料的会话、消息、记忆、世界书、角色与集合记录由 SQLite 保存；平台和角色设置使用各自配置文件。聊天服务经 `src/runtime/platform/chat-repository.cts` 访问会话与消息，`src/runtime/platform/chat-commands.cts` 使用共享会话契约校验请求并同步消息、上下文与修订号。资源登记通过 `src/runtime/platform/package-registry-repository.cts` 读取与发布，登记版本、激活状态和关联引用在同一写事务内更新。应用数据库管理即时写事务，初始化、消息写入和嵌套操作共享提交与回滚边界。数据库迁移文件由 `bun run generate:profile-migration` 对应的生成器生成，调整 schema 版本时同步更新生成器和测试。

## 前端与国际化

视图优先复用 `src/renderer/shared/ui/` 中的公共控件，Tailwind 承载通用布局和样式，专用样式用于窗口材质、复杂动画及场景定位。主窗口的启动、标题栏、导航、语言、主题、背景、通知和骨架，以及集合交互场景，保持既有呈现与操作。

主窗口的阵容视图位于 `src/renderer/main/platform/roster.tsx`；首页摘要与完整阵容共用角色运行和排队状态，实例操作、容量和恢复入口保持各自职责。备份、角色与陪伴设置共用 `SettingsDetails`，窗口样式入口通过 `@source` 显式扫描共享组件。角色卡、资源视图切换、创作器、长聊天和快捷输入的评审重点为操作顺序、快捷键、焦点与输入内容。

翻译资源位于 `src/renderer/shared/locales/` 和各功能目录，支持 `zh-CN`、`zh-HK`、`zh-TW` 和 `en`。通过 react-i18next 的类型化选择器、插值、复数规则和语言回退提供文本；动态业务标识经显式映射连接翻译。日志诊断和开发工具各自注册功能命名空间，原生诊断对话框使用对应语言的原生词典。新增翻译时同步维护四种语言及占位符，相关窗口的注册与同步挂载保持一致。

## 角色外观与编辑器

角色外观的字段、图层组合、动画采样和 CLI 示例见[角色外观与动画设计](character-pack-format.md#角色外观与动画设计)。v3 校验器与帧求值器已经提供；桌宠、单人情景、多人舞台和编辑器的统一接入按各端的实际完成情况推进。

当前编辑器提供姿态与服装、配件组合、图层位置和顺序、脚底与台词锚点、动作预览，以及工程保存和资源包导出。v3 外观求值器提供素材 ID、图层顺序、变换、透明度、锚点和触摸区域；相关编辑与窗口接入按各端的实际完成情况推进。公开角色示例用于核对编辑、制包、安装和再次加载。

## 检查与测试

`bun run verify:project` 顺序执行类型与静态检查、宿主与 Sidecar 测试、业务构建与测试。每轮在 `output/verification/` 下创建独立时间戳目录。`verification.json` 记录公开源码清单的内容摘要、运行环境、各命令退出码、测试结果与跳过原因对应的测试名。核对报告时以 `unchanged` 和 `passed` 均为 `true`、源码摘要匹配为准。`test/appearance-adaptation.test.cts` 的三组扩展用例按独立素材的可用性运行。各项检查也可单独执行：

```powershell
bun run check
bun run test:mygo
bun run test
bun tools/run-tests.cts --list
bun tools/run-tests.cts test/platform/package-cli.test.cts
```

`check` 执行 TypeScript 类型检查与 Oxlint，Sidecar 生产代码、共享代码以及 `tsconfig.runtime.json` 列出的应用数据、聊天和资源登记仓储、命令路由、诊断控制、边缘姿态、创作窗口与角色启动模块使用各自的严格类型配置；保留兼容包装的历史脚本逐项补充类型。`test:mygo` 覆盖 Bun 桥接与 Go 宿主；`test` 先构建宿主和前端，再运行发现的业务测试。部分历史测试依赖独立角色素材、历史夹具或桌面环境；测试报告列出这些依赖与实际结果。语法检查使用 Node 的 `--check`，其余 JavaScript 和 TypeScript 工具使用 Bun。

资源作者可运行 `bun tools/build-host.cts` 后使用 `bun tools/manage-packages.cts help`，或使用发行版的 `desket-runtime package help`。`bun tools/prepare-package-author-kit.cts output/author-kit` 在新目录生成公开资料和经校验的示例包。

## 构建与源码分发

桌面便携包、Windows 安装包、启动性能与发布检查见[桌面发布与性能](mygo-release.md)。资源格式、签名、插件接口和示例从[资源制作与管理](package-management.md)进入。

源码分发需要 Python 3.11 或更新版本，使用新输出目录生成并复核归档：

```powershell
bun tools/package-source.cts --source --out=output/source-delivery
bun tools/package-source.cts --verify="源码归档的完整路径"
```

`SOURCE-MANIFEST.json` 记录文件 SHA-256 和字节数；分发包旁的摘要用于核对传输完整性。JS 依赖许可随构建产物提供，运行时组件的分发审核见[桌面发布与性能](mygo-release.md)。
