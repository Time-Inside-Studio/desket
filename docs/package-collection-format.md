# 角色集合包格式

角色集合包为作品级资源提供稳定身份。角色包通过 `collectionId` 引用集合，集合包负责作品整体关系、世界书、时间线和集合级界面贡献。

## 公共包清单

公共 `.petpkg` 仍由 `manifest.json`、`files.json`、可选 `signature.json` 和 `payload/` 组成。v4 的集合包清单使用以下字段：

```json
{
  "packageFormatVersion": 4,
  "packageType": "collection",
  "packageId": "example.collection",
  "publisherId": "example.author",
  "version": "1.0.0",
  "name": "示例作品",
  "license": "MIT",
  "host": ">=0.4.0-0 <0.5.0",
  "contentKind": "collection",
  "contentManifest": "payload/collection.json",
  "dependencies": []
}
```

集合包的 `packageId` 与 `collectionId` 可以相同，也可以使用不同的发布身份。运行时以内容清单中的 `collectionId` 作为作品稳定身份。
`collectionId` 可以是 `jurodo` 这样的单段 ID，也可以是 `example.collection` 这样的多段 ID。

## 内容清单

`payload/collection.json` 保存集合元数据和各级资源入口：

```json
{
  "format": "desket-collection-package",
  "version": 1,
  "collectionId": "example.collection",
  "name": "示例作品",
  "description": "作品整体设定和界面资源",
  "members": [
    {
      "characterId": "example.character",
      "entityId": "example.protagonist",
      "displayName": "示例角色"
    }
  ],
  "entrypoints": {
    "relations": "payload/relations.json",
    "worldbook": "payload/worldbook.json",
    "timeline": "payload/timeline.json",
    "theme": "payload/theme.json",
    "ui": "payload/ui.json",
    "scenes": "payload/scenes.json"
  }
}
```

集合文档使用相同的 `collectionId`。`theme` 和 `ui` 可以额外声明 `scope.collectionId`。

### 人物关系

启用集合包后，人物关系网读取同一集合的 `entrypoints.relations`。文档包含 `collectionId`、`nodes` 和 `edges`，可选的 `sources` 用于存放引文。

```json
{
  "collectionId": "example.collection",
  "nodes": [
    { "id": "host", "name": "主人", "entityId": "example.protagonist" },
    { "id": "guest", "name": "来客" }
  ],
  "edges": [
    { "id": "friends", "source": "host", "target": "guest", "label": "朋友", "text": "相识于码头", "sourceIds": ["intro"] }
  ],
  "sources": { "intro": { "title": "介绍", "text": "两人在码头相识。" } }
}
```

节点的 `id` 用于文档内引用。可选的 `entityId` 或 `characterId` 用于合并同一集合里的角色身份，`role` 用于显示身份说明。关系的 `source` 和 `target` 填节点 ID，`sourceIds` 填 `sources` 中的条目 ID。`spoiler: true` 的关系随剧透资料显示。来自集合包和角色包的关系声明可并列查看，本地修订在载入时应用。

### 共享场景

`scenes` 是可选入口，采用 `desket-collection-scenes` 格式。它提供作品共享的场景目录、背景、前景、道具、对白框、姓名牌和音频。角色包提供人物立绘、表情、动作帧、语音和角色卡。

```json
{
  "format": "desket-collection-scenes",
  "version": 1,
  "collectionId": "example.collection",
  "scenes": [
    {
      "id": "break",
      "group": "工地与公司",
      "name": "工地休息室 · 雨天",
      "opening": "雨天的休息室，桌上有刚泡好的茶",
      "scenery": {
        "background": "payload/scenes/break/background.jpg",
        "tables": "payload/scenes/break/tables.png",
        "tea": "payload/scenes/break/tea.png",
        "food": "payload/scenes/break/food.png",
        "ambient": "payload/scenes/break/rain.ogg",
        "dialogue": {
          "frame": "payload/scenes/ui/dialogue-frame.png",
          "nameplate": "payload/scenes/ui/dialogue-nameplate.png"
        }
      }
    }
  ]
}
```

每个场景声明一张背景图，可选声明 `tables`（前景）、`tea`、`food`、`dialogue`、`music` 和 `ambient`。对白框与姓名牌成对提供。图片支持 PNG、JPEG、WebP、GIF，音频支持 OGG、WAV、MP3。路径从包根起算，素材随集合包归档。

