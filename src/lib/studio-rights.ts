/**
 * 孵化间的**版权声明**口径（纯常量 + 纯函数，客户端与服务端共用）。
 *
 * 为什么要单独一个文件：`lib/studio.ts` 里有 `node:crypto` 与 LLM 调用，是
 * 服务端模块；而建项目表单要在客户端显示「自制素材 / 已获授权 / 公版」并做
 * 即时校验。把口径放这里，两边 import 同一份 —— 与 `lib/studio-tier.ts`
 * 拆出去的理由完全相同（同一个教训：别让客户端 import 服务端模块）。
 *
 * 背景见 docs/incubator-design-2026-11.md §9.1：建项目第一步必须声明版权依据，
 * 勾选记录进 `incubator_projects.rights_basis` / `rights_claimed_at`。
 */

/**
 * 版权依据。
 *
 * 建项目第一步必须二选一勾选，写进 `incubator_projects.rights_basis` 留痕。
 * 这不是流程洁癖：孵化间是**用户投稿**入口，一旦上线，库里就会出现来源不明的
 * 课文/字幕；没有这一格，出事时既说不清当初谁声明了授权，也没法按依据筛出来
 * 批量下架。
 *
 * 值用英文枚举而不是中文，理由与全站其它枚举一致：存库口径稳定，中文只做展示。
 */
export const STUDIO_RIGHTS_BASES = ["self", "licensed", "public-domain"] as const
export type StudioRightsBasis = (typeof STUDIO_RIGHTS_BASES)[number]

/** 展示文案：建项目表单、后台审核队列共用这一份，避免两处叫法不一样。 */
export const STUDIO_RIGHTS_LABELS: Readonly<Record<StudioRightsBasis, string>> = {
  self: "自制素材",
  licensed: "已获授权",
  "public-domain": "公版 / 教材原文",
}

/** 类型守卫：`?rightsBasis=xxx` 这类外部输入必须过这一关。 */
export function isStudioRightsBasis(value: unknown): value is StudioRightsBasis {
  return typeof value === "string" && (STUDIO_RIGHTS_BASES as readonly string[]).includes(value)
}

/**
 * 建项目请求的版权字段校验。
 *
 * 返回 `undefined` 表示通过，否则返回该回给用户的错误串。单独抽成纯函数是为了
 * 能单测 —— 这条闸门一旦漏了，后面所有版权设计都变成摆设。
 *
 * 注意 `rightsClaimed` 必须是**显式** true：前端传 `"on"`、`1`、`"true"` 都不算，
 * 因为它要表达的是「用户主动勾了那一格」，而"字段恰好有值"不是同一件事。
 */
export function validateStudioRights(input: {
  rightsBasis?: unknown
  rightsClaimed?: unknown
}): string | undefined {
  if (input.rightsClaimed !== true) return "请先勾选版权声明"
  if (!isStudioRightsBasis(input.rightsBasis)) return "请选择版权依据"
  return undefined
}

