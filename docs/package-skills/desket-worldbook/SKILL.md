---
name: desket-worldbook
description: 从原作资料提取 Desket 日常集合世界书和时间线专用世界书，处理关键词、时效、误解、秘密、角色知情范围及剧情分支。
---

# 提取世界书

先确定交付入口。日常世界书查阅 [集合世界书格式](references/collection-worldbook.md)，原作时间线查阅 [事件认知与条件规范](../desket-timeline/references/story-conditions.md) 与 [时间线样例](../desket-timeline/references/timeline-example.json)。

1. 按地点、组织、制度、物品、人物背景、传闻和揭露事件归类。一个条目表达一个能独立生效和失效的事实。把原文、定位、可信度与压缩后的正文分开保存。合并同义条目时核对视角、期间和路线。
2. 新集合在 collection.json 中把 entrypoints.worldbook 指向 payload/lore.json。按 [集合世界书格式](references/collection-worldbook.md) 填写 collectionId、entries 和 sources 字典。每条使用 id、title、content、scope、tier、keywords、spoiler、priority、sourceIds。通用背景优先保留，角色阶段变化交由剧情资料表达。
3. 原作资料写入 timeline.json 的 entries。每条填写 id、text、sourceIds 和 visibility.knownBy。以 fromNode、untilNode 表达有效期，以 routes 限定当前路线，以 requiresEvents 表达角色已知的前提。旧认知和揭露后的真相分别设条目。原作资料的 sources 是集合时间线中的数组。
4. 按原作称谓、常用简称与别名设置 keywords。逐条用命中问题、相似干扰问题、知情前后和相邻路线预览。按重要性排列常驻条目与高频关键词条目，检查实际进入 context.lore 的内容。
5. 交付更新后的文档与待核实清单，报告覆盖主题、冲突处理及采样节点。
