# Desket 制包规范

桌面编辑器、命令行和自动化工具交换作者工程，平台安装 v4 `.petpkg`。一份工程对应一个发布身份和一个版本。角色内容清单使用 v2，集合内容清单和场景目录使用 v1。

## 工程和身份

```text
work/
  mira/project.json
  mira/payload/character-pack.json
  mira/payload/appearance.json
  harbor/project.json
  harbor/payload/collection.json
  harbor/payload/relations.json
  harbor/payload/scenes.json
  out/mira-1.0.0.petpkg
  out/mira-1.0.0.petpkg.sha256
```

工程为 UTF-8 JSON。`source` 相对工程文件解析，指向全部待发布内容。桌面编辑器另存的 `角色名.assets` 目录与 `payload` 具有相同用途。源画稿、制作脚本、私钥、工程 JSON 和发布输出各自存放在素材目录之外。样例中的源清单可以直接填入 `manifest`。

```json
{
  "format": "pet-package-manager-project",
  "version": 1,
  "source": "payload",
  "manifest": {
    "packageType": "character",
    "packageId": "example.mira",
    "publisherId": "example.studio",
    "version": "1.0.0",
    "name": "米拉",
    "license": "All rights reserved",
    "host": "*",
    "dependencies": [],
    "contentKind": "character",
    "contentManifest": "payload/character-pack.json"
  }
}
```

包 ID 和发布者 ID 使用小写英文字母开头的多段标识，以点或短横线分隔，如 `example.mira`。版本采用语义化版本号。更新内容时保持包 ID 和发布者稳定，提升版本。角色 `characterId`、`packageVersion` 分别与外层 `packageId`、`version` 一致。集合以 `collectionId` 标识作品，外层包 ID 可独立设置。包内路径统一使用 `/`，大小写与文件实际名称一致。

`host` 描述本体兼容范围，`dependencies` 声明安装依赖，必填字段为 `packageType`、`packageId`、`range`、`optional`。`members` 表达作品成员关系。需要锁定安装关系时显式填写依赖并保持依赖图无环。制包器生成 `packageFormatVersion`、`fileIndex`、`files.json` 及签名元数据。

## 角色交稿

角色包持有单角色立绘、衣装、五官、专属动画、语音、角色卡、人设、触摸区和行为。通用角色采用 `layered-v1`，入口包括 `appearance`、`profile`、`persona`、`appearanceRules`、`interactionRules` 和 `behavior`。角色内部路径从 `character-pack.json` 所在目录起算，如 `art/standing/base/blink.png`。所属作品写入 `presentation.collectionId`。

| 目标 | 画师交稿 | 工程绑定 |
| --- | --- | --- |
| 静态与呼吸 | 一张正面透明站姿 PNG，初始化时每边 1–2048 px | `standing.bodies.base.default` 指向底图，呼吸由运行时生成 |
| 分层眨眼与睡眠 | 留出眼口的底图、睁眼、眨眼、睡眠闭眼 | `runtimeEyes.neutral`、`blink`、`sleep` |
| 说话 | 闭嘴、半张、大张三帧 | `runtimeMouths.neutral` 按 0、1、2 排列 |
| 咀嚼 | 闭嘴、咀嚼一、咀嚼二 | `runtimeMouths.eat` 按 0、1、2 排列 |
| 多套服装 | 整套底图或共用底图加独立透明部件 | `bodies[服装].default` 为底图，`shoes` 为穿鞋底图，`parts` 为叠加素材 ID 数组，`runtimeEyesByOutfit`、`runtimeMouthsByOutfit` 按服装 ID 绑定 |
| 头饰和腰饰 | 每种姿态各一张透明配饰图 | 姿态的 `headwear`、`waist` 按配饰 ID 绑定，`appearanceRules` 的 `headwearOutfits`、`waistOutfits` 指定适用服装，`defaults` 指定默认佩戴 |
| 追加姿态 | 坐姿、背面站姿、背面坐姿 | `sitting`、`back-standing`、`back-sitting` 及对应触摸区、姿态名称、能力声明 |

