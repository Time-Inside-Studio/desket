# Desket 源码构建

应用版本以 `package.json` 为准。源码目录包含应用源码、构建工具、测试工具和公开文档。角色包、外部素材和本地运行资料按各自来源管理。依赖根据锁文件安装，个人数据和凭据留在本机。

## 桌面宿主 版安装与运行

需要 Windows 10/11 x64、Bun、Node.js 22.12 或更新的受支持 LTS 版本，以及可访问依赖和 桌面宿主 下载源的网络。制作 ZIP 另需 Python 3.11 或更新版本。

1. 完整解压到新目录，在该目录打开终端。
2. 执行 `bun install --frozen-lockfile --ignore-scripts`，再用 `bun node_modules/desktop host/install.js` 准备锁定版本的 桌面宿主。
3. 执行 `bun run dev:desktop host` 启动源码开发模式。`bun run start:desktop host` 构建并加载静态前端。

桌面宿主 版在 `output/platform-dev-data` 保存开发资料。模型服务、消息连接和素材服务使用各自配置。空资源库可进入平台并导入角色。Go 版运行方式见[项目说明](../README.md)。

## 检查、构建与再次分享

- `bun run typecheck`、`bun run lint` 和 `bun run format:check` 检查 TypeScript 类型、Oxlint 和 Prettier 格式。
- `bun run check` 编译界面并执行 TypeScript、格式、静态分析及 JavaScript 语法检查。
- `bun run test` 运行项目测试。一些专项工具需要外部角色包、历史 QA 样本、Windows 桌面或本地服务。
- `bun run build:desktop host` 构建 Windows x64 的引擎候选。默认输出目录为 `dist/desktop host-release/`，也可通过 `--out=output/my-build` 指定新目录。
- `bun run build:desktop host:portable` 构建含安装器和公开说明的引擎便携 ZIP。使用 `bun run verify:privacy "<ZIP路径>"` 复核产物。
- `bun run build --source --out=output/my-source` 制作源码包。每次构建使用新的输出目录。
- `bun tools/package-source.cts --verify="源码ZIP完整路径"` 扫描最终源码 ZIP 并核对逐文件摘要。

`SOURCE-MANIFEST.json` 记录包内文件的 SHA-256 和字节数。ZIP 旁的 `.sha256` 文件用于核对传输完整性。

发行记录与构建标识保存在 `assets/release.json`。第三方组件许可与来源随相应源码或资源保留，前端依赖许可也可在 `tools/ui-licenses` 与构建产物的声明文件中查阅。分发、修改或商用适用各自原有授权。
