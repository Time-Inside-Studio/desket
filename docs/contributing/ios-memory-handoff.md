# Pocket iOS 角色手记交接

Mac Agent 在 `desket-pocket-apple` 接入 SwiftUI、模型请求、会话管理和设备同步。以 Android 的宿主脚本、测试和中文资源为对照，沿用 Core 的分类、去重、时效、召回与遗忘规则。先读 iOS 的 `README.md`、`docs/contributing/README.md`，以及 Core 的 `dev-specs/` 下的概念、设置结构和无障碍规范。

## 准备运行时

将 `desket-public` 和 `desket-pocket-android` 放在 iOS 仓库同级。本轮 Core 提交为 `e98873104fec70ecc0060947cd40869978066abd`。以 Android 的 `vendor.json` 中的 `coreCommit`、`desktopCommit` 和 `coreSha256` 核对对应版本。以下命令从 iOS 仓库根目录运行。

```bash
export DESKET_DESKTOP="../desket-public"
export DESKET_ANDROID="../desket-pocket-android"
assets="$DESKET_ANDROID/app/src/main/assets"
cat "$assets/vendor.json"
core_sha=$(plutil -extract coreSha256 raw -o - "$assets/vendor.json")
printf '%s  %s\n' "$core_sha" "$assets/desket-core.js" | shasum -a 256 -c - || exit 1
printf '%s  %s\n' 'f5475318ee2859134621cca15fb9d5bc1cbeb1e1031e68abe2aa93f746c3c38b' "$assets/pocket-host.js" | shasum -a 256 -c - || exit 1
for file in desket-core.js pocket-host.js vendor.json; do
  cp "$assets/$file" "desket-pocket-apple/Runtime/$file"
  cmp "$assets/$file" "desket-pocket-apple/Runtime/$file" || exit 1
done
```

Core 打包时生成的内部变量名包含临时目录标识，每次构建以同批次的 `vendor.json` 为摘要来源。也可从对应版本的 Android APK 中提取 `assets/` 下这三份文件。`Tests/run.sh` 会逐字节比对 Android 工作区的同名文件。Swift 从 `PocketCore.call` 的结果刷新视图，并沿用现有存档流程。

## P0 会话、权限和设备同步

Swift 路径相对于 `desket-pocket-apple/`，Kotlin 路径相对于 `app/src/main/java/app/desket/pocket/`。

1. 在 `Editors.swift` 的会话编辑器提供「顺延」「独立」「互通」，分别传 `timeline`、`isolated`、`global`。以 `session.create({title, memoryPolicy: "isolated"})` 新建「临时对话」。提示「独立会话保留聊天记录，暂停读取和写入长期记忆」。切换到独立时宿主清理该会话待整理消息。删除确认框增加默认关闭的「同时忘记这个会话产生的长期记忆」，提交 `session.delete({id, forget})`。参考 `PocketEditors.kt`。
2. 角色手记的开关从 `view.memorySettings` 读取，每次向 `memory.settings` 提交本次变更字段。使用角色自己的设置，服务地址和整理模型取自已保存的连接。

   | 控件 | 读取字段 | 提交字段 | 行为 |
   | --- | --- | --- | --- |
   | 使用长期记忆 | `useMemories` | `useMemories` | 默认开启，相关记忆会发给聊天模型 |
   | 自动记录长期记忆 | `automatic` | `enabled` | 默认开启，授权后每 6 条符合条件的用户消息处理一批 |
   | 允许在线整理 | `allowOnline` | `allowOnline` | 默认关闭，`available` 为真时可授权，展示服务、模型、发送范围和可能的费用 |
   | 在对话中提示记忆变化 | `notices` | `notices` | 默认开启，展示最近一次可撤销的变化 |

3. 在 `Pocket.swift` 的 `command`、`postChatHooks` 和模型保存及同步入口，将已保存连接通过 `model.settings` 传给前台角色和纯聊天角色。关闭自动记录或在线整理后清空队列。服务地址或整理模型变化后重新授权。由 `due` 触发 `memory.extract`，提交前复核角色、会话、忙碌状态和 `due`。用 `pending`、`paused` 展示剩余条数和「重试」。
4. 在 `ModelService.swift` 的 `request` 中，为 `memory.extract` 和 `memory.remember` 核对已保存连接处于启用状态、服务地址与当前运行时一致、整理模型与请求体的 `model` 相同。仅在宿主返回 `transport` 时发起请求。切换角色或服务时取消旧任务，写回前核对运行时身份与会话。参考 `CoreBridge.kt`、`ModelConnection.kt` 和 `PocketViewModel.kt`。
5. 在 `Runtime/PocketSync.swift` 的 `isBlank`、`itemTime`、`merge` 和同步方向选择处对齐 `PocketSync.kt`。记忆快照为 `{rows, deletedIds?}`，两者均空时视为空。两侧删除 ID 取并集、去重、排序，先移除对应条目，再按 1000 条上限裁剪并按 ID 排序。单向覆盖将丢失本地或对端删除记录时也走合并。冲突时间识别毫秒字段 `updated` 和 `created`。
6. 在 `Pocket.swift` 的 `syncTriggeringCommands` 加入 `memory.undo` 和 `session.delete`。对齐 `PocketSyncSchedule.kt`，覆盖纯聊天角色的写入同步。消息同步透传 `info.memoryPolicy`、可选的 `timelineId` 和 `timelineOrder`。记忆同步透传 `origin`、`sources`、`kind`、`expiresAt`、`supersedes`、`retired` 和 `confirmed`。待确认候选、在线授权和待整理队列保存在本机。

