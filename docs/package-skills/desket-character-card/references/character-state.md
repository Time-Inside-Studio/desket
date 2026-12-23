# 角色入口、事实与阶段状态 v1

## 日常角色包核心入口

角色工程 `character-pack.json` 声明 `presentation.collectionId` 及 `entrypoints`（基础样例见[最小角色示例](../../../package-examples/character/payload/character-pack.json)与[v4 Schema](../../../package-schemas-v4.json)）：

| 入口 | 内容 |
| --- | --- |
| `profile` | 与清单一致的 `name`、`identity`（含 `summary` 与 `subjectIds`）及角色基础资料 |
| `persona` | `defaultPersona`、`legacyPersona`、`roleInstruction`、`evidenceInstruction`、`responseInstruction`，可选 `fallbackText` |
| `behavior` | 本地 `actions`、`touch`、`contexts`、首页 `home` 及可选情绪/边缘规则 |
| `facts`（可选） | `facts` 数组与按 `sourceIds` 索引的 `evidence` 字典，可通过 `requiresGroups`/`requiresBranch` 限定剧情条件 |
| `storyStates`（原作剧情） | 指向相对路径 `story-states.json`，供原作时间线模式读取分阶段人设 |

精确数值事实示例（`profile.identity.subjectIds` 同步声明 `["worker"]`）：

```json
{
  "facts": [
    {
      "id": "worker-age",
      "subject": "worker",
      "topic": "age",
      "text": "角色三十岁。",
      "answer": "三十岁。",
      "value": 30,
      "precision": "exact",
      "evidenceKind": "explicit",
      "sourceIds": ["source-age"]
    }
  ],
  "evidence": { "source-age": { "zhHans": "已核对的年龄资料。" } }
}
```

## 剧情卡 `story-states.json` 字段

完整样例见[剧情卡样例](story-states-example.json)。

| 字段 | 取值与含义 |
| --- | --- |
| `format`、`version` | `desket-story-states`、整数 `1` |
| `collectionId`、`timelineId`、`playerId` | 与集合时间线一致 |
| `characterId`、`entityId` | 角色包 ID 及作品内实体 ID |
| `base`、`sourceIds` | 跨阶段稳定的角色特征（上限 3000 个 UTF-16 码元）与证据 ID |
| `routeIds` | 角色所属路线 ID 数组，引用集合 `routes`；省略时按状态变化和知情节点筛选 |
| `voice` | 跨节点的固定性格、反应习惯与声口（启用时字段齐全，见下表） |
| `states` | 最多 10000 项，每项含 `nodeId`、`changes` 和 `sourceIds` |

### `voice` 字段

| 字段 | 约束与提取标准 |
| --- | --- |
| `personality` | 稳定的价值取向、脾气和选择倾向（限 500 个 UTF-16 码元） |
| `habits` | 典型的注意点和行动顺序（限 500 个 UTF-16 码元） |
| `rhythm` | 自称、句长、停顿、敬语及情绪变化时的节奏（限 500 个 UTF-16 码元） |
| `catchphrases` | 0–8 条，每条写触发情绪、适用对象与惯用说法（每条限 120 码元），证据不足时填空数组 |
| `examples` | 1–6 条，每条含相识前也成立的中性情境 `cue`（限 80 码元）与示范台词 `line`（限 160 码元） |
| `sourceIds` | 引用集合 `sources` 的非空证据 ID 数组 |

### `states[].changes` 阶段状态

每个节点最多一项变化，根节点须填写 `relationship`；沿父路径逐字段继承与覆盖，同级分支独立生效。每项 `changes` 至少有一个非空字段，单字段限 500 个 UTF-16 码元：

- `relationship`：分别写明双方确认的关系与单方感情
- `attitude`：面对代入人物的亲近程度、保留、信任与主动性
- `address`：该阶段对代入人物的自然称呼
- `speech`：该阶段面向对话对象的句长、敬语、反问、停顿与情绪表达
- `goal`：当前愿望、困扰或准备采取的行动
