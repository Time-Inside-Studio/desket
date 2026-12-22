# 公共制包样例

这些工程采用同目录 LICENSE 的 MIT 许可。示例角色使用单像素图片，适合验证导入和启动。想在桌面看见角色，可以从[一张立绘开始](../package-management.md#用立绘做第一个角色包)，或替换示例素材并调整图层尺寸。

| 目录 | 内容 | 导入顺序与使用方式 |
| --- | --- | --- |
| character | example.companion，最小分层角色 | 第一个制作、导入；在角色库选择 1.0.0 启动 |
| collection | example.collection，角色集合 v4 内容合同 | 在角色包之后导入；提供集合关系、世界书、时间线和集合级 UI 入口 |
| media | example.media，图片与短静音音频 | 依赖角色 1.0.0；启用后从角色设置选择场景／音乐 |
| animation | example.animation，双色循环 GIF 图层 | 依赖角色 1.0.0；启用后在角色外观选择“双色循环”衣装 |
| theme | example.theme，独立声明式界面主题 | 依赖角色 1.0.0；启用后角色卡与运行界面使用该主题 |
| counter | example.counter，离线计数插件 | 签名、核对公钥后安装，审核私有存储权限再启用 |
| summary | example.summary，只读摘要插件 | 依赖 counter；另授平台只读权限，运行后查看摘要命令 |
| task | example.task，SDK 0.2 离线定时计数 | 签名并授权任务与私有存储后启用；每分钟更新计数 |
| settings | example.settings，SDK 0.3 声明式设置 | 签名并授权后，在资源中编辑三种字段并查看保存值 |
| scoped-storage | example.scoped，SDK 0.10 作用域存储 | 在授权窗口选定范围，查看各范围独立计数 |
| provider | example.transform，SDK 0.4 离线转换提供方 | 先签名、安装并授权启用，提供大写转换 |
| interaction | example.interaction，SDK 0.5 共同问候 | 授权角色范围后，在共同互动中手动选择 2–4 个角色并触发 |
| provider-client | example.transform-client，依赖转换提供方 | 安装并授权启用后，从插件卡片调用转换 |

每个目录的 `manifest.json` 是作者输入清单，`payload/` 是纯内容目录。在桌面“制作包”选择 payload，把同级 manifest 的内容填入“完整清单”，检查后生成新 `.petpkg`。外部包元数据会由制包器添加索引与格式字段。把 manifest 保存在 payload 同级目录。

使用源码 CLI 时，在样例目录之外创建作者本地工程 JSON：`format` 为 `pet-package-manager-project`，`version` 为 1，`source` 指向对应 payload，`manifest` 取样例清单。执行 `bun tools/manage-packages.cts pack --project=工程.json --output=新文件.petpkg`。插件还需 `--key=目录外私钥 --key-id=自选密钥ID`；具体参数和公钥描述格式见[插件 SDK](../package-plugin-sdk.md)。工程、私钥与本地信任保存在发布目录之外。

公共 v4 JSON Schema 位于上级 `package-schemas-v4.json`。角色／扩展沿用 character-pack v2；主题沿用 pet-ui-theme v1；更新沿用独立受信 v1 合同。版本升级按对应的格式规范转换内容。

桌面程序构建和分发见[桌面发布与性能](../contributing/release.md)。资源包示例使用独立的作者身份与许可，安装时由接收端审核发布者和权限。
