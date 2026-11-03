/**
 * 课程列表 / 计数共用的查询片段。
 *
 * ── 为什么单独抽一层 ──────────────────────────────────────────────────────
 *
 * 「标签上的数字」与「点进去看到的列表」必须用**逐字相同**的条件，
 * 否则会出现「标签写着 27、点进去只有 25 门」这类最难自查的 bug ——
 * 数字看起来总是差不多对。
 *
 * 之前 `escapeLike` 在 `api/courses/list/route.ts` 里是私有函数。计数接口
 * 一旦自己再抄一份转义逻辑，两边就会各自演化：某个路由补了 `\\` 的转义、
 * 另一个没补，`%`、`_` 这类输入立刻让两边分叉。所以这里收敛成唯一实现，
 * 两边都从这里取。
 */

import { courses } from "@/lib/db/schema"
import { like, ne } from "drizzle-orm"

/**
 * 转义 LIKE 通配符。
 *
 * 不转义时 `?search=%` 会被当成「匹配任意标题」——等于把搜索框变成全表返回；
 * 用户输入里的 `%` 和 `_` 必须按字面量处理。反斜杠要先转，否则会把自己
 * 转义出来的 `\%` 再转一次（`\\` → `\\\\`）。
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`)
}

/**
 * 标题模糊匹配条件；搜索词为空（或只有空白）时返回 undefined，表示「不加条件」。
 *
 * 返回 `undefined` 而不是一个恒真条件：让调用方能把它整个略过，
 * 少一个 AND 子句，SQL 也更好读。
 */
export function courseSearchCondition(search: string | null | undefined) {
  const needle = search?.trim()
  if (!needle) return undefined
  return like(courses.title, `%${escapeLike(needle)}%`)
}

/**
 * 视频课（动画跟练）不进**公开课程货架**。
 *
 * 判定依据是 `courses.content_type`，**不是分类** —— 见
 * `src/app/home/animation/page.tsx` 顶部注释：分级阅读底下将来会同时有纯文本课
 * 和动画课，按分类过滤会误伤。视频课的货架入口是 `/home/animation`，
 * 混进课程广场 / 首页推荐 / 教材同步，会出现「点进去是动画跟练页、
 * 而不是普通练习页」的错位，也把课程数虚增了。
 *
 * 2026-11 起**「我的课程」不再排除视频课**（用户要求：视频课和正常课程一样，
 * 也可以出现在我的课程里）。那条列表是「我已经有的课」，不是货架；客户端按
 * `Course.contentType` 把视频课指向 `/home/animation/[id]`，不会走错页。
 *
 * 2026-11 起**课程广场也不再排除**（用户要求：广场是所有课程，包括视频跟练，
 * 加一个「视频课」选项）。广场里视频课按 `?contentType=video` 单独筛一档，
 * 同时也会出现在「全部课程」里 —— 货架本来就该是全部。计数接口同步放开，
 * 两边口径必须一致，否则标签数字又会对不上。
 *
 * 现在还在用它的地方只剩 `/api/home/starter`：首页推荐要的是「今天练哪门
 * 句子课」，把视频课推进去会点错入口。
 */
export function textCourseOnly() {
  return ne(courses.contentType, "video")
}

/**
 * 会员投稿课（`source='user'`）不进**公开发现路径**。
 *
 * 2026-11 随「课程孵化间」上线（docs/incubator-design-2026-11.md §9.2）：
 * 用户上传的素材版权未经平台核实，把它推进公开货架/搜索，等于用他人的内容
 * 给自家做 SEO 与留存 —— 出事时第一责任人是我们，不是投稿人。
 *
 * 目前只用在视频货架的查询上（`/home/animation` 的课程序）。**没有**加进
 * 课程广场与列表接口：设计稿的口径是「发布即进课程库」，投稿课通过审核后
 * 本来就该在库里可选；要隐藏的是"被搜索引擎与外部发现"的路径
 * （sitemap / 货架排序 / 结构化数据），不是站内用户主动浏览。
 *
 * 如果哪天真要把投稿课从广场也摘掉，在这里加条件即可 —— 但要想清楚
 * 「发布到课程库」这句产品承诺还成不成立。
 */
export function officialCourseOnly() {
  return ne(courses.source, "user")
}
