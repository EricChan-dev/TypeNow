import type { Metadata } from "next"
import Link from "next/link"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { SITE_HOST } from "@/lib/site"
import { OperatorDisclosure } from "@/components/legal/OperatorDisclosure"

export const metadata: Metadata = {
  title: `儿童隐私保护政策 - ${BRAND.nameZh}`,
  description: `${BRAND.nameZh}（${BRAND.nameEn}）针对未满 14 周岁儿童个人信息保护的专项说明，与《隐私政策》配套适用。`,
}

/**
 * 儿童隐私保护政策（独立页）。
 *
 * ── 为什么要单独开一页 ────────────────────────────────────────────────────
 *
 * 在此之前，本站关于儿童个人信息保护的全部内容只有《隐私政策》第 7 节的一句话
 * （原口径「本服务主要面向成年人」已于 2026-10-24 改写：课程库含 194 门中小学
 * 同步课，声明「不面向儿童」与产品事实相反，见下方第 1 节的说明）。
 * 而登录页的勾选条款与落地页页脚都摆着第三个链接「《儿童隐私保护政策》」，
 * 实际却只能 `#minors` 跳到那一句话上 —— 链接文字承诺了一份独立文件，
 * 落点却是一段摘要，这个落差本身就是合规风险。
 *
 * 依据是《个人信息保护法》第三十一条与《儿童个人信息网络保护规定》：
 * 处理不满十四周岁未成年人个人信息，应当取得其父母或其他监护人的**单独同意**，
 * 并**制定专门的个人信息处理规则**。「专门的规则」不能靠《隐私政策》里的一节
 * 来凑 —— 这也正是本文件独立存在的原因。
 *
 * ── 写这份文本时守的两条底线 ──────────────────────────────────────────────
 *
 *   1. **不写做不到的承诺。** 本站目前**没有**年龄识别或监护人验证环节
 *      （代码里没有任何出生日期/年龄字段，也没有年龄门）。因此这份政策如实写成
 *      「本服务不面向未满 14 周岁儿童、不主动收集其信息；一旦发现即删除」，
 *      而不是假装我们有一套「监护人明示同意」的流程 —— 写了却做不到，
 *      在监管口径里比不写更严重。
 *   2. **口径与实现一致。** 注销范围那段必须与 lib/account-deletion.ts 的字段
 *      清空清单、以及设置页注销弹窗的措辞逐条对得上，三处不能各说各话。
 */
