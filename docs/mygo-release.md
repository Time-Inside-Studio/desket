# Desket 桌面发布

## Windows 安装包

```powershell
bun run build:mygo:portable dist/mygo-release/windows-x64
$env:MAKENSIS = 'C:\Program Files (x86)\NSIS\makensis.exe'
bun run build:mygo:installer dist/mygo-release/windows-x64
```

`MAKENSIS` 可指向 NSIS 3.11 的编译器，默认从 PATH 查找 `makensis.exe`。安装包构建器接受第二个参数来指定输出文件。便携构建随目标系统和架构发布，JS 依赖、第三方许可声明、QuickJS WASM 和 Koffi 原生模块位于 `dist/vendor`。

安装器将程序放在 `%LOCALAPPDATA%\Programs\Desket`，并添加开始菜单快捷方式和 Windows 应用卸载入口。卸载器按安装包清单清理程序文件、快捷方式和卸载登记。用户的 `%APPDATA%\Desket\profile-v4` 档案独立保存。

## Windows 启动基线

在 Windows 10.0.26300 x64、AMD Ryzen 7 9700X 上，以 `46d631d` 为基准构建原便携版与瘦身版。交替运行两轮，每轮五次，每次启用独立的空档案。窗口指标从启动 Go 进程计至检测到可见的管理窗口，包含系统 WebView 初始化时间。操作系统文件缓存沿用日常桌面环境。

| 指标 | 原便携版 | 瘦身版 |
| --- | ---: | ---: |
| 发布文件数 | 2,016 | 610 |
| 发布目录体积 | 185.2 MiB | 149.3 MiB |
| 管理窗口可见中位数，10 次 | 700 ms | 727 ms |
| 管理窗口可见范围 | 641–6,820 ms | 618–1,323 ms |
| Bun 业务进程准备完成中位数，5 次 | 263 ms | 232 ms |
| 样例角色 ready 中位数，5 次 | 193 ms | 186 ms |

业务进程和样例角色指标来自 RPC 测试，角色计时从已安装样例角色收到启动请求开始。真实窗口的中位数接近，慢启动样本在两轮之间有波动。最终便携版加入本文后共有 611 个文件，Setup.exe 约 53.0 MiB。

```powershell
./tools/measure-mygo-startup.ps1 -AppDirectory dist/mygo-release/windows-x64 -Runs 5
bun tools/verify-mygo-runtime.ts dist/mygo-release/windows-x64 docs/package-examples/character/payload --runs=5
```
