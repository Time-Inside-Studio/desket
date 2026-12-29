# 自建会合中继与常驻节点

同网设备直接在「设备同步」中扫码。跨网时可选公网直连或加密中继。错时同步需要一台常驻的可信设备。两种服务可分别部署。

## 公网直连

在桌面端「网络与高级设置」填写本机公网地址，例如 sync.example.org:39761。将外部 TCP 39761、39763 或 443 透传至设备监听端口。支持 NAT-PMP 的路由器可以勾选「允许路由器自动映射同步端口」。Linux 节点通过 ip route 读取默认网关。映射成功后页面显示分配的地址。双层 NAT、运营商共享地址或入站防火墙限制时可使用中继。

## 会合与加密中继

1. 将 relay.example.org 和 *.relay.example.org 解析到公网主机，为主机名配置系统信任的 PEM 证书链和私钥。域名上限为 54 个 ASCII 字符。
2. 在仓库根目录执行以下命令。服务账号需要证书读取权限和 TCP 443 监听权限。上游负载均衡使用原始 TCP 透传。设备注册和访问流量需到达同一个服务进程。

    ~~~sh
    go build -o ./desket-relay ./cmd/desket-relay
    ./desket-relay -listen :443 -host relay.example.org -cert ./secrets/fullchain.pem -key ./secrets/server.pem
    ~~~

3. 在各端设备同步中选择自动连接，填写同一中继域名并保存。桌面端显示就绪后生成完整邀请，在另一网络扫码。直连受限时，发起连接的设备显示「加密中继」。证书更新后重启中继进程，客户端会重新注册。

中继根据证书分配临时路由，空闲注册保留 45 秒，每个标识最多 6 条。设备之间通过固定证书的 TLS 交换授权数据。中继允许持有自签设备证书的客户端注册。部署者可通过网络访问规则、带宽配额与连接限额管理资源。

## Linux 或 NAS 常驻节点

准备 Bun 和当前仓库依赖。将资料目录置于持久卷，限制访问权限。节点作为设备组成员读取和保存授权内容，使用独立的 32 字节随机密钥加密本地配对凭据。资料卷与密钥分开备份，恢复时配套挂载。首次启动时执行一次密钥生成命令。

~~~sh
bun install --frozen-lockfile
bun tools/build-host.cts
mkdir -p ./secrets ./state
umask 077
bun -e 'require("node:fs").writeFileSync("./secrets/node.key",require("node:crypto").randomBytes(32),{flag:"wx",mode:0o600})'
export DESKET_NODE_ROOT=./state
export DESKET_NODE_SECRET=./secrets/node.key
export DESKET_RELAY_HOST=relay.example.org
bun tools/sync-node.ts --invite
~~~

在受保护的终端读取 ./state/invitation.txt，在客户端粘贴完整邀请并确认范围。邀请在使用或过期后清理。Linux 向节点进程发送 SIGUSR1 可再生成邀请。常规启动执行 bun tools/sync-node.ts，使用主机网络和进程管理器持续运行。停止时发送 SIGTERM。每份资料目录由一个进程持有。

可选环境变量如下。

- DESKET_RELAY_HOST 提供会合主机名。局域网运行时留空。
- DESKET_PUBLIC_ENDPOINT 指定公网地址，例如 sync.example.org:39761。DESKET_NAT_PMP 取 1 时开启自动映射。
- DESKET_NODE_SCOPES 采用逗号分隔。默认启用 characters、collections、preferences、wardrobe、care、events、messages、groups、summaries、memories、worldbook。额外加入 model 时同步范围包含模型配置与凭据。

验收时让设备 A 修改测试资料，等到同步成功后退出。重启节点并连接设备 B，确认相应资料与 A 一致。设备同时离线时，本地变更在下一次与节点连通后发出。
