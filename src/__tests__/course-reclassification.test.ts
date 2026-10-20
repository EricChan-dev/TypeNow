import { describe, expect, it } from "vitest"
import {
  moveStatement,
  movesFromJson,
  validateMoves,
  type CourseMove,
} from "../../scripts/course-reclassification"
import { COURSE_CATEGORIES } from "@/types/course"

/** 造一条合法迁移记录；被测字段用覆写传入，避免每例重复五行样板。 */
const move = (over: Partial<CourseMove> = {}): CourseMove => ({
  id: "course-1",
  title: "BBC 零基础音标入门",
  fromCategory: "practical",
  fromSubCategory: "listening_speaking",
  toCategory: "beginner",
  toSubCategory: "pronunciation",
  reason: "音标发音训练课，归零基础-音标拼读",
  ...over,
})

/** 只关心「抛错」和「错误里有没有关键信息」，把消息取出来方便断言。 */
const errorOf = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
  throw new Error("预期抛出错误，但调用成功返回了")
}

describe("validateMoves 合法清单", () => {
  it("合法记录通过校验并原样返回", () => {
    const input = [move(), move({ id: "course-2", toCategory: "vocabulary", toSubCategory: "exam_vocab" })]

    const out = validateMoves(input)

    expect(out).toHaveLength(2)
    expect(out[0].id).toBe("course-1")
    expect(out[1].toCategory).toBe("vocabulary")
  })

  it("原分类与原自分类为 null 时仍算合法（未分类课程也要能迁移）", () => {
    const out = validateMoves([move({ fromCategory: null, fromSubCategory: null })])

    expect(out[0].fromCategory).toBeNull()
    expect(out[0].fromSubCategory).toBeNull()
  })

  it("合法值全部来自 COURSE_CATEGORIES：零基础与背单词的每个子分类都能通过", () => {
    // 这条防的是「脚本里手抄了一份子分类表」：只要共享定义增删子分类，
    // 这里就会跟着变，而不是等线上迁移时才报无效目标。
    const targets = COURSE_CATEGORIES.filter((c) => c.key === "beginner" || c.key === "vocabulary")
    expect(targets.map((c) => c.key).sort()).toEqual(["beginner", "vocabulary"])

    const moves = targets.flatMap((cat) =>
      cat.subCategories.map((sub) => move({ id: `${cat.key}-${sub.key}`, toCategory: cat.key, toSubCategory: sub.key })),
    )

    expect(moves.length).toBeGreaterThan(0)
    expect(validateMoves(moves)).toHaveLength(moves.length)
  })
})

describe("validateMoves 拒绝规则", () => {
  it("拒绝非数组输入", () => {
    for (const bad of [null, undefined, "moves", 42, { moves: "nope" }]) {
      expect(errorOf(() => validateMoves(bad))).toContain("数组")
    }
    // 空对象没有 moves 数组，同样按非法输入处理
    expect(errorOf(() => validateMoves({}))).toContain("数组")
  })

  it("拒绝空数组", () => {
    expect(errorOf(() => validateMoves([]))).toContain("为空")
  })

  it("拒绝缺失或空白的 id，并指出是第几条", () => {
    for (const badId of [undefined, null, "", "   ", 123, {}]) {
      const msg = errorOf(() => validateMoves([move({ id: badId as unknown as string })]))
      expect(msg).toContain("第 1 条")
      expect(msg).toContain("ID")
    }

    const msg = errorOf(() => validateMoves([move(), move({ id: "  " })]))
    expect(msg).toContain("第 2 条")
  })

  it("拒绝重复 id，并报出重复的那条与 id 值", () => {
    const msg = errorOf(() => validateMoves([move({ id: "dup" }), move({ id: "dup", title: "另一门课" })]))

    expect(msg).toContain("第 2 条")
    expect(msg).toContain("dup")
    expect(msg).toContain("重复")
  })

  it("拒绝缺失或空白的 title，并报出 id", () => {
    for (const badTitle of [undefined, null, "", "  "]) {
      const msg = errorOf(() => validateMoves([move({ title: badTitle as unknown as string })]))
      expect(msg).toContain("course-1")
      expect(msg).toContain("标题")
    }
  })

  it("拒绝缺失或空白的 reason，并报出 id", () => {
    for (const badReason of [undefined, null, "", "  "]) {
      const msg = errorOf(() => validateMoves([move({ reason: badReason as unknown as string })]))
      expect(msg).toContain("course-1")
      expect(msg).toContain("理由")
    }
  })

  it("拒绝目标分类不是 beginner / vocabulary 的记录", () => {
    for (const bad of ["practical", "exam_prep", "all", "", "unknown"]) {
      const msg = errorOf(() => validateMoves([move({ toCategory: bad })]))
      expect(msg).toContain("course-1")
      expect(msg).toMatch(/目标分类|分类/)
    }
  })

  it("拒绝子分类不属于目标分类的记录（跨分类串用）", () => {
    // cet_4_6 属于 exam_prep，不是 beginner 的子分类
    const msg = errorOf(() => validateMoves([move({ toCategory: "beginner", toSubCategory: "cet_4_6" })]))
    expect(msg).toContain("course-1")
    expect(msg).toContain("cet_4_6")
    expect(msg).toContain("beginner")

    // pronunciation 属于 beginner，不是 vocabulary 的子分类
    const msg2 = errorOf(() => validateMoves([move({ toCategory: "vocabulary", toSubCategory: "pronunciation" })]))
    expect(msg2).toContain("pronunciation")
    expect(msg2).toContain("vocabulary")
  })

  it("拒绝不存在的目标子分类", () => {
    expect(errorOf(() => validateMoves([move({ toSubCategory: "not_a_real_sub" })]))).toContain("not_a_real_sub")
  })

  it("拒绝原分类 / 原子分类不是字符串也不是 null 的值", () => {
    expect(errorOf(() => validateMoves([move({ fromCategory: 7 as unknown as string })]))).toContain("原分类")
    expect(errorOf(() => validateMoves([move({ fromSubCategory: {} as unknown as string })]))).toContain("原子分类")
  })

  it("一次性汇总多处问题，第一行给出总数（错误清单而不是只报第一条）", () => {
    const msg = errorOf(() =>
      validateMoves([
        move({ id: "" }),
        move({ id: "course-2", title: "" }),
        move({ id: "course-3", toCategory: "practical", toSubCategory: "pronunciation" }),
      ]),
    )

    // 共 4 处：第 3 条同时犯了「目标分类非法」和「子分类不属于目标分类」两个错，
    // 逐条列出而不是一条记录只报一个问题，方便一次改完清单。
    expect(msg).toContain("4 处问题")
    expect(msg).toContain("第 1 条")
    expect(msg).toContain("第 2 条")
    expect(msg).toContain("第 3 条")
    expect(msg.split("\n").length).toBe(5) // 首行汇总 + 4 条明细
  })

  it("校验不通过时绝不返回部分结果（必须整体拒绝）", () => {
    let returned: unknown = "sentinel"
    try {
      returned = validateMoves([move(), move({ id: "course-2", reason: "" })])
    } catch {
      // 预期路径
    }
    expect(returned).toBe("sentinel")
  })
})

