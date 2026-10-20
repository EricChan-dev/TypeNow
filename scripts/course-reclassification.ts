/**
 * 课程分类迁移的核心校验与 SQL 生成。
 *
 * 本文件**只做纯函数**，不建立任何数据库连接 —— 真正的只读预检、备份与事务
 * 写入在后续的 `scripts/reclassify-courses.ts` 里。把「什么算合法清单」和
 * 「UPDATE 长什么样」抽出来独立可测，是为了让迁移脚本无法在没人review的
 * 情况下自行放宽目标分类或拼接 SQL。
 *
 * 关键约定：
 * 1) 目标分类/子分类的合法值**派生自 `COURSE_CATEGORIES`**，不在这里手抄一份。
 *    写死副本的后果是共享定义改了、脚本照旧放行，迁移到线上才发现目标无效。
 * 2) 只允许迁入 beginner / vocabulary。生产库上的分类调整范围必须显式收窄。
 * 3) `fromCategory` / `fromSubCategory` 可能为 NULL（未分类课程），因此 WHERE
 *    用 MySQL 的 null-safe 比较 `<=>`；普通 `=` 对 NULL 恒为 NULL，会把
 *    「原值确实是 NULL」的合法迁移误判为不匹配而拒绝。
 */

import { COURSE_CATEGORIES } from "../src/types/course"

export interface CourseMove {
  id: string
  title: string
  fromCategory: string | null
  fromSubCategory: string | null
  toCategory: string
  toSubCategory: string
  reason: string
}

/** 本次迁移允许的落点，收窄到两个新分类；其余分类只作来源。 */
const ALLOWED_TARGETS = ["beginner", "vocabulary"] as const

/** 可被接受为「原分类」的值：字符串或显式 null。 */
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === "string"

/** 可被接受为「必填文本」的值：字符串且去掉空白后非空。 */
const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0

/** 把任意输入安全地转成「条目数组」；不是数组时返回 null，由调用方决定报错文案。 */
function asEntryArray(input: unknown): unknown[] | null {
  if (Array.isArray(input)) return input
  // 兼容 { moves: [...] } 形态：候选清单 JSON 的顶层结构。
  if (input && typeof input === "object" && Array.isArray((input as { moves?: unknown }).moves)) {
    return (input as { moves: unknown[] }).moves
  }
  return null
}

/**
 * 校验迁移清单。
 *
 * 通过时返回规范化后的 `CourseMove[]`；不通过时**一次性**抛出汇总了所有问题的
 * 错误（而不是遇到第一条就停），错误信息用中文，每条都带「第 N 条」与课程 id，
 * 方便对照清单文件逐条修。校验失败绝不返回部分结果 —— 调用方拿不到半份清单，
 * 就不会误以为可以照着它写库。
 */
