import Link from "next/link"
import { ArrowRight, LockKeyhole } from "lucide-react"

/**
 * 推广中心的非合伙人兜底页。
 *
 * 之前这里直接渲染 PartnerJoin（招募长页），等于「明明点的是推广中心，
 * 却看到一整页招募文案」，而且看不出自己为什么进不去。
 * 现在只做三件事：说明权限、给出开通入口、保留免费申请通道的指引。
 *
 * 合规上这一页不新增任何承诺：佣金比例、归因有效期等口径仍然只出现在
 * 招募页与会员页，这里只做入口引导。
 */
export default function PartnerGate() {
  return (
    <div className="mx-auto w-full max-w-[760px] px-4 py-16 max-sm:px-3.5 max-sm:py-10">
      <div className="rounded-3xl border border-border bg-card px-9 py-10 text-center shadow-[0_10px_30px_rgba(15,23,42,0.05)] max-sm:px-5 max-sm:py-7">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-brand/20 bg-brand/10 text-brand">
          <LockKeyhole className="h-7 w-7" aria-hidden="true" />
        </span>

        <h1 className="mt-5 text-[24px] font-bold text-foreground max-sm:text-[21px]">
          推广中心是合伙人专属
        </h1>

        <p className="mx-auto mt-3 max-w-[46ch] text-[13.5px] leading-[1.85] text-muted-foreground">
          当前账号还不是合伙人版，因此这里不会展示邀请链接、分享海报与佣金结算。
          开通合伙人版之后，这个页面会变成你的推广工作台 —— 一次买断、终身有效，
          推广能力随卡附赠，不需要再单独购买。
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/home/partner-recruit-v3"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand px-6 py-3 text-[13.5px] font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.24)] transition-all duration-150 hover:-translate-y-px hover:bg-brand-strong active:translate-y-px"
          >
            开通合伙人版
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/home/membership"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-5 py-3 text-[13.5px] font-semibold text-foreground/80 transition-colors duration-150 hover:border-brand/40 hover:text-foreground"
          >
            先看会员权益
          </Link>
        </div>

        <p className="mt-6 text-[12px] leading-[1.8] text-muted-foreground">
          不想付费也可以：到「合伙人招募」页底部提交免费申请，审核通过后同样拥有推广资格。
        </p>
      </div>
    </div>
  )
}
