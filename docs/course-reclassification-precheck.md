# TypeNow 课程分类调整 · 线上预检与迁移指引

生成时间：2026-10-20T17:48:40

来源快照：`docs/waxueshe-compare/typenow-course-catalog.json`（fetchedAt 2026-10-19T10:08:50.007Z，691 门）
候选清单：`docs/superpowers/specs/course-reclassification-candidates.json`（historical-candidates-pending-live-verification）

## 1. 为什么需要线上预检

候选清单基于 2026-10-19 的历史快照生成，**不代表线上当前状态**：课程可能被改名、下架、软删、或已被人工调过分类。
迁移脚本本身会逐条 `SELECT ... FOR UPDATE` 校验标题与原分类，不一致即整笔回滚；但预先跑一次只读预检能提前发现漂移，避免迁移中途失败。

## 2. 预检（只读，必须先执行）

```bash
scp /tmp/course-reclassification-precheck.sql <服务器>:/tmp/
mysql -h <host> -u <user> -p typenow < /tmp/course-reclassification-precheck.sql > /tmp/precheck-before.txt
```

判读第 1 节输出的 `status` 列：

| status | 含义 | 处理 |
| --- | --- | --- |
| `OK` | 标题、分类、发布状态与清单一致 | 可直接迁移 |
| `ALREADY_APPLIED` | 已经是目标分类 | 脚本会跳过，安全 |
| `MISSING` | 线上无此 id | 从清单剔除 |
| `TITLE_DRIFT` | 标题被改过 | 确认改名后更新清单标题 |
| `CATEGORY_DRIFT` / `SUBCATEGORY_DRIFT` | 分类已被人工调整 | **必须人工确认**后再决定 |
| `DELETED` / `UNPUBLISHED` | 已软删或未发布 | 脚本会拒绝，从清单剔除 |

候选规模：MOVE 115 条、REVIEW 17 条、KEEP 5 条，共 137 条参与核验。

## 3. 迁移（写库）

```bash
# 预览（默认只读，打印每条将执行的变更）
pnpm exec tsx scripts/reclassify-courses.ts --input docs/superpowers/specs/course-reclassification-candidates.json
# 实际执行：先写时间戳备份，再单事务逐条校验并更新
pnpm exec tsx scripts/reclassify-courses.ts --input <同上> --apply
```

约束：仅更新 `category_key` / `sub_category_key` 两个字段；不改 id、标题、内容、发布状态、学习进度；任一条校验失败即整笔回滚。

## 4. 迁移后校验

执行 `/tmp/course-reclassification-precheck.sql` 的第 4、5 节，并对比第 2 节的分类总量：**全部课程总数必须不变**，`beginner` 应新增 7 门、`vocabulary` 应新增 108 门。

