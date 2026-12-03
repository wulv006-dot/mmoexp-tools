# MMOEXP Tools — 接管基线候选库

本库不含 tools-router 与 app/web 的上游源码，不能从本库重建完整工具站；尚未完成完整备份或恢复演练。

这是 2026-12-03 的部署观测基线，包含可编辑静态文本、历史首页快照、公开资产指纹和维护说明。GitHub 远端尚未创建，生产未由本库部署。

- snapshot/static：现行静态 HTML/JS/CSS/JSON 和许可证文本。媒体依赖仅登记指纹，不能当作完整离线网站运行。
- snapshot/entry/index.html：配置指定的首页源文件；运行时响应与源文件不必相同。
- provenance：历史首页文件；目录名不是已核部署历史，不补造历史提交。
- manifests：公开资产树与 router 的指纹，精确覆盖及排除项见 JSON。
- deploy：未激活的结构模板，不是完整生产配置，不可直接安装。
- HANDOVER.md 和 docs/RUNBOOK.md：交接缺口及维护边界。

冻结 router 二进制和 app/web 编译产物。拿到可核对的源码和构建方式后，再开展核心功能修改。静态文本修改也须先确认引用、依赖、备份与发布范围。

离线验证命令：python tools/verify_baseline.py 。它核对快照完整性及常见凭据模式，不是完整安全审计。

183 全机盘点及内部证据存于仓库外的 ../internal-evidence，不随本库分享。
