# 第三方许可工程审计

本记录对应桌面候选构建 0.1.4-dev-1879a71，审计输入为 Windows x64 便携目录及其 dist/vendor 清单

## 审计范围

- JS 依赖来自 dist/vendor/notices.json，逐项记录包名、版本、许可标识和随附声明原文摘要
- Go 工具链和模块来自 dist/vendor/native-notices.json，逐项记录版本与许可证文件
- Bun 1.4.4 的上游声明来自 dist/vendor/bun-license.md 和 dist/vendor/bun-runtime.json
- Bun 静态组件来自 dist/vendor/bun-static-components.json，审计工具核对源码链接、许可证链接和响应摘要

## 审计入口

~~~powershell
bun tools/audit-third-party-licenses.ts --package=dist/mygo-release/windows-x64 --out=docs/compliance/third-party-license-audit.json
~~~

审计结果以 JSON 形式保存，包含构建版本、上游提交、链接状态、响应摘要和逐项工程复核状态。engineering-verified 表示源码和许可证链接均可访问，并且发行版清单已提供声明原文。needs-source-material 表示需要补充上游许可证原文或固定源码材料后再次核对

## 发布记录

JS 依赖声明、Go 依赖声明、Bun 许可证原文和静态组件清单已经随 Windows 便携包生成。正式发布记录继续保存审计 JSON、最终安装包摘要和审核人签名，便于按候选版本追溯输入与结论
