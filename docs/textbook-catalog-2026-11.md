# 2026 秋教材课程重建与旧课对齐

> 记录时间：2026-11-23
> 数据来源：线上库 `miaoxueshe.cn`（121.41.207.136）与本地 dev 库
> 相关脚本：`scripts/textbook-inventory.mts`、`build-textbook-drafts.mts`、`import-textbook-batch.mts`、
> `normalize-course-versions.mjs`、`split-shsj54-courses.mjs`、`match-textbook-books.mjs`、
> `backfill-edition-tag.mjs`、`gen-course-covers.mjs`

## 一、结论摘要

| 指标 | 数值 |
|---|---|
| 2026 秋新课（教材同步） | **349 门** |
| 旧教材同步课 | **389 门** |
| 新课能找到同一本书的旧课 | **224 门（64%）** |
| 新课在旧库不存在 | **125 门** |
| 旧课无对应新课 | **163 门** |
| 迁移后教材同步已发布 | **447 门**（新课 317 + 旧课 130） |

一句话结论：**重合度不高不是匹配算法漏配，而是旧库本身就缺这些书**——
旧库集中在 22 个版本、且每个版本只覆盖零星册次；2026 新课覆盖 34 个版本、上/下册齐全。

## 二、三个版本体系问题的修复

### 1. 筛选条出现多个「其他版本」

- 根因：筛选条按数据库 `textbook_version` 渲染，`versionLabel()` 对未登记的 key 一律返回「其他版本」。
  库里残留 `eec`、`vocational`、`pep_jt`、`yuejiao`、`join_in`、`xianglu` 等 key，每个都会变成一个同名按钮。
- 数据侧：`scripts/normalize-course-versions.mjs` 改为「先取【…】内出版社名，再按优先级判定」，
  生产库 + 本地库各修正 **159 门**。
- 代码侧：`src/app/api/courses/textbook-facets/route.ts` 增加 `canonVersion()`，
  未登记 key 统一并入 `other`，以后再有脏数据也不会出现第二个同名按钮。
- 验证：小学 17 / 初中 11 / 高中 8 / 中职 1 / 未分级 4，**无重名**。

### 2. 人教精通版等归到正确版本

| 原标题 | 修正前 | 修正后 |
|---|---|---|
| 【人教精通】 | `other` | `pep` 人教版 |
| 【外研社版（一年级起点）（主编：陈琳）】 | `pep` | `fltrp` 外研版 |
| 【冀教版（一年级起点）】 | `pep` | `hebei` 冀教版 |
| 【粤教粤人版】 | `yuejiao` | `yueren` 粤人版 |
| EEC 版 / 中职 | `eec` / `vocational` | `other`（其他版本） |

### 3. 沪教版（五四制）被并表，导致同名重复课

- 现象：`【沪教版】七年级上册【2026版课本同步】` 有两门（344 句 / 292 句）。
- 原因：网盘里同一册有两份 PDF——`chuzhong/`（六三制）与 `chuzhong54/`（五·四学制），
  导入时 `shsj54` 被并进 `shsj`，标题也都写成「【沪教版】」，于是同名撞车。
- 修复：恢复独立 key `shsj54`（`src/lib/textbook-taxonomy.ts`），
  用「课程课时数 = 草稿章节数」精确判定哪一门是五四制，**10 组全部拆分成功**，
  五四制标题改为「【沪教版（五四制）】…」。
- 线上临时处理：当前线上构建不认识 `shsj54`，为避免又出现一个「其他版本」按钮，
  暂时把这 10 门挂到 `other`；**下次发版后执行**：

```sql
UPDATE courses SET textbook_version = 'shsj54'
 WHERE textbook_version = 'other' AND title LIKE '%沪教版（五四制）%';
```

## 三、新旧课程逐本匹配

### 匹配键

`版本 | 年级 | 册次 | 起点 | 子系列`

- 年级：取标题中**最后一个**「X年级」，避免「冀教版（一年级起点）五年级上册」被读成一年级。
- 册次：`选择性必修/选必 N`、`必修 N`、全一册、上册、下册。
- 起点：五四制 → `54`；一年级起点/一起 → `s1`；三年级起点/三起 → `s3`。
- 子系列：外研三条线必须分开——孙有中 = 三起点，陈琳 = 一年级起点，刘兆义 = Join In；
  另有广州版、龚亚夫版、精通版、新起点、EEC 等。

### 四轮匹配

1. 精确匹配（键完全相同）；
2. 忽略起点（新课标题常不写起点）；
3. 忽略册次（仅剩唯一候选时）；
4. 忽略子系列（仅剩唯一候选时）。

另加一条防错：同 key 有多个旧候选时，**优先取出版社名完全一致的那本**。

> 这条规则是踩坑补的：「人教大同版三年级上册」与「人教版三年级上册（PEP）」的键完全相同，
> 按热度选会把 PEP 的封面（1772 人学过）贴到大同版上。

### 匹配结果

