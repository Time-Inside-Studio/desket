# 角色、集合与外观格式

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
      "context": {
        "description": "适合坐在沙发上聊天",
        "objects": [{ "id": "sofa", "name": "沙发" }],
        "exits": [{ "sceneId": "kitchen", "label": "去厨房" }],
        "actions": ["approach", "kiss"]
      },
      "scenery": { "background": "scenes/room.jpg" }
    }
  ]
}
```

`characterId` 与角色清单一致。`location` 可选，填写后该场景会跟随单人情景地点自动切换。同一角色的每个地点只绑定一项，角色专属场景优先于同地点的集合场景。专属场景的图片和音频路径相对于 `character-pack.json`，`scenery` 与集合场景使用相同的素材字段。多人站位和固定剧本由[集合包](#角色集合包格式)提供。

角色和集合的自由聊天场景都可填写 `context`。用 `description` 描述地点，`objects` 列出物件的 `id`、`name` 和可选的 `description`。`exits` 中的 `sceneId` 指向同一目录下的其他自由聊天场景，`label` 描述去向。省略 `exits` 时可前往当前角色可用的自由聊天场景，空数组表示停留在原场景。

`actions` 支持 `approach`（靠近）、`retreat`（退回）、`leanIn`（探身）、`peek`（侧身探头）和 `kiss`（快速贴近、短暂停留后退回）。省略时开放全部动作，空数组表示仅使用台词和已保存点位。动作使用临时位置，遵循图层锁定和系统的减少动态效果偏好。

## 必需入口与素材绑定

在「资源包 → 制作包 → 角色编辑器」中，选择一张站姿 PNG 可新建静态角色。编辑器也可打开角色目录、角色 `.petpkg`、制包工程或已安装的标准角色包。打开已有版本时会创建独立草稿，并建议下一补丁版本。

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

### 主屏幕小组件的大头像取景框

在 `appearance.json` 的 `composition.poses[姿态 ID]` 中可选填 `avatarCrop`，控制 iOS 主屏幕小组件「大头像」展示的范围。每个姿态独立配置，同一姿态的服装共用取景框。小组件从当前穿搭和表情合成的画面取景，「上半身」和「全身」保持各自的取景方式。清单中的 `presentation.avatar` 仍需保留，供角色库等位置使用

例如，站姿画布为 1000 × 2000 像素，想从左上角 (250, 100) 截取 500 × 500 像素时，在现有 `composition.poses.standing` 对象中加入以下字段，保留原有图层和服装绑定

```json
{
  "avatarCrop": { "x": 0.25, "y": 0.05, "width": 0.5, "height": 0.25 }
}
```

以镜像前、含透明留白的完整姿态画布左上角为原点，向右、向下为正方向。`x` 和 `width` 除以画布宽度，`y` 和 `height` 除以画布高度。对象仅含这四个数值，均在 0 到 1 之间，宽高大于 0，且 `x + width ≤ 1`、`y + height ≤ 1`。建议以实际像素接近正方形的区域框住头部，给发梢、耳朵和头饰留出空间。运行 `runtime package check --project=角色工程/project.json` 检查范围，再切换穿搭核对构图

省略该字段时，小组件根据五官图层自动取景。缺少可用五官图层时，依次参考头部锚点和姿态内容顶部。旧包无需补填

### 事实与剧情条件

角色的 `profile.identity.subjectIds` 声明事实资料中代表本人的主体编号。`facts` 入口包含 `facts` 数组及按来源编号索引的 `evidence`。以下示例将一项已核对的人物年龄与原始资料关联：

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

相应角色的 `profile.identity.subjectIds` 填写 `["worker"]`。可选的 `requiresGroups` 和 `requiresBranch` 将事实限定到已确认剧情；来源隔离清单和 `canonRules` 中的来源条件同样影响事实摘要和校验。精确数值事实在主体、来源文本及当前剧情条件均匹配时参与保守校验；当前覆盖简体中文的明确年龄、工龄、入行年龄和出师耗时表述。年龄事实也支持从以角色姓名开头的明确年龄文本读取数值。

检测到明确冲突时，运行时优先使用作者提供且通过当前校验的 `answer`；作者未提供回答时，使用带单位的已核对数值回应，并记录事实和来源编号。其他情况使用角色的中性回退。文本校验着重已声明的明确数值，剧情语义、其他事实类型及生成回复整体仍需结合原资料核对。原作台词的完整匹配会继续检查剧情和隔离条件。

最快创建一个可导入的静态角色模板：

```powershell
.\runtime.exe package init-character --directory=角色工程 --id=example.companion --name=角色名 --image=standing.png
.\runtime.exe package check --project=角色工程/project.json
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

