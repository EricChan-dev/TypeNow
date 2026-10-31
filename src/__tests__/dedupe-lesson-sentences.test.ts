import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { pickKeeper } from "../../scripts/dedupe-lesson-sentences"

/**
 * 同课时重复句子去重（2026-11）。
 *
 * 背景：同一课时内 `english` 完全相同的句子全库 4,713 组（5,959 条冗余），
 * 用户练一节课会把同一句练两遍 —— 导入脚本反复 upsert 留下的痕迹。
 * 已按下面的规则软删 5,959 条，重复组降到 12（剩下的都被护栏跳过）。
 *
 * 保留规则为什么是这个顺序：
 *   1. 用户在练的那条优先 —— 否则进度会被挪到一个新 id 上，历史对不上；
 *   2. 其次看数据完整度（words/chunks/structure/dependency）—— 留信息多的那条；
 *   3. 最后按 sort_order，保证列表顺序稳定、可复现。
 */
type Row = {
  id: string
  lesson_id: string
  english: string
  sort_order: number | null
  has_words: number
  has_chunks: number
  has_structure: number
  has_dep: number
  records: number
}

const row = (over: Partial<Row> & { id: string }): Row => ({
  lesson_id: "L",
  english: "same",
  sort_order: 0,
  has_words: 0,
  has_chunks: 0,
  has_structure: 0,
  has_dep: 0,
  records: 0,
  ...over,
})

describe("pickKeeper：保留哪一条", () => {
  it("有作答记录的那条优先（进度不挪窝）", () => {
    const a = row({ id: "a", records: 0, has_words: 1, has_chunks: 1 })
    const b = row({ id: "b", records: 3 })
    expect(pickKeeper([a, b]).id).toBe("b")
  })

  it("都没有记录时留数据完整度高的", () => {
    const sparse = row({ id: "sparse", has_words: 1 })
    const rich = row({ id: "rich", has_words: 1, has_chunks: 1, has_structure: 1 })
    expect(pickKeeper([sparse, rich]).id).toBe("rich")
  })

  it("完全同分时按 sort_order 小的，结果可复现", () => {
    const later = row({ id: "later", sort_order: 24 })
    const earlier = row({ id: "earlier", sort_order: 2 })
    expect(pickKeeper([later, earlier]).id).toBe("earlier")
    expect(pickKeeper([earlier, later]).id).toBe("earlier")
  })

  it("不修改入参数组（避免调用方拿到被 sort 过的数据）", () => {
    const rows = [row({ id: "a", sort_order: 9 }), row({ id: "b", sort_order: 1 })]
    const snapshot = rows.map((r) => r.id)
    pickKeeper(rows)
    expect(rows.map((r) => r.id)).toEqual(snapshot)
  })
})

describe("脚本护栏（安全默认）", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "scripts/dedupe-lesson-sentences.ts"),
    "utf8",
  )

  it("默认演练，只有 --apply 才写库", () => {
    expect(src).toContain('const APPLY = process.argv.includes("--apply")')
    expect(src).toMatch(/if \(!APPLY\)/)
  })

  it("写库前必须先写备份（护栏 3）", () => {
    const backupAt = src.indexOf("db-backup")
    const updateAt = src.indexOf("UPDATE sentences SET deleted_at = NOW()")
    expect(backupAt).toBeGreaterThan(-1)
    expect(updateAt).toBeGreaterThan(-1)
    expect(backupAt).toBeLessThan(updateAt)
  })

  it("多条都有作答记录时跳过，不替人做决定（护栏 1）", () => {
    expect(src).toContain("withRecords.length > 1")
    expect(src).toContain("多条都有作答记录")
  })

  it("软删而不是物理删除（可还原）", () => {
    expect(src).toContain("SET deleted_at = NOW()")
    expect(src).not.toContain("DELETE FROM sentences")
  })

  it("只有被直接执行才跑 main（可被测试 import）", () => {
    expect(src).toContain("const isEntry = process.argv[1]?.includes(")
    expect(src).toContain("if (isEntry) void main()")
  })
})
