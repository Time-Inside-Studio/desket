# 角色与扩展素材包规范

桌宠引擎按清单读取角色身份、外观、触摸区域和本地行为。完整角色包与服装、配饰扩展包统一从“偏好设置 → 桌宠与资源包”导入。导入时先检查并显示预览，安装后选择角色和版本，点击“切换并重启”；扩展素材安装后点击“重新加载资源”。旧 Q 版动画包仍使用原来的独立入口。

## 识别约定

每个资源包文件夹根部放置 `character-pack.json`。身份由固定 ID 决定，与文件夹名称无关；文件路径相对于包根目录。包内只读取 JSON、媒体和档案文本（Markdown/TXT），不运行脚本。禁止绝对路径、包外引用和目录联接。目录中的媒体不会仅凭中文文件名猜测归属：制作者需在清单和绑定表中声明角色、姿态、服装或配饰，资源库再自动识别、编目和分配。

引擎允许不预装任何角色：缺少内置清单时先打开资源库窗口，导入并选择完整角色包后重启进入桌宠。内置角色的身份也从实际清单读取，不要求是示例角色。没有角色时不初始化角色存档和事实资料；索引中的选择不可用时保留原索引，并回退到可用内置角色或资源库窗口。

完整角色包使用 `packageType: "character"`，格式版本 `2`，通用适配器 `layered-v1`。发行版从空角色库启动，示例角色与其他角色通过同一入口导入。

```json
{
  "formatVersion": 2,
  "packageType": "character",
  "characterId": "example.tojiro",
  "name": "示例角色B",
  "packageVersion": "1.0.0",
  "identity": { "actor": "示例角色B" },
  "runtime": { "adapter": "layered-v1" },
  "presentation": {
    "latinName": "TOJIRO",
    "avatar": "body.png",
    "collectionId": "example.collection",
    "collectionName": "示例作品",
    "description": "桌面伙伴",
    "localized": {
      "zh-CN": { "name": "示例角色B", "description": "桌面伙伴", "collectionName": "示例作品" },
      "zh-HK": { "name": "示例角色B", "description": "桌面夥伴" },
      "zh-TW": { "name": "示例角色B", "description": "桌面夥伴" },
      "en": {
        "name": "ExampleCharacterB",
        "description": "Desktop companion",
        "latinName": "TOJIRO",
        "labels": {
          "outfits": { "casual": "Casual clothes" },
          "poses": { "standing": "Standing" },
          "headwear": { "hat": "Hat" },
          "waist": { "belt": "Belt" }
        }
      }
    }
  },
  "capabilities": { "poses": ["standing"] },
  "entrypoints": {
    "appearance": "appearance.json",
    "profile": "profile.json",
    "persona": "persona.json",
    "appearanceRules": "appearance-rules.json",
    "interactionRules": "interaction-rules.json",
    "behavior": "behavior.json"
  }
}
```

上例仅展示格式，不是已完成的示例角色B资源包。`characterId`、扩展 `packageId` 使用小写英文、数字、点或连字符，需包含分隔符；`packageVersion` 使用如 `1.0.0`、`1.1.0-beta.1` 的版本，升级时保留 ID 和稳定的资源 ID。

## 集合与角色素材

`presentation.collectionId` 指定默认集合，`presentation.collectionName` 指定默认显示名。用户可以在角色库重新分组。`presentation.badge` 可指向角色包内的 PNG 或 WebP 静态图片，由桌宠的原生快捷菜单用作展开徽章。徽章优先读取角色包，其次读取当前集合主题的 `desktop.badge`，最后使用平台通用徽章。

可选的 `presentation.toolbarActions` 为展开后的操作按钮提供图标。它将 `feed`（喂食）、`rest`（休息）、`wake`（叫醒）、`chat`（聊天）和 `hide`（收纳）映射到相对角色内容目录的 PNG 或 WebP 路径。`rest` 和 `wake` 对应同一个按钮的两种状态。每项独立按角色包、集合主题的 `desktop.actions`、平台默认按钮的顺序回退。图标与本地化操作文字一起显示。

