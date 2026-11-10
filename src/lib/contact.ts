/**
 * 客服联系方式（唯一事实源）。
 *
 * 2026-11 用户要求「网站底部增加联系方式」，给出手机号 16634482010。
 * 页脚其实有**两套互不复用的实现**：
 *
 *   · `src/components/layout/Footer.tsx` —— 公共页（协议/隐私/功能介绍等）的页脚；
 *   · `src/app/(landing-v2)/page.tsx`     —— 首页落地页自己的 `.foot`，
 *     与上面那套不是同一个组件（见 (landing-v2)/layout.tsx 的说明）。
 *
 * 号码写两遍迟早漂移，所以和 BRAND 一样收在一处；改号码只改这里。
 *
 * 显示用分段（`166 3448 2010`）、链接用裸数字：`tel:` 里的空格/连字符在部分
 * 安卓拨号器上会被原样带进号码，分段只留给眼睛看。
 */
export const CONTACT_PHONE = "16634482010"

/** 展示写法（只影响视觉，不影响拨号）。 */
export const CONTACT_PHONE_DISPLAY = "166 3448 2010"

/** `tel:` 链接地址。 */
export function contactTelHref(): string {
  return `tel:${CONTACT_PHONE}`
}
