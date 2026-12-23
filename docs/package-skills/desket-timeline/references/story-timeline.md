# 原作时间线 v1

桌面单人文字对话可按原作节点切换。一个集合提供一条可分支时间线，各角色提供配套的阶段状态。先按[原作证据规范](../../desket-story-extract/references/source-evidence.md)对齐来源，再编写节点、[事件与条件](story-conditions.md)和[角色阶段状态](../../desket-character-card/references/character-state.md)。完整样例见[时间线样例](timeline-example.json)。

## 集合入口与必填字段

在集合工程 `collection.json` 的 `entrypoints` 中声明 `"timeline": "payload/timeline.json"`。成员通过 `characterId` 绑定角色包、`entityId` 对齐作品人物。

| 字段 | 取值与含义 |
| --- | --- |
| `format`、`version` | `desket-story-timeline`、整数 `1` |
| `collectionId`、`timelineId` | 所属集合与稳定时间线 ID |
| `entities`、`routes` | `{ id, name }` 数组，名称 1–120 字符 |
| `playerId` | 用户代入人物，引用 `entities` |
| `defaultNodeId` | 省略节点参数时的默认节点 ID |
| `nodes` | 单根树，节点含 `id`、`name`、`parentId`、`routeId`、`order`、`eventIds` |
| `events` | 事件数组，含 `id`、`text`、`knowledge`、`sourceIds` |
| `entries` | 剧情世界书条目数组，详见[事件与条件](story-conditions.md) |
| `sources` | `{ id, locator }` 数组，保存证据定位 |

上述字段均必填，各表最多 10000 项。ID 使用 1–160 位英文字母、数字、点、下划线和连字符，表内唯一；正文与定位文字各限 1000 个 UTF-16 码元。

## 节点树与会话语义

- 每个节点表示该节点 `eventIds` 全部发生后的状态；根节点的 `parentId` 为 `null`，根至叶最多 512 个节点。
- `order` 为安全整数，仅决定展示先后，平行分支允许同序；每个事件在全部节点的 `eventIds` 中恰好出现一次。
- 聊天顶部时间线默认标签按 `order` 展示角色 `routeIds` 覆盖的路线及祖先、状态变化节点以及事件 `knowledge` 对当前角色指定的 `knownFrom` 节点；校验输出中的 `related` 表示进入角色标签，`highlight` 表示该点首条知情提示。
- 剧情模式按同一会话、同一节点组合隔离上下文（取重置点后最近 12 条消息），每次从根重算状态；日常摘要、长期记忆和日常世界书仅用于日常陪伴模式。

## 校验命令

```sh
# 核对集合归属、成员、世界书条目与剧情绑定
runtime package check-pair --character=角色工程/project.json --collection=集合工程/project.json

# 按指定节点与问题预览已知事件、命中资料与模型上下文
runtime package check-pair --character=角色工程/project.json --collection=集合工程/project.json --node=rain --query=礼物
```
