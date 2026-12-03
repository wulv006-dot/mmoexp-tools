# FC27 体育资料库 schema v1

生产默认目录为 `/srv/mmoexp-sports-library`，可用 `P2_SPORTS_LIBRARY_DIR` 覆盖。赛事中心写入，获准的其他工具通过只读组或只读 mount 消费。父目录允许共享组遍历，新目录继承组，JSON 与图片组只读。消费端不得依赖进程的 SQLite、运行账号或网关。

| 路径 | 数据 |
| --- | --- |
| `leagues/<sport>/<slug>.json` | `source`、`sourceId`、名称、简称、运动、联赛 slug |
| `clubs/teams/<sport>/<sourceId>.json` | ESPN 来源、来源 ID、名称、简称、国家、颜色、别名、原始队徽 URL。源未提供国家时为 null |
| `seasons/<sport>/<slug>/<year>/<YYYYMMDD>.json` | `source`、`season`、`fetchedAt` UTC 时间和 ESPN scoreboard `payload`，含对阵、状态及结果。投产后逐日增量积累 |
| `days/<sport>/<slug>/<YYYYMMDD>.json` | 赛季年份索引。指向该 UTC 日桶的当前赛季快照 |
| `badges/<sport>/<sourceId>.json` | 原始 URL、队伍 ID、扩展名、字节数和 SHA-256 |
| `badges/objects/<sha256>.<extension>` | 对应队徽字节。先读清单，再读文件并校验哈希 |

每份 JSON 含 `schemaVersion: 1`。读取端遇到未知版本应提示不支持。文件先写到同目录临时文件，再原子 rename；跨文件读取可按顺序核对索引与目标。URL 时间桶采用 UTC，可能因赛程调整更新同一天的快照。相同来源 ID 需要连同 sport 和 source 使用。

赛事中心普通 scoreboard 请求可以从资料库暖读并后台刷新，强制刷新和结算继续读取实时来源。每日归档刷新当日、前一日、前七日及次日赛事，补齐已有队伍队徽。抓取失败按 journal 和审计计数补查。缓存按 30 天策略维护，赛季档案持续保留。队徽与快照不随 Git 提交，资料库备份另行保管。
