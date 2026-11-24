import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (file: string) => {
  const absolute = path.join(process.cwd(), file)
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : ""
}
const shell = read("src/components/auth/LoginMotionShell.tsx")
const page = read("src/app/login/page.tsx")

// node 环境用源码约束保护客户端边界；指针与布局效果由浏览器验收。
describe("login pointer motion shell", () => {
  it("isolates visual updates in a client wrapper without React state", () => {
    expect(shell.startsWith('"use client"')).toBe(true)
    expect(shell).toContain("children: React.ReactNode")
    expect(shell).toContain("export function LoginMotionShell")
    expect(shell).toContain('className="login-motion-shell"')
    expect(shell).toContain("{children}")
    expect(shell).not.toMatch(/useState|useReducer/)
  })

  it("only listens for fine pointers without reduced motion and tracks preference changes", () => {
    expect(shell).toContain('matchMedia("(pointer: fine)")')
    expect(shell).toContain('matchMedia("(prefers-reduced-motion: reduce)")')
    expect(shell).toMatch(/finePointer\.matches && !reducedMotion\.matches/)
    expect(shell).toMatch(/addEventListener\("pointermove", onPointerMove, \{ passive: true \}\)/)
    expect(shell).toContain('finePointer.addEventListener("change", syncMotion)')
    expect(shell).toContain('reducedMotion.addEventListener("change", syncMotion)')
  })

  it("coalesces coordinates into one animation frame and only updates CSS variables", () => {
    expect(shell).toContain("useRef<number | null>(null)")
    expect(shell).toContain("getBoundingClientRect()")
    expect(shell).toContain("if (frameRef.current !== null) return")
    expect(shell).toContain("frameRef.current = requestAnimationFrame(")
    expect(shell).toContain("frameRef.current = null")
    for (const variable of ["pointer-x", "pointer-y", "parallax-x", "parallax-y"]) {
      expect(shell).toContain(`style.setProperty("--login-${variable}"`)
    }
    expect(shell).not.toMatch(/style\.transform|querySelector/)
  })

  it("removes listeners, cancels pending work and resets visuals on disable or unmount", () => {
    expect(shell).toContain('removeEventListener("pointermove", onPointerMove)')
    expect(shell).toContain("cancelAnimationFrame(frameRef.current)")
    expect(shell).toContain('finePointer.removeEventListener("change", syncMotion)')
    expect(shell).toContain('reducedMotion.removeEventListener("change", syncMotion)')
    expect(shell).toMatch(/return \(\) => \{[\s\S]*stopMotion\(\)/)
    expect(shell).toContain('style.removeProperty("--login-pointer-x")')
    expect(shell).toContain('style.removeProperty("--login-parallax-x")')
  })

  it("wraps the existing server presentation and preserves LoginForm props", () => {
    expect(page).toContain('import { LoginMotionShell } from "@/components/auth/LoginMotionShell"')
    expect(page).not.toContain('"use client"')
    expect(page).toMatch(/<LoginMotionShell>\s*<div className="login-ref">/)
    expect(page).toMatch(/className="logincopyright"[\s\S]*<\/LoginMotionShell>/)
    expect(page).toMatch(/<LoginForm\s+initialTab=\{initialTab\}\s+touchOnly=\{touchOnly\}\s+autoWechatOAuth=\{wechatInApp && !error\}\s*\/>/)
    expect(page).toContain("const touchOnly = !wechatInApp && isTouchPrimaryUserAgent(ua)")
    expect(page).toContain('if (bind === "1") redirect(bindGatePath(safeNextPath(rawNext)))')
    expect(page).toContain("needsPhoneBinding({ phone: user.phone, devBypass })")
    expect(page).toContain('redirect("/home")')
    expect(page).toContain('wechatInApp ? (error ? "phone" : "wechat") : touchOnly ? "phone" : "wechat"')
    expect(page).toContain("<Suspense")
    expect(page).toContain("<LoginBanner />")
    expect(page).toContain("<LoginSupportLinks />")
  })
})
