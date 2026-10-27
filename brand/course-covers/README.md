# 课程封面模板（2026-11 零基础批次）

「图库实拍 + 真字体排版」的封面出图方案。产生的成品是**静态 WebP**，渲染时用到的中文字体
（圆体/楷体/翩翩体/宋体）只在本机出图时使用，不进网页、不构成字体分发。

## 为什么不用 AI 出图

2026-11 之前的封面是外部 AI 工具出的图，**标题直接烘焙在图里**（粗描边中文字），
字体、字距、描边都不受控，和卡片下方的课程名重复，一眼 AI。
新方案把标题从图里拿出来，用真字体排版叠在图上；图源改用 Pexels（商用免费、无需署名）。

## 成品与上线链路

封面**不进 git**（`/public/images/courses/` 在 .gitignore 里，全站 1000+ 张，进仓库会把仓库撑爆）。

1. 出图落到 `public/images/courses/<courseId>.webp`（1440×960，质量 82，单张 17–83KB）
2. 临时把 `courses.cover_url` 指到 `/images/courses/<courseId>.webp`
3. 跑 `npx tsx scripts/upload-covers-oss.ts --apply` —— 它会
   上传到 OSS（对象名带内容哈希 `<courseId>.<sha8>.webp`，URL 版本化、可 immutable 缓存）
   并把 `cover_url` 重写成 `https://cdn.typenow.cn/courses/<courseId>.<sha8>.webp`
4. 该脚本自带 dry-run 与写库前备份（`db-backup/cover-urls-before-oss-*.json`）

所以**封面换图不需要发版**：改的是数据库 + OSS，静态文件不在构建产物里。

## 出图步骤

1. `template.html` 里每张封面是一个 `1440×960` 的 `.cv` 块，`2` 列排布。
2. 用 headless Chrome 以 `2880×6720` 视口截图（`--allow-file-access-from-files`，字体才生效）：
   ```js
   Emulation.setDeviceMetricsOverride({ width: 2880, height: 7000, deviceScaleFactor: 1 })
   Page.captureScreenshot({ clip: { x: 0, y: 0, width: 2880, height: 6720 }, captureBeyondViewport: true })
   ```
3. 按 1440×960 九宫格裁切 → 转 WebP（quality 82）→ 覆盖 `public/images/courses/<courseId>.webp`。

## 图源（Pexels，可商用、无需署名）

| 封面 | photo id | 出处 |
|---|---|---|
| 生活场景常用简单表达 | 36765286 | https://www.pexels.com/photo/36765286/ |
| 零基础英语生活常用表达 | 36729735 | https://www.pexels.com/photo/36729735/ |
| 少儿英语启蒙300句 | 8422132 | https://www.pexels.com/photo/8422132/ |
| 幼儿英语启蒙100句 | 8923081 | https://www.pexels.com/photo/8923081/ |
| 零基础学英语（动物/星期/水果） | 30176144 | https://www.pexels.com/photo/30176144/ |
| 26个英文字母 | 6482218 | https://www.pexels.com/photo/6482218/ |
| 小菜自学英语 | 4145190 | https://www.pexels.com/photo/4145190/ |

## 排版手法（下一批可复用）

圆体撞色 / 楷体+荧光笔+朱红章 / **圆弧排版**（SVG `textPath`）/ 手写体+虚线圆徽 /
**渐变文字**（`background-clip:text`）/ 描边空心字（`-webkit-text-stroke`）/
**竖排**（`writing-mode:vertical-rl`）/ 超大描边数字 / 纸感笔记 / 书封衬线 /
渐变音标 / 彩色网格 / 环形小字（`textPath` 闭环）。

---

# 第二批：实用英语 · 电影与故事（2026-11，59 门）

这一批**全部不用剧照**（电影画面有版权），改成一套「电影感排版系统」：9 种处理按下标轮换，
颜色由 `courseId` 哈希决定，所以同一款式的两张封面也不会撞色。

