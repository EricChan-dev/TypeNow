import type { Metadata } from "next"
import Link from "next/link"
import { getUser } from "@/app/actions/auth"
import { resolveMemberTier } from "@/lib/studio-auth"
import { canUseStudio } from "@/lib/studio"
import { StudioEditor } from "@/components/home/studio/StudioEditor"
import "../studio.css"

/** 审校台：权限口径同 /home/studio（接口里还会再校验一次归属）。 */
export const metadata: Metadata = {
  title: "课程孵化间 · 审校",
  robots: { index: false, follow: false },
}

export default async function StudioEditorPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const user = await getUser()
  const tier = user ? await resolveMemberTier(user.id) : "free"
  if (!canUseStudio(tier)) {
    return (
      <div className="studio">
        <div className="studio-card" style={{ maxWidth: 560, margin: "28px auto", padding: "24px" }}>
          <h1 className="studio-h1">审校台仅对会员开放</h1>
          <p className="studio-lede" style={{ marginTop: 8 }}>
            开通会员后即可上传素材、审校并提交课程上架（不含免费与体验会员）。
          </p>
          <div className="studio-row" style={{ marginTop: 16 }}>
            <Link href="/home/membership" className="studio-btn is-primary" style={{ textDecoration: "none" }}>
              查看会员权益
            </Link>
            <Link href="/home/studio" className="studio-btn" style={{ textDecoration: "none" }}>
              返回介绍页
            </Link>
          </div>
        </div>
      </div>
    )
  }
  return <StudioEditor id={id} />
}
