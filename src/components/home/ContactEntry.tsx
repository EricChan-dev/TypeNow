"use client"

import { useState } from "react"
import { Headset } from "lucide-react"
import { ContactModal } from "@/components/auth/ContactModal"
import { QrImage } from "@/components/common/QrImage"

/**
 * 顶栏「联系我们」入口。
 *
 * 为什么顶栏还要再放一个：账户菜单（UserMenu）里已经有「客服」，但它藏在二级
 * 菜单里，用户遇到登录/支付问题时的第一反应是往页面右上角找。这里把客服码
 * 直接摆出来，hover 就能扫，点一下是大图弹窗。
 *
 * 为什么 hover 浮层用 CSS 而不是 state：浮层只是展示，用 `:hover` / `:focus-within`
 * 驱动不会触发 React 重渲染，鼠标移开立刻收回，也不会出现「点了别处浮层还挂着」。
 * 触屏设备没有 hover，`@media (hover: none)` 里直接隐藏浮层，点击一律走弹窗。
 */
export function ContactEntry() {
  const [open, setOpen] = useState(false)

  return (
    <div className="ha-contact" data-open={open ? "true" : "false"}>
      <button
        type="button"
        className="ha-ico-btn"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="联系我们"
        title="联系我们"
      >
        <Headset className="h-4 w-4" />
        <span className="ha-contact-label">联系我们</span>
      </button>

      {/* 浮层：整块可点，点开大图弹窗（手机上没有 hover，点按钮即可） */}
      <div className="ha-contact-pop">
        <button
          type="button"
          className="ha-contact-pop-inner"
          onClick={() => setOpen(true)}
          aria-label="查看全部联系方式"
        >
          <QrImage src="/wechat-kf.png" alt="微信客服二维码" size={164} />
          <b>扫码联系客服</b>
          <span>企业微信客服，扫完直接发消息，不用加好友</span>
          <em>点击查看更多联系方式</em>
        </button>
      </div>

      <ContactModal open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
