import { HomeClient } from "@/components/home/HomeClient"
import { TrialWelcomeModal } from "@/components/home/TrialWelcomeModal"

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  // 昵称不再从服务端透传：顶部问候语已移除，会员卡自己从 /api/auth/me 取。
  //
  // 体验会员首屏弹窗只挂在 /home 这一层（不能挂 layout —— layout 包住全部
  // /home/*，练习页不该被营销弹窗打断）。扫码后带 ?bind_prompt=1 进站这一轮
  // 先让绑定手机号的软引导弹：服务端在客户端改写 URL 之前就能读到参数，
  // 这里直接决定不挂载，没有竞态。
  const params = await searchParams
  const bindPromptRound = params.bind_prompt === "1"
  return (
    <>
      <HomeClient />
      {!bindPromptRound && <TrialWelcomeModal />}
    </>
  )
}
