"use client"

import { useEffect, useMemo, useState } from "react"
import {
  ExportOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuOutlined,
  SearchOutlined,
  UserOutlined,
} from "@ant-design/icons"
import { Avatar, Button, Input, Modal, Space, Tag, Tooltip, Typography } from "antd"
import { useThemedLayoutContext } from "@refinedev/antd"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { BRAND } from "@/lib/brand"
import { resources } from "@/lib/refine/resources"

const { Text } = Typography

interface NavEntry {
  name: string
  label: string
  groupLabel: string | null
  href: string
  keywords: string
}

const EXTRA_KEYWORDS: Record<string, string> = {
  dashboard: "首页 概览 今日 数据 总览",
  finance: "经营 收入 利润 佣金 看板 报表",
  courses: "课程 教材 封面 上架 下架 回收站",
  studio: "审核 投稿 孵化 课程审核",
  lessons: "课时 章节 目录",
  sentences: "句子 断句 词块 翻译 回收站",
  materials: "教材 导入 上传 pdf word",
  media: "素材 图片 视频 外链",
  knowledge: "知识库 文章 语法 讲解",
  users: "用户 账号 会员 等级 角色 合伙人",
  "practice-records": "练习 打字 答题 记录",
  feedback: "反馈 工单 建议 bug 客诉",
  "wecom-kf": "客服 微信 企业微信 会话 消息 回复",
  "payment-orders": "支付 订单 微信支付 支付宝 流水",
  withdrawals: "提现 打款 出款 核对 佣金",
  subscriptions: "订阅 会员 退款 推广资格 合伙人审批",
  "finance-tools": "对账 导出 csv 异常 扫描 账单",
  "finance-settlements": "结算 档案 税务 申报 个税",
  "ai-chats": "ai 对话 私教 小咪 问答",
  "ai-cost": "ai 成本 token 费用 模型",
  "content-analytics": "内容 分析 热度 完课 留存",
  analytics: "数据 漏斗 转化 获客 渠道",
  events: "埋点 事件 轨迹 行为",
  "audit-logs": "审计 日志 操作 安全 记录",
  sms: "短信 验证码 回执 阿里云",
}

function buildNavEntries(): NavEntry[] {
  const groups = new Map<string, string>()
  for (const r of resources) {
    if (!r.list && typeof r.meta?.label === "string") {
      groups.set(r.name, r.meta.label)
    }
  }
  const out: NavEntry[] = []
  for (const r of resources) {
    if (typeof r.list !== "string") continue
    const label = typeof r.meta?.label === "string" ? r.meta.label : r.name
    const parent = typeof r.meta?.parent === "string" ? r.meta.parent : null
    const groupLabel = parent ? (groups.get(parent) ?? null) : null
    const extra = EXTRA_KEYWORDS[r.name] ?? ""
    out.push({
      name: r.name,
      label,
      groupLabel,
      href: r.list,
      keywords: `${label} ${groupLabel ?? ""} ${r.list} ${r.name} ${extra}`.toLowerCase(),
    })
  }
  return out
}

const NAV_ENTRIES = buildNavEntries()

/**
 * 当前路径命中的菜单项（取最长前缀，保证 `/admin/courses/new` 命中课程管理而非仪表盘）。
 */
