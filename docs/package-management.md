# 资源、制包与本地投递

平台的“资源包”集中处理角色、集合、素材和功能插件。导入先读取与校验，再显示安装预览；确认安装会保存不可变内容和精确依赖。安装后按需启用，插件启用前核对发布者公钥指纹及授权。

## 用立绘做第一个角色包

准备一张透明背景的站姿 PNG。以下示例用《雾港》里的米拉演示从图片到桌面角色的过程。

1. 在「资源包 → 制作包」打开「角色编辑器」，填写角色名称「米拉」和角色 ID `harbor.mira`，点「选择站姿 PNG」。后续更新沿用同一个 ID，方便已有存档识别角色。
2. 在「合成预览」切换待机和说话，调整「脚底锚点」与「气泡锚点」。把身份、说话语气和日常习惯填进「默认人设」。
3. 点「另存可编辑工程」，一起保留工程文件和素材目录。点「导出 .petpkg」生成可安装的角色包。
4. 将包拖进主窗口，确认安装，从「角色库」启动角色。检查脚底、台词气泡和触摸位置。调整后提高「输出版本」，再导出新包。

为同一款游戏增加第二个角色时，可以创建一个集合，列出两个角色的 ID，再添加[共享场景](character-pack-format.md#共享场景)和[人物关系](character-pack-format.md#人物关系)。想从现成工程开始，可以参考[角色和集合示例](package-examples/README.md)。

### 给同一款游戏做两个角色和一个集合

如果你已经有两张立绘，可以一次准备好角色与集合的对应关系。以《雾港》为例，米拉和诺亚各有一个角色包，共用一个集合包。三个工程分别保留自己的版本和素材。

在 Windows 便携版目录打开 PowerShell。把两张 PNG 放在用户目录下新建的 `雾港` 文件夹里，分别命名为 `mira.png` 和 `noa.png`。下面先定位制包工具，再切换到作品目录。

```powershell
$runtime = (Resolve-Path .\runtime.exe).Path
Set-Location (Join-Path $env:USERPROFILE 雾港)
& $runtime package init-character --directory=mira --id=harbor.mira `
  --name=米拉 --image=mira.png --collection=game.harbor
& $runtime package init-character --directory=noa --id=harbor.noa `
  --name=诺亚 --image=noa.png --collection=game.harbor
& $runtime package init-collection --directory=harbor --id=game.harbor `
  --name=雾港 '--members=harbor.mira,harbor.noa'
```

每个工程里都有 `project.json` 和 `payload/`。用 `check-pair` 检查两个角色是否都属于《雾港》。报错时按提示检查对应工程。

```powershell
foreach ($actor in 'mira', 'noa') {
  & $runtime package check-pair --character="$actor/project.json" `
    --collection=harbor/project.json
  if ($LASTEXITCODE) { break }
}
```

两次检查都通过后，执行以下导出命令。

```powershell
foreach ($item in 'mira', 'noa', 'harbor') {
  & $runtime package pack --project="$item/project.json" --output="$item.petpkg"
  if ($LASTEXITCODE) { break }
  & $runtime package verify --archive="$item.petpkg"
  if ($LASTEXITCODE) { break }
}
```

把 `mira.petpkg`、`noa.petpkg` 和 `harbor.petpkg` 一起拖进主窗口，确认安装并启用集合。在角色库检查两位角色的作品归属。接下来可以在集合工程添加[共享场景](character-pack-format.md#共享场景)和[人物关系](character-pack-format.md#人物关系)。

## 导入和状态

“导入包文件”接受 v4 `.petpkg`，可同时选择依赖包。媒体文件夹通过素材入口选择角色或作品分组。角色资源制作使用作者工程及内容目录。

| 类型 | 安装后的动作 | 停用、升级与保留内容 |
| --- | --- | --- |
| 角色 | 选择版本，点击启用图标设置启动时使用的版本，再从角色页启动 | 运行实例持有资源租约；保存并停止后才可切换。卸载保留角色档案 |
| 集合 | 启用作品级场景、主题和共享资料 | 角色通过稳定集合身份关联，资源引用随版本核对 |
| 素材 | 启用与目标角色或作品匹配的外观、媒体、主题或动画 | 校验目标与依赖；使用中的角色和其他包的精确引用会阻止相关更改 |
| 插件 | 信任发布者、审核权限、启用 | 授权绑定确切内容；新版本需要重新审核。保留独立私有数据，兼容版本才可回退 |

“等待授权”和“当前正在使用”表示不同的资源状态。插件授权通过独立操作确认；在资源包的「更多」菜单中选择「校验完整性」可重新检查内容，也可查看「元信息」或卸载已停用的版本。已安装对象由平台管理，作者通过新版本发布内容变更

同一包身份、版本和发布者必须对应相同内容。作者修改内容后应增加版本号。依赖支持版本范围、可选项、发布者及摘要约束；平台保存实际选定版本和摘要。依赖缺失、冲突、循环或已安装包的反向引用阻断更改时，先按预览处理对应依赖。

媒体升级后，已有场景与音乐选择继续读取原版本的确切内容；素材选择界面显示当前启用版本。若要卸载旧版本或停用素材包，请先在角色设置中更换或清除仍引用该版本的场景和音乐。旧角色扩展也可作为精确依赖，迁移会核对原始文件并保持依赖锁。

### 核对资源包签名

在安装预览里核对包名、版本和发布者。设备同步收到的待确认包可从「查看待确认的同步包」打开。

- 绿色勾表示签名验证通过，发布者和签名密钥已受信任。核对安装计划后点「确认安装」。
- 盾牌表示需要核对发布者。旧包提示需要公钥时，选择发布者提供的公钥 JSON。验签通过后，通过独立渠道核对公钥指纹，阅读风险提示并勾选确认，再点「信任并安装」。信任记录保存在本机，适用于该发布者使用同一密钥签名的后续包。
- 问号表示纯内容包缺少签名。核对来源并确认承担风险后，仅批准本次安装。

签名校验失败、密钥冲突或密钥已撤销时，安装会停止。请向发布者核实版本和密钥，取得完整的资源包后重新预览。

## 制作角色、素材和插件

在“制作包”中打开工程或选择独立内容目录，填写名称、包 ID、发布者、版本、许可和兼容范围。高级清单可填写依赖与扩展类型。执行检查后生成新文件，平台会独立回读验证。插件私钥必须放在内容目录外。

内容包公共格式为 v4，包含原始 `manifest.json`、`files.json`、`signature.json`（签名包）及 `payload/`。文件索引记录每个文件的相对路径、字节数和 SHA-256。签名覆盖原始清单与索引字节；重排或改写签名元数据会失效。纯内容允许明确的本地未签名来源；插件必须签名。链接、越界路径、重复路径、索引外文件、缺失文件和超限内容会被拒绝。

### 集合主题

使用 `packageType: "asset-extension"`、`contentKind: "theme"`、`target: { "groupId": "example.collection" }` 和 `contentManifest: "payload/theme.json"`。集合主题使用 `pet-ui-theme` 格式，`scope` 只声明同一个 `collectionId`。`scene` 声明 1920 × 1080 画布、背景和可选标识、署名及 `layerOrder`。图层顺序从后到前，其余角色按传入顺序叠放。集合主题可选的原生快捷菜单徽章见[集合包格式](character-pack-format.md#桌宠和角色窗口主题)。

集合主题和角色可分开安装。启用集合主题后，平台在角色库合成已安装的人物图层。同一集合在资源中可有多个已安装主题，同一时间启用一个。停用集合主题后，角色库使用角色卡片；旧角色主题附带的场景仍可供已安装旧包使用。

角色内容保留 `character-pack.json` 和原有角色合同，清单使用 `contentManifest: "payload/character-pack.json"`。外观和动画扩展使用已有角色扩展格式；媒体包只放支持的图片和音频，并指定角色或作品分组。主题包使用主题清单。角色字段见[角色包格式](character-pack-format.md)。剧情制作、导出和恢复由独立应用 Desket Story 负责。

### 集合场景资源

集合包可选声明 `entrypoints.scenes`，向角色情景互动提供背景，向多人舞台提供背景、前景、道具、对白框、姓名牌、环境音、音乐和站位。字段见[角色集合包格式](character-pack-format.md#角色集合包格式)。

启用含场景的集合包后，所属集合的角色可以进入对应场景。多人舞台使用同一集合的角色。

### 让 AI 助手引导制作

1. 打开「资源包 → 制作包」，点击「复制 AI 制包指令」。剪贴板内容含本机引导文件路径和制包命令前缀。
2. 在能读取安装目录、写入作品目录并执行本地命令的 AI 助手中开启对话，粘贴指令。助手每轮询问一个问题。可以直接补充「我有立绘，想做角色卡」或「给这份旧包加世界书」。
3. 按需提供素材路径、原作资料或已有包。助手按照[引导制包技能](package-skills/desket-guide/SKILL.md)选用专项技能，在独立目录生成工程和归档。支持读取 Markdown 的助手可直接沿相对链接读取技能。
4. 将校验通过的 `.petpkg` 拖入 Desket。配套的角色包和集合包可一起导入，预览后安装并启用。日常角色卡随角色包生效，世界书由所属集合共享，原作时间线由集合与角色共同提供。

自动化工具可在安装目录调用下列命令。返回的 prompt 可直接作为首条用户消息，skill 是引导文件绝对路径，cli 是命令前缀参数数组。Windows 以外的平台使用同目录的 runtime。

```powershell
.\runtime.exe package guide
```

### 本体制包命令

原作内容制作可从[时间线规范](story/story-timeline.md)开始。按任务使用 [desket-story-extract](package-skills/desket-story-extract/SKILL.md) 整理证据、[desket-timeline](package-skills/desket-timeline/SKILL.md) 编排节点、[desket-worldbook](package-skills/desket-worldbook/SKILL.md) 提取世界书、[desket-character-card](package-skills/desket-character-card/SKILL.md) 制作角色卡和 [desket-story-review](package-skills/desket-story-review/SKILL.md) 复核。

发行版中的 `runtime` 提供离线制包命令，直接使用随本体分发的运行时。源码工作区运行 `bun tools/build-host.cts` 后可用 `bun tools/manage-packages.cts` 调用相同命令。桌面编辑器、命令行和 AI 使用同一种作者工程。

查阅[制包规范与完整示例](package-skills/desket-pack/references/authoring.md)，或将发行目录中的 `docs/package-skills/desket-pack` 整个目录复制到 `~/.codex/skills/`，在新会话使用 `$desket-pack`。技能入口见 [SKILL.md](package-skills/desket-pack/SKILL.md)。

```powershell
.\runtime.exe package help
.\runtime.exe package init-character --directory=角色工程 --id=example.mira --name=米拉 --image=standing.png --collection=example.harbor
.\runtime.exe package init-collection --directory=集合工程 --id=example.harbor --name=海港 --members=example.mira
.\runtime.exe package unpack --archive=已有角色.petpkg --directory=编辑副本
```

源码工作区的检查与导出示例：

```powershell
bun tools/manage-packages.cts check --project=作者工程/project.json
bun tools/manage-packages.cts pack --project=作者工程/project.json --output=作者输出/example.petpkg
bun tools/manage-packages.cts verify --archive=作者输出/example.petpkg
```

### 从 GitHub 下载公开资源

`runtime package fetch` 接受公开的 GitHub Raw 文件或 Release 附件地址，使用从可信渠道取得的 SHA-256 校验下载内容。示例中的 `$sha256` 为发布方提供的 64 位十六进制摘要，`$runtime` 指向安装目录的运行时。

~~~powershell
& $runtime package fetch --url=https://github.com/example/studio/releases/latest/download/mira.petpkg `
  --sha256=$sha256 --output=mira.petpkg
~~~

默认先直连，随后按共享列表切换代理。`--proxies=direct` 仅使用原站，`--proxies=https://mirror.example/,https://backup.example/` 可指定有序前缀，`--proxy-first=true` 优先尝试代理。文件下载的单源时限为 60 秒，总时限为 5 分钟，大小上限为 1 GiB。校验成功后创建新文件。导入时继续按资源包签名核对发布者。

### 用加密发布者密钥签名

为创作者单独生成 Ed25519 发布者密钥。使用 `desket-trust` 的 `keygen` 时，私钥为加密 PKCS#8 PEM，解锁文件保留工具生成的原始 44 字节。将两个文件分别保存在工程内容目录外。签名时传入文件路径，已有明文私钥继续使用 `--key` 和 `--key-id` 两个参数。

以下示例在作者工作目录运行，`$runtime` 指向安装目录的运行时。`publisher.json` 中的 `publisherId` 与工程清单一致，`keyId` 为 `example.author.2026`，`publicKey` 为对应 SPKI PEM 公钥全文。

~~~powershell
& $runtime package pack --project=mira/project.json --output=mira-1.0.0.petpkg `
  --key=../sealed/author.pem --key-id=example.author.2026 --key-unlock=../unlock/author.bin
& $runtime package verify --archive=mira-1.0.0.petpkg --publisher=publisher.json
~~~

### 角色图片导出

角色编辑器和资源包制作者在「导出时的图片质量」中选择预设，命令行使用 `pack --preset=balanced`。保存工程时保留作者素材，导出时在临时副本内处理图片、校验引用，再对发布内容生成索引、签名和归档摘要。

| 预设 | 参数 | 适用场景与处理方式 |
| --- | --- | --- |
| 均衡（角色包默认） | `balanced` | 日常发布和跨端同步。身体与服装使用 WebP Q95，场景 PNG 使用 Q90，图层缩略图使用 Q85；眼睛、嘴型、配饰等使用无损 WebP。 |
| 无损 | `lossless` | 画质优先。静态 PNG 以无损 WebP 编码，保留可见像素和透明度。 |
| 原始 | `original` | 工程回放和调试。逐文件保留原始内容与路径，也是其他包类型的默认方式。 |

均衡和无损预设按源文件 SHA-256 合并重复图片，保留独立图层 ID、坐标、受限标记和动作映射。每组使用细节保留程度最高的设置。导出沿用原画布与透明通道，WebP 更小时采用新文件，已有 WebP 直接复用。跨文档共用的素材、动态 PNG、带嵌入式色彩配置的 PNG 和工坊素材保留原文件。需要切换画质时，从保存原图的作者工程重新导出，并给新的发布内容分配新版本号。

`pack` 返回的 `archiveBytes` 是最终归档字节数。图片优化报告 `artwork` 包含预设、转码文件数 `encoded`、合并文件数 `deduplicated` 和图片文件合计节省的字节数 `savedBytes`。工程检查结果与导出结果分别反映源文件和发布文件的大小。

### 工程结构

工程 JSON 的结构如下。`source` 相对工程文件解析，输出和私钥放在内容目录外。工程保存在 payload 目录之外。

```json
{
  "format": "pet-package-manager-project",
  "version": 1,
  "source": "payload",
  "manifest": {
    "packageType": "asset-extension",
    "packageId": "example.scene",
    "publisherId": "example.author",
    "version": "1.0.0",
    "name": "场景示例",
    "host": ">=0.3.0-0 <0.4.0",
    "license": "MIT",
    "dependencies": [],
    "contentKind": "media",
    "target": {"groupId": "ungrouped"}
  }
}
```

从[公共制包样例](package-examples/README.md)选择适用的清单与内容目录，插件权限与接口见[插件 SDK](package-plugin-sdk.md)。

## 开发调试

在「资源包 → 制作包 → 开发调试」打开角色工程的 project.json，有共享资料或原作时间线时同时选择合集工程。测试用聊天服务可单独填写服务地址、模型名称、接口类型和访问密钥。打开后可检查对话上下文、发送测试消息、预览当前角色图层和台词、切换剧情节点。工程文件修改后自动重新加载，也可点击「重新加载工程」立即校验。校验失败时保留上一个有效版本，修正工程后继续测试。

选择「复制开发助手连接」获取 MCP 客户端的启动配置。连接与当前开发会话绑定，结束调试时释放。Agent 可以编辑作者工程，调用 reload_project，随后 inspect_context 或 send_message 对比同一轮输入的结果。全部测试使用临时资源快照和独立会话。

命令行同样支持独立调试。以下参数接在 runtime package（源码环境为 bun tools/manage-packages.cts）之后。

~~~text
debug --project=角色工程/project.json --call=inspect_context --args={"text":"你好"}
debug-mcp --project=角色工程/project.json --collection=合集工程/project.json
~~~

MCP 以标准输入输出通信，客户端启动参数可使用 debug-mcp。独立命令行配置通过环境变量 DESKET_DEBUG_MODEL_URL、DESKET_DEBUG_MODEL、DESKET_DEBUG_MODEL_KEY 和 DESKET_DEBUG_MODEL_PROVIDER（chat、responses、messages、interactions）指定。离线上下文检查可省略模型配置。桌面连接使用复制的本地地址和 DESKET_DEBUG_TOKEN。

inspect_context 返回实际组装的提示词、资源修订、证据编号及背景资料选择原因。send_message 另外返回实际生成的回复、模型用量和事实校验结果。get_trace 可按测试记录 ID 读取详情。set_context 可设置剧情节点、场景、外观和照顾数值，trigger_interaction 支持日常动作及触摸部位。reset_session 重置测试状态和会话，close_project 释放独立工程。

打开其他角色工程后可进行 2–4 人多人测试。inspect 模式会分别展示每个发言人的角色资料、关系资料、原作证据和世界书命中。generate 模式按发言顺序分别请求模型并保存多人聊天记录。语音资源面板可列出角色包声明的默认语音与舞台语音，点击后直接试听。sample_appearance 以指定服装、表情、文本和采样时间返回实际图层选择，方便核对换装与表现素材。verify_shared_core 运行共享核心的确定性检查，覆盖角色对白服务、状态默认值、触摸互动和外观求值，作为桌面端与其他端接入同一角色包时的快速一致性检查。

回归测试文件使用版本 1 的 JSON 结构，保存于角色工程外部的测试目录。每个用例包含 context、steps 和 expect，步骤可调用 inspect_context、send_message、trigger_interaction、set_context、sample_appearance、list_voices 和 group_test。expect 支持证据编号、世界书条目、剧情事件、回复文本、校验状态、表情、动作结果、图层 ID 和语音 ID。runtime package debug-replay 会按固定时间和独立会话逐例运行，模型请求总数上限为 40，返回每个用例的通过状态、失败字段和与基线报告的步骤差异。

示例测试文件：

~~~json
{
  "version": 1,
  "cases": [
    {
      "id": "greeting",
      "context": { "preferences": { "relationship": "熟人" } },
      "steps": [
        { "tool": "inspect_context", "args": { "text": "今天过得怎么样？" }, "expect": { "textIncludes": ["今天过得怎么样？"] } },
        { "tool": "trigger_interaction", "args": { "action": "hello" }, "expect": { "applied": true } }
      ]
    }
  ]
}
~~~

## 资源包重制

以经过验证的 v4 成品包为基础，可用 `unpack` 创建独立作者工程。保持包、角色、集合和发布者身份，修改内容时提升外层清单的 `version`；角色包同步提升 `character-pack.json` 的 `packageVersion`。核对集合成员、场景、主题和素材引用，再使用 `check`、`pack`、`verify` 生成并复核新归档。来源材料和新归档使用独立目录。

原作资料的新增条目可记录源文件、消息 ID、说话人、语言和适用剧情条件。待核实条目可放入角色档案并标记候选；角色行为、关系和事实采用已核对的资料。新增媒体记录来源和摘要，原样复用的媒体可逐文件比较 SHA-256。

源码工作区可使用 `bun tools/remake-resource-packages.ts 配置.json` 批量重制已解包工程。配置提供 `projects`、原始归档 `archives`、消息表 `csv`、游戏地图目录 `gameData`、工作区 `output` 下的新输出目录，以及包 ID 到原始角色名的 `actors` 映射。工程目录包含对应角色和集合工程，原始归档采用 `包ID-版本.petpkg` 文件名。输出报告记录来源摘要、身份、版本、候选条目和转换差异；`bun tools/audit-remade-packages.ts 输出目录` 和 `bun tools/verify-remade-packages.ts 输出目录` 分别核对原有文件、集合成员与场景。

对八角色与单集合的重制工程，`bun tools/audit-remade-dialogue.ts 输出目录 新审核清单.json` 汇总每条候选对白的包身份、消息编号、四语文本、地图事件与分支定位。审核人逐项核实说话人、语义、剧情条件和出处，记录处理决定。候选资料与生效对白分开管理，确认内容经角色工程编辑、制包和回读后进入行为配置。清单含本地来源信息，随作品资料单独保存。

### 角色素材与对白复核

以八角色工程为例，重制目录包含 `projects/`、`archives/`、`report.json` 和 `dialogue-review-checklist.json`。`原作工程` 指包含 `img/pictures/` 的工程根目录，例如游戏目录中的 `workbench/recovered-project/`；`原作数据` 指游戏目录中的 `data/`。在仓库根目录执行以下命令，分别指定全新的角色输出目录和复核目录：

```powershell
bun tools/build-host.cts
bun tools/supplement-character-resources.ts --source-project-root=output/remake/projects --original-directory=原作工程 --target=output/characters
bun tools/review-dialogue.ts output/remake 原作数据/Message.csv output/dialogue-review
```

角色补齐工具保留包身份、发布者和五个动作图标，递增补丁版本。快捷菜单入口采用原作午休按钮 `Breaktime_button_*.png`，绑定到 `presentation.badge`。站姿与坐姿依照参考角色的眼部标签分别绑定眨眼和睡眠，输出 `report.json`、素材摘要和独立角色归档。已有开发构建时，`bun tools/verify-remade-runtime.ts dist/mygo output/characters` 可逐包校验摘要、安装和启动。

同一条对白可由首行和连续的下划线续行组成，例如 `Message_001`、`Message_001_`。核对时按 `sourceIds` 顺序取唯一来源，首行确定说话人，续行的说话人栏为空，各语种按换行符拼接后逐字比对。原文核验与角色行为审核分别记录。

复核人可从目标角色的 CSV 筛选拟启用的台词。`ordinary` 表示单处地图定位，`branch` 带分支指令，`multiple-locations` 包含多个候选场景，`missing-location` 需要结合原作上下文定位。分类优先标出分支。保留 `packageId`、`sourceId` 和 `sourceIds`，按以下栏目填写：

| 栏目 | 复核内容 |
| --- | --- |
| `speakerReview` | 说话人、对话对象以及代词指向 |
| `semanticReview` | 前后句、语义、语气与角色关系 |
| `branchReview` | 事件页、选项、剧情前置、剧透范围及适用动作 |
| `sourceReview` | 消息编号、续行顺序、地图事件或补充出处 |
| `decision`、`notes` | 选择「确认」「排除」「待补上下文」，补记依据或适用条件 |

配置可通过 `subjects` 为经过核实的角色指定事实主体，例如 `"subjects": { "example.worker": ["worker"] }`。工具确认主体存在于该角色的事实资料中，将其写入输出工程的 `profile.identity.subjectIds`，并在报告中记录；原始工程和归档保持原状。已有主体声明与配置一致时沿用原值，身份冲突会进入人工核对。

配置可通过 `relations` 为已核实的关系条目声明作品内人物身份，例如 `"relations": { "example.worker": { "supervisor": "example.foreman" } }`。每个键对应原资料中的关系条目 ID，值对应人物的稳定 `entityId`。工具核对条目唯一性和现有声明，在报告中记录映射；角色安装后关系网按身份关联同一集合中的人物。

输出默认位于工作区 `output`；配置 `outputRoot` 后可选择其他已有目录，并在其中指定全新的 `output`。`versionIncrements` 控制相对于原始包增加的补丁版本数，默认增加一次；已有候选包时可增加次数，确保新版内容使用新的版本号。

地图定位使用唯一原文的精确匹配。候选资料中的 `eventName`、`pageConditions` 和 `branchCommands` 保留事件名称、页面条件及分支指令的原始线索：每条候选展示最多五处位置、八层分支，每个指令参数列表展示最多十二项，字符串展示最多 512 个字符。剧情语义、说话人和适用分支结合原始文件逐条复核。

## 桌面程序发布

桌面程序通过便携目录或 Windows 安装包分发。构建、安装与版本核对步骤见[桌面发布与性能](contributing/release.md)。资源包和应用程序分别管理版本与安装状态。

## 本地受控投递

发送端选择包和明确的本地目录。平台先写事务目录、复制并回读归档，最后写 ready 标记。接收端选择目录后独立核验，再由用户预览、确认安装。partial 文件不会被当作已就绪包；ready 不是信任或安装成功证明。

```powershell
bun tools/manage-packages.cts deliver --archive=作者输出/example.petpkg --directory=本地投递目录
bun tools/manage-packages.cts scan --directory=本地投递目录
```

签名插件的 CLI 校验与投递使用 `--publisher=发布者公钥描述.json`。接收端根据自己的信任记录和授权完成安装。投递 ID、包摘要与接收回执持久去重；发送完成表示包已就绪，接收安装和实际运行分别显示状态。本地目录和人工复制流程适合离线投递，网络共享可按实际环境验证。

## 配置清单与恢复

资源维护提供配置清单、插件备份和空间回收。新版资料目录从默认设置和空白用户记录开始，作品通过资源包导入。剧情备份和播放进度在 Desket Story 中管理。

包配置清单记录身份、摘要和启用意图。恢复时先导入缺失包，逐项恢复；插件重新核对信任与授权。私钥、凭据、聊天、记忆和授权由各自的数据管理入口处理。空间回收提供预览与确认，处理已证明无引用的包对象，角色档案与插件私有数据继续保留。