单人情景窗口与多人舞台共用集合的自由聊天场景及其素材。单人专属地点由[角色包的场景目录](character-pack-format.md#角色专属情景)提供，固定剧本在多人舞台播放。

可选的 `layout.seats` 为 2–5 名角色指定站位。每项填写 `characterId`、`center`（水平中心）、`floor`（脚底纵坐标）、`height`（显示高度）和 `stance`（`standing` 或 `sitting`）。坐标按 1920 × 1080 画布填写。省略站位时，舞台为 2–3 名角色自动排位。`layout.beatsPerRound` 可设置每轮 1–3 段发言。

自动排位可通过 `layout.formation` 指定。`start` 和 `end` 为水平排位区间，`floor`、`height` 和 `stance` 与固定站位使用相同的坐标和取值。舞台在该区间内为参演角色均匀分配位置，显式 `seats` 优先。自由聊天时，拖动的偏移按场景和角色记忆，可恢复到包内站位。

#### 场景界面布局

在场景目录根级声明 `presentation` 可为该包的场景指定默认界面。场景对象内的 `presentation` 按字段覆盖默认值，`dialogue` 和 `composer` 的子字段也分别继承。单人和多人窗口使用相同的布局配置，角色专属场景目录也支持这些字段。

场景目录根级的 `dialogue` 可以声明共享对白框与姓名牌路径，格式同 `scenery.dialogue`。集合成员的角色专属场景也继承这套素材及 `presentation`，角色包与场景各自声明的字段优先。

```json
{
  "presentation": {
    "canvas": [1920, 1080],
    "portrait": [27, 5, 46, 95],
    "dialogue": {
      "style": "panel",
      "bounds": [4, 74, 92, 22],
      "nameplate": [2, -24, 28, 30],
      "text": [5, 10, 82, 78]
    },
    "composer": { "edge": "bottom", "width": 68 }
  }
}
```

- `canvas` 为参考宽高，默认为 `[1920, 1080]`。宽高各为 320–4096 的整数，宽高比为 9:16 至 32:10。窗口缩放时，舞台按此比例整体缩放。多人站位仍按 1920 × 1080 坐标填写，运行时映射到舞台。
- `portrait` 和 `dialogue.bounds` 按 `[横坐标, 纵坐标, 宽度, 高度]` 填写百分比，原点在画布左上角。`portrait` 控制单人立绘区域，`dialogue.bounds` 控制对白框区域。
- `dialogue.nameplate` 和 `dialogue.text` 使用相同的百分比格式，原点在对白框左上角。姓名牌的横纵坐标支持 −100 至 100，可以放在对白框上方。`dialogue.style` 提供 `panel` 和 `fence` 两种内置样式。场景提供 `scenery.dialogue.frame` 和 `scenery.dialogue.nameplate` 时，窗口使用包内图片。
- 输入框停靠在画布右侧。`composer.edge` 取 `top` 或 `bottom`，`composer.width` 为 35–100 的画布宽度百分比，实际宽度受控件最大宽度限制。默认停在对白区上方。既有包的 `composer.align` 字段仍可读取。

集合场景目录根级的 `rolePortraits` 可为角色专属场景设置独立立绘区域，格式为 `{ "角色 ID": { "场景 ID": [横坐标, 纵坐标, 宽度, 高度] } }`。取值为画布百分比，与 `presentation.portrait` 一致。角色场景自身声明的 `portrait` 优先。

### 固定剧本

在场景对象中加入 `script` 数组即可进入剧本演出模式。数组顺序决定播放顺序，每项填写 `speaker` 和至少一项 `text`（台词）或 `action`（动作描述）。角色选择包含全部发言角色。剧本可包含 1–80 段，台词和动作描述各限 500 字。

```json
{
  "script": [
    { "speaker": "example.host", "text": "茶已经泡好了。", "stance": "standing", "camera": "wide" },
    {
      "speaker": "example.guest",
      "text": "谢谢，正好想休息一下。",
      "action": "尝了一口点心",
      "motion": "eat",
      "emotion": "amused",
      "camera": "speaker",
      "waitFor": "continue"
    }
  ]
}
```

- `motion` 支持 `none`、`nod` 和 `eat`。咀嚼使用角色包的 `eat` 嘴型帧。
- `emotion` 使用角色表现的情绪标识，例如 `neutral`、`amused`。 `stance` 支持 `standing` 和 `sitting`。
- `camera` 支持 `wide`（全景）和 `speaker`（发言角色近景）。
- `voice` 引用该发言角色在角色包 `presentation.stageVoices` 中声明的语音 ID。例如 `voice: "greeting"` 对应 `"stageVoices": {"greeting": "voice/greeting.ogg"}`。剪辑支持 OGG、WAV 和 MP3，字幕按剧本台词推进。
- `waitFor: "continue"` 在本段开始前等待玩家确认。其他段落在前一段展示完毕后自动播放。演出结束时通过舞台按钮返回。

带 `script` 的场景直接播放包内剧本。只有 `scenery` 和 `layout` 的场景可以用于模型驱动的自由聊天。

### 桌宠和角色窗口主题

`entrypoints.theme` 指向完整的 `pet-ui-theme` 文档，填写同一 `collectionId` 和 `scope.collectionId`。集合主题的字体、配色和组件样式用于桌面气泡及独立情景互动窗口。角色主题可覆盖这些窗口的配色、字体和组件样式。桌宠右键菜单使用系统原生样式，徽章快捷菜单由原生界面绘制。

可通过 `desktop.badge` 引用主题 `assets` 中的 PNG、JPEG 或 WebP 静态图片 ID，作为集合角色共享的快捷菜单徽章。`desktop.actions` 可按 `feed`、`rest`、`wake`、`chat` 和 `hide` 映射到同一 `assets` 中的图片 ID。`assets.*.file` 相对于包内的 `payload/` 目录。徽章和每个操作图标均依次尝试角色包、当前集合主题和平台默认样式。

## 与角色包的关系

- 角色包保存角色自身的身份、人设、局部关系和角色美术资源。
- 集合包保存作品整体的关系、世界书、时间线和集合级界面资源。
- 用户编辑的关系覆盖、聊天、记忆和事件状态进入本地数据库。
- 角色包可在集合包缺席时使用平台默认主题和空集合资料。

集合包可以独立升级。角色包版本升级时，集合包仍通过稳定 `collectionId` 关联。
