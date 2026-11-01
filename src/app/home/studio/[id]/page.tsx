import type { Metadata } from "next"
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
    return <div className="px-4 py-10 text-sm text-slate-500">该功能仅对会员开放。</div>
  }
  return <StudioEditor id={id} />
}
