# 角色卡与阶段状态 v1

角色工程在 character-pack.json 声明 presentation.collectionId 和 entrypoints.storyStates，后者填写相对路径 story-states.json。角色基础的 profile、persona 与行为入口按[角色包格式](../character-pack-format.md)制作，供日常陪伴使用。原作对话从[剧情卡](../story-examples/romance-branches/story-states.json)读取当前可用人设。

| 字段 | 取值与含义 |
| --- | --- |
| format、version | desket-story-states、整数 1 |
| collectionId、timelineId、playerId | 与集合时间线一致 |
| characterId | 当前角色包 ID |
| entityId | 角色在该作的实体，和代入人物分别声明 |
| base、sourceIds | 跨阶段稳定的角色特征与证据，base 上限 3000 个 UTF-16 码元 |
| routeIds | 角色所属路线的 ID 数组，引用集合 routes。省略时使用状态变化和事件知情节点筛选 |
| voice | 跨节点的固定性格、反应习惯和说话方式，格式见下表。旧卡沿用 base 与阶段 speech |
| states | 最多 10000 项，每项含 nodeId、changes 和 sourceIds |

## 固定性格与声口

新提取的剧情卡填写 voice。先从同一角色面对不同人、不同情绪的对白里找出反复出现的反应，再用具体场景说明。例句使用依据原作语感重新拟写的短句，选择相识前也成立的中性场景。带有专属称呼、承诺、身世或共同经历的变化归入对应节点。

| voice 字段 | 取值与提取标准 |
| --- | --- |
| personality | 稳定的价值取向、脾气和选择倾向。例如遇事先保住对方面子，再指出失误 |
| habits | 典型的注意点和行动顺序。例如看见人硬撑先问手怎么了，再接过重物 |
| rhythm | 自称、句长、停顿、方言、敬语和情绪变化时的节奏 |
| catchphrases | 0–8 条，每条写触发情绪、适用对象与惯用说法，最多 120 个码元。口癖证据稀少时填空数组 |
| examples | 1–6 条，每条含情境 cue（最多 80 个码元）与示范台词 line（最多 160 个码元） |
| sourceIds | 引用集合 sources 的非空证据 ID 数组，覆盖性格判断和声口依据 |

voice 启用时以上字段齐全，前三项各限 500 个 UTF-16 码元。运行时将性格、习惯、节奏、口癖和示例交给模型，来源留在制包端。示范台词提供语感，事实依据来自当前可见经历与剧情世界书。对照多个角色回答同一句话时，先看各自注意到的细节、反应顺序和用词，再核对口癖是否符合语境。

## 阶段状态

每个节点最多一项变化。根节点填写 relationship。沿父路径逐字段覆盖，省略字段继承先前值，同级分支独立生效。每个 changes 至少有一个非空文本字段，每字段上限 500 个 UTF-16 码元。阶段结束时显式写入新的立场、称呼或目标。

| changes 字段 | 提取依据 |
| --- | --- |
| relationship | 双方确认的关系和单方感情各自说明，例如「朋友，小春暗自喜欢阿澈」 |
| attitude | 面对代入人物的亲近程度、保留、信任与主动性 |
| address | 该阶段对代入人物的自然称呼 |
| speech | 该阶段对话对象对应的句长、敬语、反问、停顿与情绪表达 |
| goal | 当前愿望、困扰、准备采取的行动 |

提取时先按路线、节点、说话人、对话对象和场景整理原句。身份与背景写入 base，稳定的反应方式写入 voice，针对当下对象的语气变化写入 speech。每次沿分支复查继承到结局的字段，尤其关注关系变化时仍在生效的旧语气与目标。
