# 资源、制包与本地投递

平台的“资源”集中处理角色、素材、功能插件与本体更新。导入先读取与校验，再显示安装预览；确认安装会保存不可变内容和精确依赖。安装后按需启用。插件还需要核对发布者公钥指纹及授权；本体更新需要稳定启动入口，暂存后在程序更新页保存并重启。

## 导入和状态

“导入包文件”接受 v4 `.petpkg` 和同格式的 ZIP，可同时选择依赖包。媒体文件夹通过素材入口选择角色或作品分组。角色资源制作使用作者工程及内容目录。

| 类型 | 安装后的动作 | 停用、升级与保留内容 |
| --- | --- | --- |
| 角色 | 设为默认资源版本，再从角色页启动 | 运行实例持有资源租约；保存并停止后才可切换。卸载保留角色档案 |
| 素材 | 启用与目标角色或作品匹配的外观、媒体、主题或动画 | 校验目标与依赖；使用中的角色和其他包的精确引用会阻止相关更改 |
| 插件 | 信任发布者、审核权限、启用 | 授权绑定确切内容；新版本需要重新审核。保留独立私有数据，兼容版本才可回退 |
| 本体更新 | 预检并暂存，再保存重启 | 独立更新器验证来源构建、签名与健康结果。移除已导入包只解除包登记，当前程序和恢复依据保留 |

“等待授权”“来源构建不匹配”“等待更新重启”和“当前正在使用”分别表示不同阶段。安装包不自动授予权限或切换程序。校验失败时保留原资料，可使用“校验已安装内容”重新检查；不要手工改写已安装对象目录。

同一包身份、版本和发布者必须对应相同内容。作者修改内容后应增加版本号。依赖支持版本范围、可选项、发布者及摘要约束；平台保存实际选定版本和摘要。依赖缺失、冲突、循环或已安装包的反向引用阻断更改时，先按预览处理对应依赖。

媒体升级后，已有场景与音乐选择继续读取原版本的确切内容；素材选择界面显示当前启用版本。旧版本仍被角色保存的场景或音乐引用时，不能卸载该版本，也不能停用整个素材包。请先在角色设置中更换或清除对应选择。旧角色扩展也可作为精确依赖，迁移会核对原始文件并保持依赖锁。

## 制作角色、素材和插件

在“制作包”中打开工程或选择独立内容目录，填写名称、包 ID、发布者、版本、许可和兼容范围。高级清单可填写依赖与扩展类型。执行检查后生成新文件，平台会独立回读验证。插件私钥必须放在内容目录外。

内容包公共格式为 v4，包含原始 `manifest.json`、`files.json`、`signature.json`（签名包）及 `payload/`。文件索引记录每个文件的相对路径、字节数和 SHA-256。签名覆盖原始清单与索引字节；重排或改写签名元数据会失效。纯内容允许明确的本地未签名来源；插件必须签名。链接、越界路径、重复路径、索引外文件、缺失文件和超限内容会被拒绝。

### 集合主题

