---
name: desket-timeline
description: 将已核对的原作事件组织成可供 Desket 单人聊天穿越的 timeline.json，适用于共通线、结局分支、角色知情时点和既有时间线升级。
---

# 制作原作时间线

以桌面仓库 docs 或作者套件 sources 为资料根，读取 story/story-timeline.md 与 story/story-conditions.md，参照 story-examples/romance-branches/timeline.json。已有工程以其中的集合、实体、时间线与节点 ID 为准。

1. 确认代入人物 playerId、角色成员和各路线名称。默认在关系确认、相识、分歧、秘密揭晓等能改变对话的边界设节点。节点对应事件完成后的状态，关键转折前也留出可选位置。
2. 写单根 parentId 树，把共同经历放在分歧前。沿一条路线回溯到根核对全部选项。路线汇合后若过去经历有别，为每条路径分别保留后续节点。order 只负责显示。
3. 每件事在一个节点登记一次。为参与者、旁观者和事后知情者分别填写 knowledge 中的 entityId、knownFrom。秘密揭露发生在多条路线上时，逐路线记录揭露节点。叙述仅包含该批知情人共同掌握的细节。
4. 交付集合工程 payload/timeline.json，绑定 collection.json 的 entrypoints.timeline。保留已有 entries、sources 和手工状态引用。提供节点 ID、标签、父节点、路线、事件和涉及人物的对照表供角色卡制作。
5. 安装版按时间线规范用 runtime package check-pair 逐角色核验，源码树也可用 bun tools/check-story.ts 时间线文件 角色状态文件。按节点抽查共通线、平行结局和秘密首次揭露前后，记录实际命中 ID。
6. 把各角色主线 ID 交给角色卡的 routeIds。按 related 复核默认标签，核对他线关联事件显示在该人实际获知的节点。对照「全部」里的并行分支与顺序，用简短节点名概括关键变化。
