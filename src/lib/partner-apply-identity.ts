import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "crypto"
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "fs/promises"
import path from "path"

export const IDENTITY_RETENTION_MS = 30 * 24 * 3600_000
export const IDENTITY_REF_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function validIdentityNumber(value: string): boolean {
  if (!/^[1-9]\d{16}[\dX]$/.test(value)) return false
  const birth = `${value.slice(6, 10)}-${value.slice(10, 12)}-${value.slice(12, 14)}`
  const date = new Date(`${birth}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== birth || date > new Date() || Number(value.slice(6, 10)) < 1900) return false
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
  const sum = weights.reduce((n, w, i) => n + Number(value[i]) * w, 0)
  return "10X98765432"[sum % 11] === value[17]
}
export function maskIdentityNumber(value: string): string { return `${value.slice(0, 3)}***********${value.slice(-4)}` }
export function redactIdentityNumbers(value: string): string { return value.replace(/\d{17}[\dXx]/g, (id) => maskIdentityNumber(id)) }
function key(): Buffer {
  const raw = process.env.PARTNER_APPLY_IDENTITY_KEY ?? ""
  if (!/^[a-fA-F0-9]{64}$/.test(raw)) throw new Error("identity_storage_unconfigured")
  return Buffer.from(raw, "hex")
}
export function identityStorageConfigured(): boolean { try { key(); return true } catch { return false } }
function dir(): string { return path.join(process.cwd(), ".private-uploads", "partner-identity") }
export interface ApplicationIdentity { userId: string; realName: string; idNumber: string; consentAt: string; expiresAt: string }
// 认证标签绑定文件引用，防止密文被移到另一申请名下。
export function encryptIdentity(data: ApplicationIdentity, ref: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  cipher.setAAD(Buffer.from(ref))
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()])
  return JSON.stringify({ iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex"), body: body.toString("base64") })
}
export function decryptIdentity(raw: string, ref: string): ApplicationIdentity {
  const record = JSON.parse(raw)
  const cipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(record.iv, "hex"))
  cipher.setAAD(Buffer.from(ref)); cipher.setAuthTag(Buffer.from(record.tag, "hex"))
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(record.body, "base64")), cipher.final()]).toString("utf8"))
}
export async function saveApplicationIdentity(userId: string, realName: string, idNumber: string): Promise<string> {
  const ref = randomUUID()
  const now = new Date()
  const encrypted = encryptIdentity({ userId, realName, idNumber, consentAt: now.toISOString(), expiresAt: new Date(+now + IDENTITY_RETENTION_MS).toISOString() }, ref)
  await mkdir(dir(), { recursive: true, mode: 0o700 })
  await writeFile(path.join(dir(), `${ref}.json`), encrypted, { mode: 0o600, flag: "wx" })
  return ref
}
export async function deleteApplicationIdentity(ref: string): Promise<void> {
  if (!IDENTITY_REF_RE.test(ref)) return
  try { await unlink(path.join(dir(), `${ref}.json`)) } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
}
export async function readApplicationIdentity(ref: string): Promise<ApplicationIdentity | null> {
  if (!IDENTITY_REF_RE.test(ref)) return null
  let raw: string
  try { raw = await readFile(path.join(dir(), `${ref}.json`), "utf8") } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error }
  const data = decryptIdentity(raw, ref)
  if (Date.parse(data.expiresAt) <= Date.now()) { await deleteApplicationIdentity(ref); return null }
  return data
}
export async function cleanupApplicationIdentities(): Promise<number> {
  key()
  let files: string[]
  try { files = await readdir(dir()) } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0; throw error }
  let removed = 0
  for (const file of files) {
    const ref = file.replace(/\.json$/, "")
    if (!IDENTITY_REF_RE.test(ref)) continue
    // 清理不依赖解密，旧密钥轮换或损坏记录也不能阻断过期删除。
    const info = await stat(path.join(dir(), file))
    if (info.mtimeMs + IDENTITY_RETENTION_MS <= Date.now()) { await deleteApplicationIdentity(ref); removed++ }
  }
  return removed
}
