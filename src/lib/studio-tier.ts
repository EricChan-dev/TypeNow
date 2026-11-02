/**
 * 孵化间的**档位口径**（纯常量 + 纯函数，客户端也能 import）。
 *
 * 为什么单独一个文件：`lib/studio.ts` 里有 `node:crypto` 和 LLM 调用，是服务端模块；
 * 而侧栏要根据档位决定要不要显示「孵化间」，那是客户端组件。把口径放这里，
 * 两边 import 同一份，不会出现「侧栏看得见、进去 403」这种分裂。
 *
 * 口径（2026-11 产品要求）：**所有会员，不含免费会员与体验会员**。
 * `member_tier` 取值见 home/layout.tsx：free / trial / monthly / yearly / partner。
 */
export const STUDIO_TIERS = ["monthly", "quarterly", "yearly", "partner"] as const

export type StudioTier = (typeof STUDIO_TIERS)[number]

/** 会员档位是否足以使用孵化间；trial（体验）与 free 一律不放行。 */
export function canUseStudio(memberTier: string | null | undefined): boolean {
  if (!memberTier) return false
  return (STUDIO_TIERS as readonly string[]).includes(memberTier)
}
