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
    "ui": "payload/ui.json"
  }
}
```

集合文档使用相同的 `collectionId`。`theme` 和 `ui` 可以声明 `scope.collectionId`，平台据此将贡献限制在当前集合。

## 与角色包的关系

- 角色包保存角色自身的身份、人设、局部关系和角色美术资源。
- 集合包保存作品整体的关系、世界书、时间线和集合级界面资源。
- 用户编辑的关系覆盖、聊天、记忆和事件状态进入本地数据库。
- 角色包可在集合包缺席时使用平台默认主题和空集合资料。

集合包可以独立升级。角色包版本升级时，集合包仍通过稳定 `collectionId` 关联。
