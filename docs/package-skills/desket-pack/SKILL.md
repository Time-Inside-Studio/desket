---
name: desket-pack
description: 制作、修改、检查和导出 Desket 角色包、角色集合包与资源扩展 .petpkg。适用于画师 PNG 分层交稿、角色编辑器工程、旧工作区素材整理、集合主题与多人场景配置、已有包解包升级和批量验包。
---

# Desket 制包

先读[制包规范](references/authoring.md)。以用户指定的素材目录、版本、语言和交付范围为准。处理角色与集合时先整理角色 ID、集合 ID、发布者和已有版本，对照作品成员与角色归属。

## 确定工具入口

优先使用用户指定的本体目录或 `DESKET_RUNTIME` 指向的可执行文件。也可从发行目录、源码树的 `dist/mygo/` 定位与 `desket` 同目录的 `runtime`。运行 `runtime package help` 确认命令集。源码树中存在 `tools/manage-packages.cts` 时也可在仓库根目录运行 `bun tools/build-host.cts`，再使用 `bun tools/manage-packages.cts help`。用绝对路径跨工作区调用，参数采用 `--名称=值`，检查每次退出码并解析 JSON。

## 制作与交付

作品含原作时间线时，按 [原作时间线规范](../desket-timeline/references/story-timeline.md) 核对集合 timeline 与角色 storyStates 两个入口。逐对核对集合成员、人物身份、代入人物和节点引用。安装版可运行 `runtime package check-pair --character=角色工程/project.json --collection=集合工程/project.json`。将跨包核对结果和各包独立验包结果一同交付。

1. 识别起点。有作者工程时读取 `source` 和 `manifest`。有 `.petpkg` 时用 `unpack` 创建独立工程。有 `manifest.json` 和 `payload/` 时在同级创建工程，采用原清单并交给制包器生成 `fileIndex`。有单张立绘时用 `init-character`，有成员表时用 `init-collection`。
2. 仅将待发布的内容写入工程的素材目录。按姿态、服装、状态核对角色图层，保留已有自定义表情、锚点、头像取景框、台词和语音。需要控制 iOS 小组件的大头像构图时，按[头像取景框](references/authoring.md#头像取景框)配置可选的 `avatarCrop`。把共享主题、场景、对白框、道具和环境音绑定到对应集合。参考文件名、图片内容和画师交稿说明确定绑定，待确认的设计选择列入交付说明
3. 升级时保留身份并提升发布版本。角色同步更新内外版本。逐份执行 `check`。根据 `content.states[].optionalMissing` 汇总分层素材缺项，静态角色按作者选择交付。多角色作品逐项核对集合成员、站位、说话人和逐句语音 ID。
4. 用 `pack` 输出新文件，用 `verify` 复核归档。签名时使用用户指定的外部密钥路径、密钥 ID 和公钥描述。对比两次返回的 `contentHash` 与 `archiveHash`。命令报错时按错误码定位并修正工程，保留原始输入和已发布版本。
5. 汇报工程路径、每个归档和 `.sha256` 路径、包 ID、版本、验包状态、缺项及需要人工确认的视觉对齐。用户明确要求安装、投递或发布时，再执行相应动作。

在随包目录中按需查阅 [v4 Schema](../../package-schemas-v4.json)、[最小角色示例](../../package-examples/character/manifest.json) 与 [最小集合示例](../../package-examples/collection/manifest.json)；更多插件与资源扩展示例见仓库在线文档。