作者工程中的档案索引和文档随 `payload/` 一起制包。更新阅读说明后提升角色内外版本，通过 `check` 核对全部引用，再生成并验证新归档。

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

服装扩展通过姿态的 `bodies` 声明基础立绘，通过 `headwear` 和 `waist` 声明配饰。逐帧动作与分层动作使用[角色外观与动画设计](#角色外观与动画设计)描述的 v3 外观文档。

合并这类扩展时，运行时从已校验的对应表情待机帧生成该服装的对白表情回退，并避免叠加基础角色的嘴型；缺少表情时显示该服装基础图。既有角色和旧扩展继续使用原来的回退规则。此映射在合并时计算，不写入用户存档；不支持该行为的旧运行时不会自动获得扩展表情。

## 更新与数据存放

桌面版默认使用系统用户配置目录中的 `Desket/profile-v5`。资源对象与用户资料分别管理；会话、消息、记忆、世界书、角色和集合记录由 SQLite 保存，设置和凭据由相应服务管理。

同一角色的新版本沿用 `characterId` 和发布者，提升 `packageVersion` 及外层清单的 `version`。用户在资源库导入并选择版本；运行实例释放资源后切换。已安装版本可按依赖关系管理，角色设置和个人记录保存在独立资料目录。

`appearanceRules.resetOutfitOnStart` 可显式控制角色启动时的默认衣装策略。默认人设更新时，平台根据上次包默认值区分作者默认值与个人修改。`previousDefaultPersonas` 最多声明 50 条已发布的作者默认人设，每条最多 3000 字。程序发布与资源包升级步骤分别见[桌面发布](contributing/release.md)和[资源管理](package-management.md)。

## 作品人物统一身份

角色资料 `profile` 可在 `identity` 中声明 `entityId`（作品内稳定人物 ID）和 `subjectIds`（`canonFacts[].subject` 中代表本人的编号列表）。关系条目可声明 `entityId` 指向同一作品的人物，或继续使用 `characterId` 指向角色包；同时提供时必须指向同一身份。ID 使用含点或连字符的小写英文／数字，最多160字符，`subjectIds` 最多100项且不可重复。

例如角色使用 `identity: {"entityId":"example.worker","subjectIds":["worker"]}`，另一包以 `{"id":"foreman","name":"亲方","entityId":"example.worker"}` 引用，即可共用人物节点。未安装对应包时仍可展示资料人物；安装后自动关联头像和角色信息。姓名相同不作为自动合并依据。同一分类不得有两个已安装角色声明相同人物身份。

旧版示例角色、示例角色B1.1.0、示例角色C1.0.0使用随程序附带、经资料摘要校验的映射；资料变化后显示待复核，制作者应补充明确身份。平台设置中的手动绑定优先于旧包映射，不能覆盖包内冲突声明；手动绑定失效后需复核或解除。解除后重新应用有效的包内声明／已审核映射，不修改角色包。图谱中的玩家是当前桌宠使用者，各角色的相处设定和剧情条件分别保留，资料展示不会更新个人关系进度。

## 验证入口

源码工作区运行 `bun tools/manage-packages.cts check --project=工程/project.json` 检查作者工程，使用 `pack` 生成归档后再用 `verify` 回读。发行版提供 `runtime package` 对应命令。格式、素材引用和身份检查完成后，可结合实际角色核对美术、台词与语义。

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

## 角色集合包格式

集合包保存作品级关系、世界书、时间线、共享场景和界面主题。角色通过 `collectionId` 关联集合，角色自身的人设、对话与美术继续由角色包持有。集合包和角色包分别升级，用户关系覆盖与聊天保存在本地资料中。

### 集合清单与成员

公共归档使用 v4 `manifest.json`、`files.json`、可选 `signature.json` 和 `payload/`。集合外层清单使用 `packageType: "collection"`、`contentKind: "collection"` 和 `contentManifest: "payload/collection.json"`，同时声明 `packageId`、`publisherId`、版本、名称、许可、宿主范围及依赖。外层 `packageId` 和内容中的 `collectionId` 分别表示发布身份与作品身份，可以相同或各自独立。

```json
{
  "format": "desket-collection-package",
  "version": 1,
  "collectionId": "example.collection",
  "name": "示例作品",
  "description": "作品整体设定和界面资源",
  "members": [{ "characterId": "example.character", "entityId": "example.protagonist", "displayName": "示例角色" }],
  "entrypoints": {
    "relations": "payload/relations.json",
    "worldbook": "payload/lore.json",
    "timeline": "payload/timeline.json",
    "theme": "payload/theme.json",
    "ui": "payload/ui.json",
    "scenes": "payload/scenes.json"
  }
}
```

各文档使用相同的 `collectionId`；主题和 UI 可额外声明 `scope.collectionId`。角色包和集合包可分别安装，集合启用后按稳定身份关联角色。

### 原作时间线

在集合的 `entrypoints.timeline` 指向 `payload/timeline.json`，在角色的 `entrypoints.storyStates` 指向 `story-states.json`。配套工程可在单人聊天中按节点切换关系、称呼、已知经历与剧情资料。参阅[原作时间线 v1](story/story-timeline.md)和[角色阶段状态](story/character-state.md)。

### 集合世界书

`entrypoints.worldbook` 指向集合共享资料。每条资料填写稳定的 `id`、`title` 和 `content`；`scope` 描述适用范围。`tier` 可选 `core` 或 `keyword`，分别表示常驻资料和关键词命中资料。省略时，有关键词的条目按关键词触发，其他条目按常驻资料处理。`spoiler` 标记剧情内容，`priority` 的范围为 -100 至 100。`eligibility: "pending-corroboration"` 将条目保留为待核实资料；其余已发布条目由资源包作者提供并参与对应的世界书检索。

```json
{
  "collectionId": "example.collection",
  "entries": [{
    "id": "harbor",
    "title": "码头",
    "content": "角色在码头工作。",
    "scope": "共同背景",
    "tier": "keyword",
    "keywords": ["码头"],
    "spoiler": false,
    "priority": 0,
    "sourceIds": ["intro"]
  }],
  "sources": { "intro": { "title": "角色介绍", "text": "角色在码头工作。" } }
}
```

`sourceIds` 引用同一文档的 `sources`，每项来源包含标题和正文。资源包条目 ID 使用字母、数字、下划线或连字符；`local-` 前缀留给用户新增的条目。集合包可以提供空的 `entries`，角色归入集合后即可在设置中添加共享资料。每个集合拥有独立的用户修改与备份，个人世界书继续按角色保存；资源包升级后，针对已变更基础条目的用户覆盖会进入复核状态。

### 人物关系

`entrypoints.relations` 指向包含 `collectionId`、`nodes`、`edges` 和可选 `sources` 的文档。节点 `id` 供文档内引用，`entityId` 或 `characterId` 关联同一集合的人物；`role` 提供身份说明。关系的 `source`、`target` 使用节点 ID，`sourceIds` 引用 `sources`，`spoiler: true` 随剧透资料展示。

```json
{
  "collectionId": "example.collection",
  "nodes": [{ "id": "host", "name": "主人", "entityId": "example.protagonist" }, { "id": "guest", "name": "来客" }],
  "edges": [{ "id": "friends", "source": "host", "target": "guest", "label": "朋友", "text": "相识于码头", "sourceIds": ["intro"] }],
  "sources": { "intro": { "title": "介绍", "text": "两人在码头相识。" } }
}
```

### 共享场景

`entrypoints.scenes` 使用 `desket-collection-scenes` v1。每个场景包含 ID、名称和背景，按需声明分组、开场文字、场景 `context`、前景 `tables`、道具 `tea` / `food`、音乐 `music`、环境音 `ambient`，以及成对的对白框 `dialogue.frame` 与姓名牌 `dialogue.nameplate`。图片支持 PNG、JPEG、WebP、GIF；音频支持 OGG、WAV、MP3。素材路径从包根起算。

```json
{
  "format": "desket-collection-scenes",
  "version": 1,
  "collectionId": "example.collection",
  "scenes": [{
    "id": "break", "group": "工地与公司", "name": "雨天休息室", "opening": "桌上有刚泡好的茶",
    "scenery": { "background": "payload/scenes/background.jpg", "tables": "payload/scenes/tables.png", "ambient": "payload/scenes/rain.ogg" }
  }]
}
```

`layout.seats` 为 2–5 名角色指定 `characterId`、水平中心 `center`、脚底纵坐标 `floor`、显示高度 `height` 和 `stance`（`standing` 或 `sitting`），以 1920 × 1080 为参考。`layout.formation` 的 `start`、`end`、`floor`、`height` 和 `stance` 定义自动排位区间；显式站位优先。`layout.beatsPerRound` 控制每轮 1–3 段发言。

场景目录根级 `presentation` 定义默认界面，各场景的同名字段逐项覆盖。`canvas` 为参考宽高，默认 `[1920, 1080]`，各边范围 320–4096，宽高比范围 9:16 至 32:10。`portrait`、`dialogue.bounds`、`dialogue.nameplate` 和 `dialogue.text` 使用 `[横坐标, 纵坐标, 宽度, 高度]` 百分比。`portrait` 和 `dialogue.bounds` 以画布为基准，`dialogue.nameplate` 和 `dialogue.text` 以对白框为基准。例如 `dialogue.text: [10, 20, 80, 60]` 表示正文从对白框左侧 10%、顶部 20% 处开始，占框宽的 80%、框高的 60%。正文随区域宽度自动换行，超出高度时可滚动阅读。对白样式支持 `panel`、`fence`；输入框 `composer.edge` 为 `top` 或 `bottom`，`composer.width` 为画布宽度的 35–100%。

根级 `dialogue` 可提供共享对白框与姓名牌；角色专属场景和具体场景可覆盖。`rolePortraits` 使用 `{ "角色 ID": { "场景 ID": [横坐标, 纵坐标, 宽度, 高度] } }` 设置专属立绘区域，角色场景自身的 `portrait` 优先。

### 固定剧本

场景的 `script` 数组按顺序播放 1–80 段，每段填写 `speaker` 和 `text` 或 `action`，台词与动作描述各限 500 字。角色选择包含全部发言角色。`motion` 支持 `none`、`nod`、`eat`；`emotion` 使用角色情绪 ID；`stance` 支持 `standing`、`sitting`；`camera` 支持 `wide`、`speaker`。

`voice` 引用对应角色 `presentation.stageVoices` 中的语音 ID，支持 OGG、WAV、MP3。`waitFor: "continue"` 在段落开始前等待玩家确认；其余段落依次播放。含剧本的场景进入演出模式，自由聊天场景使用 `scenery` 与 `layout`。

### 桌宠和角色窗口主题

`entrypoints.theme` 指向 `pet-ui-theme`，声明相同的 `collectionId` 和 `scope.collectionId`。主题中的字体、配色和组件样式用于桌面气泡及情景窗口，角色主题可以覆盖。`desktop.badge` 引用 `assets` 中的图片 ID；`desktop.actions` 可映射 `feed`、`rest`、`wake`、`chat`、`hide`。素材路径相对于 `payload/`，快捷菜单依次采用角色、集合和平台提供的资源。

## 角色外观与动画设计

角色外观 v3 的校验器、帧求值器和 CLI 取样已提供。角色内容清单的 `formatVersion: 3` 使用 `entrypoints.appearance` 指向外观文档，外层资源归档继续使用 v4，角色发布版本使用 `packageVersion`。桌宠、单人情景、多人舞台和编辑器完成共享求值器接入后开放对应安装流程。

| 字段 | 职责 |
| --- | --- |
| `assets` | 图片 ID、包内路径、尺寸和可见范围 |
| `slots` | 稳定图层 ID、贴图语义和可用附件 |
| `poses` | 画布、图层顺序、基础绑定、锚点和触摸多边形 |
| `outfits` | 按姿态覆盖图层素材和布局 |
| `variantGroups` | 同组互斥、跨组可组合的部件选项及适用范围 |
| `presets` | 保存服装和部件选项的具名搭配 |
| `clips` | 图层与锚点关键帧、时长、播放方式及编辑帧率 |
| `motionBindings` | 按角色、姿态和服装关联待机、行走、眨眼等动作 |
| `name`、`description`、`localized` | 默认展示文本及按语言标签组织的覆盖值 |

求值依次选择姿态和服装、按声明顺序叠加部件组、应用基础动作与表现轨道、解析素材及可见范围，最后输出图层顺序、变换、透明度、锚点和触摸区域。动作轨道按基础动作、表情、瞬时表现和显式演出由低到高覆盖同一属性。素材切换与可见性采用阶跃采样，位置、缩放、旋转和透明度支持阶跃或线性插值；片段以整数毫秒记录关键帧，播放方式为 `loop`、`once` 或 `hold`。

画布以左上角为原点，向右、向下为正；缩放和顺时针旋转围绕轴心。输出矩阵 `[a,b,c,d,tx,ty]` 将源像素 `(x,y)` 映射为 `(a*x+c*y+tx,b*x+d*y+ty)`。静态立绘、逐帧动画和分层动画分别使用单图层、同槽位换图及独立图层轨道表达。

```json
{
  "version": 1,
  "defaultPose": "standing",
  "assets": { "body": { "file": "body.png", "width": 500, "height": 700 } },
  "slots": { "body": { "name": "身体", "defaultAttachment": "base", "attachments": ["base"] } },
  "poses": { "standing": { "name": "站姿", "width": 500, "height": 700, "defaultOutfit": "base", "order": ["body"],
    "slots": { "body": { "attachments": { "base": { "asset": "body", "x": 0, "y": 0 } } } },
    "anchors": { "feet": [250, 700], "speech": [300, 100] } } },
  "outfits": { "base": { "name": "默认外观", "poses": { "standing": {} } } }
}
```

动作默认使用 `idle`；`eyes.blink`、`eyes.asleep`、`mouth.talk-0` 至 `talk-2` 和 `mouth.eat-0` 至 `eat-2` 可提供默认眨眼、睡眠、说话与咀嚼素材。角色也可通过 `motionBindings` 指定动作片段。

```powershell
bun tools/build-host.cts
bun tools/manage-packages.cts check-appearance --directory=角色目录
bun tools/manage-packages.cts sample-appearance --directory=角色目录 --pose=standing --time=150
```

`sample-appearance` 还支持 `--outfit`、`--preset` 和 `--action`，输出指定时刻的帧 JSON。编辑器能力及接入边界见[开发与架构](contributing/README.md#角色外观与编辑器)。
