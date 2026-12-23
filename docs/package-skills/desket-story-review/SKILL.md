---
name: desket-story-review
description: 审核 Desket 时间线、角色卡与世界书的跨包引用、人物还原度、未来剧情泄漏、双路线污染及同会话往返恢复。
---

# 原作还原度复核

读取 [原作时间线规范](../desket-timeline/references/story-timeline.md) 与 [事件认知与条件规范](../desket-timeline/references/story-conditions.md)。按每对时间线与剧情卡执行以下核对。

1. 对照集合成员、角色清单、代入人物和来源索引。安装版执行 runtime package check-pair --character=角色工程/project.json --collection=集合工程/project.json 获取节点表，追加 --node=节点ID --query=问题 预览单轮。源码工作区也可执行 bun tools/check-story.ts 时间线文件 角色状态文件 节点ID 问题。分别记录 eventIds、entryIds 和解析出的 context。
2. 从原始证据独立列出每个关键节点应知的事实、保密对象、关系、称呼与目标。在相识前后、秘密揭晓前后、两条同序分支和旧设定失效边界，重复同一问题。追踪意外命中的条目至来源和父路径。
3. 在同一会话按 A → B → A 的顺序测试。只在 A 说一个暗号，在 B 询问它，返回 A 继续话题。再检查另一个会话、日常陪伴和重启恢复。切换过程中若有生成任务，核对最终落盘消息的节点。
4. 分别记录结构校验、模型实际输入、模型输出和人工语义复核结果。对照原句的说话对象和情绪评判口吻，区分单向情感与双方关系。交付问题清单，含节点、问题、预期、实际、证据、影响范围和最小修订建议。
5. 对每个角色用同一句「我没事」和一次求助做匿名对照，观察能否凭关注点、反应顺序、用词和节奏认出角色。跨阶段检查 voice 稳定性与 speech、address 变化。记录口癖重复、对象错位或示例变成共同记忆的具体轮次。核对 related 与角色路线，检查他线事件首次披露的 highlight。
