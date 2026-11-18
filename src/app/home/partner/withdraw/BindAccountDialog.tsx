"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"
import { AlipayBindForm } from "../alipay/AlipayBindForm"

/**
 * 提现页的「就地绑定收款账户」弹窗（2026-11-19 用户要求）。
 *
 * 之前的做法是从黄条点「立即绑定」跳到 `/home/settings` —— 用户正在填金额，
 * 被弹去个人中心，回来还要重新找提现页、重新填金额。用户的原话：
 * 「点击立即绑定，直接弹窗绑支付宝即可，不用跳个人中心」。
 *
 * 表单本身**没有第二份实现**：直接复用 `/home/settings` 里那张卡用的
 * `<AlipayBindForm embedded />`，校验、文案、报错、确认提示全部同一份源码。
 * 这是涉及钱的东西，两处各写一遍迟早会漂移（一处改了实名提示、另一处没改）。
 *
 * 微信没有自助绑定接口：微信零钱的收款身份来自微信登录本身（openid），
 * 不是用户能自己填的账号。所以未绑微信时这里只给一句可执行的说明，
 * 不摆一个点了没反应的按钮。
 */
export function BindAccountDialog({
  open,
  provider,
  onClose,
  onBound,
}: {
  open: boolean
  provider: "wechat" | "alipay"
  onClose: () => void
  /** 绑定成功后重拉看板，让黄条消失、提现按钮解禁 */
  onBound: () => void
}) {
  const isWechat = provider === "wechat"

  // Esc 关闭 + 打开期间锁滚动：弹窗盖住的是提现表单，背后滚动会让位置错乱。
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null

  // 挂到 body 上，不用组件原位（2026-11-19 截图发现的问题）：
  // 原地渲染时它会落进页面祖先的层叠上下文里，手机端底部 tab 栏和 AI 悬浮球
  // 反而盖在弹窗底部那行说明上。挂到 body 之后就只是「z-index 谁大谁在前」。
  return createPortal(
    <div className="bind-dialog" role="dialog" aria-modal="true" aria-labelledby="bind-dialog-title">
      <button type="button" className="bind-dialog__backdrop" aria-label="关闭" onClick={onClose} />
      <div className="bind-dialog__panel">
        <header className="bind-dialog__head">
          <h2 id="bind-dialog-title">绑定收款{isWechat ? "微信零钱" : "支付宝"}</h2>
          <button type="button" className="bind-dialog__close" aria-label="关闭" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="bind-dialog__body">
          {isWechat ? (
            <p className="bind-dialog__tip">
              微信零钱不需要填写账号：它认的是你的微信身份。请用微信打开本站并登录一次，
              之后提现就会打到同一个微信号的零钱里。
            </p>
          ) : (
            <AlipayBindForm embedded onSuccess={onBound} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