| 款式 | 做法 |
|---|---|
| `clapper` 场记板 | 顶部斜纹条 + SCENE/TAKE/DIR 场记信息，标题压在暗场里 |
| `credits` 片尾字幕 | 黑底居中衬线，A TYPENOW ORIGINAL / STARRING 分栏 |
| `ticket` 票根 | 左侧竖排 ADMIT ONE + 撕口虚线，右侧奶油票面 |
| `subtitle` 字幕条 | 底部半透明黑条 + 中英字幕标签，上方大字标题 |
| `script` 剧本页 | 米色纸 + `INT. CLASSROOM - NIGHT` + 手写体标题 |
| `vhs` 录像带 | 白标签纸贴条 + `▶ PLAY` + 品牌字体 |
| `spotlight` 放映光束 | 光锥（`clip-path` 梯形 + `blur`）+ 底部彩色光斑 |
| `album` 唱片 | 黑胶沟纹（`repeating-radial-gradient`）+ 唱片心 |
| `kids` 童书 | 奶油底 + 双色圆斑 + 圆角卡片里放圆体标题 |

另有 7 门主题完全对得上的用实拍图（其余不用，避免「山景配口语」那种错配）：

| 课程 | photo id |
|---|---|
| 短篇故事 | 13602931 |
| 励志演讲与名言 | 144429 |
| 英文歌曲爱好者 | 14936011 |
| 英语短篇故事集 | 35080492 |
| 影视对白精选 | 33450578 |
| 经典电影台词 | 14502577 |
| 经典英文老歌 | 5118434 |

## 标题排版的两个硬约束（踩过）

1. **绝不硬截断标题**：第一版按 13 字截断，直接把 `Imagine Dragons` 切成了
   `Imagine Drago`、`Eerie Elementary` 切成 `Eerie Element`。
   现在改为按**视觉宽度**（中文 1、英文字符 0.55）算字号：6 字以内 100%，9 字 80%，
   13 字 62%，18 字 50%，再长 40%，换行交给 CSS（`word-break:keep-all`，英文按词断）。
2. **页面在子目录时 `assets/` 会 404**：`pages/p1.html` 引用 `assets/x.jpg` 实际指向
   `pages/assets/x.jpg`，表现为「整张封面只剩黑底 + 白字」，很像"设计成这样"。
   要用 `../assets/`。

## 出品

59 张，1440×960，WebP q82，合计 1.2MB（单张 13–72KB）。上线仍走
`cover_url → /images/courses/<id>.webp → upload-covers-oss.ts --apply`，
改库前备份在 `db-backup/cover-urls-before-movies-*.json`。

---

# 第三批：实用英语其余 7 个子类（2026-11，186 门）

补齐了实用英语整类（电影与故事已在上一批完成）。这批新增 4 个款式，按子类固定映射：

| 子类 | 款式 |
|---|---|
| 日常口语 / 听力口语 / 无子类（96 门） | `oral` 对话气泡 + 声波（3 种排布按 index 轮换：右堆叠 / 左镜像 / 居中） |
| 商务职场（20 门） | `work` 文件夹 + 网格底 |
| 旅行英语（10 门） | `travel` 登机牌（BOARDING PASS + 撕口 + 孔位） |
| 语法词汇（23 门） | `word` 词卡堆叠（5 组词/音标预设轮换，避免 20 多张一模一样的卡面） |
| 经典教材（37 门） | `credits` 片尾字幕式衬线排版 |

## 又一个踩坑：SQL 里的 `<>` 会漏掉 NULL

`WHERE sub_category_key <> 'movies_stories'` 对 `sub_category_key IS NULL` 的行**恒为不成立**
（三值逻辑），于是第一批只导出 160 门、漏了 26 门无子类的课。
正确写法：`(sub_category_key IS NULL OR sub_category_key <> 'movies_stories')`。

## 另一个坑：软删除的课也吃掉了本地路径

这批改库时把 13 门**已软删除**（`deleted_at` 有值）的课一起改成了 `/images/...`，
而 `upload-covers-oss.ts` 只处理 `deleted_at IS NULL`，导致这 13 行卡在本地路径上
（线上文件不存在 → 卡片落到渐变兜底）。已按改前备份把它们恢复原样。
**教训**：批次 SQL 要么带上 `deleted_at IS NULL`，要么事后核对「本地路径残留数 = 0」。

出品：186 张从选课到上线，最终 173 门在架课换新（13 门已删除，保持原状）。