export function validateMoves(moves: unknown): CourseMove[] {
  const entries = asEntryArray(moves)
  if (!entries) {
    throw new Error("迁移清单必须是数组，或形如 { moves: [...] } 的对象")
  }
  if (entries.length === 0) {
    throw new Error("迁移清单为空，没有任何课程需要迁移（拒绝空清单以免误跑）")
  }

  const errors: string[] = []
  const seenIds = new Set<string>()
  const valid: CourseMove[] = []

  entries.forEach((raw, index) => {
    const label = `第 ${index + 1} 条`
    const problems: string[] = []

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      errors.push(`${label}：记录必须是对象`)
      return
    }
    const entry = raw as Record<string, unknown>

    // ---- id：非空且全局唯一 ----
    const rawId = entry.id
    let idForLabel: string = typeof rawId === "string" ? rawId : ""
    if (!isNonEmptyString(rawId)) {
      problems.push(`${label}：课程 ID 不能为空`)
    } else if (seenIds.has(rawId)) {
      idForLabel = rawId
      problems.push(`${label}：课程 ID ${rawId} 重复，同一门课只能出现一次`)
    } else {
      seenIds.add(rawId)
      idForLabel = rawId
    }

    // 带上 id 前缀，后续问题都能定位到具体课程
    const idTag = idForLabel ? `${label}（id: ${idForLabel}）` : label

    if (!isNonEmptyString(entry.title)) {
      problems.push(`${idTag}：标题不能为空`)
    }
    if (!isNonEmptyString(entry.reason)) {
      problems.push(`${idTag}：归类理由不能为空`)
    }

    // ---- 原值：字符串或 null ----
    if (!isNullableString(entry.fromCategory)) {
      problems.push(`${idTag}：原分类必须是字符串或 null`)
    }
    if (!isNullableString(entry.fromSubCategory)) {
      problems.push(`${idTag}：原子分类必须是字符串或 null`)
    }

    // ---- 目标分类：仅 beginner / vocabulary，且必须存在于共享定义 ----
    const toCategory = entry.toCategory
    const targetCat =
      typeof toCategory === "string" ? COURSE_CATEGORIES.find((c) => c.key === toCategory) : undefined
    const categoryOk =
      typeof toCategory === "string" &&
      (ALLOWED_TARGETS as readonly string[]).includes(toCategory) &&
      targetCat !== undefined
    if (!categoryOk) {
      problems.push(
        `${idTag}：目标分类 ${String(toCategory)} 无效，本次只允许迁入 ${ALLOWED_TARGETS.join(" 或 ")}`,
      )
    }

    // ---- 目标子分类：必须确实属于目标分类（防跨分类串用） ----
    const toSubCategory = entry.toSubCategory
    if (!isNonEmptyString(toSubCategory)) {
      problems.push(`${idTag}：目标子分类不能为空`)
    } else if (targetCat && !targetCat.subCategories.some((s) => s.key === toSubCategory)) {
      problems.push(`${idTag}：子分类 ${toSubCategory} 不属于目标分类 ${targetCat.key}`)
    }

    if (problems.length > 0) {
      errors.push(...problems)
      return
    }

    valid.push({
      id: entry.id as string,
      title: entry.title as string,
      fromCategory: entry.fromCategory as string | null,
      fromSubCategory: entry.fromSubCategory as string | null,
      toCategory: entry.toCategory as string,
      toSubCategory: entry.toSubCategory as string,
      reason: entry.reason as string,
    })
  })

  if (errors.length > 0) {
    throw new Error(`迁移清单校验失败：共 ${errors.length} 处问题\n${errors.map((e) => `- ${e}`).join("\n")}`)
  }

  return valid
}

/**
 * 生成单条迁移的参数化 UPDATE。
 *
 * 参数顺序严格对应占位符：SET 的两个新值在前，随后是四个「原值断言」。
 * `<=>` 是 MySQL 的 null-safe 相等，用于原分类可能为 NULL 的情况。
 * WHERE 上的 `deleted_at IS NULL AND is_published=1` 保证只动线上可见课程 ——
 * 已软删或未发布的记录不该被这次迁移碰。
 *
 * 所有数据值一律走占位符，SQL 文本本身是常量，杜绝注入。
 */
export function moveStatement(move: CourseMove): {
  sql: string
  params: (string | null)[]
  values: (string | null)[]
} {
  const sql =
    "UPDATE courses SET category_key=?, sub_category_key=? WHERE id=? AND title=? AND category_key<=>? AND sub_category_key<=>? AND deleted_at IS NULL AND is_published=1"

  const params: (string | null)[] = [
    move.toCategory, // category_key = ?
    move.toSubCategory, // sub_category_key = ?
    move.id, // id = ?
    move.title, // title = ?
    move.fromCategory, // category_key <=> ?
    move.fromSubCategory, // sub_category_key <=> ?
  ]

  // values 是计划文档里的命名；单独浅拷贝一份，避免调用方改动一个数组
  // 意外影响另一个。
  return { sql, params, values: [...params] }
}

/**
 * 解析候选清单 JSON 后立即校验。
 * 接受裸数组或 `{ moves: [...] }`（`course-reclassification-candidates.json` 的形态）。
 */
export function movesFromJson(raw: unknown): CourseMove[] {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const holder = raw as { moves?: unknown }
    if (holder.moves === undefined || !Array.isArray(holder.moves)) {
      throw new Error("候选清单缺少 moves 数组")
    }
  } else if (!Array.isArray(raw)) {
    throw new Error("候选清单必须是数组或包含 moves 数组的对象")
  }
  return validateMoves(raw)
}
