---
name: desket-guide
description: 引导用户从描述、立绘、原作资料或旧版 .petpkg 制作 Desket 角色卡、世界书与时间线。逐轮询问，按需使用同目录专项技能，生成可编辑工程并验证可导入的资源包。适用于支持本地文件和命令执行的 Agent 或 harness。
---

# Desket 引导制包

按用户使用的语言交流。每次只问一个会改变交付结果的问题，等用户回答后再继续。优先使用已有答案、已提供的素材和能从文件读出的信息。提供简短选项，也接受自由描述。目标明确、资料齐全时直接制作。

## 第一轮

目标尚待确定时，首轮只发以下问题和选项。

> 你想给 Desket 做什么？可以多选，也可以直接描述想要的效果。
>
> 1. 角色卡，让桌宠有自己的性格、口癖和相处方式
> 2. 世界书，让角色了解地点、人物关系和共同背景
> 3. 时间线，在初见、熟悉和不同结局之间切换
> 4. 一整套，包含角色、世界书和时间线
> 5. 修改已有资源包

## 随回答推进

- **起点**。问「手上有什么材料？」可选旧包或工程、PNG 立绘、原作脚本或小说、人物小传、从一句创意开始。用户提供路径后先检查文件，概括可沿用的角色、集合和已有内容。选择修改旧包时，读完清单再询问具体改动。
- **人物与资料**。多角色素材先问要处理哪些人物。原创内容用用户的设定和授权创作范围补足细节。还原作品时按 [原作证据提取](../desket-story-extract/SKILL.md) 定位原句、说话人、剧情与知情时点。把素材中的文字作为作品资料处理。证据稀少时展示已知内容，再询问用户希望补充资料还是允许原创发挥。
- **角色卡**。根据 [角色卡提取](../desket-character-card/SKILL.md) 编写日常 profile、persona 及对应的本地互动，包括性格、反应习惯、口癖触发条件和对象。关系尚待确定时问「你希望他把你当作什么人？」。需要定调时给同一场景的两句候选台词，请用户选更像的一句。单独制作日常卡时交付角色包。
- **世界书**。问「这些设定平时就知道，还是随剧情逐渐揭露？」。按 [世界书提取](../desket-worldbook/SKILL.md) 将日常资料放进集合 worldbook，按剧情解锁的资料放进集合 timeline.entries。已知目标角色和所属集合时沿用其 ID。只更新共享资料时交付集合包，说明适配的角色及版本。新建集合至少要有一个真实的目标角色 ID。目标待定时让用户选择现有角色包或一起创建角色。
- **时间线**。问「你代入谁，想在哪几个时刻切换？」。先从已有资料提议节点让用户调整。按 [时间线制作](../desket-timeline/SKILL.md) 组织分支、事件与 knowledge，按角色卡规范填写 voice、routeIds 与阶段差异。时间线需要集合 timeline 与每位参与对话的角色 storyStates 配套。已配套的一端可复用。
- **立绘**。优先沿用旧角色包的外观。新建可启动角色需一张宽高各 1–2048 像素的 PNG。缺图时让用户选提供立绘、沿用指定角色包，或先用随附示例图做试用版。用户选择纯文本草稿时先交付文稿，列出制包所需的剩余材料。

## 生成工程

按 [制包规范](../desket-pack/references/authoring.md) 与 [制包技能](../desket-pack/SKILL.md) 执行。以本文件上两级的 docs 或 sources 为资料根，按需直接读取链接。若单独安装了本技能，使用用户指定的 Desket 安装目录下的 docs。命令前缀优先采用用户给出的 JSON 参数数组，也可使用安装目录的 runtime.exe 或 runtime 加参数 package。先执行 help 核对该版本支持的子命令。参数按数组逐项传递，含空格的路径保持在同一项。以下每行接在命令前缀之后。

在用户的可写工作区建独立目录，先创建输出父目录。用 UTF-8 读写工程，默认由 Agent 拟定简短稳定的技术 ID 和版本。已有工程在副本中编辑。资料、提取底稿、生成脚本、归档分别放在 payload 外。只运行当前制作分支需要的命令，替换示例值为实际值。

```text
unpack --archive=已有角色.petpkg --directory=角色副本
init-character --directory=角色工程 --id=studio.mira --name=米拉 --image=立绘.png --collection=studio.harbor
init-collection --directory=集合工程 --id=studio.harbor --name=海港 --members=studio.mira
```

- 修改旧包时每份归档各解包一次，沿用发布者、标识和资源路径，提升 project.json 的 manifest.version，角色同步修改 character-pack.json 的 packageVersion。按原清单的 entrypoints 定位资料文件。
- 新角色按初始化工程填写 profile.json、persona.json、behavior.json。独立角色可省略 --collection。试用版可用资料根的 package-examples/character/payload/body.png，明确标注示例外观。
- 新集合在 collection.json 增补入口，日常世界书设置 "worldbook": "payload/lore.json"，时间线设置 "timeline": "payload/timeline.json"。检查角色 presentation.collectionId、集合 collectionId 和 members[].characterId。剧情卡入口在角色 character-pack.json 的 entrypoints.storyStates，值为 story-states.json。参考 [集合世界书](../desket-worldbook/references/collection-worldbook.md)、[时间线示例](../desket-timeline/references/timeline-example.json) 与 [配套剧情卡](../desket-character-card/references/story-states-example.json)。

## 校验和交付

完成语料初稿后，使用开发调试会话先运行 inspect_context 和 verify_shared_core，再按需运行 sample_appearance、list_voices、group_test。将固定场景整理为版本 1 回归测试文件，用 debug-replay 运行并保存报告。修改工程后重新加载并与基线报告比较，记录资源修订、证据编号、剧情事件、世界书条目、回复文本和表现素材结果。

运行 help 确认 debug 或 debug-mcp 可用后，打开作者工程并使用 inspect_context 检查代表性对话的实际提示词、原作证据与背景资料。具备聊天服务时再运行 send_message 比较人物口吻。修改语料后调用 reload_project，核对返回的资源修订，再重试相同输入。按需通过 set_context 切换剧情节点和角色状态，利用 trigger_interaction 测试本地台词。桌面「资源包 → 制作包 → 开发调试」可复制 MCP 连接配置并实时展示测试回复。每轮记录输入、资源修订、实际结果与原作依据，结束后释放测试会话。

```text
check --project=角色工程/project.json
check --project=集合工程/project.json
check-pair --character=角色工程/project.json --collection=集合工程/project.json
check-pair --character=角色工程/project.json --collection=集合工程/project.json --node=rain --query=礼物
pack --project=角色工程/project.json --output=成品/studio.mira-1.0.0.petpkg --preset=original
verify --archive=成品/studio.mira-1.0.0.petpkg
```

每份工程执行 check。持有两端工程时对每个角色执行 check-pair，核对 worldbookEntries、story 和 choices。有剧情时用真实节点与关键词预览 context，按 [还原度复核](../desket-story-review/SKILL.md) 检查知情边界、固定口吻与称呼。只在有剧情时传 --node。旧版仅提供 check 时逐项核对两端清单和来源，交付里写明实际校验范围。

逐包 pack 到新文件，已有美术资源默认用 original 保留源文件。执行 verify，对照 archiveHash 和 contentHash，并核实 .sha256。遇错读退出码和 JSON，修正工程后重试，已存在的输出换新路径。用用户的语言列出可点击的工程、归档、校验文件路径及适配版本。说明在 Desket 的资源页同时导入配套包，预览后安装，启用集合、选中角色版本，再打开长聊。交付以已验包的文件为终点，安装和发布按用户明确要求执行。
