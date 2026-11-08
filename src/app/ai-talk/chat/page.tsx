import { redirect } from "next/navigation"

/** 旧对话页：带上原参数跳到站内版本，避免老链接丢掉选好的老师和场景 */
export default async function LegacyChatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") q.set(k, v)
    else if (Array.isArray(v) && v[0]) q.set(k, v[0])
  }
  const qs = q.toString()
  redirect(`/home/ai-talk/chat${qs ? `?${qs}` : ""}`)
}