同一姿态使用统一画布，以左上角为原点，向右和向下为正方向。`composition.assets` 中每层记录 `file`、`x`、`y`、`width`、`height`、`order`。全画布图片通常从 `(0,0)` 开始，局部图按画布像素定位。按 `order` 由小到大叠加。脚底、气泡锚点采用 0 到 1 的归一化坐标。编辑器可定格单帧检查对齐，再播放待机、说话、咀嚼和睡眠。

编辑器通过「复制服装」建立当前姿态的另一套造型，用「添加图层」创建部件或配饰。多个姿态共用同一服装或配饰的稳定 ID。`appearanceRules` 的 `poseNames`、`outfitNames`、`poseDescriptions`、`outfitDescriptions` 按 ID 记录名称和描述。`headNames`、`waistNames` 记录配饰名称。每个姿态的 `motionLabelsByOutfit[服装][idle|talk|eat|sleep]` 可填写 `name` 和 `description`。图层使用 `label` 和 `description`。

默认服装提供普通模式底图。按整套服装或独立部件控制可见性，分别使用 `appearanceRules.restrictedOutfits` 和 `composition.assets[素材].restricted`。在编辑器切换「预览受限素材」核对两种组合，多人舞台按普通模式选取素材。

### 头像取景框

iOS 主屏幕小组件的「大头像」从当前穿搭和表情合成的立绘取景。默认按五官图层、头部锚点、内容顶部依次自动定位。单张立绘或需要精确构图时，可在 `appearance.json` 的 `composition.poses[姿态 ID]` 中加入 `avatarCrop`。各姿态独立设置，保留清单中的 `presentation.avatar`

1. 在镜像前的完整姿态画布上量取矩形，包含透明边距，以左上角为原点，向右和向下为正方向。为发梢和头饰留白，优先选取像素宽高相近的区域。缺少可靠位置时省略字段
2. 将左边距和宽度除以画布宽度，将上边距和高度除以画布高度。例如 1000 × 2000 画布上从 (250, 100) 截取 500 × 500 像素，写入 `"avatarCrop": {"x":0.25,"y":0.05,"width":0.5,"height":0.25}`
3. 只填写上述四个数值，均在 0 到 1 之间，宽高大于 0，`x + width ≤ 1` 且 `y + height ≤ 1`。运行 `check` 后核对同姿态下不同穿搭的头部是否完整。画布尺寸或留白改变时重新核算取景框

## 集合与扩展

集合使用 `packageType` 和 `contentKind` 均为 `collection`，`contentManifest` 为 `payload/collection.json`。`members` 包含 1–512 个唯一的 `characterId`。`entrypoints` 至少绑定一份文档，初始化默认提供空关系图。集合负责共享关系、世界书、时间线、界面主题、快捷菜单徽章、桌面气泡、场景、前景、道具、对白框、姓名牌、音乐与环境音。集合文档中的资源路径从包根起算，带 `payload/` 前缀。

添加场景时在 `collection.json` 的 `entrypoints` 中加入 `"scenes": "payload/scenes.json"`，在工程素材目录放置 `scenes.json` 和对应背景图。最小场景目录如下。

```json
{
  "format": "desket-collection-scenes",
  "version": 1,
  "collectionId": "example.harbor",
  "scenes": [
    {"id": "pier", "name": "码头", "scenery": {"background": "payload/art/pier.png"}}
  ]
}
```

对白框 `dialogue.frame` 与姓名牌 `dialogue.nameplate` 成对提供。图像支持 PNG、JPEG、WebP、GIF，音频支持 OGG、WAV、MP3。按 1920 × 1080 舞台检查站位和前景遮挡。固定剧本中的 `speaker` 对应参演角色，`voice` 对应该角色 `presentation.stageVoices` 中的语音 ID。跨包核对成员、站位与语音由作者或 Skill 完成。

