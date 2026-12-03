"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import Image from "next/image"
import { GraduationCap, Menu, X, User, Settings, Crown, LogOut } from "lucide-react"
import { signOutAction } from "@/app/actions/auth"
import { cn } from "@/lib/utils"
import { BRAND } from "@/lib/brand"
import { UserActions } from "@/components/layout/UserActions"
import { SaveToDesktopNavButton } from "@/components/home/InstallAppBanner"

// 锚点对齐新版落地页的三个区块：玩法 / 演示 / 特色。
// section 值必须与 page.tsx 里的 section id 一致，否则 scrollIntoView 会静默失败。
const navLinks = [
  { href: "#features", label: "核心玩法", section: "features" },
  { href: "#demo", label: "试玩演示", section: "demo" },
  { href: "#highlights", label: "产品特色", section: "highlights" },
]

interface UserProfile {
  name: string | null
  avatar: string | null
  is_pro: boolean
  level: number
}

export function Navbar() {
  const pathname = usePathname()
  const router = useRouter()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [user, setUser] = useState<UserProfile | null>(null)
  const [authLoading, setAuthLoading] = useState(true)

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then(({ user: u }) => { setUser(u); setAuthLoading(false) })
      .catch(() => setAuthLoading(false))
  }, [])

  async function handleLogout() {
    setUser(null)
    try {
      await signOutAction()
    } catch {
      // ignore — proceed to redirect anyway
    }
    window.location.href = "/"
  }

  const scrollToSection = useCallback((sectionId: string) => {
    if (pathname === "/") {
      if (sectionId === "hero") {
        window.scrollTo({ top: 0, behavior: "smooth" })
      } else {
        const el = document.getElementById(sectionId)
        if (el) el.scrollIntoView({ behavior: "smooth" })
      }
    } else {
      router.push(`/?scroll=${sectionId}`)
    }
  }, [pathname, router])

  const isLoggedIn = !!user

  return (
    <header className="w-full border-b border-border bg-background">
      <div className="flex h-[64px] sm:h-[72px] items-center justify-between gap-2 px-3 sm:px-5 xl:px-20">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
          {/* 图标：AI 生成的彩色徽标（猫 + 书）去水印抠图版 public/brand/icon.png
              （源图 512×343 紧裁版，显示 44px 高时 DPR 余量充足）。生成与核验过程见
              brand/web-logo/README.md。深色主题已移除，不再需要深色变体。
              尺寸：高 44px（m00630 档），宽 66 = 44×1.494 跟随源图宽高比
              （m00858 紧裁后为横版图，属性比与实际一致防拉伸）。 */}
          <Image src="/brand/icon.png" alt={BRAND.nameZh} width={66} height={44} className="h-8 w-auto sm:h-11 shrink-0" />
          <span className="font-brand text-[20px] sm:text-[28px] text-accent whitespace-nowrap">{BRAND.lockup}</span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden lg:flex items-center gap-8">
          {navLinks.map((link) => (
            <button
              key={link.section}
              onClick={() => scrollToSection(link.section)}
              className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {link.label}
            </button>
          ))}
          {isLoggedIn && (
            <Link
              href="/home"
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 transition-colors"
            >
              <GraduationCap className="h-4 w-4" />
              学习中心
            </Link>
          )}
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <SaveToDesktopNavButton className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-border bg-background px-2 py-1 sm:px-3 sm:py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors whitespace-nowrap" />
          <UserActions variant="public" />
          <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="lg:hidden p-1.5 text-muted-foreground hover:text-foreground shrink-0" aria-label="菜单">
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-border bg-background px-5 py-4 space-y-3">
          {navLinks.map((link) => (
            <button key={link.section} onClick={() => { scrollToSection(link.section); setMobileMenuOpen(false) }}
              className="block text-sm text-muted-foreground py-1.5 w-full text-left">{link.label}</button>
          ))}
          {authLoading ? (
            <div className="py-2 text-sm text-muted-foreground">加载中...</div>
          ) : isLoggedIn ? (
            <>
              <Link href="/home" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-2 text-sm text-foreground py-1.5"><User className="h-4 w-4" /> 个人主页</Link>
              <Link href="/home/settings" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-2 text-sm text-foreground py-1.5"><Settings className="h-4 w-4" /> 设置</Link>
              {!user.is_pro && <Link href="/home/membership" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-2 text-sm text-foreground py-1.5"><Crown className="h-4 w-4 text-amber-500" /> 升级会员</Link>}
              <div className="pt-2 border-t border-border">
                <div className="flex items-center gap-3 py-2">
                  <div className={cn("flex items-center justify-center h-8 w-8 rounded-full text-xs font-bold", user.avatar ? "" : "bg-accent text-white")}>{(user.name || "U")[0].toUpperCase()}</div>
                  <div><p className="text-sm font-medium text-foreground">{user.name || "用户"}</p><p className="text-xs text-muted-foreground">Lv.{user.level} · {user.is_pro ? "PRO 会员" : "普通会员"}</p></div>
                </div>
                <button onClick={() => { handleLogout(); setMobileMenuOpen(false) }} className="flex items-center gap-2 text-sm text-muted-foreground py-1.5 w-full"><LogOut className="h-4 w-4" /> 退出登录</button>
              </div>
            </>
          ) : (
            <div className="pt-2">
              <Link href="/login" onClick={() => setMobileMenuOpen(false)} className="block text-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">登录</Link>
            </div>
          )}
        </div>
      )}
    </header>
  )
}
