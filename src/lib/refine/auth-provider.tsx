"use client"

import type { AuthProvider } from "@refinedev/core"

export const authProvider: AuthProvider = {
  /**
   * 后台没有独立登录入口：管理员走主站登录（手机号 / 微信），
   * 身份由 users.role 或 ADMIN_PHONES 决定（判定见 lib/admin-identity）。
   */
  login: async () => ({
    success: false,
    error: {
      name: "AdminLoginNotSupported",
      message: "后台没有独立登录入口，请先在主站登录管理员账号，再访问 /admin。",
    },
  }),

  logout: async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" })
    return { success: true, redirectTo: "/admin/login" }
  },

  check: async () => {
    /**
     * 统一向 `/api/admin/whoami` 询问服务端鉴权结果（含开发态 `ADMIN_DEV_BYPASS=1`
     * 或开发态真实管理员 cookie），避免前端直接按 NODE_ENV 放行导致页面打开但接口全 401。
     */
    const res = await fetch("/api/admin/whoami")
    if (!res.ok) {
      return { authenticated: false, redirectTo: "/admin/login", logout: true }
    }
    const { isAdmin } = (await res.json().catch(() => ({ isAdmin: false }))) as {
      isAdmin?: boolean
    }
    if (!isAdmin) {
      return { authenticated: false, redirectTo: "/admin/login", logout: true }
    }
    return { authenticated: true }
  },

  getPermissions: async () => ["admin"],

  getIdentity: async () => {
    const res = await fetch("/api/auth/me")
    const { user } = await res.json().catch(() => ({ user: null }))
    if (!user) return null
    return { id: user.id, name: user.name || "管理员", avatar: user.avatar }
  },

  onError: async (error) => {
    const statusCode = (error as { statusCode?: number } | null)?.statusCode
    if (statusCode === 401) {
      return { logout: true, redirectTo: "/admin/login", error }
    }
    console.error("Auth error:", error)
    return { error }
  },
}