独立增量资源采用 `asset-extension`，`contentKind` 按资源选择 `appearance`、`animation`、`media` 或 `theme`，`target` 选择角色 `characterId` 或作品 `groupId`。结构约束见 [v4 Schema](../../../package-schemas-v4.json)，更多插件与资源扩展示例见仓库在线文档。角色包单文件上限 64 MiB，内容总计 1 GiB。集合与资源扩展单文件上限 32 MiB，内容总计 512 MiB。通用索引最多 10000 个文件，包内路径最长 240 个字符。

## 命令与交付

以下命令在作者工作目录运行，`$cli` 指向安装目录内的运行时。macOS 使用 `Desket.app/Contents/MacOS/runtime`，Linux 使用安装目录中的 `runtime`。源码环境在仓库根执行 `bun tools/build-host.cts`，将 `& $cli package` 替换为 `bun tools/manage-packages.cts`。相对文件参数按当前工作目录解析。含空格的参数整体加引号。

```powershell
$cli = 'C:\Apps\Desket\runtime.exe'
& $cli package help
& $cli package init-character --directory=mira --id=example.mira --name=米拉 --image=standing.png --collection=example.harbor --publisher-id=example.studio
& $cli package init-collection --directory=harbor --id=example.harbor --name=海港 --members=example.mira --publisher-id=example.studio
& $cli package check --project=mira/project.json
& $cli package pack --project=mira/project.json --output=out/mira-1.0.0.petpkg --preset=balanced
& $cli package verify --archive=out/mira-1.0.0.petpkg
& $cli package check --project=harbor/project.json
& $cli package pack --project=harbor/project.json --output=out/harbor-1.0.0.petpkg
& $cli package verify --archive=out/harbor-1.0.0.petpkg
& $cli package unpack --archive=out/mira-1.0.0.petpkg --directory=mira-edit
```

角色包默认使用 `--preset=balanced`，身体立绘采用 WebP Q95，五官与配饰采用无损编码。`--preset=lossless` 以可见像素保真为先，两种预设都在发布副本内合并重复素材并保留画布坐标。`--preset=original` 逐文件保留原始工程内容。作者工程保存 PNG 原图，已发布的 WebP 在再次打包时直接复用。交付记录包含 `archiveBytes` 和所选预设，画质变化随新的包版本发布。

`init-*` 和 `unpack` 使用新目录。新建工程默认发布者为 `local.content`，版本为 `1.0.0`，许可为 `All rights reserved`，作者可按实际授权修改。`unpack` 验证归档并保留原版本、身份和内容，新工程可以直接在角色编辑器继续调整。签名包解包和验包时添加 `--publisher=publisher.json`，文件中提供 `publisherId`、`keyId` 和 Ed25519 公钥 `publicKey`。签名制包时添加 `--key=外部私钥路径 --key-id=密钥ID`，加密 PKCS#8 私钥同时添加 `--key-unlock=独立解锁文件`，每次发布重新签名。

命令成功时退出码为 0，标准输出为 JSON。`check` 生成索引并检查工程和内容引用，角色返回 `content.states[].optionalMissing`，空缺代表可补绘的分层素材。集合返回成员、入口和场景 ID。`pack` 生成新归档和旁置 `.sha256`，`verify` 复核归档结构、文件摘要和签名状态。成功交付时两次返回的 `contentHash` 和 `archiveHash` 分别相同。接收端按实际安装环境检查兼容范围、依赖和授权。

命令失败时退出码为 1，标准错误输出 JSON。`pkg-cli-arguments` 对照 `help` 核对必填参数，`pkg-content-identity` 核对角色内外 ID 和版本，`pkg-collection-scenes` 按 `message` 检查场景字段和素材路径，`pkg-output-exists` 选择新的版本化输出名，`pkg-untrusted-publisher` 核对发布者与公钥描述。
