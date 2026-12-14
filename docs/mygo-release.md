# Desket 桌面发布

## 平台图标

`assets/icon.png` 用于管理界面、托盘和默认桌宠徽章。`assets/icon.ico` 用于 Windows 安装器和应用程序，更新后运行 `go generate ./cmd/desket-go` 同步可执行文件的图标资源。`assets/icon.icns` 用于 macOS 应用包。

## Windows 安装包

```powershell
bun run build:mygo:portable dist/mygo-release/windows-x64
$env:MAKENSIS = 'C:\Program Files (x86)\NSIS\makensis.exe'
bun run build:mygo:installer dist/mygo-release/windows-x64
```

`MAKENSIS` 可指向 NSIS 3.11 的编译器，默认从 PATH 查找 `makensis.exe`。安装包构建器接受第二个参数来指定输出文件。便携构建随目标系统和架构发布，JS 依赖、第三方许可声明、QuickJS WASM 和 Koffi 原生模块位于 `dist/vendor`。

安装器将程序放在 `%LOCALAPPDATA%\Programs\Desket`，并添加开始菜单快捷方式和 Windows 应用卸载入口。卸载器按安装包清单清理程序文件、快捷方式和卸载登记。用户的 `%APPDATA%\Desket\profile-v4` 档案独立保存。

Windows 通知区域的 Desket 图标可重新打开管理窗口。点击管理窗口的关闭按钮会在托盘可用时把应用留在后台，托盘菜单中的「退出」会结束应用。Windows 可将图标收进任务栏的「显示隐藏的图标」菜单。

## Windows 启动基线

在 Windows 10.0.26300 x64、AMD Ryzen 7 9700X 上，以 `46d631d` 为基准构建原便携版与初版瘦身版。交替运行两轮，每轮五次，每次启用独立的空档案。下表的历史窗口指标计至窗口出现。初版瘦身版存在预加载桥接故障，该批窗口耗时仅用于追溯启动过程。操作系统文件缓存沿用日常桌面环境。

| 指标 | 原便携版 | 瘦身版 |
| --- | ---: | ---: |
| 发布文件数 | 2,016 | 610 |
| 发布目录体积 | 185.2 MiB | 149.3 MiB |
| 管理窗口可见中位数，10 次 | 700 ms | 727 ms |
| 管理窗口可见范围 | 641–6,820 ms | 618–1,323 ms |
| Bun 业务进程准备完成中位数，5 次 | 263 ms | 232 ms |
| 样例角色 ready 中位数，5 次 | 193 ms | 186 ms |

业务进程和样例角色指标来自 RPC 测试，角色计时从已安装样例角色收到启动请求开始。最终便携版加入本文后共有 611 个文件，Setup.exe 约 53.0 MiB。

Windows 打包还会以临时空档案启动真实 WebView。验证检查首次数据刷新、管理页标题可见、Windows 托盘注册，以及关闭窗口后托盘继续可用。可用 `--verify-startup --profile-root <空档案的绝对路径>` 单独运行同一项验证，输出从 Go 进程启动到管理页就绪的耗时。

```powershell
./tools/measure-mygo-startup.ps1 -AppDirectory dist/mygo-release/windows-x64 -Runs 5
bun tools/verify-mygo-runtime.ts dist/mygo-release/windows-x64 docs/package-examples/character/payload --runs=5
```
