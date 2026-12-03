"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button, Card, Space, Typography, Spin } from "antd"
import { HomeOutlined, LoginOutlined, SwapOutlined } from "@ant-design/icons"
import { BRAND } from "@/lib/brand"

const { Title, Text, Paragraph } = Typography

type State = "checking" | "not-logged-in" | "not-admin"

function safeAdminRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith("/admin") || raw.startsWith("/admin/login")) {
    return "/admin"
  }
  return raw
}

function AdminLoginInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const target = safeAdminRedirect(searchParams.get("redirect"))

  const [state, setState] = useState<State>("checking")
  const [currentName, setCurrentName] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch("/api/admin/whoami").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([who, me]) => {
        if (cancelled) return
        if (who?.isAdmin) {
          router.replace(target)
          return
        }
        const user = me?.user
        if (user?.role === "admin") {
          router.replace(target)
          return
        }
        setCurrentName(user?.name ?? null)
        setState(user ? "not-admin" : "not-logged-in")
      })
      .catch(() => {
        if (!cancelled) setState("not-logged-in")
      })
    return () => {
      cancelled = true
    }
  }, [router, target])

  async function handleSwitchAccount() {
    setSwitching(true)
    try {
      await fetch("/api/admin/auth/logout", { method: "POST" }).catch(() => {})
      router.push(`/login?redirect=${encodeURIComponent(target)}`)
    } finally {
      setSwitching(false)
    }
  }

  if (state === "checking") {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
        <Spin size="large" />
      </div>
    )
  }

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        minHeight: "100vh",
        padding: 16,
        background: "linear-gradient(180deg, #EEF2FF 0%, #F8FAFC 100%)",
      }}
    >
      <Card
        style={{
          width: 440,
          maxWidth: "100%",
          borderRadius: 16,
          boxShadow: "0 12px 32px rgba(15, 23, 42, 0.08)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 48,
              height: 48,
              borderRadius: 12,
              background: "#6366F1",
              color: "#fff",
              fontSize: 22,
              fontWeight: 700,
              marginBottom: 12,
            }}
          >
            喵
          </div>
          <Title level={3} style={{ margin: 0 }}>
            <span className="font-brand">{BRAND.nameZh}</span> 运营管理后台
          </Title>
        </div>

        {state === "not-admin" ? (
          <>
            <Text
              type="warning"
              strong
              style={{ display: "block", textAlign: "center", marginBottom: 16 }}
            >
              当前登录账号暂无后台管理权限
            </Text>
            <Paragraph type="secondary" style={{ fontSize: 13 }}>
              你当前登录的账号为{currentName ? `「${currentName}」` : "普通用户账号"}，未开通后台管理权限。
            </Paragraph>
            <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 24 }}>
              请退出当前账号后，使用已授权的管理员手机号或微信重新登录。
            </Paragraph>
            <Space direction="vertical" size={10} style={{ width: "100%" }}>
              <Button
                type="primary"
                size="large"
                icon={<SwapOutlined />}
                loading={switching}
                block
                onClick={handleSwitchAccount}
              >
                切换管理员账号登录
              </Button>
              <Link href="/home" style={{ display: "block" }}>
                <Button size="large" icon={<HomeOutlined />} block>
                  返回学习中心
                </Button>
              </Link>
            </Space>
          </>
        ) : (
          <>
            <Text type="secondary" style={{ display: "block", textAlign: "center", marginBottom: 16 }}>
              后台与主站共享统一安全会话
            </Text>
            <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 24 }}>
              管理后台不设独立弱口令入口。请使用管理员手机号验证码或微信扫码登录主站后自动进入后台。
            </Paragraph>
            <Space direction="vertical" size={10} style={{ width: "100%" }}>
              <Link href={`/login?redirect=${encodeURIComponent(target)}`} style={{ display: "block" }}>
                <Button type="primary" size="large" icon={<LoginOutlined />} block>
                  前往登录管理员账号
                </Button>
              </Link>
              <Link href="/" style={{ display: "block" }}>
                <Button size="large" icon={<HomeOutlined />} block>
                  返回官网首页
                </Button>
              </Link>
            </Space>
          </>
        )}
      </Card>
    </div>
  )
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
          <Spin size="large" />
        </div>
      }
    >
      <AdminLoginInner />
    </Suspense>
  )
}
