# 来源与可维护性

|分类|对象|处理|
|---|---|---|
|missing_upstream|router、app/web 编译产物|仅指纹；冻结，不能声称可重新构建|
|editable_text|两个静态页与指定首页|从当前部署逐字节读取，逐文件核哈希|
|historical_snapshot|releases 的 index / index.before|仅证明文件存在，不能证明部署日期或作者|
|never_in_git|routes、admin 凭据、env、证书、会话、日志|未复制正文，不入库|

Tools 生产树未找到 .go/.ts/.tsx/.vue/.map、go.mod、package.json 或锁文件。部署机 /opt 无 .git 不等于业务没有上游版本管理。

City vs Paris 本机 v6 交付是来源候选：已记录的 24 文件中 23 个哈希相同，index.html 不同。候选目录不作为生产覆盖来源；具体本机路径留在内部盘点。

index.before.html 的存在提示可能有直接修改产物的历史，这是推断，未验证全部发布过程。当前基线不伪造历史提交。

日期为本次观测时间。二进制、媒体与运行态未备份；哈希可校验，不能恢复内容。
