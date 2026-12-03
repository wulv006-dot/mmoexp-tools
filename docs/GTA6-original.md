# GTA VI Tools &amp; Map — 独立部署包

纯静态的 GTA VI 互动地图站点，解压后直接丢到任意网站目录即可运行。不依赖后端、数据库、构建工具，也没有任何站内跳转或外部 CDN。

- 打包时间：2026-12-02
- 状态：**独立版**（已移除「← Tools hub」入口，页面自成一页）
- 内容：互动地图 6,647 点位 / 119 分类、车辆库 599、武器库 207、100% 成就清单 35 项
- 体积：解压约 38 MB（瓦片 22 MB），zip 33.6 MB
- 文件数：7,040

---

## 一、部署（2 步）

1. 把 `gta6-map-kit/` 整个目录上传到网站任意位置，例如 `https://你的站/gta6/`。
2. 访问 `https://你的站/gta6/index.html`。

`index.html` 与 `工具页.html` 内容完全相同（后者是原始中文文件名，部分服务器/编辑器处理中文路径更麻烦，**建议只用 `index.html`**）。

**必须走 http(s)**。直接双击 `file://` 打开时，部分浏览器会拦截地图瓦片与字体。

无需改任何代码即可访问。想调整分享地址、恢复返回按钮，见第三节。

## 二、独立版做了什么

| 项目 | 独立版行为 |
|---|---|
| 顶部「← Tools hub」 | **已隐藏**（不会指向别人站上的不存在页面） |
| 顶部 Share 按钮 | 复制**当前页面地址**（不带任何 query），手机端可调系统分享 |
| 站内跳转 | 无。全站只有这一页，其余都是锚点/前端切换 |
| 外部依赖 | 无。Leaflet、字体、图标、图片、瓦片全部本地自带 |

页内会跳到外部的只有两处，都与站点无关、删掉不影响使用：
- 资讯版块的新闻标题（指向 pushsquare / IGN / GameSpot 等原文）
- 右下角 Discord 邀请链接

## 三、想改的地方

配置都放在 `index.html` 的 `<head>` 里，这一段就是：

```html
<script>
window.GTA6_EMBED={standalone:true};   // false 或删掉 → 重新显示「← Tools hub」
window.GTA6_SHARE={code:""};          // 分享地址的规则，见下
</script>
```

**分享地址三种配法**

```js
window.GTA6_SHARE={base:"https://your-site.com/gta6/", code:""};     // 固定地址
window.GTA6_SHARE={code:"ABC123"};                                    // 当前地址 + ?sharecode=ABC123
window.GTA6_SHARE={code:""};                                          // 当前地址（默认）
```

**其他常见改动**

| 需求 | 改哪里 |
|---|---|
| 改标题 / 品牌名 | `index.html` 里 `data-i="brand"` 的文本，及字典里的 `brand` |
| 改配色 | `:root` 里的 `--accent` `--neon` `--sun` 等变量 |
| 换在线瓦片 | 改 `data/gta6_gtab.js` 里的 `MAP.tilePath`，之后可删 `assets/gta6tiles_gtab`（省 22 MB） |
| 改点位 | `data/gta6_gtab.js` 的 `points` 数组：`id / x / y / ne(名称) / de(描述) / ci(分类) / u(来源页)` |
| 去掉资讯版块 | 删 `data/live.js` 的引用与 `#z-news` 节点 |
| 去掉 Discord 浮窗 | 删 `#dcFloat` 节点及 `setDiscord()` 调用 |

## 四、目录结构

```
gta6-map-kit/
├── index.html              入口（推荐）
├── 工具页.html              同上，原始文件名
├── README.md
├── data/                   站点数据（普通 JS 变量，非接口）
│   ├── gta6_gtab.js        地图点位 6,647 / 119 分类 / 瓦片坐标
│   ├── gta6_icons.js       点位图标映射（对应 assets/blips）
│   ├── gta6_vehicles.js    599 辆车（名称、厂商、价格、性能、图片）
│   ├── gta6_weapons.js     207 把武器（五维数值、价格、图片）
│   ├── gta6_checklist.js   100% 清单（35 项，含点位数与权重）
│   └── live.js             资讯条目
└── assets/
    ├── gta6tiles_gtab/     地图底图 6,121 张（z0–z5，22 MB）★必需
    ├── img/                车辆 / 武器图 780 张（11 MB）
    ├── gta6shots/          截图 16 张
    ├── blips/              点位图标 104 个
    ├── leaflet/            Leaflet 1.x
    ├── fonts/anton.woff2   标题字体
    ├── gta6poster-art.webp 首屏海报
    └── gta6-leonida-map.webp  地图封面
```

## 五、功能

- **互动地图**：10 大类 / 119 子类筛选、关键词搜索、点位弹窗、已收集标记（localStorage）、进度统计。
- **车辆库**：按厂商/类型筛选排序，详情含性能条与全部刷新点，可一键定位到地图。
- **武器库**：伤害/精准/操控/射程/综合五维，详情有获取点与地图定位，单点位自动放大到街区级。
- **100% 清单**：35 项按官方权重（剧情 50% / 任务 27% / 探索 20% / 发现 3%）累计，单项可「只显示相关点位」，退出回全量。
- **双语**：默认英文；字典里已有中文文案。
- **响应式**：桌面与手机两套布局，390px 无横向溢出。

## 六、注意事项

- **瓦片体积**：`assets/gta6tiles_gtab` 22 MB，是最大头。建议开 gzip/brotli 与长缓存（`Cache-Control: max-age=31536000`）。
- **图片命名**：`assets/img` 是 `gv###.webp`（车）/ `gw###.webp`（武器），与数据里的 `img` 字段一一对应，改名会导致详情页空图。
- **版权**：页面代码可自由改造；GTA 系列名称、图像、地图素材版权归 Rockstar Games / Take-Two，建议仅作个人或非商业用途。

## 七、验证环境

Chrome / Edge 最新版，1600px 与 390px 两档；无控制台报错、无 4xx 请求。
