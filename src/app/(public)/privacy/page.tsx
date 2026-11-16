import type { Metadata } from "next"
import Link from "next/link"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { SITE_HOST } from "@/lib/site"
import { COMPANY } from "@/lib/company"
import { OperatorDisclosure } from "@/components/legal/OperatorDisclosure"

export const metadata: Metadata = {
  title: `隐私政策 - ${BRAND.nameZh}`,
}

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 sm:py-16">
      <h1 className="text-3xl font-bold tracking-tight mb-2">隐私政策</h1>
      <p className="text-sm text-muted-foreground mb-10">
        更新日期：2026 年 5 月 1 日 &middot; 生效日期：2026 年 5 月 1 日
      </p>

      <div className="prose prose-slate max-w-none space-y-6 text-sm leading-relaxed">
        <p>
          我们深知个人信息对您的重要性。本隐私政策旨在向您说明我们如何收集、使用、存储和保护您的个人信息。请您在使用 {BRAND.nameZh}（{BRAND.nameEn}）服务前仔细阅读本政策。
        </p>

        {/* 品牌更名过渡条款。隐私政策同样不能直接替换旧名 ——
            用户此前基于旧名作出的授权需要一条明确的连续性声明。 */}
        <p className="rounded-lg border border-border bg-muted px-4 py-3 text-[13px] text-muted-foreground">
          <strong>关于品牌更名：</strong>本服务原名「码上英语」，自 2026 年 10 月 8 日起更名为「{BRAND.nameZh}」，
          英文名 {BRAND.nameEn} 保持不变。更名不影响我们对您个人信息保护责任的连续性，
          您此前基于原品牌作出的授权继续有效，{brandLockupWithEn()} 运营主体承担同等保护义务。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">1. 我们收集的信息</h2>

        <h3 className="text-base font-medium mt-6 mb-2">1.1 您主动提供的信息</h3>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>手机号码：</strong>用于账号注册、登录验证和账号安全保护。</li>
          <li><strong>微信账号信息：</strong>当您通过微信扫码登录时，我们会获取您的微信 OpenID 和头像昵称等基本信息。</li>
          <li><strong>用户反馈：</strong>当您联系客服或提交反馈时，我们会收集您主动提供的文字、图片等内容。</li>
          <li>
            <strong>客服沟通记录：</strong>当您通过微信「客服」入口与我们沟通时，企业微信会转来您的消息
            （文字、图片、语音等）以及平台分配的外部联系人标识，我们会把这些沟通记录保存在自己的数据库中，
            用于回复咨询、处理退款与后续纠纷核对。沟通记录不会用于广告投放，也不会对外公开；
            您可以在对话框里直接要求我们删除当次沟通记录。
          </li>
          <li>
            <strong>AI 对话内容：</strong>当您使用「AI 私教」提问时，您的问题与 AI 的回答会被记录，
            用于回答质量评估、故障排查与滥用防护。这部分内容仅在后台由管理员为上述目的查看，
            不会公开展示或用于广告投放。
          </li>
        </ul>

        <h3 className="text-base font-medium mt-6 mb-2">1.2 使用过程中自动收集的信息</h3>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>练习数据：</strong>包括打字内容、正确率、速度、连击数、错误记录等学习行为数据，用于智能复习和 AI 强化训练。</li>
          <li><strong>设备信息：</strong>包括浏览器类型、操作系统版本、设备型号、屏幕分辨率等，用于优化产品体验。</li>
          <li><strong>日志信息：</strong>IP 地址、访问时间、访问页面、停留时长等，用于服务稳定性和安全防护。</li>
          <li><strong>Cookie：</strong>用于维持登录状态、记住用户偏好设置。您可通过浏览器设置管理 Cookie。</li>
        </ul>

        <h3 className="text-base font-medium mt-6 mb-2">1.3 第三方服务收集的信息</h3>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>微信开放平台：</strong>使用微信扫码登录时，微信会按其隐私政策处理相关数据。</li>
          <li><strong>企业微信（微信客服）：</strong>通过微信客服联系我们时，消息由企业微信转交并按腾讯的隐私政策处理。</li>
          <li><strong>阿里云短信：</strong>发送手机验证码时，我们会向阿里云短信服务提供您的手机号。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">2. 信息的使用</h2>
        <p>我们收集的信息将用于以下目的：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>提供、维护和优化打字练习、智能复习、AI 训练等核心功能；</li>
          <li>分析学习数据，生成个性化学习报告和改进建议；</li>
          <li>保障账号安全，检测和防范异常登录及作弊行为；</li>
          <li>
            向您发送<strong>服务通知</strong>（会员到期提醒、学习提醒、服务变更等）。
            <strong>我们不发送营销短信。</strong>服务通知的说明与退订方式见第 2.1 节；
          </li>
          <li>改进产品体验，进行数据分析和用户画像研究（以去标识化形式）。</li>
        </ul>

        <h3 className="text-base font-medium mt-6 mb-2">2.1 服务通知与退订</h3>
        <p className="mb-2">
          为帮助你管理会员与学习进度，我们可能通过<strong>微信公众号消息</strong>或
          <strong>短信</strong>向你发送以下<strong>服务通知</strong>：
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>会员（含体验会员）即将到期或已到期提醒；</li>
          <li>学习提醒（如已领取体验会员但尚未开始练习）；</li>
          <li>与服务运行直接相关的变更通知（如功能调整、协议更新）。</li>
        </ul>
        <p className="mt-3">
          <strong>这类通知不含促销与营销内容</strong>，内容以你本人的会员状态与学习记录为限。
          我们不会向你发送营销短信，也不会以奖励诱导你关注公众号。
        </p>
        <p className="mt-3">
          <strong>如何退订：</strong>你可以随时在
          <Link href="/home/settings" className="text-[#1E40AF] hover:underline mx-0.5">
            「设置 → 消息通知」
          </Link>
          中关闭，或<strong>在公众号内发送「退订」</strong>。
          两个入口都会立即生效，并给你一条确认回执。
          退订后我们不会再向你发送上述通知，但<strong>不影响账号与已验证的会员权益</strong>，
          也不会影响你继续使用本服务。
        </p>
        <p className="mt-3">
          我们也会对发送频率作出限制（同一用户每周最多 2 条非到期类通知），
          避免对你的打扰。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">3. 信息的存储与保护</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>您的个人信息存储在我们自有的服务器上（阿里云，服务器位于中国大陆境内），不使用境外云数据库服务。</li>
          <li>我们采取业界通行的安全措施保护您的信息，包括但不限于数据加密传输（HTTPS）、访问权限控制和定期安全审计。</li>
          <li>我们承诺在服务终止后，在合理期限内删除或匿名化处理您的个人信息，除非法律另有要求。</li>
          <li>尽管我们采取了合理的安全措施，但请注意互联网不存在绝对的安全，您应妥善保管账号和验证信息。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">4. 信息的共享与披露</h2>
        <p>我们不会将您的个人信息出售给任何第三方。我们仅在以下情况共享信息：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>经您同意：</strong>在获得您的明确同意后，我们会向第三方共享您的信息。</li>
          <li><strong>服务提供商：</strong>与为我们提供服务的第三方（如阿里云短信服务、微信支付）共享必要的信息。</li>
          <li><strong>法律要求：</strong>根据法律法规、法院命令或政府机关的强制要求披露信息。</li>
          <li><strong>保护权益：</strong>为防止对他人人身或财产安全的威胁，或为保护我们的合法权益而必要的披露。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">5. 您的权利</h2>
        <p>根据适用法律，您对自己的个人信息享有以下权利：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>查阅与更正：</strong>您可以在个人设置页面查看和修改您的个人信息。</li>
          <li>
            <strong>删除：</strong>您可以在「设置 → 账号安全」中<strong>自助注销</strong>账号，无需联系客服。
            注销时会<strong>清空</strong>手机号、邮箱、微信绑定、昵称、头像与邀请码，
            <strong>删除</strong>生词本与句子笔记，并退出全部设备的登录。
            练习记录、打卡、钻石、金币与订单等历史数据会<strong>去除身份关联后保留</strong>，
            用于学习统计与财务凭证，这部分数据不再能够指向您个人。注销不可恢复。
          </li>
          <li><strong>撤回同意：</strong>您可以通过退出登录或停止使用服务来撤回对信息收集的同意。</li>
          <li><strong>投诉：</strong>如您认为我们处理信息的方式侵犯了您的权益，您可以向相关监管部门投诉。</li>
          <li>如需行使上述权利，可通过应用内「设置 → 账号安全」自助注销，或通过 {SITE_HOST} 上的联系方式与我们联系，我们将在 15 个工作日内回复。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">6. Cookie 及同类技术</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>我们使用必要的 Cookie 以维持您的登录状态和偏好设置，这些 Cookie 是本服务正常运行所必需的。</li>
          <li>我们可能使用分析型 Cookie 来了解用户如何使用我们的产品，以改进服务体验。这些数据以匿名形式收集。</li>
          <li>您可以通过浏览器设置拒绝 Cookie，但可能导致部分功能无法正常使用。</li>
        </ul>

        {/* id 保留：外部与历史链接用过 /privacy#minors 定位这一节，
            现在儿童隐私已有独立页面，但锚点不能删（删了旧链接就落到页首）。 */}
        <h2 id="minors" className="text-lg font-semibold mt-8 mb-3">7. 未成年人保护</h2>
        <p>
          本服务面向成年人与中小学生。课程库包含中小学教材同步内容，因此实际使用者可能包含未成年人；
          账号须由年满 18 周岁的成年人（监护人）注册，未成年人请在监护人知情并同意后使用，
          详见<a href="/children-privacy">《儿童隐私保护政策》</a>。
          我们会根据法律法规的要求保护未成年人的个人信息。
        </p>
        <p className="mt-3">
          针对未满 14 周岁儿童的个人信息处理，我们另行制定了专门的
          <Link href="/children-privacy" className="text-[#1E40AF] hover:underline mx-0.5">
            《儿童隐私保护政策》
          </Link>
          ，详细说明适用人群、监护人同意、信息使用限制与监护人权利。涉及儿童个人信息的部分，以该政策为准。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">8. 隐私政策的更新</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>我们可能会不时更新本隐私政策。更新后的政策将在本页面发布，并标注更新日期。</li>
          <li>对于重大变更，我们将通过产品内通知、短信或其他合理方式告知您。</li>
          <li>如您在政策更新后继续使用本服务，即表示您接受更新后的隐私政策。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">9. 联系我们</h2>
        <p>如果您对本隐私政策或个人信息处理有任何疑问、意见或投诉，请通过以下方式联系我们：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>运营主体：{COMPANY.name}（详见文末「运营主体与联系方式」）</li>
          <li>网站：{SITE_HOST}</li>
          <li>我们将在收到您的请求后 15 个工作日内予以回复。</li>
        </ul>

        <p className="mt-10 text-muted-foreground">
          感谢您信任并使用 {BRAND.nameZh}。我们将一如既往地重视并保护您的个人隐私。
        </p>

        <OperatorDisclosure />
      </div>
    </div>
  )
}
