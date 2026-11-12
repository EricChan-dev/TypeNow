import type { Metadata } from "next"
import { BRAND } from "@/lib/brand"
import { PARTNER_AGREEMENT_HTML } from "@/lib/partner-agreement-snapshot"

export const metadata: Metadata = { title: `推广合作协议 - ${BRAND.nameZh}` }

export default function PartnerAgreementPage() {
  // 仅渲染随代码审阅发布的静态正文，不接受用户输入或远程 HTML。
  return <div dangerouslySetInnerHTML={{ __html: PARTNER_AGREEMENT_HTML }} />
}
