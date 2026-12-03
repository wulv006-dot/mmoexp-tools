# 当前维护与验收

公开入口 GET https://www.mmoexp.com/tools 。核对200、标题 Game Tool Center | MMOEXP、canonical与工具链接。Cloudflare会注入脚本，不要求公网页面全文hash与本机相等。

本次六个工具路径及两项入口资源GET均200；三个D4路径返回首页壳。所测八个子路径HEAD均500，因此健康核验用GET，同时将HEAD异常留作交接事项。未做动态工具功能验收。

通过本机既有授权通道读取 mmoexp-tools-preview、mmoexp-tools-ingress 的 ActiveState/MainPID/NRestarts/ActiveEnterTimestamp，以及router SHA256。连接材料留原处，不复制入库。

本机 GET http://127.0.0.1:18888/tools；Caddy入口按已有地址带 Host: www.mmoexp.com 。核对状态、标题、链接和响应hash。私有地址和访问材料留在内部运维入口。

修改前确认来源、现行引用、前后差异、媒体依赖、完整备份与授权。router与压缩JS冻结，不覆盖旧目录，不清理历史，不触发交易、发券或业务写入。

本库未建立或执行生产发布流程，没有改变服务或目录布局。完整恢复依赖已验证发布包及兼容运行态备份；当前文本和指纹不足以恢复整站。待源码及备份明确后再实现构建、发布和回滚。
