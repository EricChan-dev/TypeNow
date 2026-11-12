import Link from "next/link"
import Image from "next/image"
import { FooterQrCodes } from "@/components/layout/FooterQrCodes"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { CONTACT_PHONE_DISPLAY, contactTelHref } from "@/lib/contact"
import { ICP_BEIAN, SITE_HOST } from "@/lib/site"

// 页脚「产品」列指向独立内容页。
//
// 改版注意：原先这里还有 /#testimonials 与 /#faq 两个锚点。新版落地页
// 收缩成了「玩法 / 演示 / 特色」三段，已经**没有**这两个 section —— 留着就是
// 点了没反应的死链。会员方案现指 App 内的 /home/membership（价格页 /pricing
// 已下线，308 重定向到这里），而不是保留两个空锚点。
const productLinks = [
  { href: "/features", label: "功能介绍" },
  { href: "/home/membership", label: "会员方案" },
  { href: "/releases", label: "版本更新" },
]

// 2026-11 按设计稿去掉「学习内容」一列：四个内容页入口不再挂在全站页脚。
// 这批页面之间仍有「其他场景 / 继续阅读」互链，站点地图也照常收录，
// 只是不再从每一页的页脚往下分发 —— 页脚改回「产品 / 公司 / 联系」三块。

const companyLinks = [
  { href: "/terms", label: "用户协议" },
  { href: "/privacy", label: "隐私政策" },
  // 儿童隐私此前只有《隐私政策》第 7 节的一句话，登录页与落地页却都摆着
  // 「《儿童隐私保护政策》」的链接 —— 现在补上了独立页，页脚也一并放出来。
  { href: "/children-privacy", label: "儿童隐私" },
]

export function Footer() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="px-5 xl:px-20 py-12 xl:py-16">
        {/* Main columns */}
        <div className="grid grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
          {/* Brand */}
          <div className="col-span-2 lg:col-span-3 flex flex-col gap-4">
            <Link href="/" className="flex items-center gap-2.5">
              {/* 尺寸与落地页页脚同层级（m00559 比例 + m00630 整体放大）——
                  高 48px（宽 72 = 48×1.494 跟随源图比，m00858 紧裁横版）
                  vs 26px 文字，公开页页脚保持同一套品牌比例。 */}
              <Image src="/brand/icon.png" alt={BRAND.nameZh} width={72} height={48} />
              <span className="font-brand text-[26px] text-foreground">
                {BRAND.lockup}
              </span>
            </Link>
            <p className="text-[13px] text-muted-foreground leading-relaxed max-w-xs">
              {BRAND.tagline}。打一句、记一句、学会一句。
            </p>
          </div>

          {/* 产品 */}
          <div className="col-span-1 lg:col-span-3 flex flex-col gap-3">
            <h4 className="text-sm font-bold text-foreground mb-1">产品</h4>
            {productLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="text-[13px] text-muted-foreground hover:text-foreground transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>

          {/* 公司 */}
          <div className="col-span-1 lg:col-span-3 flex flex-col gap-3">
            <h4 className="text-sm font-bold text-foreground mb-1">公司</h4>
            {companyLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="text-[13px] text-muted-foreground hover:text-foreground transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>

          {/* 联系我们（12 栏网格：品牌 3 + 产品 3 + 公司 3 + 这里 3）
              标题原为「关注我们」——现在这列主位是客服码，不是「关注」，改名更诚实。
              两张码并排的宽度约束：lg 断点下这一栏只有 ~222px（grid 12 × gap-8，
              lg 用 px-5 而不是 xl 的 px-20），96×2 + gap-4 = 208 刚够。再放大就会
              顶到「公司」那一栏，别把尺寸调回去。 */}
          <div className="col-span-2 lg:col-span-3 flex flex-col gap-3">
            <h4 className="text-sm font-bold text-foreground mb-1">联系我们</h4>
            {/*
              客服电话（2026-11 用户要求）：排在二维码**之前**，因为打电话是这里唯一
              不需要扫码、不需要微信的动作 —— 手机点一下就是拨号盘。

              显示分段、链接用裸数字：`tel:` 里的连字符在部分安卓拨号器上会被原样
              带进号码，分段只留给眼睛看。号码和业务方给的一致，别在这里加区号。
            */}
            <a
              href={contactTelHref()}
              className="text-[13px] text-muted-foreground hover:text-foreground transition-colors"
            >
              客服电话 {CONTACT_PHONE_DISPLAY}
            </a>
            {/* 交互在 FooterQrCodes 里：hover 放大 + 点击开大图（手机可长按保存） */}
            <FooterQrCodes />
          </div>
        </div>

        {/* Bottom bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 mt-8 pt-6 border-t border-border">
          <span className="text-xs text-muted-foreground">
            &copy; 2026 <span className="font-brand">{brandLockupWithEn()}</span> &middot; {SITE_HOST}
            {ICP_BEIAN && (
              <>
                &nbsp;&middot;&nbsp; {ICP_BEIAN}
              </>
            )}
          </span>
          <span className="text-xs text-muted-foreground">
            Made with &#10084; for Chinese English learners
          </span>
        </div>
      </div>
    </footer>
  )
}