describe("moveStatement 生成参数化 UPDATE", () => {
  it("SQL 文本精确匹配（含 null-safe 比较与发布/软删保护）", () => {
    const { sql } = moveStatement(move())

    expect(sql).toBe(
      "UPDATE courses SET category_key=?, sub_category_key=? WHERE id=? AND title=? AND category_key<=>? AND sub_category_key<=>? AND deleted_at IS NULL AND is_published=1",
    )
  })

  it("params 顺序与占位符严格对应", () => {
    const { sql, params } = moveStatement(
      move({ fromCategory: "practical", fromSubCategory: "daily_oral" }),
    )

    expect(params).toEqual([
      "beginner", // category_key = ?
      "pronunciation", // sub_category_key = ?
      "course-1", // id = ?
      "BBC 零基础音标入门", // title = ?
      "practical", // category_key <=> ?
      "daily_oral", // sub_category_key <=> ?
    ])
    expect((sql.match(/\?/g) ?? []).length).toBe(params.length)
  })

  it("原分类为 null 时把 null 传进 null-safe 占位符，不拼进 SQL", () => {
    const { sql, params } = moveStatement(move({ fromCategory: null, fromSubCategory: null }))

    expect(params[4]).toBeNull()
    expect(params[5]).toBeNull()
    // 只断言 null 走占位符：SQL 里出现 `deleted_at IS NULL` 是软删保护，不能用裸 NULL 拼进比较
    expect(sql).not.toMatch(/category_key\s*<=>\s*NULL/)
    expect(sql).not.toMatch(/sub_category_key\s*<=>\s*NULL/)
    expect((sql.match(/\?/g) ?? []).length).toBe(params.length)
  })

  it("同时暴露 params 与 values 两个同名数组（兼容计划文档的 values 命名）", () => {
    const stmt = moveStatement(move())

    expect(stmt.values).toEqual(stmt.params)
    expect(stmt.values).not.toBe(stmt.params) // 同一份内容即可，但不要共用可变引用导致调用方互相污染
  })

  it("不把用户数据拼接进 SQL（引号、注释、分号原样留在参数里）", () => {
    const nasty = `x'; DROP TABLE courses; --`
    const { sql, params } = moveStatement(move({ id: nasty, title: nasty }))

    expect(sql).not.toContain("DROP TABLE")
    expect(sql).not.toContain(nasty)
    expect(params[2]).toBe(nasty)
    expect(params[3]).toBe(nasty)
  })

  it("提取出的占位符数量与参数数量一致（漏配参数会在此暴露）", () => {
    const { sql, params } = moveStatement(move())

    expect(sql.match(/\?/g) ?? []).toHaveLength(params.length)
    expect(sql.match(/\?/g) ?? []).toHaveLength(6)
  })
})

describe("movesFromJson 解析候选清单", () => {
  it("接受 { moves: [...] } 形态（candidates.json 的结构）", () => {
    const out = movesFromJson({ meta: { note: "ignored" }, moves: [move(), move({ id: "course-2" })] })

    expect(out).toHaveLength(2)
    expect(out[0].id).toBe("course-1")
  })

  it("接受裸数组", () => {
    expect(movesFromJson([move()])).toHaveLength(1)
  })

  it("缺少 moves 字段时给出中文错误", () => {
    expect(errorOf(() => movesFromJson({ meta: {} }))).toContain("moves")
    expect(errorOf(() => movesFromJson({ moves: "nope" }))).toContain("moves")
  })

  it("解析后仍走完整校验（非法条目照样被拒）", () => {
    expect(errorOf(() => movesFromJson({ moves: [move({ toCategory: "practical" })] }))).toContain("目标分类")
  })
})