## P1 手记管理与聊天反馈

- `Editors.swift` 的 Records 使用 `memory.list({query, section, page})`。显示 `view.memories`，读取 `memorySettings.{query,section,page,pages,total}`。每页 50 条，页码从 0 开始，切换查询和分组回到第 0 页。展示正文、来源会话标题 `source`、时间及状态。来源缺失时根据记录显示「手动添加」或「来源会话已移除」。
- 新增调用 `memory.add({text,pinned})`，正文 1–600 字。编辑调用 `memory.update({id,text,pinned})`。「确认记住」提交 `memory.update({id,text})` 并保留置顶状态。删除调用 `memory.delete({id})`。提交失败保留输入并提供重试。
- `Conversation.swift` 对顺延和互通会话的本人消息，在 `allowOnline` 为真时展示「记住」，确认后调用 `memory.remember({sessionId,sourceId})`。直接发送「记住：我喜欢红茶」「忘记：我喜欢红茶」「你还记得我什么吗」走宿主本地命令。本地结果也走 `publish` 和输入清理流程。
- `memorySettings.change` 存在时，按 `review`、`updated`、普通新增的顺序展示「有一条记忆等待你确认」「已更新角色手记」「已记入角色手记」。撤销调用 `memory.undo({id})`。由宿主最新返回值决定按钮可用性。参考 `PocketScreen.kt` 和 `app/src/main/res/values/strings.xml`。

## P2 角色手记与共同经历

在 `Pocket.swift`、`Home.swift`、`ContentView.swift` 和 `Companion.swift` 核对入口。按宿主的 `group` 展示分组。全部传空字符串，其余传 `about` 关于我、`recent` 最近在意、`together` 我们的回忆、`relationship` 关系与边界、`review` 待确认、`history` 历史。

`GroupChats.swift` 沿用用户确认后的 `group.remember`，保留来源标识与目标角色。Core 按正文、主题、概念关联与置顶排序。情绪默认 2 天、阶段 30 天、事件 7 天，从来源消息时间起算。过期内容进入历史，置顶可继续召回。更新保留旧值，撤销新值可恢复旧值。旧存档缺少来源时沿用兼容行为。

## 验收与交付

在桌面仓安装依赖并执行 `bun tools/build-host.cts`。在 Android 仓执行 `bun test tools/pocket-host.test.ts`，对照其中的角色手记用例扩展 iOS 的 `Tests/main.swift` 和 `Tests/Loopback.swift`。在已设置上述环境变量的终端返回 iOS 根目录执行以下命令。

```bash
./Tests/run.sh
xcodebuild -project desket-pocket-apple.xcodeproj -scheme desket-pocket-apple -destination 'generic/platform=iOS Simulator' build
```

| 场景 | 预期结果 |
| --- | --- |
| 首次使用、在线授权、变更服务、关闭授权 | 默认可手动记录，授权后第 6 条符合条件的消息触发整理，撤回后队列为空 |
| 先后两个会话、另一条时间线、独立与互通 | 早期会话只读允许范围，互通可读后续记录，独立对话保留聊天记录且长期记忆读写为零 |
| 敏感候选、编辑、确认、撤销 | 确认前仅在本机待确认中出现，确认后可召回并同步，旧撤销操作给出状态提示 |
| 105 条记录、分组搜索、共同互动、时间推进 | 全部结果分 3 页，重复确认共同互动只产生一条记录，过期项可在历史查看 |
| 删除会话、同主题两条偏好、离线编辑后重连 | 只清理目标来源，其他会话队列与不同偏好保留，重复同步和重启后已删除 ID 持续生效 |
| iPhone、iPad、纯聊天、切换角色和冷启动 | 检查深浅色、大字号、VoiceOver、键盘焦点、存档恢复、旧任务返回及主应用和扩展构建 |

交付时列出变更文件、资源比对结果、自动化结果、模拟器及真机验证范围。使用虚构对话按角色和会话核对结果。
