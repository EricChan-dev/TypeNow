import { HomeClientA } from "@/components/home/HomeClientA"
import { TrialWelcomeModal } from "@/components/home/TrialWelcomeModal"

/**
 * /home 首屏（V1 焦点版，2026-11）。
 *
 * 体验会员弹窗只挂在这一层（不能挂 layout —— layout 包住全部 /home/*，练习页
 * 不该被营销弹窗打断）。
 *
 * 2026-11 起没有 `?bind_prompt=1` 这一轮了：手机号是硬闸，没绑的人在
 * /home 的 layout 里就被 redirect 去 /bind-phone，压根走不到这里。原先那个
 * 「先让绑定引导、把体验会员弹窗让出去」的分支随之删掉 —— 两个弹窗不可能
 * 同时出现，硬闸在前。
 *
 * 为什么还留着 HomeClient.tsx：`src/__tests__/membership-benefits.test.ts`
 * 直接读它的源码断言「体验会员」相关文案，删文件会连带测试红。它已经不参与渲染。
 */
export default function HomePage() {
  return (
    <>
      <HomeClientA />
      <TrialWelcomeModal />
    </>
  )
}
