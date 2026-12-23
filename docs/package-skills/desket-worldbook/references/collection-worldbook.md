# 集合世界书格式（`payload/lore.json`）

在集合工程 `collection.json` 的 `entrypoints` 中声明 `"worldbook": "payload/lore.json"`（最小集合结构见[集合示例](../../../package-examples/collection/payload/collection.json)）。

## 字段说明

| 字段 | 说明 |
| --- | --- |
| `collectionId` | 所属集合 ID，与 `collection.json` 一致 |
| `entries` | 世界书条目数组，可为空数组 |
| `sources` | 按来源 ID 索引的字典，每项含 `title` 与 `text` |

单条 `entries[]` 字段：

- `id`：稳定条目 ID（字母、数字、下划线或连字符；`local-` 前缀留给用户新增条目）
- `title`、`content`：条目标题与正文
- `scope`：适用范围描述
- `tier`：可选 `core`（常驻）或 `keyword`（关键词命中）；省略时有 `keywords` 则按关键词触发，否则视为常驻
- `keywords`：关键词数组
- `spoiler`：布尔值，标记是否属于剧透内容
- `priority`：优先级，范围 `-100` 至 `100`
- `sourceIds`：引用同文档 `sources` 的来源 ID 数组
- `eligibility`（可选）：设为 `"pending-corroboration"` 时作为待核实资料保留，不直接参与日常检索

## 示例

```json
{
  "collectionId": "example.collection",
  "entries": [
    {
      "id": "harbor",
      "title": "码头",
      "content": "角色在码头工作。",
      "scope": "共同背景",
      "tier": "keyword",
      "keywords": ["码头"],
      "spoiler": false,
      "priority": 0,
      "sourceIds": ["intro"]
    }
  ],
  "sources": {
    "intro": { "title": "角色介绍", "text": "角色在码头工作。" }
  }
}
```
