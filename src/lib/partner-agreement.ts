import { createHash, randomUUID } from "node:crypto"
import { PARTNER_AGREEMENT_HTML } from "@/lib/partner-agreement-snapshot"

/** 版本正文与摘要同源；旧版快照应随版本控制永久保留。 */
export const PARTNER_AGREEMENT_VERSION = "2026-11-12.1"
export const PARTNER_AGREEMENT_CONTENT_HASH = createHash("sha256").update(PARTNER_AGREEMENT_HTML, "utf8").digest("hex")
export function partnerAgreementAcceptanceValues(userId: string) {
  return { id: randomUUID(), userId, version: PARTNER_AGREEMENT_VERSION, contentHash: PARTNER_AGREEMENT_CONTENT_HASH }
}