`presentation.localized` 用于角色库、角色设置和作品分类中展示的角色元数据。键支持 `zh-CN`、`zh-HK`、`zh-TW` 与 `en`；每种语言可以提供 `name`、`description`、`collectionName` 和 `latinName`。缺少当前语言时回退到清单中的原始展示值。台词、剧情、档案正文、角色人设与素材内容继续由角色包原文决定。

`localized.<语言>.labels` 可按稳定资源 ID 为角色设置中的外观选项提供展示名。`outfits`、`poses`、`headwear` 和 `waist` 分别对应 `appearanceRules` 的衣装、姿态、头饰和腰饰。设置保存资源 ID，当前语言未提供对应标签时显示原选项名称。角色包的原始身份、规则和值保持一致，已有包可继续使用。

创作工坊的角色工程和旧角色包编辑器提供「多语言展示信息」面板。选择语言后可填写展示名称、简介、拉丁名和外观标签；带作品 ID 的旧角色包还可填写作品展示名称。空字段沿用原值，信息随作者工程保存并写入导出的角色包。展示名称与标签最多 60 个字符，简介最多 240 个字符。

角色包的 `presentation.ui` 可以引用 `pet-ui-theme`。在主题中填写 `scope.characterId`、`scope.collectionId` 和 `collectionLayer: { "asset": "portrait", "mask": "…" }`。人物 PNG 使用与集合场景一致的 1920 × 1080 画布。点击遮罩采用 240 × 135 像素，逐行存为 4,050 字节的位图，再编码为 Base64。人物图片和 SHA-256 登记在角色主题的 `assets` 中。

