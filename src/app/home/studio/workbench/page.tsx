import type { Metadata } from "next"
import Link from "next/link"
import { getUser } from "@/app/actions/auth"
import { resolveMemberTier } from "@/lib/studio-auth"
import { canUseStudio } from "@/lib/studio"
import { StudioClient } from "@/components/home/studio/StudioClient"
import "../studio.css"

/**
 * 课程孵化间 · 工作台（粘贴文本 / 上传文档 → 建课 → 审校）。
 *
 * 路径在 /home/studio/workbench：/home/studio 是介绍页，点「开始孵化」才进这里。
 *
 * 权限：**所有会员，但不含免费会员和体验会员**（2026-11 用户口径）。
 * 判定在服务端做一次（`resolveMemberTier` 与首页 layout 同源），接口里再挡一次 ——
 * 页面级的判断只负责给出「为什么不能用」，安全边界永远在接口。
 */
export const metadata: Metadata = {
  title: "课程孵化间 · 开始孵化",
  // 用户投稿内容不进搜索引擎（版权与质量双重考虑，见 docs/incubator-design-2026-11.md）
  robots: { index: false, follow: false },
}

export default async function StudioPage() {
  const user = await getUser()
  const tier = user ? await resolveMemberTier(user.id) : "free"

  if (!canUseStudio(tier)) {
    return (
      <div className="studio">
        <div className="studio-card" style={{ maxWidth: 680, margin: "28px auto", padding: "28px 24px" }}>
          <h1 className="studio-h1">课程孵化间</h1>
          <p className="studio-lede" style={{ marginTop: 10 }}>
            把一段课文、一份单词表变成能练的课：AI 拆句、翻译、标音标词性，你审一遍，
            我们上架。这个功能面向<strong>会员</strong>开放（不含免费与体验会员）。
          </p>
          <div className="studio-row" style={{ marginTop: 20 }}>
            <Link href="/home/membership" className="studio-btn is-primary" style={{ textDecoration: "none" }}>
              查看会员权益
            </Link>
            <Link href="/home/studio" className="studio-btn" style={{ textDecoration: "none" }}>
              了解课程孵化间
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return <StudioClient tier={tier} />
}
