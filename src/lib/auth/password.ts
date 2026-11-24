import { randomBytes, scrypt, timingSafeEqual } from "node:crypto"

const params = "N=16384,r=8,p=1"
const options = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }
const weakPasswords = new Set(["password", "password1", "password123", "12345678", "qwerty", "qwerty123"])

export function validatePassword(value: string): { ok: true } | { ok: false; code: string } {
  const length = Array.from(value).length
  if (length < 8 || length > 32) return { ok: false, code: "length" }
  if (!value.trim() || !/[a-z]/i.test(value) || !/[0-9]/.test(value)) {
    return { ok: false, code: "composition" }
  }
  if (weakPasswords.has(value.toLowerCase())) return { ok: false, code: "weak" }
  return { ok: true }
}

function derive(value: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(value, salt, 64, options, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(value: string): Promise<string> {
  const salt = randomBytes(16)
  const digest = await derive(value, salt)
  return `scrypt$1$${params}$${salt.toString("base64url")}$${digest.toString("base64url")}`
}

export async function verifyPassword(value: string, encoded: string): Promise<boolean> {
  const parts = encoded.split("$")
  if (parts.length !== 5 || parts[0] !== "scrypt" || parts[1] !== "1" || parts[2] !== params) return false
  const [, , , saltText, digestText] = parts
  if (saltText.length !== 22 || digestText.length !== 86 || !/^[A-Za-z0-9_-]+$/.test(saltText) || !/^[A-Za-z0-9_-]+$/.test(digestText)) return false
  const salt = Buffer.from(saltText, "base64url")
  const digest = Buffer.from(digestText, "base64url")
  if (salt.length !== 16 || digest.length !== 64 || salt.toString("base64url") !== saltText || digest.toString("base64url") !== digestText) return false
  const actual = await derive(value, salt)
  return timingSafeEqual(actual, digest)
}
