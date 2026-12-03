import { createHash, randomUUID } from "node:crypto"
import { PARTNER_AGREEMENT_HTML } from "@/lib/partner-agreement-snapshot"

/**
 * 版本正文与摘要同源；旧版快照应随版本控制永久保留。
 *
 * 2026-11-19：会员卡佣金从「首单 50% / 续签 30%」调成「首单 60% / 续签 50%」；
 * 2026-12-04：合伙人版佣金基准从「50%」上调为「60%」。
 * 协议正文（第三条佣金比例）随之改动，版本号必须跟着升 —— contentHash 就是正文
 * 的 sha256，不同步会让「已同意」的校验对不上：老用户凭旧版本号永远匹配不上新
 * hash，购买合伙人版时会被要求重新同意一次（这正是改条款时应有的行为）。
 */
export const PARTNER_AGREEMENT_VERSION = "2026-12-04.1"
export const PARTNER_AGREEMENT_CONTENT_HASH = createHash("sha256").update(PARTNER_AGREEMENT_HTML, "utf8").digest("hex")
export function partnerAgreementAcceptanceValues(userId: string) {
  return { id: randomUUID(), userId, version: PARTNER_AGREEMENT_VERSION, contentHash: PARTNER_AGREEMENT_CONTENT_HASH }
}
