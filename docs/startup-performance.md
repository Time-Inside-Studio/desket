# 桌面控制台启动与性能

## 启动流程

Go 宿主校验资料目录后启动 Bun 业务进程，进程初始化与宿主准备并行。业务进程取得资料写入锁后通知宿主，宿主预建隐藏的管理 WebView 并加载启动页面，同时业务进程初始化核心服务并接管同一窗口。Go 宿主暂存首次导航期间的显示和聚焦请求，在导航成功后直接执行。隐藏或销毁窗口会取消待执行的请求。HTML 初始静态双线在 React 接管前提供视觉占位。开发模式使用 Rsbuild 生成的页面，由业务进程创建窗口。

页面桥接请求等候业务进程登记窗口和处理器。页面加载与共同聊天、外部插件恢复并行；首页可以在核心服务就绪后读取数据，插件操作等候恢复完成。插件恢复完成后推送一次界面更新。关闭流程等候恢复结束，再释放插件和资料资源。

托管角色列表校验资源包元数据、角色清单、角色资料和可选的档案索引，按内容目录与摘要来源文件的指纹复用结果。头像请求单独校验对应的图片。角色启动、完整资源解析和独立资料读取保留整包完整性校验。

控制台启动画面以 600 ms 为周期播放 Lottie。两条等长线段匀速移动。横线从左侧进入，前端到达画面中点时，竖线从顶部进入。两条线的尾端依次移出右侧和底部。数据就绪后，播放器将当前周期的剩余时长控制在 150 ms 以内，播放完成后开放交互。系统启用减少动态效果时，启动画面显示完整的静态双线，数据就绪后直接切换。各页面按内容布局展示骨架，后台刷新保留已呈现的数据。

平台契约、资源包契约、扩展插件契约和通用校验器在首次使用对应 schema 时编译并缓存。关系图和场景服务在首次调用时初始化。共同聊天在窗口加载期间初始化，自动共同互动继续按原有设置启动。

## 分段指标

宿主、业务进程与渲染进程共享运行标识；事件的 `utcTime` 用于跨进程关联，各自的 `monotonicMs` 记录本进程单调时钟。渲染事件的 `sourceEpochMs` 记录页面产生事件的时间，覆盖桥接等待期间的首次绘制。启动性能事件可在日志与诊断中查看。

| 事件 | `durationMs` 的基准 | 含义 |
| --- | --- | --- |
| `host.runtime.started` | Go 宿主启动 | Bun 进程启动完成 |
| `host.profile.owned` | Go 宿主启动 | 业务进程取得资料写入锁 |
| `host.window.created` | Go 宿主启动 | 原生管理窗口创建完成 |
| `host.window.visible` | Go 宿主启动 | 原生管理窗口触发显示事件 |
| `host.window.preload-started` | Go 宿主启动 | 预加载的 WebView 页面导航请求发出 |
| `host.window.preload-finished` | Go 宿主启动 | 预加载的 WebView 页面导航完成 |
| `host.window.loaded` | Go 宿主启动 | 页面导航完成，业务进程接管窗口 |
| `platform.startup.window-created` | Bun 进程启动 | 管理窗口业务句柄建立 |
| `platform.startup.navigation-started` | Bun 进程启动 | 页面导航请求发出 |
| `platform.startup.window-shown` | Bun 进程启动 | 业务进程发出显示请求，实际显示时间以 `host.window.visible` 为准 |
| `platform.startup.core-ready` | Bun 进程启动 | 内置插件和核心服务就绪 |
| `platform.startup.services-ready` | Bun 进程启动 | 共同聊天和外部插件恢复就绪 |
| `platform.startup.paint` | 页面导航开始 | 启动画面渲染后的第二次动画帧回调 |
| `platform.startup.data-ready` | 页面导航开始 | 首页数据与设置同步完成 |
| `platform.startup.interactive` | 页面导航开始 | 启动画面结束，控制台可以交互 |
| `platform.startup.page-ready` | 子页面导航请求 | 页面首次进入无可见骨架的状态；`stage` 标识页面 |

页面就绪指标每个页面在当前运行中记录首次结果，包含数据加载完成及错误结果。开发模式额外输出 runtime 源码构建、Bun 编译、Go 编译、Rsbuild 服务启动和首次前端编译的耗时。

