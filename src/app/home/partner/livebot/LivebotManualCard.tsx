"use client"

import { AlertTriangle, BookOpen, CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react"

interface LivebotManualCardProps {
  defaultOpen?: boolean
}

export function LivebotManualCard({ defaultOpen = false }: LivebotManualCardProps) {
  return (
    <details
      id="livebot-manual"
      open={defaultOpen}
      className="group rounded-2xl border border-slate-200 bg-white shadow-xs"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-4 select-none">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              📖 合伙人自研助播使用手册与防封红线（开播前必读）
            </h2>
            <p className="text-xs text-slate-500">
              涵盖快速上手、电脑/安卓平板运行规范、推荐频率参数、6 大防封红线与常见问题排查
            </p>
          </div>
        </div>
        <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 group-open:hidden">
          展开阅读手册
        </span>
        <span className="hidden rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 group-open:inline">
          收起手册
        </span>
      </summary>

      <div className="space-y-5 border-t border-slate-100 px-5 py-5 text-xs leading-relaxed text-slate-700">
        {/* 一、四步快速上手 */}
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            一、开播四步快速上手
          </h3>
          <ol className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <strong className="text-slate-900">1. 独立设备装连接器：</strong>
              用旁边的电脑（Edge / Chrome）或闲置安卓平板/备用手机（狐猴浏览器）安装最新连接器插件；刷新本页出现输入框即就绪。
            </li>
            <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <strong className="text-slate-900">2. 粘贴直播间并登录老号：</strong>
              粘贴手机抖音复制的分享口令（<code>v.douyin.com/...</code>）或电脑房间号，点「一键打开直播间」。首次使用在隔壁抖音页用<strong>养过的老抖音号</strong>扫一次码即可。
            </li>
            <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <strong className="text-slate-900">3. 先「试看预演」再「正式发言」：</strong>
              首次开播先保持默认的「👀 试看预演」观察 2–3 条模拟回复，确认话术自然后再切右上角「🚀 正式自动发言」。
            </li>
            <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <strong className="text-slate-900">4. 保持窗口可见 + 复盘潜客：</strong>
              电脑切勿最小化浏览器窗口；安卓平板/手机请用系统分屏让抖音页和助播台同屏显示。下播后到右侧「意向潜客雷达」一键复制破冰私信跟进。
            </li>
          </ol>
        </section>

        {/* 二、严守 6 大防封号与防限流红线 */}
        <section className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-rose-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" aria-hidden="true" />
            二、严守防封号 / 防限流 6 大红线（重中之重）
          </h3>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 1：严禁主手机同机双开</strong>
              <p className="mt-1 text-slate-600">
                绝对不要在正在开播的主手机上挂助播！务必用独立电脑、安卓平板或闲置旧手机运行，避免同设备指纹互相牵连限流。
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 2：不用刚注册的白号当助播</strong>
              <p className="mt-1 text-slate-600">
                新注册、零互动记录的小号进房就发弹幕极易被弹滑块或禁言。请用日常正常刷过视频的<strong>老抖音号</strong>，并给主播点过关注。
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 3：发言要短、像真人、不刷屏</strong>
              <p className="mt-1 text-slate-600">
                真实观众弹幕大多 3–10 字（如「键盘好好看」「怎么玩呢」「这个适合孩子」）。建议每分钟上限设 <strong>3–5 条</strong>、全局间隔 <strong>≥10 秒</strong>、定时暖场设 <strong>90–180 秒</strong>。
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 4：严禁直发外链、微信号与极限承诺</strong>
              <p className="mt-1 text-slate-600">
                系统已内置安全盾自动柔化/拦截「微信、网址、二维码、包过、必提分、扣1」等词；自定义话术时也切勿写变体谐音引流词，统一引导「点左上角头像进粉丝群」。
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 5：把主播大号填进「黑名单」</strong>
              <p className="mt-1 text-slate-600">
                在场控设置的「防风控与黑名单」中填入主播自己账号昵称和场控同事昵称，防止助播号对着主播自己或同行回复刷屏。
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3 text-rose-950">
              <strong>🚫 红线 6：新号前 7 天务必克制</strong>
              <p className="mt-1 text-slate-600">
                新号起号期选「🌱 新号起号期」，关闭或调长欢迎语冷却，暖场只用好奇短问（如「声音好解压」「小学生能用吗」），先拉停留和互动权重再做转化。
              </p>
            </div>
          </div>
        </section>

        {/* 三、推荐参数速查 */}
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
            三、不同直播间人数的推荐场控参数
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">直播间在线人数</th>
                  <th className="px-3 py-2 font-semibold">进场欢迎</th>
                  <th className="px-3 py-2 font-semibold">定时暖场间隔</th>
                  <th className="px-3 py-2 font-semibold">AI 智能回复</th>
                  <th className="px-3 py-2 font-semibold">每分钟上限</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-3 py-2 font-medium text-slate-900">0–10 人（新号冷启）</td>
                  <td className="px-3 py-2">关闭或 90s 冷却</td>
                  <td className="px-3 py-2">开启 · 120–180 秒（随机）</td>
                  <td className="px-3 py-2">开启（接住每个零星提问）</td>
                  <td className="px-3 py-2">3–4 条</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-medium text-slate-900">10–50 人（稳定互动）</td>
                  <td className="px-3 py-2">开启 · 60s 冷却（极简短句）</td>
                  <td className="px-3 py-2">开启 · 90–120 秒（活跃暂停）</td>
                  <td className="px-3 py-2">开启 + 自定义高频问答</td>
                  <td className="px-3 py-2">4–5 条</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-medium text-slate-900">50+ 人（公屏刷得快）</td>
                  <td className="px-3 py-2">建议关闭（避免刷屏）</td>
                  <td className="px-3 py-2">关闭或 180 秒（活跃暂停）</td>
                  <td className="px-3 py-2">按需开关（关键词秒回为主）</td>
                  <td className="px-3 py-2">5–6 条</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 四、常见问题排查 */}
        <section className="space-y-1.5">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <HelpCircle className="h-4 w-4 text-slate-500" aria-hidden="true" />
            四、常见问题排查
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-slate-600">
            <li>
              <strong>粘贴手机分享短链后提示「暂未开播」：</strong>
              表示该主播当前已下播；等开播后刷新主页或直接复制电脑端 <code>live.douyin.com/数字房间号</code> 粘贴最快。
            </li>
            <li>
              <strong>消息写进输入框但没发出去：</strong>
              请确认连接器已升级至最新 <code>v1.3.1+</code>，更新后务必刷新一次已打开的抖音直播间标签页，并确保助播号已扫码登录。
            </li>
            <li>
              <strong>手机/平板锁屏或切后台后助播停止：</strong>
              手机系统会冻结后台网页，请务必使用系统分屏保持助播台与抖音页同时可见（助播运行期间会自动开启防息屏常亮）。
            </li>
            <li>
              <strong>想先只用固定话术、不让 AI 自由发挥：</strong>
              直接在上方快捷开关条把「AI 智能回复」点灭即可，关闭后只运行您设定的定时暖场、欢迎语和关键词规则。
            </li>
          </ul>
        </section>
      </div>
    </details>
  )
}
