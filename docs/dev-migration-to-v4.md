# v4 开发环境迁移

从旧版资料目录生成一个独立的 v4 开发资料目录。源目录以包含 `platform-profiles.json` 的目录为准，通过原版本确认位置后退出原版本。

```powershell
bun tools/build-host.cts
bun run migrate:sqlite --source="D:\Desket\旧资料" --target="D:\Desket\profile-v4-dev"
bun run build:mygo
bun run start --profile-root="D:\Desket\profile-v4-dev"
```

目标使用尚未建立的绝对路径，父目录需要已存在。脚本完成校验和数据库写入后发布目标目录，源文件保持原样。重新迁移时选用新的目标目录。

## 脚本处理的资料

| 内容 | 输出 |
| --- | --- |
| 平台档案索引、平台设置 | v4 资料目录内的运行时配置 |
| 角色设置、状态、陪伴记录、角色世界书 | v4 资料目录内的运行时文件 |
| 独立会话索引及会话消息 | v4 资料目录内的会话文件 |
| 角色档案、记忆、重要事件、角色世界书条目 | `appdata/Desket/desket.db` 中的结构化迁移结果 |

脚本以带平台档案索引的上一代资料为来源。历史角色备份可先在原版本中恢复成资料目录。凭据、角色包登记、插件私有数据、素材对象、集合覆盖和工坊文件需要分别处理。迁移后按原 ID 安装重新构建的角色包，并重新填写连接凭据。当前运行时的设置、聊天和陪伴功能仍从迁移后的业务文件读取。

## 资源包重新制包

用原作者工程和内容目录重新执行制包。编制清单使用 `packageFormatVersion: 4` 或由制包器填入版本。插件重新签名，接收侧按新包内容审核授权。

```powershell
bun tools/manage-packages.cts pack --project="D:\Desket\project.json" --output="D:\Desket\example-v4.petpkg"
bun tools/manage-packages.cts verify --archive="D:\Desket\example-v4.petpkg"
```

发布版默认使用独立的 `profile-v4` 目录。显式指定资料目录时，运行时接受空目录或带 v4 标记的目录。迁移命令和本指南随开发源码提供。