## 模拟宿主测量

以下结果来自 Windows x64、Bun 1.4.4，以相同机器和空档案交替执行基线及优化版各 6 次。模拟宿主响应业务进程 RPC，样本包含进程启动和本地文件访问。

| 阶段 | 基线中位数 | 优化版中位数 |
| --- | ---: | ---: |
| 资料写入锁就绪通知 | — | 80.7 ms |
| 管理窗口创建请求 | 221.6 ms | 136.1 ms |
| 管理页面导航请求 | 221.8 ms | 136.4 ms |
| 共同聊天请求可用 | 224.2 ms | 170.3 ms |

首个样本受到文件缓存与系统调度影响，完整结果包含首个样本、中位数、其余样本中位数和最近秩 P95。模拟值对应业务进程与 RPC，真实窗口绘制和完整交互时间使用宿主及渲染进程事件测量。

另一组隔离档案包含 8 个角色和 1 个集合。模拟宿主在收到管理页面导航请求约 280 ms 后发出首次 `platform:library` 的 `view` 请求，收到响应后读取列表首个角色的头像。两版业务进程交替启动各 3 次，返回的角色列表一致。首次列表请求耗时中位数由 2701 ms 降至 150 ms，头像请求由 59 ms 降至 7 ms。这两项计时仅覆盖请求发出至收到响应的间隔。

```powershell
bun tools/verify-mygo-runtime.ts dist/mygo --runs=10
bun tools/verify-mygo-runtime.ts dist/mygo docs/package-examples/character/payload --runs=10
./tools/measure-mygo-startup.ps1 -AppDirectory dist/mygo-release/windows-x64 -Runs 10
```

`verify-mygo-runtime.ts` 使用隔离临时档案和模拟宿主；第二条命令还测量示例角色启动。`measure-mygo-startup.ps1` 使用隔离空档案启动已打包应用，统计真实 WebView 页面就绪中位数和 P95。日常档案和含外部插件的档案可通过专门准备的测试配置采集对应事件。

## 发布包

桌面业务进程以编译后的 `desket-runtime` 运行，内含 Bun；Node 内置 API 和 CommonJS `require` 由 Bun 兼容层提供。完整迁移这些接口需要逐步替换业务和第三方依赖，Koffi 原生扩展还使用 `.node` 文件。构建依赖在隔离目录安装，发布目录以 `dist/vendor` 承载运行所需的第三方代码。

第三方依赖使用 esbuild 打包到 `dist/vendor`。AI SDK 使用业务所需的三个导出合并为一个入口，减少共同依赖重复打包。共同聊天内部模块合并为独立入口；检测到其他入口直接依赖内部文件或模块使用当前文件路径时，打包器保留原始模块。Worker、QuickJS WASM 和 Koffi 原生模块保留独立边界。CommonJS 动态引用、模块副作用和原生边界影响静态分析，逐入口合并与行为回归共同确定可安全精简的范围。

Windows x64 打包实验中，AI SDK 合并入口为 735,479 字节，第三方依赖目录为 20 个文件、3,419,905 字节。历史 `6d877b2` 发布产物的对应目录为 21 个文件、3,851,776 字节。该实验的 `dist/runtime`、`dist/host`、`dist/renderer` 分别包含 326、22、120 个文件，涵盖业务模块、桥接脚本和前端资源；这些数字对应各目录而非完整安装包。发布打包回归覆盖隔离依赖目录下的聊天入口、模型调用和隐私扫描。

## 后续测量与优化

Windows 与 macOS 的真实页面事件适合分别按空档案、日常档案和含外部插件的测试配置采样。启动阶段关闭窗口、系统深色模式和慢速 WebView 初始化可纳入发布检查。

Ajv Standalone 原型对 15 个平台注册契约生成约 128 KB 的压缩校验代码，包含 `ajv/dist/runtime/ucs2length` 运行时依赖。构建期生成可进一步减少首次 schema 编译，后续适配自定义 `maxCodeUnits` 代码生成后，以有效、边界及异常数据对照校验结果和错误结构，再评估发布体积与启动时间。
