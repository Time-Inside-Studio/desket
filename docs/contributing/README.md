# Desket 桌面开发指南

跨网同步与 NAS 部署见[自建会合中继与常驻节点](sync-services.md)。

从一个独立的开发资料目录启动桌宠，再根据改动选择界面、角色运行时或系统宿主的验证入口。

[模块划分](#项目边界) · [前端与国际化](#前端与国际化) · [诊断事件](#记录诊断事件) · [检查与测试](#检查与测试) · [打包发布](release.md)

规划界面改动时，可查阅仓库内的桌面端体验重组提案（`docs/contributing/desktop-experience-plan.md`）、页面与窗口清单（`docs/contributing/desktop-surfaces.md`）和引导组件与效果表达（`docs/contributing/desktop-guidance.md`）。

## 准备与启动

安装 Go 1.27.3 或更新版本、Bun 1.4.4、Git LFS 和系统 WebView。Windows 使用 WebView2 Runtime，macOS 使用 WKWebView。完整测试还会用到 Node.js 24 做语法检查。

在仓库根目录拉取字体和示例素材，安装锁定的依赖并启动开发窗口。

```sh
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

用「资源包」导入一个测试角色，启动后检查交互、保存和再次打开。开发资料位于 `output/platform-dev-data-mygo-v5`。测试其他存档时，可先执行 `bun run build:mygo`，再用 `bun run start --profile-root <绝对路径>` 指定独立目录。

## 设计与维护约定

**截图窗口让位。** `internal/desktop/capture_top.go` 保存截图工具白名单和角色窗口的预期置顶状态。Windows 使用窗口事件，macOS 使用辅助功能窗口事件和应用列表变化；截图检测不会定时轮询。新增工具前分别验证窗口身份、覆盖显示器的范围及打开和关闭事件，确保普通窗口与后台进程不会触发。macOS 需要为 Desket 授予辅助功能权限；未授权时保持用户原有的窗口设置

- **明确所有者。** Go 宿主管理原生窗口和进程，Bun 服务管理业务实例和存储，React 视图订阅状态并发出操作。通过有类型的消息传递数据，在接收端校验来源与载荷。
- **按角色释放资源。** 把计时器、订阅、异步任务和资源租约绑定到实例。停止时先排空任务并保存，再释放窗口和租约。切换后按实例身份丢弃迟到回调。
- **从配置读取差异。** 服务地址、角色身份、显示文案和主题值分别来自设置、资源清单、语言资源和主题变量。用合成数据验证多角色并发和失败恢复。
- **从用户操作验证。** 检查窄窗口、键盘焦点、高缩放、明暗主题和四种界面语言。用可重试的错误提示保留操作上下文。

## 项目边界

| 目录 | 职责 |
| --- | --- |
| `cmd/`、`internal/` | Go 入口、原生窗口、桌宠渲染、系统交互和业务进程监督 |
| `sidecar/` | Bun 进程入口、JSON RPC、宿主兼容层、资料目录校验 |
| `src/shared/` | 进程间契约及运行时与界面共享的领域逻辑 |
| `src/shared/core/` | `@desket/core` 的桌面源码快照、版本与模块摘要 |
| `src/runtime/desktop.cts` | 组装应用服务，管理共享资源、角色实例的创建与整体退出 |
| `src/runtime/platform/` | 管理窗口、托盘菜单、资源登记、设置、插件和数据库访问 |
| `src/runtime/role/` | 单个角色的会话、窗口、动作、外观、对白与命令处理 |
| `src/desktop/` | 窗口预加载桥与桌面共享定义 |
| `src/renderer/` | React 窗口、业务视图、公共组件、翻译资源和窗口样式 |
| `tools/` | 构建、资源包制作、源码分发和工程检查 |
| `test/`、`sidecar/*.test.ts` | 业务、平台契约与进程桥接测试 |
| `docs/package-examples/` | 公开角色、集合、素材和插件示例 |

**Desket Core 接入进度。** 共享业务包含会话元数据规则、模型提示词、流式对话包与外观参考求值。Host Protocol v1 负责请求关联、派发和断连清理，`sidecar/rpc.ts` 提供标准输入输出与调度。Presentation IR v1 编译资源 ID、图层池与表情组合；`native-pet-frames.cts` 绑定本地资源。Presentation Plan v1 按场景序号更新轨道和对白状态，MyGo 自主推进动画并回传阶段、准备与上屏结果。`internal/pet/testdata/` 的 `presentation-v1.json`、`plan-v1.json`、`player-v1.json` 由 TypeScript 与 Go 共同验证。

**Runtime 与 Platform Adapter。** 桌面在 `src/runtime/desktop.cts` 组装角色驱动和 `src/runtime/platform/desktop-adapter.cts`。Core 管理实例身份、档案写租约、任务队列、暂停原因、保存与释放。桌面适配器提供时钟、定时器、请求上下文、SQLite 会话和角色包读取；`instance-runtime.cts` 负责桌面命令与诊断。`test/platform/core-adapter.test.cts` 覆盖锁屏与休眠重叠、资源身份核对、模型请求取消、会话重开及旧句柄失效。

**共享业务实现。** `state.cts` 将角色资料、时钟和存档接到 Core 的状态、养成、作息和互动规则。`plugins/dialogue-transaction.cts` 用 `runDialogue` 管理整轮对话；`ai-factory.cts` 用 `generateDialogue` 组装模型输入、消费流式回复并校验结果。`session-store.cts` 将桌面 `ChatRepository` 注入共享会话实现。记忆召回和个人世界书的规则从快照编译，桌面保留索引和本地存储。`test/platform/dialogue-core.test.cts` 验证桌面入口至会话提交、播报和取消的实际调用链。

**单角色业务边界。** `role/runtime.cts` 用 `createRoleDialogue` 组装角色证据、心情、本地台词与触摸。`createDialogueTurn` 和 `createAppearanceTurn` 负责换装请求、预检结果与交付复核；`composition.cts`、`interaction.cts` 将 Core 的外观选择与部位规则接到桌面资源、绘制和按钮。`test/platform/role-core.test.cts` 使用公开包对照两种装配方式。模型切换、台词轮换、记忆提取与混合排序、集合世界书、提醒和主动关心从快照编译。桌面负责插件生命周期、系统凭据、网络、索引、存储与渠道投递。

**追踪一次角色启动。** `desktop.cts` 将实例身份、资料绑定和生命周期交给 `role/runtime.cts`。每个实例拥有自己的 `live` 状态和外观任务表。`restore-profile.cts` 恢复角色状态，`connect-services.cts` 连接陪伴服务，`create-window.cts` 建立窗口与事件处理器，`subscribe-events.cts` 管理显示器、电源和快捷键订阅。`render-commands.cts` 在首帧到达后确认就绪。`commands.cts` 负责实例命令与分步停止。

**修改角色功能。** `role/ipc.cts` 统一核对窗口来源，按功能在 `*-commands.cts` 注册事件。动作逻辑由 `drag-update.cts`、`drag-end.cts`、`edge.cts` 和 `motion.cts` 协作；`transaction.cts` 处理换装提交和恢复，`appearance-tasks.cts` 按令牌管理窗口回执。角色菜单由 `role/menus.cts` 构建，系统托盘由 `platform/tray-menu.cts` 构建。新增模块时在 `tools/runtime-sources.json` 登记编译路径，执行 `bun tools/build-host.cts` 后可在测试中直接调用对应的模块工厂。

Go 与 Bun 通过标准输入输出交换 JSON RPC，两端校验请求、响应和消息标识；窗口调用及资源协议请求在 Sidecar 边界校验载荷，并由相应业务处理器核对调用窗口。窗口、电源和桌宠指针事件使用明确的事件类型，显示器和窗口几何数据经过范围与结构校验后更新运行状态。管理窗口经预加载桥调用业务通道，`src/runtime/platform/command-router.cts` 统一管理来源校验、请求格式、启动等待、操作票据和诊断追踪，退出时释放处理器；创作窗口的加载、来源确认和退出草稿检查由独立协调器管理。角色面板的版本信息与模型日志由 `src/runtime/platform/role-diagnostics.cts` 校验窗口来源和请求类型；资料备份控制器管理操作租约、恢复预览和角色身份校验，并在对话框返回后重新核对运行状态。桌面边缘姿态模块根据当前姿态锁、服装映射和素材隐私判断可用姿态。角色实例持有独立会话和资源，资源对象、身份、依赖与授权由资源服务管理。应用数据组合器创建并持有资料数据库，资源登记和设置使用同一连接；角色停止后依次释放资源服务、内置插件、记忆引擎和数据库，未完成的释放可重试。资源预览、界面语言和通信消息使用 `src/shared/contracts/` 中的共享契约；设置文件的安全读取、版本检查和原子写入位于 `src/runtime/platform/settings-files.cts`。

`platform/builtin-plugins.cts` 组装内置服务，`platform/world-power.cts` 统一管理世界的电源事件。休眠和锁屏分别记录，两个条件都解除后恢复互动。应用退出时取消恢复计时器并释放订阅。宿主断连后，运行时结束待处理的跨进程请求并保存角色状态；完成角色、插件和数据库释放后退出。关闭流程设有超时并记录故障，窗口中的编辑草稿按各自的保存状态处理。

用户资料的会话、消息、记忆、世界书、角色与集合记录由 SQLite 保存；平台和角色设置使用各自配置文件。聊天服务经 `src/runtime/platform/chat-repository.cts` 访问会话与消息，`src/runtime/platform/chat-commands.cts` 使用共享会话契约校验请求并同步消息、上下文与修订号。资源登记通过 `src/runtime/platform/package-registry-repository.cts` 读取与发布，登记版本、激活状态和关联引用在同一写事务内更新。应用数据库管理即时写事务，初始化、消息写入和嵌套操作共享提交与回滚边界。数据库迁移文件由 `bun run generate:profile-migration` 对应的生成器生成，调整 schema 版本时同步更新生成器和测试。

## 前端与国际化

视图优先复用 `src/renderer/shared/ui/` 中的公共控件，Tailwind 承载通用布局和样式，专用样式用于窗口材质、复杂动画及场景定位。主窗口的启动、标题栏、导航、语言、主题、背景、通知和骨架，以及集合交互场景，保持既有呈现与操作。

`src/renderer/main/platform/main.tsx` 组装主窗口。按任务选择模块：

| 任务 | 入口与职责 |
| --- | --- |
| 主窗口与角色库 | `workspace/model.ts` 定义视图与导航目标，`workspace/workspace-hooks.ts` 处理事件订阅、页面就绪、动作状态和文件拖放。`library-page.tsx` 保存筛选与分组草稿，`library-model.ts` 处理名称本地化、过滤与版本选择。首页与完整阵容共用 `roster.tsx`。 |
| 资源与插件 | `package-management/inventory.ts` 管理清单订阅、版本分组和批量操作顺序，`record.tsx` 渲染资源条目，`plugin-settings.tsx` 维护插件草稿和保存校验。 |
| 设置 | `settings-model.ts` 定义表单契约，`settings-fields.tsx` 渲染字段。`src/renderer/main/scripts/settings-bridge/` 将控件草稿、显示器选项及模型与记忆配置转换为表单数据。 |
| 聊天与播放 | `group-chat/` 管理群聊订阅、场景选人、消息与记忆。`src/renderer/shared/speech-model.ts` 定义语音与字幕共用的台词、表情段和播放进度。 |

跨页面工具栏、操作组和空状态分别复用 `PageToolbar`、`ActionRow` 和 `EmptyState`；原生表单事件通过 `NativeSwitch` 接入。`tools/build-runtime.cts` 将 `platform-settings.ts` 与 `entry-preview.ts` 各自及其运行时依赖编译为独立浏览器脚本。`tools/dev-frontend.cts` 读取编译依赖清单，子模块变动会触发对应窗口更新。使用 `bun tools/build-runtime.cts` 后运行 `bun tools/run-tests.cts test/settings-bridge.test.ts test/renderer-refactor.test.ts test/package-list.test.ts`，可核对设置读写、角色库和批量操作。

翻译资源位于 `src/renderer/shared/locales/` 和各功能目录，支持 `zh-CN`、`zh-HK`、`zh-TW` 和 `en`。通过 react-i18next 的类型化选择器、插值、复数规则和语言回退提供文本；动态业务标识经显式映射连接翻译。日志诊断和开发工具各自注册功能命名空间，原生诊断对话框使用对应语言的原生词典。新增翻译时同步维护四种语言及占位符，相关窗口的注册与同步挂载保持一致。

### 主题速调

`src/renderer/main/theme.css` 定义窗口默认变量，通过 `@theme inline` 映射到 Tailwind 工具类。全局密度在 `:root` 调整，局部主题按 `ThemeScope` 输出的 `[data-ui-theme]` 覆盖。`platform/appearance.css` 管理深色模式，`platform/window-theme.ts` 应用角色配色，`platform/theme-palette.ts` 推导主色、填充色和对应文字色。

| 调整目标 | 变量 | 组件用法 |
| --- | --- | --- |
| 间距与密度 | `--ui-unit` 默认 `4px`，控件、面板间距分别为 2 倍、4 倍，面板内边距随窗口宽度变化 | `gap-control`、`gap-panel`、`p-inset`、`px-field`、`py-row` |
| 紧凑操作与选中状态 | `--ui-compact-height` 默认 `30px`，`--selection-indicator` 默认 `3px`，选中标记使用主题主色 | `Button` 的 `compact` 和 `icon-compact` 尺寸、`h-action`、`shadow-selected` |
| 圆角 | `--radius` 默认 `9px`，各级可覆盖 `--control-radius`、`--panel-radius`、`--surface-radius`、`--bubble-radius` | `rounded-control`、`rounded-panel`、`rounded-surface`、`rounded-bubble` |
| 字号与阴影 | `--ui-caption`、`--ui-body`、`--ui-heading`；`--shadow-control`、`--shadow-popover`、`--shadow-message` | `text-caption`、`text-body`、`text-heading`；`shadow-raised`、`shadow-floating`、`shadow-bubble` |
| 表面与状态 | 背景和文字成对设置，如 `--card` 与 `--card-foreground`；实心危险按钮与浅底提示分别使用 `--destructive-foreground` 和 `--destructive-soft-foreground` | `bg-card text-card-foreground`、`bg-primary-fill text-primary-fill-foreground`、`bg-warning-soft text-warning` |

例如，开发时在窗口根元素设置 `data-density="compact"`，配合下列样式即可试用紧凑布局。这里的属性是示例选择器，作用范围为使用对应变量的组件。

```css
:root[data-density='compact'] {
  --ui-unit: 3.5px;
  --ui-compact-height: 28px;
  --radius: 7px;
  --ui-body: 12px;
}
```

增加间距、圆角、字号或阴影档位时，同步维护 `src/renderer/shared/ui/utils.ts` 中的合并分组和 `test/theme-palette.test.ts` 中的覆盖用例。窗口样式入口通过 `@source` 扫描共享组件和功能视图，组件通过 `cn` 合并默认类与调用方传入的样式。

## 角色外观与编辑器

角色外观的字段、图层组合、动画采样和 CLI 示例见[角色外观与动画设计](../character-pack-format.md#角色外观与动画设计)。v3 校验器与帧求值器已经提供；桌宠、单人情景、多人舞台和编辑器的统一接入按各端的实际完成情况推进。

当前编辑器提供姿态与服装、配件组合、图层位置和顺序、脚底与台词锚点、动作预览，以及工程保存和资源包导出。v3 外观求值器提供素材 ID、图层顺序、变换、透明度、锚点和触摸区域；相关编辑与窗口接入按各端的实际完成情况推进。公开角色示例用于核对编辑、制包、安装和再次加载。

## 记录诊断事件

使用平台诊断服务的 `operation()` 包围完整业务操作，使用 `event()` 记录关键阶段、判断和恢复结果。操作上下文通过 `traceId`、`spanId` 和 `parentSpanId` 关联；角色与资源包标识使用结构化作用域传递。

```js
await diagnostics.operation('package', 'install', async () => {
  diagnostics.event('package.preflight.completed', {
    module: 'package',
    category: 'business',
    details: { generation, count },
  });
  return installPackage();
}, { packageId, packageVersion });
```

事件编码使用稳定的英文标识，用户可见说明在界面中本地化。新增字段时同时更新日志服务和诊断包的字段白名单，选择适当的脱敏方式，并覆盖失败、取消及恢复测试。业务返回错误、抛出异常和部分成功分别记录真实结果；事务提交后的清理失败保留已经提交的阶段证据。

日志服务的健康计数和历史读取与业务数据库分离。高频事件采用状态变化、聚合和限频记录；异步任务与插件事件携带所属实例或资源包标识。

## 检查与测试

调整 README、使用手册或开发文档时，先运行下列检查。新增随安装包分发的文档时，在 `tools/package-privacy.cts` 登记路径，核对从首页到每篇文档的相对链接。

```sh
bun tools/build-host.cts
bun test ./test/author-docs.test.cts ./test/distribution-documents.test.cts
bun test ./test/source-package.test.cts
```

`bun run verify:project` 顺序执行类型与静态检查、宿主与 Sidecar 测试、业务构建与测试。每轮在 `output/verification/` 下创建独立时间戳目录。`verification.json` 记录公开源码清单的内容摘要、运行环境、各命令退出码、测试结果与跳过原因对应的测试名。核对报告时以 `unchanged` 和 `passed` 均为 `true`、源码摘要匹配为准。`test/appearance-adaptation.test.cts` 的三组扩展用例按独立素材的可用性运行。各项检查也可单独执行：

```powershell
bun run check
bun run test:mygo
bun run test
bun tools/run-tests.cts --list
bun tools/run-tests.cts test/platform/package-cli.test.cts
```

`check` 依次校验本地快照、TypeScript 类型与 Oxlint 规则，Sidecar 生产代码、共享代码以及 `tsconfig.runtime.json` 列出的应用数据、聊天和资源登记仓储、命令路由、诊断控制、边缘姿态、创作窗口与角色启动模块使用各自的严格类型配置；保留兼容包装的历史脚本逐项补充类型。`test:mygo` 覆盖 Bun 桥接与 Go 宿主；`test` 先构建宿主和前端，再运行发现的业务测试。部分历史测试依赖独立角色素材、历史夹具或桌面环境；测试报告列出这些依赖与实际结果。语法检查使用 Node 的 `--check`，其余 JavaScript 和 TypeScript 工具使用 Bun。

资源作者可运行 `bun tools/build-host.cts` 后使用 `bun tools/manage-packages.cts help`，或使用发行版的 `runtime package help`。`bun tools/prepare-package-author-kit.cts output/author-kit` 在新目录生成公开资料和经校验的示例包。

## 构建与源码分发

桌面便携包、Windows 安装包、启动性能与发布检查见[桌面发布与性能](release.md)。资源格式、签名、插件接口和示例从[资源制作与管理](../package-management.md)进入。

源码分发需要 Python 3.11 或更新版本，使用新输出目录生成并复核归档：

```powershell
bun tools/package-source.cts --source --out=output/source-delivery
bun tools/package-source.cts --verify="源码归档的完整路径"
```

`SOURCE-MANIFEST.json` 记录文件 SHA-256 和字节数；分发包旁的摘要用于核对传输完整性。JS 依赖许可随构建产物提供，运行时组件的分发审核见[桌面发布与性能](release.md)。

## 升级共享源码快照

桌面构建直接编译 `src/shared/core/`。`bun run core:verify` 只读取本仓库的文件和 `snapshot.json`。以下步骤适用于主动升级共享规则的维护者。

1. 准备同级 `desket-core` 源码库，或通过 `--source=路径` 指定本地副本。选择要引入的提交或标签。
2. 运行 `bun run core:sync --ref=提交号`。新增模块时，核对 `tools/core-snapshot.ts` 和 `tools/runtime-sources.json` 的模块清单。
3. 运行 `bun run core:check`、`bun run check` 和 `bun run test:mygo`，将源码与包含提交号和各文件摘要的清单一起提交。

联调时使用 `core:sync --worktree` 和 `core:check --worktree` 读取工作区，发布前通过 `--ref` 固定来源。
