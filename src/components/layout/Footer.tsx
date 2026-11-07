import Link from "next/link"
import Image from "next/image"
import { BRAND, brandLockupWithEn } from "@/lib/brand"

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

// 页脚「学习内容」列：公开内容页的站内入口。
// 一方面给真人访客「先看内容、再决定注册」的路径，另一方面是线1 SEO 的
// 内链建设：页脚出现在全站每个公开页上，爬虫从任何一页都能发现这批内容页。
// 这里刻意挑 4 个代表入口而不是 9 个全放（9 个会稀释页脚信噪比），全量互链在
// 场景页/指南页之间的「其他场景」「继续阅读」区块里。
const learningLinks = [
  { href: "/scenes/daily", label: "日常英语句子" },
  { href: "/scenes/exam", label: "考试英语句子" },
  { href: "/guides/translation-practice", label: "翻译练习方法" },
  { href: "/guides/typing-english", label: "打字学英语" },
]

const companyLinks = [
  { href: "/terms", label: "用户协议" },
  { href: "/privacy", label: "隐私政策" },
  // 儿童隐私此前只有《隐私政策》第 7 节的一句话，登录页与落地页却都摆着
  // 「《儿童隐私保护政策》」的链接 —— 现在补上了独立页，页脚也一并放出来。
  { href: "/children-privacy", label: "儿童隐私" },
]

/**
 * 页脚二维码。
 *
 * 改版前「公众号」与「客服」两个格子指向**同一张图**（/wechat-oa.jpeg）——
 * 扫「客服」实际得到的是公众号，是一个会误导用户的假入口。
 *
 * 那个坑的解法是「只渲染确实有独立图片的入口，缺图宁可不放」。2026-11 企业微信
 * 认证开通后拿到了真正的客服码，这条约束才解除：
 *
 *   · `/wechat-kf.png` —— 企业微信「微信客服」后台导出的客服卡片，裁掉了
 *     卡片上的标题文字与绿色底栏，只留 378×378 的方形码 + 4 个模块的安静区。
 *     **不要**直接把 700×908 的原始卡片塞进 100px 的格子：`object-cover` 会把
 *     标题和绿底一起裁成半截，码本身也会被压小、扫不出来。
 *   · 顺序把「客服」放前面：它是这里唯一**能直接解决问题**的入口，公众号更多是
 *     内容与通知。
 *
 * 换码时只改这个数组，别在 JSX 里加分支。
 */
const QR_CODES = [
  { src: "/wechat-kf.png", label: "微信客服" },
  { src: "/wechat-oa.jpeg", label: "公众号" },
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
          <div className="col-span-1 lg:col-span-2 flex flex-col gap-3">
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

          {/* 学习内容 */}
          <div className="col-span-1 lg:col-span-2 flex flex-col gap-3">
            <h4 className="text-sm font-bold text-foreground mb-1">学习内容</h4>
            {learningLinks.map((link) => (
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
          <div className="col-span-1 lg:col-span-2 flex flex-col gap-3">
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

          {/* 联系我们（12 栏网格：品牌 3 + 产品 2 + 学习内容 2 + 公司 2 + 这里 3）
              标题原为「关注我们」——现在这列主位是客服码，不是「关注」，改名更诚实。
              两张码并排的宽度约束：lg 断点下这一栏只有 ~222px（grid 12 × gap-8，
              lg 用 px-5 而不是 xl 的 px-20），96×2 + gap-4 = 208 刚够。再放大就会
              顶到「公司」那一栏，别把尺寸调回去。 */}
          <div className="col-span-2 lg:col-span-3 flex flex-col gap-3">
            <h4 className="text-sm font-bold text-foreground mb-1">联系我们</h4>
            <div className="flex flex-wrap gap-4">
              {QR_CODES.map((qr) => (
                <div key={qr.label} className="flex flex-col items-center gap-2">
                  <div className="w-[96px] h-[96px] rounded-xl bg-card border border-border overflow-hidden">
                    {/* 二维码不交给图片优化器：缩放重采样会让模块边缘发虚，
                        96px 的原图只有十几 KB，省这点流量不值当。 */}
                    <Image
                      src={qr.src}
                      alt={`${qr.label}二维码`}
                      width={96}
                      height={96}
                      unoptimized
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="text-[12px] text-muted-foreground">{qr.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 mt-8 pt-6 border-t border-border">
          <span className="text-xs text-muted-foreground">
            &copy; 2026 <span className="font-brand">{brandLockupWithEn()}</span> &middot; typenow.cn
            &nbsp;&middot;&nbsp; 晋ICP备2026006473号
          </span>
          <span className="text-xs text-muted-foreground">
            Made with &#10084; for Chinese English learners
          </span>
        </div>
      </div>
    </footer>
  )
}
