# 事件认知与剧情世界书条件 v1

## 事件与获知

沿当前节点的 `parentId` 回溯至根后按正序应用事件。每项事件的 `knowledge` 至少包含一个 `{ entityId, knownFrom }`，`knownFrom` 指向事件发生节点或其后代，表示该人物首次获知的时点。若同一件事在不同分支分别揭晓，可为同一人物写多项。路径经过其中任一 `knownFrom` 节点时，该事件进入当前角色的已知经历。

事件 `text` 应为角色可知的客观短句；部分知情、阶段误解与后续真相分别拆分条目，历史经历保留当时发生的表述，时效性解释写入剧情世界书。

## 剧情世界书条目

集合 `timeline.json` 的 `entries` 保存剧情专用资料，每条含 `id`、`text`、`sourceIds`、`visibility`，可选 `keywords`：

```json
{
  "id": "blue-strap",
  "text": "蓝色背带的内侧绣着小春的名字。",
  "sourceIds": ["birthday"],
  "keywords": ["背带", "礼物"],
  "visibility": {
    "knownBy": ["spring.koharu"],
    "requiresEvents": ["gift", "birthday"]
  }
}
```

| `visibility` 字段 | 命中条件 |
| --- | --- |
| `knownBy` | 必填，当前角色实体位于名单中 |
| `fromNode` | 当前路径经过该节点（含本节点），默认从根开始 |
| `untilNode` | 进入该节点时失效，须为起点的严格后代，其余分支仍有效 |
| `routes` | 当前节点的 `routeId` 在指定集合内 |
| `requiresEvents` | 当前角色已获知列出的全部事件 |

各条件同时满足才生效，列表条件须为非空数组。省略 `keywords` 表示常驻；填写时按问题大小写折叠后子串匹配，任一命中即可（每词最多 100 字符）。运行时向模型提供最近 20 项已知经历与按文件顺序命中的前 20 项条目；`check-pair` 预览中的 `eventIds`/`entryIds` 显示全部命中，`context` 显示实际选用结果。
