"use client"

import { Refine, type I18nProvider } from "@refinedev/core"
import routerProvider from "@refinedev/nextjs-router"
import { ThemedLayout } from "@refinedev/antd"
import { App, ConfigProvider, theme as antdTheme, Spin } from "antd"
import zhCN from "antd/locale/zh_CN"
import Link from "next/link"
import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { authProvider } from "@/lib/refine/auth-provider"
import { dataProvider } from "@/lib/refine/data-provider"
import { resources } from "@/lib/refine/resources"
import { AdminMobileBar } from "@/components/admin/AdminMobileBar"
import { BRAND } from "@/lib/brand"
import "@refinedev/antd/dist/reset.css"
import "./admin.css"

const REFINE_ZH_MAP: Record<string, string> = {
  "buttons.create": "新建",
  "buttons.save": "保存",
  "buttons.logout": "退出后台",
  "buttons.delete": "删除",
  "buttons.edit": "编辑",
  "buttons.cancel": "取消",
  "buttons.confirm": "确定",
  "buttons.filter": "筛选",
  "buttons.clear": "清空",
  "buttons.refresh": "刷新",
  "buttons.show": "查看",
  "buttons.undo": "撤销",
  "buttons.import": "导入",
  "buttons.export": "导出",
  "buttons.clone": "复制",
  "buttons.notAccessTitle": "无访问权限",
  "warnWhenUnsavedChanges": "当前有未保存的修改，确定要离开吗？",
  "notifications.success": "操作成功",
  "notifications.error": "操作失败",
  "notifications.createSuccess": "创建成功",
  "notifications.editSuccess": "保存成功",
  "notifications.deleteSuccess": "删除成功",
}

const adminI18nProvider: I18nProvider = {
  translate: (key: string, options?: unknown, defaultMessage?: string) => {
    if (key in REFINE_ZH_MAP) return REFINE_ZH_MAP[key]
    if (typeof options === "string") return options
    if (typeof defaultMessage === "string") return defaultMessage
    return key
  },
  changeLocale: async () => {},
  getLocale: () => "zh-CN",
}

function AdminSiderTitle({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      href="/admin"
      className="admin-sider-brand"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        textDecoration: "none",
        color: "inherit",
      }}
    >
      <span className="admin-sider-logo-badge">喵</span>
      {!collapsed ? (
        <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.2 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: "#1e1b4b" }}>
            {BRAND.nameZh}
          </span>
          <span style={{ fontSize: 11, color: "#6b7280", fontWeight: 500 }}>
            运营管理后台
          </span>
        </span>
      ) : null}
    </Link>
  )
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [status, setStatus] = useState<"checking" | "ok" | "nope">("checking")

  useEffect(() => {
    if (pathname === "/admin/login") {
      setStatus("nope")
      return
    }

    let cancelled = false
    setStatus("checking")

    authProvider
      .check?.()
      .then((res) => {
        if (cancelled) return
        if (res.authenticated) {
          setStatus("ok")
        } else {
          setStatus("nope")
          router.replace(res.redirectTo ?? "/admin/login")
        }
      })
      .catch(() => {
        if (cancelled) return
        setStatus("nope")
        router.replace("/admin/login")
      })

    return () => {
      cancelled = true
    }
  }, [pathname, router])

  if (status === "checking") {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100vh" }}>
        <Spin size="large" />
      </div>
    )
  }

  if (status === "nope") return null

  return <>{children}</>
}

function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  const pathname = usePathname()
  useEffect(() => setMounted(true), [])

  if (!mounted) return null

  const isLoginPage = pathname === "/admin/login"

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        // 深浅色切换已在 2026-10 移除，后台固定用 antd 的浅色算法。
        algorithm: antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: "#6366F1",
          colorInfo: "#6366F1",
          colorLink: "#4F46E5",
          borderRadius: 8,
          colorBgLayout: "#F8FAFC",
          fontFamily:
            "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif",
        },
        components: {
          Card: {
            headerBg: "transparent",
          },
          Table: {
            headerBg: "#F8FAFC",
            headerColor: "#475569",
            rowHoverBg: "#F8FAFC",
          },
          Menu: {
            itemBorderRadius: 8,
            itemSelectedBg: "#EEF2FF",
            itemSelectedColor: "#4F46E5",
          },
        },
      }}
    >
      <App>
        <Refine
          routerProvider={routerProvider}
          authProvider={authProvider}
          dataProvider={dataProvider}
          i18nProvider={adminI18nProvider}
          resources={resources}
          options={{ syncWithLocation: true, warnWhenUnsavedChanges: false }}
        >
          {isLoginPage ? (
            children
          ) : (
            <AuthGate>
              <ThemedLayout Header={AdminMobileBar} Title={AdminSiderTitle}>
                {children}
              </ThemedLayout>
            </AuthGate>
          )}
        </Refine>
      </App>
    </ConfigProvider>
  )
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="admin-root">
      <AdminLayoutContent>{children}</AdminLayoutContent>
    </div>
  )
}