| 方式 | 数量 |
|---|---|
| 精确 | 196 |
| 忽略册次 | 7 |
| 忽略年级 | 1 |
| 忽略子系列 | 20 |
| **合计** | **224** |

### 125 门「新课无旧版」的原因

| 原因 | 数量 | 例子 |
|---|---|---|
| 版本有、但该年级没有 | 33 | 【教科版】八年级上册（旧库只有广州版三~六年级） |
| 同册但起点/子系列不同 | 46 | 【教科版（主编：龚亚夫&鲁宗干）】 vs 旧【教科版（广州）】 |
| 年级有、但册次不同 | 46 | 【陕旅版】三年级下册（旧库只有三上） |

### 163 门「旧课无新课」

集中在已停用/被替代的版本：

- 【教科版（广州）】系列；
- 2014/2015 版旧课标课程（标题带「旧版」「2024审定」）；
- 同一本书拆成多门（上/下册、新旧版并存）。

明细见（脚本可随时重新生成，不入库）：
`data/textbook-match-report.md`、`data/course-match-report.csv`、`data/course-unmatched-detail.csv`。

## 四、已执行的数据变更

| 动作 | 结果 |
|---|---|
| 旧课下架（配合新课） | 224 门 `is_published=0` |
| 封面迁移 | 新课继承旧课官方封面，共 244 门 |
| 热度/使用量 | 取新旧最大值 |
| 课程库（已购） | `INSERT IGNORE` 迁到新课 |
| 学习进度 | 逐行 upsert（同表 `INSERT … SELECT` 会报 `ER_NON_UNIQ_ERROR`） |
| 沪教五四拆分 | 10 门 |

### 年份标签（内部字段，前端不展示）

新增 `courses.edition_tag`，迁移文件 `db/migrations/00080_course_edition_tag.sql`：

| 标签 | 数量 | 判定 |
|---|---|---|
| `2026` | 468 | 标题含 2026，或来源为教材库 |
| `2025` | 5 | 标题含 2025 |
| `older` | 1164 | 其余 |

前端不读该字段，课程卡不显示年份；仅运营与脚本使用。

> 注意：本地 dev 库账号无 `ALTER` 权限，该列目前只存在于线上库；
> `src/lib/db/schema.ts` 也**没有**声明它，避免本地 select 报「Unknown column」。

## 五、封面问题

### 来源分布（新课 349 门）

| 来源 | 数量 |
|---|---|
| 继承旧课官方封面（`cdn.miaoxueshe.cn`） | 244 |
| 自家 OSS（PDF 首图 / 课程包封面 / AI 重画） | 224 |
| 无封面 | 0 |

### 已确认的两个问题

1. **大同版封面被错配**：见上文「出版社比对」规则，已改为指向大同版自己的旧封面。
2. **旧库封面本身多是 AI 生成且带文字**：例如大同版封面是「《三年级英语》」+ 暖色教室，
   比例 3:2 不是 3:4；EEC 版三上则是更早一批生成的图，人物变形、黑板乱码。

### 封面生成脚本现状（`scripts/gen-course-covers.mjs`）

- 模型：`glm-image`（构图好，但会随机画标题）；
- 提示词：全英文 + `Strictly no typography: no letters/numbers/Chinese/captions/speech bubbles` + `negative_prompt`；
- 对象名带内容哈希：`courses/<id>-<sha1[0:8]>.webp`（同 key 覆盖后 CDN 仍给旧图）；
- 断点续跑：`/tmp/cover-gen-state.json`；`--force` 重画。

## 六、待办与风险

- [ ] 发版后恢复 `shsj54`（见上文 SQL），否则沪教五四只能在「其他版本」里。
- [ ] 封面重画：当前待重画 224（自有来源）+ 22（实用课无封面）；继承的 244 张建议一并重画，
      因为旧封面本身是 AI 生成且常带文字。
- [ ] 125 门新课无旧版、163 门旧课无新课：如需补齐，只能补教材或人工确认系列归属。
- [ ] 版权：新旧课程都含教材原文，详情页免责文案已改为
      「本课程内容版权归原教材出版方所有，仅用于个人学习交流。」

## 七、复现命令

```bash
# 版本归一（会写库，先 --dry 看数量）
node scripts/normalize-course-versions.mjs --dry
node scripts/normalize-course-versions.mjs --apply

# 沪教五四拆分
node scripts/split-shsj54-courses.mjs            # dry-run
node scripts/split-shsj54-courses.mjs --apply

# 新旧逐本比对
TARGET=$(cat /tmp/purl) node scripts/match-textbook-books.mjs --report --diag --csv
# 迁移（下架旧课 + 迁封面/热度/已购/进度）
TARGET=$(cat /tmp/purl) node scripts/match-textbook-books.mjs --apply

# 年份标签
TARGET=$(cat /tmp/purl) node scripts/backfill-edition-tag.mjs --apply
```

> `TARGET` 指向线上库隧道（`ssh -f -N -i ~/.ssh/miaoxueshe -L 13308:127.0.0.1:3306 root@121.41.207.136`），
> 不设则连本地 `.env.local` 的 dev 库。