使用 `packageType: "asset-extension"`、`contentKind: "theme"`、`target: { "groupId": "example.collection" }` 和 `contentManifest: "payload/theme.json"`。集合主题使用 `pet-ui-theme` 格式，`scope` 只声明同一个 `collectionId`。`scene` 声明 1920 × 1080 画布、背景和可选标识、署名及 `layerOrder`。图层顺序从后到前，其余角色按传入顺序叠放。集合主题可选的原生快捷菜单徽章见[集合包格式](package-collection-format.md#桌宠和角色窗口主题)。

集合主题和角色可分开安装。启用集合主题后，平台在角色库合成已安装的人物图层。同一集合在资源中可有多个已安装主题，同一时间启用一个。停用集合主题后，角色库使用角色卡片；旧角色主题附带的场景仍可供已安装旧包使用。

角色内容保留 `character-pack.json` 和原有角色合同，清单使用 `contentManifest: "payload/character-pack.json"`。外观和动画扩展使用已有角色扩展格式；媒体包只放支持的图片和音频，并指定角色或作品分组。主题包使用主题清单。角色字段见[角色包格式](character-pack-format.md)。剧情制作、导出和恢复由独立应用 Desket Story 负责。

### 集合场景资源

集合包可选声明 `entrypoints.scenes`，向角色情景互动提供背景，向多人舞台提供背景、前景、道具、对白框、姓名牌、环境音、音乐和站位。字段见[角色集合包格式](package-collection-format.md)。

启用含场景的集合包后，所属集合的角色可以进入对应场景。多人舞台使用同一集合的角色。

### 本体制包命令

发行版中的 `desket-runtime` 提供离线制包命令，直接使用随本体分发的运行时。源码工作区运行 `bun tools/build-host.cts` 后可用 `bun tools/manage-packages.cts` 调用相同命令。桌面编辑器、命令行和 AI 使用同一种作者工程。

查阅[制包规范与完整示例](package-skills/desket-pack/references/authoring.md)，或将发行目录中的 `docs/package-skills/desket-pack` 整个目录复制到 `~/.codex/skills/`，在新会话使用 `$desket-pack`。技能入口见 [SKILL.md](package-skills/desket-pack/SKILL.md)。

```powershell
.\desket-runtime.exe package help
.\desket-runtime.exe package init-character --directory=角色工程 --id=example.mira --name=米拉 --image=standing.png --collection=example.harbor
.\desket-runtime.exe package init-collection --directory=集合工程 --id=example.harbor --name=海港 --members=example.mira
.\desket-runtime.exe package unpack --archive=已有角色.petpkg --directory=编辑副本
```

源码工作区的检查与导出示例：

```powershell
bun tools/manage-packages.cts check --project=作者工程/project.json
bun tools/manage-packages.cts pack --project=作者工程/project.json --output=作者输出/example.petpkg
bun tools/manage-packages.cts verify --archive=作者输出/example.petpkg
```

工程 JSON 的结构如下。`source` 相对工程文件解析，输出和私钥放在内容目录外。工程属于作者本地资料，不放进 payload。

```json
{
  "format": "pet-package-manager-project",
  "version": 1,
  "source": "payload",
  "manifest": {
    "packageType": "asset-extension",
    "packageId": "example.scene",
    "publisherId": "example.author",
    "version": "1.0.0",
    "name": "场景示例",
    "host": ">=0.3.0-0 <0.4.0",
    "license": "MIT",
    "dependencies": [],
    "contentKind": "media",
    "target": {"groupId": "ungrouped"}
  }
}
```

从[公共制包样例](package-examples/README.md)选择适用的清单与内容目录，插件权限与接口见[插件 SDK](package-plugin-sdk.md)。

## 本体更新制包

选择两个未运行、通过标准构建的完整程序目录作为来源和目标，检查构建对后使用受信更新私钥签名。更新沿用独立的 v1 更新合同；内容包发布者公钥不能成为本体更新信任根。版本号相同也必须匹配精确来源构建摘要。

```powershell
bun tools/manage-packages.cts engine-pack --source=标准来源目录 --target=标准目标目录 --output=新的更新输出目录 --key=内容目录外的更新私钥 --key-id=self-use.stable-v1 --entrypoint=Desket.exe
```

生成结果包含更新 ZIP、来源描述、摘要及构建报告。选择包不代表允许写入资料。暂存可显式取消；保存失败会阻断切换。兼容程序回退通过程序更新页的上一程序入口执行，保留提交后的资料，不恢复旧资料快照。只有已验证的精确构建对和数据版本可用。自用 Ed25519 签名不代表 Windows Authenticode。

## 本地受控投递

发送端选择包和明确的本地目录。平台先写事务目录、复制并回读归档，最后写 ready 标记。接收端选择目录后独立核验，再由用户预览、确认安装。partial 文件不会被当作已就绪包；ready 不是信任或安装成功证明。

```powershell
bun tools/manage-packages.cts deliver --archive=作者输出/example.petpkg --directory=本地投递目录
bun tools/manage-packages.cts scan --directory=本地投递目录
```

签名插件的 CLI 校验／投递需传 `--publisher=发布者公钥描述.json`；更新包需传 `--source=update-source.json`。接收端仍使用自己的信任与授权，不继承发送端权限。投递 ID、包摘要与接收回执持久去重，重复扫描或重启不会自动重复安装。发送完成表示包已就绪；接收安装和实际运行另有状态。首期为本地目录和人工复制，不提供联网商城或自动远端发布；网络共享另需实际环境验证。

## 配置清单与恢复

资源维护提供配置清单、插件备份和空间回收。跨版本资料转换由开发环境的迁移脚本处理。剧情备份和播放进度在 Desket Story 中管理。

包配置清单只记录身份、摘要和启用意图。恢复时先导入缺失包，逐项恢复；插件重新核对信任与授权，本体通过更新器处理。清单不包含私钥、凭据、聊天、记忆或授权。空间回收单独预览并确认，只处理已证明无引用的包对象，角色档案与插件私有数据继续保留。
