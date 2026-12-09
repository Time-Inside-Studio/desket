# v4 开发环境迁移

从旧版资料目录生成一个独立的 v4 开发资料目录。源目录以包含 `platform-profiles.json` 的目录为准，通过原版本确认位置后退出原版本。

```powershell
bun tools/build-host.cts
bun run migrate:sqlite --source="D:\Desket\旧资料" --target="D:\Desket\profile-v4-dev"
bun run build:mygo
bun run start --profile-root="D:\Desket\profile-v4-dev"
```

目标使用尚未建立的绝对路径，父目录需要已存在。脚本完成校验和数据库写入后发布目标目录，源文件保持原样。重新迁移时选用新的目标目录。

迁移完成后，运行时以角色目录中的 JSON 配置文件作为角色设置来源，以 `appdata/Desket/desket.db` 作为聊天、记忆、重要事件、个人世界书、角色关系编辑和集合覆盖的业务数据来源。角色目录中的 `companion.json` 保留 QQ 队列、主动关心、连接引用和运行时状态，业务数据由数据库提供重启后的恢复结果。

## 脚本处理的资料

| 内容 | 输出 |
| --- | --- |
| 平台档案索引、平台设置 | v4 资料目录内的运行时配置 |
| 角色设置、状态、陪伴运行时资料 | v4 资料目录内的 JSON 配置与运行时资料 |
| 私聊会话、活跃会话、消息、摘要、时间线和记忆策略 | `appdata/Desket/desket.db` 中按角色档案分区的聊天记录 |
| 角色档案、记忆、重要事件、角色世界书条目、角色关系编辑、集合覆盖 | `appdata/Desket/desket.db` 中的结构化迁移结果 |

脚本以带平台档案索引、业务资料仍保存在 JSON 和 JSONL 文件中的上一代资料为来源。脚本输出迁移的档案、会话和消息数量，供开发环境核对。源资料只有角色状态中的对话历史时，脚本将其导入该角色的默认会话。

历史角色备份可先在原版本中恢复成资料目录。凭据、旧格式资源包、插件私有数据、素材对象和工坊文件有各自的恢复或重新制包流程。迁移后按原 ID 安装重新构建的角色包，并重新填写连接凭据。退出 Desket 后可复制完整资料目录来保存 SQLite 业务资料，角色备份覆盖其现有文件分组。

## 早期 v4 开发档案的包登记迁移

退出 Desket 后，将 `--registry-root` 指向现有 v4 开发档案中的 `appdata/Desket`。此命令适用于资源包已经采用 v4 格式、包登记仍由 JSON 文件保存的开发档案。

```powershell
bun tools/build-host.cts
bun run migrate:sqlite --registry-root="D:\Desket\profile-v4-dev\appdata\Desket"
```

命令验证登记摘要和已安装对象，将安装记录、激活状态、交付记录与插件资料归属写入当前档案的 SQLite。目标数据库须处于初始包登记状态。旧登记文件留在原目录，后续运行时使用 SQLite。

## 开发环境核对

可使用 Bun 检查迁移后的行数和档案归属。

```powershell
bun -e "const {Database}=require('bun:sqlite'); const db=new Database('D:/Desket/profile-v4-dev/appdata/Desket/desket.db'); console.log(db.query('select profile_id, count(*) as memories from memories group by profile_id').all()); console.log(db.query('select owner_kind, owner_id, count(*) as entries from worldbook_entries group by owner_kind, owner_id').all()); db.close();"
```

应用启动后可在角色记忆和世界书页面读取迁移结果，编辑会直接写入 SQLite。开发环境可以通过关闭并重新启动应用检查资料恢复。

## 资源包重新制包

用原作者工程和内容目录重新执行制包。编制清单使用 `packageFormatVersion: 4` 或由制包器填入版本。插件重新签名，接收侧按新包内容审核授权。

```powershell
bun tools/manage-packages.cts pack --project="D:\Desket\project.json" --output="D:\Desket\example-v4.petpkg"
bun tools/manage-packages.cts verify --archive="D:\Desket\example-v4.petpkg"
```

发布版默认使用独立的 `profile-v4` 目录。显式指定资料目录时，运行时接受空目录或带 v4 标记的目录。迁移命令和本指南随开发源码提供。


