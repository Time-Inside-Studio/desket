---
name: desket-character-card
description: 从原作对白、剧情和设定资料制作 Desket 角色的 profile、persona、事实证据与 story-states.json，适用于固定性格、口癖、角色辨识度、分阶段称呼、关系和动机变化。
---

# 提取角色卡

读取 [角色入口、事实与阶段状态规范](references/character-state.md) 与 [剧情卡样例](references/story-states-example.json)，并参照 [最小角色示例](../../package-examples/character/payload/character-pack.json)。

1. 对齐包 characterId、作品 entityId、代入人物 playerId 和事实主体 subjectIds。按路线、节点、说话人、对象和情绪场景整理对白。对照原句标出称呼、敬语、句末、停顿、反问和主动性。
2. 用跨场景的稳定身份填写 profile.identity.summary、persona 的角色指令和剧情卡 base。日常 persona 依示例补齐 defaultPersona、legacyPersona、roleInstruction、evidenceInstruction、responseInstruction。明确数值事实写入 facts，并通过 sourceIds 关联 evidence 原文。
   - 对照关心、拒绝、教学、被夸和意外等场景，按 voice.personality、habits、rhythm 写出角色先注意什么、如何处理、如何开口。分辨对特定人物的口气与面向一般对象的习惯。
   - 用 catchphrases 记录口癖及触发情绪、对象。为 examples 拟写中性情境 cue 与自然回应 line，逐句核对初见时的可用性。voice.sourceIds 回指原作中支撑这些判断的台词，区分原句与改写例句。
   - 填写 routeIds，核对角色所属路线、共通祖先及他线首次知情节点。对同一提示比较不同人物的第一反应，再对同一人物比较熟悉前后的尺度。
3. 根节点给出初始 relationship、称呼和语气。每次变化仅写变化字段，分别判断双方已确认的关系、角色的单向情感和她愿意表现的态度。用场景证据支持每项 changes，按父节点复原全量状态，核对分歧路线的称呼和目标。
4. 保存角色工程下的 profile.json、persona.json、相关事实资料和 story-states.json，绑定 character-pack.json 的入口与 presentation.collectionId。记录每项来源和待核实推断。
5. 用同一句邀请、同一个秘密和一次错误的共同回忆对照初识、中段与各结局。报告预期的关系、称呼、语气、已知经历及原文依据。
