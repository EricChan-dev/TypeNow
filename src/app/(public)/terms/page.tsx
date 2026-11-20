import type { Metadata } from "next"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { SITE_HOST } from "@/lib/site"
import { OperatorDisclosure } from "@/components/legal/OperatorDisclosure"

export const metadata: Metadata = {
  title: `用户协议 - ${BRAND.nameZh}`,
}

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 sm:py-16">
      <h1 className="text-3xl font-bold tracking-tight mb-2">用户协议</h1>
      <p className="text-sm text-muted-foreground mb-10">
        更新日期：2026 年 11 月 20 日 &middot; 生效日期：2026 年 11 月 20 日
      </p>

      <div className="prose prose-slate max-w-none space-y-6 text-sm leading-relaxed">
        <p>
          欢迎使用 {BRAND.nameZh}（{BRAND.nameEn}）及相关服务（以下简称「本服务」）。本协议由您（以下简称「用户」）与 {BRAND.nameEn} 运营方（以下简称「我们」）共同缔结。请您务必审慎阅读并充分理解本协议各条款内容，特别是以<strong>加粗</strong>方式提示的免除或限制责任、争议解决等条款。您使用本服务即表示您已阅读、理解并同意接受本协议的全部内容。
        </p>

        {/* 品牌更名过渡条款。
            协议文本不能直接把旧名替换掉 —— 替换会让"更名前注册的用户当时同意的是
            哪份协议"无从追溯。这里保留更名事实与权利义务的连续性声明，
            旧名作为历史指代仍然出现（这正是它该出现的地方）。 */}
        <p className="rounded-lg border border-border bg-muted px-4 py-3 text-[13px] text-muted-foreground">
          <strong>关于品牌更名：</strong>本服务原名「码上英语」，自 2026 年 10 月 8 日起更名为「{BRAND.nameZh}」，
          英文名 {BRAND.nameEn} 保持不变。更名不影响本协议项下任何权利义务，
          原「码上英语」项下的权利义务由更名后的 {brandLockupWithEn()} 运营主体继续履行。
          您在此前已同意本协议的行为，对更名后的本服务继续有效。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">1. 服务说明</h2>
        <p>
          {BRAND.nameZh} 是一款 AI 驱动的中译英打字练习平台，提供包括但不限于打字练习、间隔重复复习、点词详情与 AI
          句子讲解、学习统计等功能。我们可能根据业务需要修改、暂停或终止部分或全部服务；
          除紧急维护、不可抗力或法律法规要求外，我们会<strong>提前通过站内公告、弹窗或短信等合理方式通知用户</strong>，
          并尽可能提供替代方案或对未消费部分作出妥善安排。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">2. 用户注册与账号</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>用户可通过微信扫码或手机号验证码方式注册并登录本服务。</li>
          <li>用户应提供真实、准确的手机号信息，并对其账号安全负责，包括但不限于妥善保管验证码。</li>
          <li>用户账号仅限本人使用，不得出借、转让或与他人共享。因账号保管不善导致的损失由用户自行承担。</li>
          <li>我们有权在发现异常登录或违规行为时，采取限制功能、暂时冻结或封禁账号等措施，并按第 7 节处理。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">3. 用户行为规范</h2>
        <p>用户在使用本服务过程中，不得从事以下行为：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>发布、传播违反中华人民共和国法律法规的内容，或侵犯他人著作权、商标权、名誉权、隐私权等合法权益的内容；</li>
          <li>发布广告、导流信息、辱骂、仇恨、色情、暴力或其他令人不适的内容；</li>
          <li>利用技术手段恶意攻击、干扰或破坏本服务的正常运行；</li>
          <li>利用本服务进行任何形式的作弊、刷分、数据造假等行为；</li>
          <li>反向工程、破解或以其他方式获取本服务的源代码；</li>
          <li>未经授权抓取、复制、镜像本服务的内容或数据。</li>
        </ul>
        <p className="mt-3">
          用户对自己发布的内容负责。我们有权对疑似违规内容进行删除、屏蔽或限制展示，并视情节限制或终止账号使用。
          如您认为平台上的内容侵犯了您的权利，可通过站内「意见反馈」或公众号留言提交<strong>权利证明、侵权链接与联系方式</strong>，
          我们将在收到有效通知后及时核实并处理。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">4. 知识产权</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>本服务包含的所有内容，包括但不限于文字、图片、音频、视频、软件、代码、界面设计等，其知识产权归我们或相关权利人所有。</li>
          <li>课程内容由我们自行编排、生成或经授权使用，<strong>不代表任何教材出版机构的官方版本，也不构成对其教材的授权复制</strong>。教材名称仅用于说明词汇范围或适用年级，相关商标归各自权利人所有。</li>
          <li>用户在使用本服务过程中产生的内容（如练习记录、分数、社区帖子等），其数据所有权归用户所有，用户授予我们在提供服务所必需的范围内使用该等数据的权利；用户应确保其发布内容不侵犯第三方权利。</li>
          <li>未经我们书面许可，任何人不得以任何方式复制、修改、传播、出版或用于商业目的。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">5. 付费服务与退款</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>本服务部分高级功能（如 AI 强化训练）为付费服务，具体定价、服务期限与权益以购买页展示为准。我们会在购买页以显著方式提示退款规则，并由您主动勾选确认。</li>
          <li>会员属于<strong>预付式虚拟服务，开通后不支持无理由退款</strong>；但以下情形我们应当退款：<strong>（1）因我们的原因导致服务无法正常提供或与页面承诺严重不符；（2）重复支付、错误扣款或未经授权的支付；（3）法律法规规定应当退款的其他情形。</strong></li>
          <li>对于已开通但未实际使用的部分，如您因特殊原因申请退款，可联系客服协商，我们将结合实际使用情况、购买时间与法律规定妥善处理。</li>
          <li>退款申请请通过站内客服或公众号留言提交，我们将在 15 个工作日内核实并答复；符合退款条件的，款项按原支付渠道退回。</li>
          <li>我们保留根据运营需要调整定价的权利，价格调整前已购买的服务不受影响。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">6. 免责声明</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>我们会尽合理努力保障服务的稳定与安全，但受网络、设备、第三方服务等因素影响，不保证服务完全无错误、无中断。</li>
          <li>AI 生成的内容已按法律要求标注，仅供参考，不构成任何形式的专业建议。用户应独立判断其准确性和适用性。</li>
          <li>我们<strong>不对学习效果、考试分数或特定学习成果作出保证</strong>；但该说明不构成对因我们故意或重大过失造成损失的免责。</li>
          <li>因不可抗力、系统维护、网络故障、第三方服务中断等非我们可控的原因导致的服务中断，我们将尽力及时修复；在法律允许的范围内，我们不承担由此产生的间接损失。</li>
          <li><strong>本协议不排除或限制依法应由我们承担的责任，包括造成人身损害、因故意或重大过失造成财产损失等情形。</strong></li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">7. 服务变更与终止</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>我们有权根据业务发展需要，变更、暂停或终止本服务的全部或部分内容，并按第 1 节的通知义务提前告知。</li>
          <li>
            如用户违反本协议，我们有权视情节采取删除内容、限制功能、暂停或终止服务等措施。
            <strong>除严重违法、危害他人安全或屡次违规外，我们会先通知并给予合理期限整改</strong>；
            用户可在收到通知后 7 日内通过客服申诉。
          </li>
          <li>因用户违规终止服务的，已实际使用的部分不予退还；<strong>未消费部分我们按剩余期限比例退还</strong>，法律另有规定的除外。</li>
          <li>用户可随时停止使用本服务，已产生的数据将按隐私政策处理。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">8. 法律适用与争议解决</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>本协议的订立、执行和解释均适用中华人民共和国法律。</li>
          <li>因本协议产生的争议，双方应友好协商解决；协商不成的，任何一方均可向<strong>被告住所地或合同履行地有管辖权的人民法院</strong>提起诉讼。您是消费者的，依法享有的管辖选择权不受本协议限制。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">9. 未成年人</h2>
        <p>
          本服务面向成年人与中小学生，账号须由年满 18 周岁的成年人（监护人）注册。
          未成年人应在监护人知情并同意后使用，监护人应指导其合理使用并管理付费。
          涉及未满 14 周岁儿童个人信息的，适用
          <a href="/children-privacy" className="text-brand hover:underline mx-0.5">《儿童隐私保护政策》</a>。
          如监护人发现未成年人未经同意使用或付费，可联系我们核实处理。
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">10. 服务通知</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            为帮助你管理会员与学习进度，我们可能通过微信公众号消息或短信向你发送
            <strong>服务通知</strong>，例如会员（含体验会员）到期提醒、学习提醒，
            以及与服务运行直接相关的变更通知。
          </li>
          <li>
            这类通知<strong>不含促销与营销内容</strong>。我们不会发送营销短信，
            也不会以奖励诱导你关注公众号。
          </li>
          <li>
            你可以随时在「设置 → 消息通知」中关闭，或<strong>在公众号内发送「退订」</strong>。
            两个入口都会立即生效。退订后我们不再向你发送上述通知，
            但<strong>不影响你的账号与已验证的会员权益</strong>。
          </li>
          <li>
            短信通知的发送时段受服务商限制，通常为 8:00–20:00；
            我们对通知频率也设有上限，以避免过度打扰。
          </li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">11. 其他</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>本协议中的任何条款无论因何种原因部分无效，其余条款仍有效并对双方具有约束力。</li>
          <li>
            我们有权根据需要更新本协议，更新后的协议将在本页面发布并标注日期。
            <strong>涉及用户主要权利义务的重大变更，我们将提前 7 日通过站内公告、弹窗或短信通知</strong>；
            您不同意变更的，可以停止使用并注销账号，我们按第 7 节处理未消费部分；继续使用即视为接受更新后的协议。
          </li>
          <li>推广合伙人除本协议外，还需遵守另行签署的《推广合伙人合作协议》；两者不一致的，以合伙人协议为准。</li>
        </ul>

        <p className="mt-10 text-muted-foreground">
          如您对本协议有任何疑问，请通过 {SITE_HOST} 上的联系方式与我们联系。
        </p>

        <OperatorDisclosure />
      </div>
    </div>
  )
}
