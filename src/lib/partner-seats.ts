import { and, count, eq, gte } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { PARTNER_SEATS, partnerSeatsSold } from "@/lib/pricing"

/**
 * 推广期已售席位（服务端唯一取数口）。
 *
 * 口径：387 打底 + `PARTNER_SEATS.baseline` 之后新开通的合伙人。
 * 只数 `is_partner = 1` 且 `partner_agreed_at` 有值的 —— 被撤销过资格的人
 * 不该继续占着已售席位。
 *
 * 会员页和招募页都调这里，避免两处各写一条 count 后口径漂移
 * （两边数字一旦不一样，用户会觉得其中一个是假的）。
 */
export async function getPartnerSeatsSold(): Promise<number> {
  if (!db) return partnerSeatsSold(0)
  const [row] = await db
    .select({ n: count() })
    .from(users)
    .where(
      and(
        eq(users.isPartner, 1),
        gte(users.partnerAgreedAt, new Date(PARTNER_SEATS.baseline)),
      ),
    )
  return partnerSeatsSold(Number(row?.n ?? 0))
}
