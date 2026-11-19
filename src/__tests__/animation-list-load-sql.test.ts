import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * 视频跟练列表页的加载性能回归（m09209）。
 *
 * 起因：用户反馈 `/home/animation` 「加载好慢，是会加载视频吗」。实测 19.1 秒，
 * 但根因不是视频（列表页一个 <video> 都没有），而是统计「每门课多少句台词」的
 * 那条 SQL 从 courses 全表起手 —— `courses.content_type` 上没有索引，
 * 1151 门课里只有 12 门是视频课，等于为 12 行结果做约 50 万次索引探测。
 *
 * 这里守住三件事：
 *   1. 台词数查询必须用已查出的课程 id（`course_id in (...)`），不许再 join courses；
 *   2. 必须保留 aliveSentence（软删的重复导入会让句数虚高）；
 *   3. 必须有短 TTL 的进程内缓存，避免每次刷新都付一遍这个聚合。
 *
 * 断言直接读源码文本：这类「写法退回去就悄悄变慢 19 秒」的回归，
 * 没有单元测试能覆盖（要真库真数据），只能守住写法。
 */
const root = process.cwd()
// 注释里会写到被禁的旧写法本身，比对前先剥掉注释，否则断言会被自己绊倒。
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const page = stripComments(
  readFileSync(join(root, "src/app/home/animation/page.tsx"), "utf8"),
)
const catalog = stripComments(
  readFileSync(join(root, "src/components/home/animation/VideoCatalog.tsx"), "utf8"),
)

describe("视频跟练列表页 · 台词数查询", () => {
  it("按已查出的课程 id 过滤，而不是 join courses 再按 content_type 过滤", () => {
    expect(page).toContain("inArray(lessons.courseId, missing)")
    // 旧写法：join 回 courses 表。它会退化成全表扫描，实测 19.1 秒。
    expect(page).not.toContain("innerJoin(courses, eq(courses.id, lessons.courseId))")
    expect(page).not.toContain('eq(courses.contentType, "video"), aliveLesson, aliveSentence')
  })

  it("保留软删过滤：aliveSentence 与 aliveLesson 都不能丢", () => {
    expect(page).toContain("aliveLesson")
    expect(page).toContain("aliveSentence")
  })

  it("聚合结果进 60 秒进程内缓存，且新上架的课能补查", () => {
    expect(page).toContain("SENTENCE_COUNT_TTL_MS")
    expect(page).toMatch(/SENTENCE_COUNT_TTL_MS\s*=\s*60_000/)
    // 缓存里没有的课要单独查，否则新课会一直显示 0 句
    expect(page).toContain("courseIds.filter((id) => !counts.has(id))")
  })
})

describe("视频跟练列表页 · 封面加载", () => {
  it("首屏之外的卡片封面用 lazy，避免一次拉十几张 100KB 的 webp", () => {
    expect(catalog).toContain('loading="lazy"')
    expect(catalog).toContain('decoding="async"')
  })
})
