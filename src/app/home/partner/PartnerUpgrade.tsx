"use client"

import Link from "next/link"
import {
  BadgePercent, CheckCircle2, Crown, Link2, Rocket, Zap,
} from "lucide-react"
import {
  ATTRIBUTION_LABEL,
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_RATE,
  commissionPercent,
} from "@/lib/partner-rules"
import { findPlan, formatYuan } from "@/lib/pricing"
import { PartnerCheckoutButton } from "../membership/PartnerCheckoutButton"
import { FreePartnerApply } from "./FreePartnerApply"

/**
 * 推广中心 · 未开通合伙人版的引导页（2026-11 用户要求）。
 *
 * 用户原话：「推广中心如果未开通合伙人版的话，就显示引导开通合伙人，
 * 不要显示合伙人招募的内容了」。
 *
 * 之前这里直接渲染 `PartnerJoin`（682 行的招募长页：Hero / 为什么分享 /
 * 谁适合 / 渠道矩阵 / 分享场景 / 产品实力 / 品牌故事 / 三步流程 / FAQ），
 * 用户进「推广中心」像被塞了一张传单，且分不清这是工作台还是招商页。
 *
 * 现在两个入口分工明确：
 *   · 推广中心（本页，未开通）：只回答「要不要开通」—— 权益、价格、开通按钮、
 *     以及一条「查看完整计划介绍」的链接；
 *   · /home/partner-recruit（侧边栏「合伙人招募」）：完整计划介绍，想细看的人进去看。
 *
 * ⚠️ 合规：`FreePartnerApply`（免费申请通道）必须仍然可达 —— 它是
 * 「付费不是取得推广资格的对价」的合规支点，理由见 FreePartnerApply 文件头。
 * 页面可以变简洁，这个入口不能因为简洁而消失。
 */

const partnerPlan = findPlan("partner")

/** 金额与比例一律取事实源，不在文案里写死。 */
const priceText = partnerPlan ? formatYuan(partnerPlan.firstAmount) : "¥699"
const standardText = partnerPlan
  ? formatYuan(partnerPlan.listAmount ?? partnerPlan.standardAmount)
  : "¥999"
const FIRST_PCT = commissionPercent(COMMISSION_RATE.subscription.first)
const RENEW_PCT = commissionPercent(COMMISSION_RATE.subscription.renewal)

const benefits = [
  {
    icon: Crown,
    title: "全站学习权益 · 终身有效",
    desc: "畅学版全部权益一次买断：全部课程、跟读评分、AI 私教助手与句子讲解额度，不再续费。",
  },
  {
    icon: BadgePercent,
    title: `首单 ${FIRST_PCT} · 续签 ${RENEW_PCT} 分佣`,
    desc: `邀请关系${ATTRIBUTION_LABEL}：好友注册后 ${ATTRIBUTION_WINDOW_DAYS} 天内首次付款即正式绑定，此后按实际成交金额计佣，续费同样计佣。仅单级推广。`,
  },
  {
    icon: Link2,
    title: "专属链接 · 二维码 · 海报",
    desc: "推广中心内一键生成带结算标记的物料；佣金当日入账、当日即可提现。",
  },
]

export default function PartnerUpgrade() {
  return (
    <div className="partner-wrap">
      {/* ── Hero：一句话说清现状与下一步 ── */}
      <div className="hero-banner">
        <div className="content">
          <span className="hero-label">
            <Rocket />
            推广中心
          </span>
          <h1>
            开通<span>合伙人版</span>，开启推广返佣
          </h1>
          <p>
            你还没有开通合伙人版。开通后即可在推广中心生成专属邀请链接、二维码与海报，
            查看佣金明细并随时提现。
          </p>
          <div className="hero-actions">
            <PartnerCheckoutButton className="btn-hero">
              <Zap />
              立即开通合伙人版
            </PartnerCheckoutButton>
          </div>
        </div>
      </div>

      {/* ── 权益 + 价格（复用招募页的样式类，不新增 CSS）── */}
      <div className="story-section">
        <h2 className="story-title">开通后你会得到</h2>
        <div className="cta-panel">
          <div className="cta-inner">
            <div className="cta-col-left">
              <h4 className="cta-h4 is-gold">
                <Crown />
                合伙人版权益
              </h4>
              <div className="cta-feat-list">
                {benefits.map((b) => (
                  <div key={b.title} className="cta-feat">
                    <div className="cta-feat-check">
                      <b.icon />
                    </div>
                    <div>
                      <strong className="cta-feat-title">{b.title}</strong>
                      <span className="cta-feat-desc">{b.desc}</span>
                    </div>
                  </div>
                ))}
              </div>

              <p className="cta-feat-desc" style={{ marginTop: 14 }}>
                想先看清佣金规则、分享场景与常见问题？
                <Link href="/home/partner-recruit" style={{ fontWeight: 600, marginLeft: 4 }}>
                  查看完整计划介绍 →
                </Link>
              </p>
            </div>

            <div className="cta-price-box">
              <div className="cta-kicker">合伙人版</div>
              <div className="cta-price">
                <span>¥</span>
                {priceText.replace("¥", "")}
              </div>
              <p className="cta-price-sub">/ 终身权益 + 推广资格</p>
              <div className="cta-divider" />
              <PartnerCheckoutButton className="cta-join-btn">
                马上开通
              </PartnerCheckoutButton>
              <p className="cta-note">
                <Zap />
                标准价 {standardText}，首期优惠价以实际成交为准
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── 合规支点：免费申请通道（不可删，见文件头）── */}
      <div className="story-section">
        <div className="cta-feat">
          <div className="cta-feat-check">
            <CheckCircle2 />
          </div>
          <div>
            <strong className="cta-feat-title">不想付费？可以申请免费开通</strong>
            <span className="cta-feat-desc">
              填写推广意愿与推广能力即可提交申请，审核通过后同样获得推广资格。
            </span>
            <FreePartnerApply />
          </div>
        </div>
      </div>
    </div>
  )
}
