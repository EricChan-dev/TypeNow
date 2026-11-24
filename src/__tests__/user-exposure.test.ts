import { describe, expect, it } from "vitest"
import { readFile } from "node:fs/promises"

const userSource = () => readFile("src/lib/auth/user.ts", "utf8")
const adminDetailSource = () => readFile("src/app/api/admin/users/[id]/route.ts", "utf8")

describe("user credential exposure", () => {
  it("uses an explicit safe projection for generic user lookups", async () => {
    const source = await userSource()
    expect(source).toContain("getTableColumns(users)")
    expect(source).toContain(".select(safeUserColumns)")
    expect(source).not.toMatch(/\.select\(\)\s*\.from\(users\)/)
    expect(source).toContain('"passwordHash"')
    expect(source).toContain('"wechatAccessToken"')
    expect(source).toContain('"wechatRefreshToken"')
    expect(source).toContain('"wechatTokenExpiresAt"')
  })

  it("does not include passwordHash in admin user detail responses", async () => {
    const source = await adminDetailSource()
    expect(source).toMatch(/passwordHash,\s*\n\s*phone, email/)
    expect(source).toMatch(/passwordHash,\s*\n\s*phone: _phone, email: _email/)
  })
})
