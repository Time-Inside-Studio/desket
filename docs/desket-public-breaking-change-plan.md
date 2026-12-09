# Desket Public Breaking Change 实施计划

## 目标

建立新的公共资源与本地数据边界，完成角色包、角色集合包、SQLite 数据层、发布版运行时和安装器的统一改造。

本计划以一次明确的格式切换为前提。新版本使用新的包格式和本地数据版本，旧格式通过一次性迁移工具处理。

## 当前基线

- 本轮改造前的公共包合同为 v3，包类型包含 `character`、`asset-extension`、`function-plugin`。
- 集合主题使用 `asset-extension` 配合 `target.groupId` 表达。
- 角色库仍有 `character-library/registry.json` 与 package manager 的桥接层。
- 用户数据由多个 JSON、JSONL、备份和临时文件组成。
- Go 宿主通过 stdin/stdout JSON RPC 监督独立的 Bun runtime。
- 发布脚本会将生产依赖目录复制到发布目录。

## 目标资源模型

### 角色包

角色包保存人物自身内容，包括性格、口癖、个人故事、局部关系、角色视角的重要事件、档案、对话、行为、互动规则和角色美术资源。

角色包通过稳定的 `collectionId` 引用所属角色集合。角色包可以在没有集合包时独立运行。

### 角色集合包

角色集合包使用一级 `packageType: "collection"`，保存作品整体关系、世界书、完整事件与时间线、集合主题背景和集合专属 UI 贡献。

集合包以 `collectionId` 为稳定身份。角色集合包可以声明成员身份映射、主题入口、窗口贡献、世界书入口和事件资料入口。

### 用户数据

聊天会话、消息、模型上下文、角色记忆、重要事件和个人世界书进入 SQLite。平台设置、角色设置、连接配置和界面偏好使用独立的 JSON 配置文件。QQ 队列和主动关心状态保留在角色运行时资料中。媒体和不可变内容继续使用内容对象存储。

## 实施阶段

### 阶段 1：公共包契约

- [x] 建立本计划文档
- [x] 增加集合包内容合同和校验器
- [x] 增加集合包样例与单元测试
- [x] 让现有 package manager 预览并安装 v4 集合包
- [x] 将公共归档格式切换到 v4
- [ ] 角色包移除集合级内容字段
- [ ] 移除旧角色库桥接层

### 阶段 2：资源管理器

- [ ] 让 package manager 成为角色、集合和扩展资源的唯一登记源
- [ ] 增加集合包激活、替换、依赖和引用检查
- [ ] 将集合主题、世界书、事件和 UI 贡献接入集合包
- [ ] 增加集合包导入、导出和恢复快照

### 阶段 3：SQLite 数据层

- [x] 建立 `desket.db` 与 schema version
- [x] 将 package manager 的安装记录、激活状态与登记代次切换到 SQLite
- [x] 提供角色设置、记忆、事件和世界书的显式迁移命令
- [x] 隔离 v4 资料目录，并将跨版本迁移入口移至开发源码
- [x] 将个人聊天会话、消息与模型上下文切换到 SQLite，并通过开发脚本导入旧会话
- [x] 将个人记忆、重要事件和个人世界书切换到 SQLite 主读写路径
- [x] 将角色关系编辑和集合覆盖切换到 SQLite 主读写路径
- [x] 提供早期 v4 资料的包登记迁移命令
- [x] 统一私聊和群聊的个人世界书读取，以及在线和离线的角色记忆写入
- [ ] 增加事务、WAL、完整性检查和备份快照
- [ ] 将迁移命令扩展到剩余资料和 SQLite 主读写模型

### 阶段 4：发行版瘦身与启动性能

- [x] 将 Bun runtime 编译成独立的子进程可执行文件
- [x] 将发布依赖打包到 `dist/vendor`，保留一个 QuickJS WASM 和目标平台的 Koffi 原生模块
- [x] 从发布目录移除生产 `node_modules`
- [ ] 延迟加载插件、集合资料和非首屏服务
- [x] 建立 Go 进程启动到管理窗口可见的基线，并记录样例角色的运行时 ready 耗时
- [ ] 记录管理窗口首个实际渲染帧和原生角色首帧耗时

### 阶段 5：Go 宿主与安装器

- [ ] 隐藏 Bun 子进程窗口并统一诊断输出
- [x] 隐藏 Bun 子进程窗口并使用 Windows GUI subsystem
- [ ] 保持 Go 对 Bun runtime 的启动、退出、重启和崩溃监督
- [x] 实现 Windows 当前用户安装器与开始菜单快捷方式
- [x] 实现独立卸载器和用户资料保留策略
- [ ] 完成 Windows 安装与卸载的全流程验收
- [ ] 增加 `.petpkg` 文件关联

## 当前实施切片

集合包内容合同、v4 manifest、package manager 和 SQLite 基础层已经完成。个人记忆、重要事件、个人世界书、角色关系编辑和集合覆盖已经由 SQLite 提供运行时主读写路径，平台设置和角色设置继续由独立 JSON 配置文件提供，角色运行时资料保留队列、连接和调度状态等辅助内容。数据库层包含 WAL、外键、事务、schema version、角色、集合、档案、会话、消息、记忆、世界书、重要事件、关系编辑和集合工作区表。

开发迁移脚本会生成独立的 v4 资料目录，将原有角色记忆、重要事件、世界书条目、会话索引和消息导入数据库。发布版继续使用 v4 目录标记和新的数据库格式。

验收条件如下：

1. 合法集合包能够通过内容校验。
2. 缺少 `collectionId`、重复成员、越界路径、重复入口或错误主题作用域时校验失败。
3. 集合包合同不依赖角色包的旧 `character-pack.json` 结构。
4. v4 运行时切换已开始，跨版本资料整理使用开发脚本。

## 主要文件规划

- `src/runtime/platform/collection-package.cts`
- `docs/package-collection-format.md`
- `docs/package-schemas-v4.json`
- `test/platform/collection-package-contract.test.cts`
- `src/runtime/platform/package-contract.cts`
- `src/runtime/platform/package-service.cts`
- `src/runtime/platform/package-library.cts`

