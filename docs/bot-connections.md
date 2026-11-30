# 机器人连接

在「设置 → 机器人连接」添加连接。在角色设置的「QQ 陪伴」中选择连接、填写目标并保存。启动角色后测试连接，核对机器人和目标，再确认绑定。同一个 QQ 官方 AppID 同时由一个运行角色使用。

## OneBot v11

准备提供 OneBot v11 HTTP API 和 HTTP 上报的外部实现。连接使用本机 HTTP 或远程 HTTPS。将事件上报地址设为 `http://127.0.0.1:3001/onebot/events`，端口与 Desket 设置一致。两端使用同一事件密钥，Desket 通过 `X-Signature` 验证原始请求体的 HMAC-SHA1。测试时核对已登录的机器人账号，确认后收发绑定玩家的私聊。

旧版桥接设置按 OneBot v11 迁移，沿用原有桥接地址、账号、加密凭据和队列。更换桥接或账号后重新测试并确认。原有本地资料保留在原位置，外部实现由使用者部署。

[OneBot v11 标准](https://github.com/botuniverse/onebot-11)

## QQ 官方 Bot

从 QQ 开放平台获取 AppID 和 AppSecret，按应用权限设置沙箱测试账号、群或频道。应用要求 IP 白名单时，在开放平台登记出口 IP。

| 场景 | 目标值 | 收发范围 | Desket 回复窗口 |
| --- | --- | --- | --- |
| QQ 单聊 | 同一 AppID 的 `author.user_openid` | 文本、入站图片及手动媒体回复 | 60 分钟 |
| QQ 群聊 | `group_openid` | 群内 @ Bot 消息及手动媒体回复 | 5 分钟 |
| QQ 频道 | `channel_id` | 频道内 @ Bot 消息和文本回复 | 5 分钟 |
| 频道私信 | 私信事件的 `guild_id` | 指定私信会话的文本收发 | 5 分钟 |

从同一 AppID 的测试事件取得目标值。连接测试校验应用凭据的网关访问能力，绑定后通过实际消息核对目标和收发权限。Desket 使用 WebSocket 接收事件，以原始消息 ID 回复。群聊、频道和频道私信使用当前消息生成回复，省略个人聊天历史、记忆、备注和世界书。入站图片经 QQ HTTPS 域名校验，由启用视觉能力的模型处理。

从角色设置选择「回复媒体」，以手动选择的本机文件回复最近一条有效的单聊或群聊消息。图片、MP4 视频、SILK 语音和通用文件使用 QQ 对应媒体类型，单文件上限为 4 MiB。实际格式和投递受平台权限约束。发送记录保留官方错误码。投递结果不确定时，可在 QQ 侧核对。超时后通过新消息取得回复上下文。主动提醒可使用桌面或支持主动投递的 OneBot 连接。

AppSecret 在本机使用系统加密存储。备份恢复清除旧回复上下文，后续消息使用恢复后收到的上下文。

[QQ 开放平台](https://q.qq.com/) · [官方消息 API](https://github.com/tencent-connect/bot-docs/blob/main/docs/develop/api-v2/server-inter/message/send-receive/send.md) · [腾讯 SDK](https://github.com/tencent-connect/qqbot-nodejs)
