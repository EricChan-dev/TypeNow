import { describe, expect, it } from "vitest"
import { hashPassword, validatePassword, verifyPassword } from "@/lib/auth/password"

describe("password policy", () => {
  it("accepts 8–32 Unicode code points with ASCII letters and digits", () => {
    for (const value of ["abc12345", "Abc123!@", "a1".repeat(16), "a1😀😀😀😀😀😀"]) {
      expect(validatePassword(value)).toEqual({ ok: true })
    }
  })

  it("rejects invalid length, missing character classes, and common weak passwords", () => {
    for (const value of ["a1", "a".repeat(8), "1".repeat(8), "        ", "a1".repeat(17), "password1", "Password123", "qwerty123"]) {
      expect(validatePassword(value).ok, value).toBe(false)
    }
    expect(validatePassword("a1😀😀😀😀😀").ok).toBe(false)
    expect(validatePassword(`a1${"😀".repeat(31)}`).ok).toBe(false)
  })
})

describe("scrypt password storage", () => {
  it("encodes a 16-byte salt and 64-byte digest and verifies the password", async () => {
    const hash = await hashPassword("Abc123!@")
    expect(hash).toMatch(/^scrypt\$1\$N=16384,r=8,p=1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/)
    expect(hash).not.toContain("Abc123!@")
    const [, , , salt, digest] = hash.split("$")
    expect(Buffer.from(salt, "base64url")).toHaveLength(16)
    expect(Buffer.from(digest, "base64url")).toHaveLength(64)
    expect(await verifyPassword("Abc123!@", hash)).toBe(true)
    expect(await verifyPassword("Wrong123!", hash)).toBe(false)
  })

  it("uses a fresh random salt for each hash", async () => {
    expect(await hashPassword("Abc123!@")).not.toBe(await hashPassword("Abc123!@"))
  })

  it("rejects malformed, noncanonical, or unsupported encodings", async () => {
    const hash = await hashPassword("Abc123!@")
    const parts = hash.split("$")
    for (const invalid of ["", `${hash}$extra`, hash.replace("scrypt$1$", "scrypt$2$"), hash.replace("N=16384", "N=32768"), `${parts.slice(0, 3).join("$")}$!${parts[3]}$${parts[4]}`, `${parts.slice(0, 4).join("$")}$AA`, `${parts.slice(0, 4).join("$")}$${"A".repeat(100_000)}`, `${hash}=`]) {
      expect(await verifyPassword("Abc123!@", invalid), invalid).toBe(false)
    }
  })
})