export default function ChildrenPrivacyPage() {
  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 sm:py-16">
      <h1 className="text-3xl font-bold tracking-tight mb-2">儿童隐私保护政策</h1>
      <p className="text-sm text-muted-foreground mb-10">
        更新日期：2026 年 11 月 20 日 &middot; 生效日期：2026 年 11 月 20 日
      </p>

      <div className="prose prose-slate max-w-none space-y-6 text-sm leading-relaxed">
        <p>
          本政策是 {BRAND.nameZh}（{BRAND.nameEn}，以下简称「本服务」）就<strong>未满 14 周岁儿童</strong>
          个人信息保护作出的专门说明，是《隐私政策》的组成部分。本政策与
          <Link href="/privacy" className="text-[#1E40AF] hover:underline mx-0.5">
            《隐私政策》
          </Link>
          不一致的，涉及儿童个人信息的部分以本政策为准。
        </p>

        {/* 与《隐私政策》《用户协议》保持同一套更名连续性口径 */}
        <p className="rounded-lg border border-border bg-muted px-4 py-3 text-[13px] text-muted-foreground">
          <strong>关于品牌更名：</strong>本服务原名「码上英语」，自 2026 年 10 月 8 日起更名为「{BRAND.nameZh}」，
          英文名 {BRAND.nameEn} 保持不变。更名不影响我们对儿童个人信息保护责任的连续性，
          {brandLockupWithEn()} 运营主体承担同等保护义务。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">1. 本服务的适用人群</h2>
        <p>
          本服务是一款 AI 中译英打字练习工具。除了面向成年人的口语、职场与应试内容，
          课程库中也包含<strong>中小学教材同步内容</strong>（小学、初中、高中），
          因此<strong>实际使用者包含未成年人</strong>。我们如实说明这一点，并按本政策处理相关个人信息。
        </p>
        <p>
          未成年人不得自行注册。所有账号均须由<strong>年满 18 周岁的成年人</strong>注册，
          由监护人代为注册、代为同意本政策，并对账号下发生的行为负责；
          中小学生请在监护人知情并同意后使用。
          监护人可以在「设置」中随时注销账号并要求删除相关数据。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">2. 关于监护人单独同意的说明</h2>
        <p>
          依照《个人信息保护法》第三十一条与《儿童个人信息网络保护规定》，
          处理未满 14 周岁儿童的个人信息应当取得其父母或其他监护人的<strong>单独同意</strong>。
        </p>
        <p>
          我们通过两个环节取得并留存监护人同意：
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>注册时：</strong>注册页设有「我已阅读并同意《用户协议》《隐私政策》和
            《儿童隐私保护政策》」的勾选项，<strong>未勾选无法完成登录</strong>。
            勾选即表示注册人确认自己年满 18 周岁、系该账号使用者的监护人，
            并同意本政策关于儿童个人信息处理与监护责任的<b>全部</b>约定；
            同意的作出时间随账号一并留存，用于事后举证。
          </li>
          <li>
            <strong>使用中：</strong>监护人可随时在设置中注销账号；注销后我们按《隐私政策》
            第 7 节删除或匿名化处理相关个人信息。
          </li>
        </ul>
        <p>
          我们还<strong>没有</strong>实现基于出生日期的年龄识别，也不要求上传监护人身份证件；
          上述声明是我们当前能做到的最小必要措施。如您是监护人且不希望未成年人继续使用，
          请注销账号或联系客服，我们会配合处理。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">3. 我们会处理哪些信息</h2>
        <p>
          本服务不设独立的「儿童账号」，因此不存在一套只针对儿童收集的信息类型。
          账号项下可能处理的信息与《隐私政策》所述一致，主要包括：
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>账号信息：</strong>手机号码，或微信登录时的 OpenID 与头像昵称。</li>
          <li>
            <strong>练习数据：</strong>打字内容、正确率、速度、连击数、错误记录等学习行为数据。
            这些数据用于生成学习统计与智能复习安排。
          </li>
          <li><strong>设备与日志信息：</strong>浏览器类型、操作系统、IP 地址、访问时间等，用于服务稳定性与安全防护。</li>
          <li>
            <strong>客服沟通内容：</strong>当您通过公众号或反馈入口联系我们时，您主动提供的文字与图片。
          </li>
          <li>
            <strong>语音评测录音：</strong>只有在监护人或儿童主动点击「跟读评测 / 口语评分」时，
            网页才会请求麦克风权限并录制当次朗读。录音实时上传至语音评测服务商（有道）用于评分，
            <strong>我们自己的服务器不存储录音文件</strong>，评测结束后即释放；仅评分结果与对应文本随学习记录保存。
            录音可能包含声纹特征，属于敏感个人信息，开启前需由监护人单独同意；可随时关闭麦克风权限。
          </li>
        </ul>
        <p className="mt-3">
          我们<strong>不主动收集</strong>儿童的地理位置、通讯录、相册与摄像头信息，
          也<strong>不会</strong>将所收集的信息用于个性化广告推送或与儿童相关的商业营销。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">4. 信息的使用目的与限制</h2>
        <p>账号项下的信息仅用于以下目的：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>提供打字练习、智能复习、学习统计等核心功能；</li>
          <li>保障账号安全，识别与防范异常登录；</li>
          <li>向账号持有人发送与会员到期、学习进度相关的<strong>服务通知</strong>（不含促销与营销内容）。</li>
        </ul>
        <p className="mt-3">
          我们<strong>不会</strong>将儿童个人信息用于用户画像、定向推送或自动化决策，
          也<strong>不会</strong>将其用于与上述目的无关的用途。如需超出上述范围使用，我们会再次征得监护人同意。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">5. 信息的存储与保护</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            账号信息存储在我们自有的服务器上（阿里云，服务器位于<strong>中国大陆境内</strong>），
            不会出境存储，也不使用境外云数据库服务。
          </li>
          <li>我们采取业界通行的安全措施，包括但不限于数据加密传输（HTTPS）、访问权限控制与定期安全审计。</li>
          <li>
            我们对内部人员的访问实行<strong>最小必要</strong>原则：仅经授权且确有必要的工作人员在履行职责时
            方可接触相关信息（如为排查故障查看 AI 对话内容），并受保密义务约束。
          </li>
          <li>
            我们仅在实现处理目的所必需的<strong>最短期限</strong>内保存儿童个人信息；
            超出保存期限或处理目的已实现的，我们会予以删除或匿名化处理。
          </li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">6. 信息的共享与披露</h2>
        <p>
          我们<strong>不会</strong>出售儿童个人信息。仅在以下必要情形下共享，且共享范围以最小必要为限：
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>微信开放平台：</strong>使用微信扫码登录时，微信会按其隐私政策处理相关数据。
          </li>
          <li>
            <strong>阿里云短信：</strong>发送手机验证码时，我们会向阿里云短信服务提供该手机号。
          </li>
          <li>
            <strong>DeepSeek（深度求索）：</strong>使用 AI 讲解、AI 私教时，相关的文本内容会发送给 DeepSeek 处理，
            用于生成解析与回答；请勿输入儿童的真实姓名、学校、住址等身份信息。
          </li>
          <li>
            <strong>有道：</strong>句子朗读使用有道 TTS（仅发送待朗读的英文文本）；跟读评分使用有道语音评测
            （发送当次录音与对照文本），录音不在我们服务器留存。
          </li>
          <li>
            <strong>法律要求：</strong>根据法律法规、法院命令或政府机关的强制要求披露信息。
          </li>
        </ul>
        <p className="mt-3">
          除上述情形外，我们不会向任何第三方提供儿童个人信息。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">7. 监护人的权利</h2>
        <p>父母或其他监护人有权随时查阅、更正、删除其账号项下的个人信息。具体方式：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>查阅与更正：</strong>可在应用内「设置」页面查看与修改手机号、昵称、头像等信息。
          </li>
          <li>
            <strong>删除与注销：</strong>可在「设置 → 账号安全」中<strong>自助注销</strong>账号，无需联系客服。
            注销时会<strong>清空</strong>手机号、邮箱、微信绑定、昵称、头像与邀请码，
            <strong>删除</strong>生词本与句子笔记，并退出全部设备的登录。
            练习记录、打卡、钻石、金币与订单等历史数据会<strong>去除身份关联后保留</strong>，
            用于学习统计与财务凭证，这部分数据不再能够指向任何个人。注销不可恢复。
          </li>
          <li>
            <strong>撤回同意：</strong>监护人可随时通过注销账号或停止使用服务，撤回对信息处理的同意。
          </li>
          <li>
            <strong>投诉与咨询：</strong>如对本政策或儿童个人信息处理有任何疑问，
            可通过本政策第 9 节的方式联系我们，我们将在 15 个工作日内回复。
          </li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">8. 发现儿童信息时的处理</h2>
        <p>
          如果我们发现在未取得监护人同意的情况下收集了未满 14 周岁儿童的个人信息，
          我们会<strong>立即停止处理</strong>，并在核实后<strong>尽快删除</strong>相关信息；
          无法删除的，我们会进行匿名化处理。
        </p>
        <p className="mt-3">
          如果您是监护人，发现您的孩子未经您同意使用了本服务，或您希望我们删除相关信息，
          请通过第 9 节的方式与我们联系，或直接使用账号的<strong>自助注销</strong>功能。
          我们将在核实身份后及时处理。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">9. 如何联系我们</h2>
        <p>
          如果您对本政策或儿童个人信息保护有任何疑问、意见或投诉，请通过以下方式联系我们：
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>网站：{SITE_HOST}</li>
          <li>微信公众号：关注「{BRAND.lockup}」后直接在公众号内发消息说明情况。</li>
          <li>我们将在收到您的请求后 15 个工作日内予以回复。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">10. 本政策的更新</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>我们可能会不时更新本政策。更新后的政策将在本页面发布，并标注更新日期。</li>
          <li>
            对于涉及儿童个人信息处理方式、范围或目的的<strong>重大变更</strong>，
            我们将通过产品内通知或其他合理方式告知监护人。
          </li>
          <li>如您在本政策更新后继续使用本服务，即表示您接受更新后的政策。</li>
        </ul>

        <p className="mt-10 text-muted-foreground">
          感谢您对 {BRAND.nameZh} 的信任。我们将持续重视并保护未成年人个人信息安全。
        </p>

        <OperatorDisclosure />
      </div>
    </div>
  )
}
