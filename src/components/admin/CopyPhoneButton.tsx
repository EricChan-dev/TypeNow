"use client"

import { useState } from "react"
import { App, Button } from "antd"

/**
 * 手机号「复制」按钮。
 *
 * 列表 / 详情只展示脱敏号（见 lib/mask），完整号码要**按需**取：
 * 点一次才向 `/api/admin/users/[id]/phone` 要一次，服务端写一条
 * `reveal` 审计。这样既满足"我要打个电话给这个用户"的实际需求，
 * 又不会让整页 20 个号码随页面源码一起散出去。
 *
 * 复制失败（浏览器不给剪贴板权限、页面不是 https）时不静默失败：
 * 把号码摊在弹窗里让人手动选中，否则按钮看起来"没反应"。
 */
export function CopyPhoneButton({
  userId,
  disabled,
  size = "small",
}: {
  userId: string
  /** 未绑定手机号时禁用，避免点了才报 404 */
  disabled?: boolean
  size?: "small" | "middle"
}) {
  const { message, modal } = App.useApp()
  const [loading, setLoading] = useState(false)

  async function reveal(): Promise<string> {
    const res = await fetch(`/api/admin/users/${userId}/phone`, { credentials: "same-origin" })
    const json = (await res.json().catch(() => ({}))) as { phone?: string; error?: string }
    if (!res.ok || !json.phone) throw new Error(json.error ?? "取手机号失败")
    return json.phone
  }

  async function onClick() {
    setLoading(true)
    try {
      const phone = await reveal()
      try {
        await navigator.clipboard.writeText(phone)
        message.success("手机号已复制")
      } catch {
        // 剪贴板不可用时退化成"摊开给你自己选"
        modal.info({ title: "手机号", content: phone, okText: "关闭" })
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : "取手机号失败")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button type="link" size={size} loading={loading} disabled={disabled} onClick={() => void onClick()}>
      复制
    </Button>
  )
}
