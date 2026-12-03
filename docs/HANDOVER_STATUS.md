# 当前接管状态 — 2026-12-03

仓库： https://github.com/wulv006-dot/mmoexp-tools ，公开（按用户 2026-12-03 最新授权），owner wulv006-dot。协作者沿用FS-Workbench：liu123-boy、dachao1997、wulyu006-debug，write邀请已发出，接受状态以GitHub为准。

用户提供MMOEXP-Tools-20261203.zip后，原“核心源码缺失”的结论已更新。已接收8736个文件，包括Go源码、Vue/TypeScript源码、锁文件、两套前端入口、静态媒体、Linux运行程序及生产清单。根 README 为当前项目入口；交接包原 README 保存在 provenance/source-package-README.md，历史取证只存 provenance。

## 已验证
- 原包hash：33df1b71b47f80ccd30bd3d7a075270a1af0a440d00fadbba54c31a84275d701。
- 8636个可映射公开部署文件与183已有取证全部相同，0差异；router也完全相同。
- 冻结router SHA256：14b821197f2bbd6314530895499e78e6cea7b790b444047402ae8ec5c6176766。
- runtime/PRODUCTION.sha256共8638项，全部本地校验通过。路由种子来自用户包，不代表本次重新核对了生产运行态。
- Node v26.13.1 / npm 11.20.0，按锁文件npm ci（禁安装脚本）完成；公众端和管理端类型检查、Vite构建均通过。字体引用的构建警告对应冻结runtime内资源，不声明浏览器功能已验。
- Go go1.27.4 windows/amd64；CGO_ENABLED=0交叉编译Linux amd64成功。
- 重新构建的公众首页和Go二进制与冻结版本hash不同；管理端index.html相同。不声称从源码逐字节重现线上全部文件。

## 实测失败与未验项
Windows执行go test ./...退出1，service包有以下7个顶层失败用例；api/v1、initialize、router包通过。包内原说明记载4项，当前本机结果多3项静态挂载相关失败，原因尚未确证，不把它们自动归为无害平台差异。
- TestStaticMountServesFilesSafely
- TestStaticMountRewritesRelativeAssets
- TestStaticMountCustomIndexAndContentTypes
- TestManagedDirectProxyKeepsNestedPublicPathAndRewritesResources
- TestRewriteProxyBodyHandlesGzipAndLeavesJSONUntouched
- TestGatewayUsesSeparatePublicAndAdminIndexFiles
- TestRootToolsHubServesPublicIndex

未修改业务代码、未改断言消除失败。完整Docker镜像构建未执行（本机无Docker），Linux运行、动态浏览器流程、主站CDN/代理合同和数据恢复演练未验。

## 维护边界
初次接管建立源码与同版运行文件仓库（随后按用户授权改为公开），不连接部署平台、不配置自动部署、CI secrets或deploy key，不替换183程序/配置/服务，不影响RPG和FS自动化。未纳入生产管理员凭据、数据卷、证书、日志、数据库与内部整机盘点。

先原样入库保留可追溯基线。后续使用源码构建物上线前，须解释并处理测试失败、核对实际功能及备份恢复条件；不能把入库成功等同于生产发布验收。

本次保留原包媒体与15.5MB冻结二进制，以保证原Dockerfile的两个目标及清单输入完整。不使用LFS，不引入新的归档服务；未来版本增长再按实际需要调整。

## 双方复核补充

Neon确认未发现真实凭据；历史Nginx参考源站域名已改为占位名，原件仅保留在内部证据。原包从压缩包重新逐文件导入，没有带入node_modules、dist或本地新编译二进制。

Dockerfile的from-source基底先复制runtime/web，再叠加新构建文件，因此镜像可能包含历史chunk。当前保留原实现并明确登记，未将其称为纯源码干净构建；后续切生产前要核对并处理此构建边界。

## 协作配置更新

开发规则见根 AGENTS.md；本机独立工作区及三种 Agent 入口见 docs/collaboration/WORKFLOW.md；给同事的操作步骤见 COLLEAGUE-GUIDE.md。开发工具 CI 按变更范围验收，不改变上文业务测试与生产未验事实。仓库公开授权不等于素材已取得额外再分发许可；保留包内原第三方许可，未新增开源许可证。
