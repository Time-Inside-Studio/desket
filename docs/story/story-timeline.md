# 原作时间线 v1

桌面单人文字对话由会话选择原作节点。一个集合提供一条可分支的时间线，角色各自提供阶段状态。先对齐[来源证据](source-evidence.md)，再建立节点、[知情范围](story-conditions.md)和[角色状态](character-state.md)。

## 集合入口

集合工程的 collection.json 在 entrypoints 中声明 `"timeline": "payload/timeline.json"`。成员以 characterId 绑定角色包，entityId 对齐作品人物。时间线文件采用 UTF-8 JSON。完整实例见[春日相册](../story-examples/romance-branches/timeline.json)。

| 字段 | 取值与含义 |
| --- | --- |
| format、version | desket-story-timeline、整数 1 |
| collectionId、timelineId | 所属集合和稳定时间线 ID |
| entities、routes | 各自为 { id, name } 数组，名称 1–120 字符 |
| playerId | 当前由用户代入的人物，引用 entities |
| defaultNodeId | 解析器省略节点参数时使用的节点 ID |
| nodes | 单根树，节点含 id、name、parentId、routeId、order、eventIds |
| events | 事件数组，含 id、text、knowledge、sourceIds |
| entries | 剧情世界书条目数组，详见条件规范 |
| sources | { id, locator } 数组，保存证据定位 |

上述字段均必填。各表最多 10000 项。ID 使用 1–160 位英文字母、数字、点、下划线和连字符，每张表内唯一。包与集合身份同时遵循[制包格式](../character-pack-format.md)。正文与定位文字各限 1000 个 UTF-16 码元。

## 节点选择与继承

每个节点描述该节点事件全部发生后的状态。以相识、关系确认、秘密揭晓等影响交谈的时刻作为切分依据。需要对照前后反应时，给事件之前也留一个可选节点。根的 parentId 为 null，其他节点引用直接父节点，根至叶最多 512 个节点。order 为安全整数，仅决定显示先后，平行分支允许同序。routeId 引用 routes，分歧点之后的节点分别从同一父节点展开。每个事件恰好在一个节点的 eventIds 中出现一次，数组顺序对应发生顺序。

## 会话语义

长聊窗口顶部的「原作时间线」可展开或收起。默认标签按 order 展示角色卡 routeIds 覆盖的路线及其祖先、角色状态发生变化的节点、以及事件 knowledge 对当前角色指定的 knownFrom 节点。例如另一条路线发生了约定，当前角色在返程时才听说，关联节点就是返程。「全部」列出所有节点。标签只筛选视图，点击节点或「日常陪伴」切换会话位置。

横向拖动、滚轮与左右按钮可浏览节点，悬停显示路线、标题及该时点的首条知情事件。校验工具中的 related 表示该点进入角色标签，highlight 表示事件提示。选择标签与剧情知情判定分别依据显示规则和[事件条件](story-conditions.md)。

启用配套集合和角色后，桌面单人聊天窗口顶部显示时间线选择器。新会话从「日常陪伴」开始。选择剧情时，当前会话保存集合、时间线、角色实体、代入人物和节点组成的 storyKey。切换会取消生成中的答复。消息列表按实际交谈顺序展示，并在首条新阶段消息旁显示节点名称。选择器展示完整路线名称，建议使用适度概括的标题控制剧透。

原作沉浸模式只取同一会话、同一 storyKey、上下文重置点之后的最近 12 条消息。每次从根重算原作状态，回到原节点可继续之前的话题。日常摘要、长期记忆与日常世界书用于日常模式。剧情模式使用专属阶段资料及剧情世界书。角色主动关心、触摸、多人、情景和外部渠道沿用各自的日常逻辑。角色或集合升级时保留语义相同的 ID，语义变化时分配新 ID。原位置缺失时可选择其他节点或日常陪伴。

## 安装版配套工程校验

使用安装目录的 runtime，传入两份工程的 project.json。第一条命令检查集合归属、成员、世界书条目数和剧情绑定，返回 story 表示角色是否接入时间线。第二条按节点和问题预览角色已知事件、命中资料和模型上下文。

```powershell
.\runtime.exe package check-pair --character=角色工程/project.json --collection=集合工程/project.json
.\runtime.exe package check-pair --character=角色工程/project.json --collection=集合工程/project.json --node=rain --query=礼物
```

## 源码工作区校验

在桌面仓库根目录运行下列命令。第一条列出所有节点的关系和已知事件数量，第二条预览指定问题下的角色上下文。

```powershell
bun tools/check-story.ts docs/story-examples/romance-branches/timeline.json docs/story-examples/romance-branches/story-states.json
bun tools/check-story.ts docs/story-examples/romance-branches/timeline.json docs/story-examples/romance-branches/story-states.json rain 礼物
```

制包器分别检查两份工程，跨包校验使用上述工具和安装后的绑定结果。示例的 friends 节点可见灰背带，rain 节点询问礼物时可见蓝背带，dating 与 exhibit 同序且分别对应恋人与朋友。