function resolveCurrentNav(pathname: string): { label: string; groupLabel: string | null } {
  const matched = NAV_ENTRIES
    .filter((r) => pathname === r.href || pathname.startsWith(`${r.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]

  if (!matched) return { label: "管理后台", groupLabel: null }
  return { label: matched.label, groupLabel: matched.groupLabel }
}

interface AdminIdentity {
  name: string
  avatar: string | null
  via: string | null
}

export function AdminMobileBar() {
  const pathname = usePathname()
  const router = useRouter()
  const { setMobileSiderOpen } = useThemedLayoutContext()

  const [paletteOpen, setPaletteOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [activeIdx, setActiveIdx] = useState(0)
  const [identity, setIdentity] = useState<AdminIdentity | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)

  const current = resolveCurrentNav(pathname)

  // 拉取当前管理员身份与鉴权来源
  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch("/api/admin/whoami").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([who, me]) => {
      if (cancelled) return
      const user = me?.user
      const via = typeof who?.via === "string" ? who.via : null
      if (user) {
        setIdentity({
          name: user.name || "管理员",
          avatar: user.avatar || null,
          via,
        })
      } else if (via === "dev-bypass") {
        setIdentity({
          name: "开发管理员",
          avatar: null,
          via: "dev-bypass",
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // 全局 ⌘K / Ctrl+K 唤起菜单速查面板
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return NAV_ENTRIES
    return NAV_ENTRIES.filter((item) => item.keywords.includes(q))
  }, [query])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await fetch("/api/admin/auth/logout", { method: "POST" })
      router.replace("/admin/login")
    } finally {
      setLoggingOut(false)
    }
  }

  function jumpTo(href: string) {
    setPaletteOpen(false)
    setQuery("")
    router.push(href)
  }

  return (
    <>
      <header className="admin-topbar">
        <div className="admin-topbar-left">
          <button
            type="button"
            className="admin-mobile-bar-menu"
            aria-label="打开菜单"
            onClick={() => setMobileSiderOpen(true)}
          >
            <MenuOutlined />
          </button>
          <div className="admin-topbar-breadcrumb">
            {current.groupLabel ? (
              <>
                <span className="admin-topbar-group">{current.groupLabel}</span>
                <span className="admin-topbar-sep">/</span>
              </>
            ) : null}
            <span className="admin-topbar-title">{current.label}</span>
          </div>
        </div>

        <div className="admin-topbar-right">
          <button
            type="button"
            className="admin-cmdk-trigger"
            onClick={() => {
              setQuery("")
              setActiveIdx(0)
              setPaletteOpen(true)
            }}
            aria-label="快速跳转菜单"
          >
            <SearchOutlined style={{ fontSize: 13 }} />
            <span className="admin-cmdk-text">快速跳转菜单…</span>
            <kbd className="admin-cmdk-kbd">⌘K</kbd>
          </button>

          <Tooltip title="打开学习中心主站">
            <Link href="/home" className="admin-topbar-site-link">
              <Button size="small" icon={<HomeOutlined />}>
                <span className="admin-hide-xs">返回主站</span>
              </Button>
            </Link>
          </Tooltip>

          {identity ? (
            <Space size={6} className="admin-topbar-identity">
              <Avatar
                size={24}
                src={identity.avatar || undefined}
                icon={!identity.avatar ? <UserOutlined /> : undefined}
                style={{ backgroundColor: "#6366F1", flexShrink: 0 }}
              />
              <span className="admin-topbar-username admin-hide-xs">{identity.name}</span>
              {identity.via === "dev-bypass" ? (
                <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}>
                  开发旁路
                </Tag>
              ) : null}
            </Space>
          ) : (
            <span className="admin-mobile-bar-brand admin-only-xs">{BRAND.nameZh}</span>
          )}

          <Tooltip title="退出当前登录会话">
            <Button
              size="small"
              type="text"
              icon={<LogoutOutlined />}
              loading={loggingOut}
              onClick={handleLogout}
              aria-label="退出登录"
            >
              <span className="admin-hide-xs">退出</span>
            </Button>
          </Tooltip>
        </div>
      </header>

      <Modal
        open={paletteOpen}
        onCancel={() => setPaletteOpen(false)}
        footer={null}
        title="快速跳转后台模块"
        width={520}
        destroyOnHidden
      >
        <Input
          autoFocus
          allowClear
          prefix={<SearchOutlined style={{ color: "#9ca3af" }} />}
          placeholder="输入模块名称、功能关键词或路径（↑↓ 选择，Enter 跳转）"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActiveIdx(0)
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0))
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              setActiveIdx((i) =>
                filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
              )
            } else if (e.key === "Enter" && filtered[activeIdx]) {
              e.preventDefault()
              jumpTo(filtered[activeIdx].href)
            }
          }}
          style={{ marginBottom: 12 }}
        />

        <div style={{ maxHeight: 340, overflowY: "auto" }}>
          {filtered.length === 0 ? (
            <div style={{ padding: "24px 0", textAlign: "center", color: "#9ca3af", fontSize: 13 }}>
              没有匹配的后台模块
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isCurrent = pathname === item.href || pathname.startsWith(`${item.href}/`)
              const isSelected = idx === activeIdx
              return (
                <div
                  key={item.name}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => jumpTo(item.href)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "8px 12px",
                    borderRadius: 8,
                    cursor: "pointer",
                    background: isSelected ? "#eef2ff" : "transparent",
                    transition: "background 0.12s ease",
                  }}
                >
                  <Space size={8}>
                    {item.groupLabel ? (
                      <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>{item.groupLabel}</Tag>
                    ) : (
                      <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                        概览
                      </Tag>
                    )}
                    <Text strong={isSelected || isCurrent}>{item.label}</Text>
                    {isCurrent ? (
                      <Tag color="processing" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                        当前
                      </Tag>
                    ) : null}
                  </Space>
                  <Space size={6}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {item.href}
                    </Text>
                    <ExportOutlined style={{ fontSize: 11, color: "#9ca3af" }} />
                  </Space>
                </div>
              )
            })
          )}
        </div>
      </Modal>
    </>
  )
}