单独安装角色即可运行。集合主题安装后，角色库按集合布局合成已安装角色的图层。集合主题的制包字段见[资源说明](package-management.md#集合主题)。桌宠右键菜单使用系统原生样式。

### 角色专属情景

可用 `entrypoints.scenes` 指向角色包内的场景目录。单人情景窗口只列出当前角色的专属场景和已启用集合包的自由聊天场景。

```json
{
  "format": "desket-character-scenes",
  "version": 1,
  "characterId": "example.tojiro",
  "scenes": [
    {
      "id": "room",
      "location": "home",
      "name": "斗次郎的房间",
      "opening": "斗次郎邀请你进屋坐坐",
      "scenery": { "background": "scenes/room.jpg" }
    }
  ]
}
```

`characterId` 与角色清单一致。`location` 可选，填写后该场景会跟随单人情景地点自动切换。同一角色的每个地点只绑定一项，角色专属场景优先于同地点的集合场景。专属场景的图片和音频路径相对于 `character-pack.json`，`scenery` 与集合场景使用相同的素材字段。多人站位和固定剧本由[集合包](package-collection-format.md)提供。

## 必需入口与素材绑定

在「资源 → 制作包 → 角色编辑器」中，选择一张站姿 PNG 可新建静态角色。编辑器也可打开角色目录、角色 `.petpkg`、制包工程或已安装的标准角色包。打开已有版本时会创建独立草稿，并建议下一补丁版本。

编辑器在独立窗口中打开。关闭窗口后，本次运行期间会保留草稿、当前姿态、服装和所选帧。选中素材缩略图时，画布定格显示对应状态。身体底图使用姿态画布尺寸或原底图尺寸，眼睛和嘴型支持全画布 PNG 和局部透明 PNG。可将图片直接拖到对应的素材格。

在画布上拖动当前图层，或用方向键按像素微调，按住 Shift 可每次移动 10 像素。缩放按钮围绕选中图层放大。撤销和重做记录当前姿态和服装下的连续位置调整，切换姿态、服装或替换图片时重新开始记录。选中脚底或气泡锚点即可直接定位。选择待机、说话、咀嚼或睡眠可播放合成动画。

选择「复制服装」可在当前姿态创建新造型。整套立绘直接替换「身体底图」，分层造型通过「添加图层 → 服装与部件」叠加透明 PNG。复制后可独立调整底图、穿鞋底图、部件和五官。为另一个姿态增加同一套服装时，在该姿态复制服装并填写相同的稳定 ID。各姿态共用服装名称和描述。

安全帽等可切换配饰选择「添加图层 → 头饰」或「腰饰」。点缩略图试戴，用眼睛按钮切换显示。配饰在同一姿态下共用图片和坐标，在属性中设置适用服装和默认佩戴。需要为某套衣服单独定位的配饰可使用独立 ID，并将适用范围设为该套服装。

点击姿态、服装、动作或所选图层旁的属性按钮，可填写名称和描述。图层属性还可调整叠放顺序，数值越大越靠前。可对额外服装或单独部件勾选「受限」。编辑器默认用锁图标表示受限素材，勾选「预览受限素材」即可查看与定位。桌宠根据成人模式显示受限素材，多人舞台使用普通模式素材。

完成后用「另存可编辑工程」保存工程 JSON 及其配套素材目录，或导出并校验新的 `.petpkg`。坐标写入当前姿态和服装对应的素材绑定，同一文件在不同帧中可以独立定位。

| 入口 | 内容 |
| --- | --- |
| `appearance` | `composition.assets` 声明图片、坐标、尺寸、层级；`composition.poses` 将素材绑定到姿态、身体、服装、表情和配饰 |
| `appearanceRules` | `poseNames`、`outfitNames`、`headNames`、`waistNames`、默认外观 `defaults`、受限服装 `restrictedOutfits` |
| `interactionRules` | 部位标签 `labels`，各姿态的归一化触摸多边形 `regions`，兜底部位 `fallbackParts` |
| `profile` | 与清单一致的 `name`、`identity` 和角色自己的资料 |
| `persona` | `defaultPersona`、`legacyPersona`、`roleInstruction`、`evidenceInstruction`、`responseInstruction`，可选 `fallbackText` |
| `behavior` | 本地 `actions`、`touch`、`contexts`、首页 `home`，可选情绪与边缘互动规则 |

在 `composition.poses[姿态]` 中，`bodies[服装].default` 指向底图，`shoes` 指向穿鞋时替换的底图，`parts` 是随服装叠加的可选素材 ID 数组。`headwear`、`waist` 将配饰 ID 映射到当前姿态的素材。`appearanceRules.headwearOutfits` 和 `waistOutfits` 按配饰 ID 列出适用服装，省略某项表示适用全部服装。默认服装应提供普通模式可见的底图。

姿态与服装描述分别存放在 `appearanceRules.poseDescriptions` 和 `outfitDescriptions`。`motionLabelsByOutfit[服装][动作]` 在姿态内保存 `{ "name": "轻声说话", "description": "小幅开口" }`，动作 ID 为 `idle`、`talk`、`eat`、`sleep`。`composition.assets[素材]` 使用 `label`、`description`、`order`、`restricted` 记录图层名称、描述、层级和受限标记。

支持的姿态语义为 `standing`、`sitting`、`back-standing`、`back-sitting`。必须有站立姿态；其他姿态仅在有对应素材时声明。每个声明姿态需要画布宽高、身体默认绑定及触摸配置；正面姿态需要眼睛和嘴型映射，整张静态图可以使用空映射及 `runtimeMouths.neutral: []`。图层引用必须实际存在。睡眠、自由行为和拖动会尊重可用姿态。

正面姿态可以通过 `runtimeEyesByOutfit` 和 `runtimeMouthsByOutfit` 为不同服装绑定独立的眼睛和嘴型。以服装 ID 索引，表情缺省时使用当前造型的中性图层。整张立绘可作为该服装的默认身体底图。

可选入口包括 `dialogue`、`canonContext`、`facts`、`layerCatalog`、`presets`、`wardrobe`、`clothing`、`interactionDialogue`、`layeredDialogue`、`relationship`、`canonRules` 和 `archive`。通用角色未提供时使用中性空数据，不继承示例角色台词、关系和事实纠正规则。资源库根据身体、服装和配饰绑定自动补充素材目录；不必为每张新增图手写目录行。复杂服装子状态仍需提供对应的搭配配置。

最快创建一个可导入的静态角色模板：

```powershell
bun tools/create-character-pack.cts "D:\角色包\新角色" "D:\素材\立绘.png" example.companion "角色名"
bun tools/verify-character-pack.cts "D:\角色包\新角色"
```

目标目录必须尚不存在，PNG 尺寸为 1–2048 像素。生成器提供默认外观、头顶/身体触摸区域和中性台词；制作实际角色时需补充该角色的人设和表现。模板没有虚构坐姿、背面或行走动画。透明立绘能得到更合适的桌面效果。

## 随包档案与导出

`entrypoints.archive` 可指向包内档案索引，例如 `archive-index.json`：

```json
{
  "version": 1,
  "files": [
    {
      "id": "reading-guide",
      "title": "阅读说明",
      "group": "来源说明",
      "relative": "docs/阅读说明.md",
      "file": "archive/docs/阅读说明.md"
    }
  ]
}
```

`id` 在索引内唯一；`relative` 用于显示和专题匹配，实际读取路径只取 `file`。`file` 必须是包内存在的 `.md`、`.txt` 或 `.json` 文件，禁止越界。正文阅读、全文检索和打开源文件均跟随当前角色包，不再回读宿主工作区的 docs。旧包未声明 `archive` 时显示空档案，不借用宿主资料。

本轮示例角色包版本为 `1.1.0`，含18个 JSON 入口、459个主要媒体引用及22项档案索引。独立导出会包含入口引用的资源和档案文档；导出文件数与主要媒体数口径不同。

```powershell
bun tools/export-character-pack.cts assets "D:\角色包\示例角色-1.1.0"
bun tools/verify-character-pack.cts "D:\角色包\示例角色-1.1.0"
```

导出目标必须尚不存在。导出后可在另一份未预装示例角色的引擎中直接导入文件夹。修改资源时提升包版本；修改工作区阅读说明后，应同步随包的 `assets/archive/docs/` 副本再导出。

## 扩展服装与配饰

扩展包按 `targetCharacterId` 归入角色，要求该角色已安装；`compatibleMajor` 必须匹配角色包主版本。当前扩展类型支持增加衣服、头饰和腰部配饰，不覆盖已有绑定，不增加引擎不支持的新动作语义。

```json
{
  "formatVersion": 2,
  "packageType": "extension",
  "packageId": "example.tojiro-coat",
  "targetCharacterId": "example.tojiro",
  "packageVersion": "1.0.0",
  "compatibleMajor": 1,
  "name": "外套素材",
  "entrypoints": { "appearance": "appearance.json", "appearanceRules": "rules.json" }
}
```

`appearance.json` 示例：

```json
{
  "composition": {
    "assets": {
      "coat": { "file": "coat.png", "x": 0, "y": 0, "width": 512, "height": 512, "order": 10, "restricted": false }
    },
    "poses": { "standing": { "bodies": { "coat": { "default": "coat" } } } }
  }
}
```

`rules.json` 为 `{ "outfitNames": { "coat": "外套" } }`。配饰对应姿态的 `headwear` / `waist` 绑定和规则的 `headNames` / `waistNames`。图片尺寸与画布位置应匹配目标角色。选项 ID 在同一角色内不可冲突，图层自动获得如 `example.tojiro-coat.coat` 的命名空间，升级扩展时保持稳定。预览会检查与已启用扩展的冲突；设置页可停用扩展，随后保存并重启。

服装扩展通过姿态的 `bodies` 声明基础立绘，通过 `headwear` 和 `waist` 声明配饰。逐帧动作与分层动作统一写入后续的 v3 外观文档。参见[角色外观与动画设计](character-appearance-design.md)。

合并这类扩展时，运行时从已校验的对应表情待机帧生成该服装的对白表情回退，并避免叠加基础角色的嘴型；缺少表情时显示该服装基础图。既有角色和旧扩展继续使用原来的回退规则。此映射在合并时计算，不写入用户存档；不支持该行为的旧运行时不会自动获得扩展表情。

## 更新与数据存放

资料根目录是 `%APPDATA%\Desket`。资源与用户资料分离：

| 路径 | 用途 |
| --- | --- |
| `character-library/registry.json` | 安装索引、当前角色和版本、扩展开关 |
| `character-library/packages/<ID>/<版本>/` | 托管资源包，安装新版本不覆盖旧版本 |
| `shared-settings.json` | 公共桌面偏好、模型连接和能力配置；不包含人设、记忆、聊天或密钥 |
| 根目录既有存档 | 示例角色继续沿用，避免迁移旧数据 |
| `characters/<characterId>/` | 其他角色自己的聊天、记忆、备注、工坊编辑和台词库 |
| 根目录既有加密密钥文件 | 共用模型连接凭据，仍按原有方式加密保存 |

导入同 ID 的较新版本会识别为更新，保留旧版本；完整角色包安装后需选择新版本再切换。扩展包安装后使用其新版本，重启资源生效。导入同一版本会拒绝覆盖，应提升包版本。角色外观更新以新包中的素材和绑定为准。

切换前保存资料并检查工坊未保存修改，再重启进程，避免前一个角色的窗口和后台任务继续使用旧资料。备份带角色身份，恢复时拒绝跨角色混用；无身份标记的历史备份视为示例角色资料。索引损坏时保留原文件并退回可用内置角色；无内置角色时打开资源库，不重置存档。

通用角色重启时保留仍然有效的衣装选择；示例角色延续原有“每次启动回到默认工作服”的行为。包的 `appearanceRules.resetOutfitOnStart` 可显式设为 `true` / `false` 控制这一行为。

程序更新与角色包更新分开发放、分开操作，采用本地手动升级，不需要联网更新器：

- 基础程序更新使用 `bun run build -- --engine-only --editable-sources --out=output/engine-update` 生成引擎更新内容。程序目录、资料目录和回退入口由程序更新页管理，具体流程见[资源管理](package-management.md#本体更新制包)。
- 角色包更新使用相同 `characterId`、更高 `packageVersion`，在资源库导入并选择新版。可优化人设、台词、事实资料、档案或美术，不必更新基础程序。制作时只修改需要优化的内容，再导出完整新版角色包。已安装旧版本保留供切回；个人资料不写入素材目录。
- 包的默认人设未被手动修改时，更新后使用新版默认值；手动修改的人设、称呼、相处笔记、聊天及记忆保留。引擎在角色存档中记录上次默认人设，用于识别个人修改。没有该记录的历史存档只在文本与已知旧默认一致时更新，否则保留原文。制作者可在 persona JSON 添加 `previousDefaultPersonas: ["曾发布的旧默认人设"]`（最多50条，每条最多3000字），帮助旧存档识别默认值；不得将用户的个人文本列入其中。

覆盖基础程序不会自动切换角色包版本。纯引擎包首次启动时打开资源导入入口，已有安装的角色包继续保留。资料始终位于 `%APPDATA%\Desket`，无需复制进程序目录。QQ 绑定和队列按角色独立，切换后需检查当前角色自己的渠道设置。

## 作品人物统一身份

角色资料 `profile` 可在 `identity` 中声明 `entityId`（作品内稳定人物 ID）和 `subjectIds`（`canonFacts[].subject` 中代表本人的编号列表）。关系条目可声明 `entityId` 指向同一作品的人物，或继续使用 `characterId` 指向角色包；同时提供时必须指向同一身份。ID 使用含点或连字符的小写英文／数字，最多160字符，`subjectIds` 最多100项且不可重复。

例如角色使用 `identity: {"entityId":"example.worker","subjectIds":["worker"]}`，另一包以 `{"id":"foreman","name":"亲方","entityId":"example.worker"}` 引用，即可共用人物节点。未安装对应包时仍可展示资料人物；安装后自动关联头像和角色信息。姓名相同不作为自动合并依据。同一分类不得有两个已安装角色声明相同人物身份。

旧版示例角色、示例角色B1.1.0、示例角色C1.0.0使用随程序附带、经资料摘要校验的映射；资料变化后显示待复核，制作者应补充明确身份。平台设置中的手动绑定优先于旧包映射，不能覆盖包内冲突声明；手动绑定失效后需复核或解除。解除后重新应用有效的包内声明／已审核映射，不修改角色包。图谱中的玩家是当前桌宠使用者，各角色的相处设定和剧情条件分别保留，资料展示不会更新个人关系进度。

## 验证入口

`bun run verify:character-pack` 检查内置角色；`bun tools/verify-character-pack.cts <目录>` 检查外部完整角色包；`bun run verify:character-library` 用隔离资料执行实际导入、重启读取、扩展服装和切回原角色测试。格式检查不能替代美术、台词和角色语义验收。

`bun run verify:character-library` 验证零角色启动、外部角色导入、档案读取、跨进程切换与资料隔离，使用隔离测试资料。

`bun tools/verify-overwrite-upgrade.cts` 用旧版程序创建隔离存档，验证程序更新后的资料保留及角色包独立更新。

## 可选连续换装与实际能力

`appearanceRules.transitions` 是角色包自愿声明的连续换装规则。旧包省略时保留原有直接切换，不根据人物名、适配器或四姿态声明自动启用。示例中的衣装 ID 必须全部存在于本包：

```json
{
  "transitions": {
    "version": 1,
    "holdMs": 1200,
    "categories": {
      "work": "ordinary",
      "casual": "ordinary",
      "underwear": "underwear",
      "zenra": "nude"
    },
    "accessoryOutfits": {}
  }
}
```

类别还可使用 `trousers`、`skin`、`explicit`。`holdMs` 为整数，范围 100–10000 毫秒；本轮三角色均为 1200 毫秒。`accessoryOutfits` 将完整子状态内的具名配件映射到适用衣装 ID 列表，名单中的衣装必须真实存在。姿态、身体层、鞋层、头饰与腰部配件仍须在原有 composition 和规则中逐项绑定；声明路线不会补出缺图。完整路线、目标和配方预载通过后才播放，最后提交并保存；取消保留最近稳定外观。普通模式中的受限中间态只显示遮挡，不加载受限图。

能力解析区分可执行、未声明／不支持和已声明但资源损坏。菜单、外观面板与执行器使用同一包和有效工坊配方判定。具名子状态优先读取 `wear`、`bodyKind`、`opening`、`shoes` 等结构化元数据，并校验实际配方和资源；旧资源保留原有识别路径。仅请求换衣时不会为缺失的背面衣装自动转正。不存在的衣装不会成为该角色的对话候选。

角色没有专用洗澡身体时，使用自己的 `presentation.avatar` 和通用洗澡步骤；缺少音效时静音继续，稳定衣装保持。没有声明场景背景时使用通用底色并显示说明，不借用其他角色背景。声明存在但文件损坏仍按加载失败处理。洗澡完成沿用护理结算与冷却，中断不结算。

手动选择会撤销旧外观任务，持续固定仍使用衣装、姿态、身体、地点四类显式锁定；关闭自动变化仍允许手动选择。场景退出保留较新的合法完整搭配与锁定，睡眠和洗澡呈现不保存为新的衣装。运行中的任务、恢复快照及细节版本仅保存在内存，未新增个人资料格式。
