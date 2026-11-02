import type { Metadata } from "next"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { PLANS, formatYuan } from "@/lib/pricing"
import {
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_RATE,
  commissionPercent,
} from "@/lib/partner-rules"

/** 合伙人版现价（唯一来源 lib/pricing）。协议正文必须跟着它变，不能手写金额。 */
const partnerPlan = PLANS.find((p) => p.key === "partner")
const partnerPrice = formatYuan(partnerPlan?.firstAmount ?? 0)

export const metadata: Metadata = {
  title: `推广合作协议 - ${BRAND.nameZh}`,
}

/**
 * 推广合作协议。
 *
 * ── 2026-09-29 合规改造（改这份文本之前务必先读 docs/distribution-compliance.md）──
 *
 * 改动前的四个要害，每一个都是《禁止传销条例》第七条(二)「变相入门费」的证据：
 *
 *   1. 前言："完成合伙人开通操作**并支付合伙人会员费用**即视为已同意本协议"
 *      → 把付费设为缔约前提
 *   2. "自您**开通合伙人资格**之日起生效"
 *   3. 第四条1："**开通条件：** 支付 **¥399 一次性合伙人会员费**……即可开通合伙人资格"
 *      → 最直白的七(二)构成表述
 *   4. 第四条2："在**不退还合伙人费用**的情况下，撤销您的推广资格"
 *      → 再次确认付费买的是"资格"
 *
 * **现状（2026-10-24）**：选了「维持付费门禁 + 补证据链」这条路，并已落地的四件事：
 *   1. 删除「邀请注册送邀请人天数」—— 按发展人员数量计酬是"拉人头"的直接证据；
 *   2. 购买页不再把佣金比例当卖点（撤销「专属推广分佣特权」微卡与 tagline 里的"推广分佣"）；
 *   3. 本文正文明确「推广权益是会员附赠项、不单独收费、可单独放弃」；
 *   4. **真实存在一条免费通道**：不买会员也能在推广中心申请开通（api/partner/apply，
 *      人工审核后在后台置 is_partner）。这一条最关键 —— 只要"不交钱也能拿到资格"
 *      成立，费用就不是取得资格的对价，而是终身会员的对价。
 * 仍未做的：律师意见书入库。那是决策方的事，不是改文案能替代的。
 *
 * 另外修掉两处**自伤**表述：
 *   · 原第六条1："本合作遵循单级分销模式，**严格符合《禁止传销条例》的相关规定**"
 *     —— 这是一句自我法律评价，一旦将来出问题会变成"明知法律要求"的证据。
 *     改为只陈述事实，让事实自己说话。
 *   · 原第六条2："**平台不承担代扣代缴义务**" —— 与现行法不一致。
 *     《个人所得税法》第九条规定支付所得的单位为扣缴义务人，平台就是扣缴义务人，
 *     这句免责声明不能对抗法定义务。已改为如实约定扣缴与报送安排。
 */
export default function PartnerAgreementPage() {
  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 sm:py-16">
      <h1 className="text-3xl font-bold tracking-tight mb-2">
        <span className="font-brand">{BRAND.nameZh}</span>推广合作协议
      </h1>
      <p className="text-sm text-muted-foreground mb-10">
        更新日期：2026 年 10 月 24 日 &middot; 生效日期：2026 年 11 月 1 日
      </p>

      <div className="prose prose-slate max-w-none space-y-6 text-sm leading-relaxed">
        <p>
          本协议由推广方（以下简称「您」）与 {BRAND.nameZh}（{BRAND.nameEn}）运营方（以下简称「平台方」或「我们」）共同缔结。
        </p>
        <p>
          推广权益是<strong>「合伙人版」会员的附赠项</strong>（该版本现价 {partnerPrice}，终身有效），
          不单独收费、也没有独立价格；<strong>您无需为本协议项下的推广资格支付任何对价</strong>。
          该附赠项<strong>可以单独放弃</strong>，放弃后会员的全部学习权益不受任何影响。
        </p>
        <p>
          如果您不打算购买会员、但仍希望参与推广，可以直接
          <strong>申请免费开通</strong>（推广中心页面内提供入口，人工审核）。
          审核通过后您获得的推广权益与付费会员完全一致，且同样适用本协议。
        </p>
        <p>
          您通过上述任一方式确认加入，即视为已阅读、理解并同意本协议的全部内容；
          本协议自确认加入之日起生效。
        </p>

        {/* 品牌更名过渡条款：推广协议涉及佣金结算主体，更名必须交代权利
            义务的连续性，否则推广方会以为需要重新签约。旧名在此是必要的
            历史指代，不能删。 */}
        <p className="rounded-lg border border-border bg-muted px-4 py-3 text-[13px] text-muted-foreground">
          <strong>关于品牌更名：</strong>本平台原名「码上英语」，自 2026 年 10 月 8 日起更名为「{BRAND.nameZh}」，
          英文名 {BRAND.nameEn} 保持不变。更名前您已确认的本协议继续有效，<strong>无需重新签署</strong>；
          已产生的推广关系、归因与佣金结算均不受影响，由更名后的 {brandLockupWithEn()} 运营主体继续履行本协议。
        </p>

        <h2 className="text-lg font-semibold mt-10 mb-3">第一条　合作性质</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            本协议项下的合作关系为<strong>单级推广合作</strong>，即您通过专属邀请链接向第三方用户推荐 {BRAND.nameZh} 平台，被推荐用户付费后您可获得相应佣金。
          </li>
          <li>
            本合作仅设<strong>一级</strong>推广关系，不存在多层级结构。当被邀请用户 B 进一步邀请用户 C 时，
            您（A）<strong>不从 C 的付款中获得任何收益</strong>；C 所产生的佣金仅归 B。
          </li>
          <li>
            佣金以被推荐用户的<strong>实际付费金额</strong>为计算依据，<strong>不以发展人员的数量</strong>为计酬或返利依据。
          </li>
          <li>
            推广资格<strong>不单独收费</strong>：平台不收取加盟费、代理费、门槛费、保证金、培训费，
            也不以购买指定商品或礼包作为提升佣金比例的条件。推广资格随「合伙人版」会员一并开通，
            该版本同时提供终身会员权益（详见价格页与《会员服务协议》）。
          </li>
          <li>
            您与平台方之间不存在劳动或雇佣关系，本合作不赋予您代表平台方签署任何协议、收取款项或承担任何法律义务的权利。
          </li>
        </ol>

        <h2 className="text-lg font-semibold mt-10 mb-3">第二条　推广规则</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>专属邀请码：</strong>平台在您注册时即为您生成专属邀请码及邀请链接。
            您可通过链接、二维码或海报等方式推广，被邀请用户须通过您的专属链接注册方视为有效归因。
          </li>
          <li>
            <strong>归因规则：</strong>用户首次通过您的邀请链接访问并注册账号时，平台写入归因记录。
            一位用户只能被一位推广方绑定，先到先得，归因关系一经确立不可修改。
          </li>
          <li>
            <strong>归因有效期（{ATTRIBUTION_WINDOW_DAYS} 天）：</strong>
            被邀请用户通过您的专属链接注册后，需在 <strong>{ATTRIBUTION_WINDOW_DAYS} 天内完成首次付款</strong>，
            邀请关系才<strong>正式绑定</strong>；一旦绑定，该用户此后的续费仍按本协议计佣，不再受期限限制。
            超过 {ATTRIBUTION_WINDOW_DAYS} 天仍未付费的，视为未建立合作关系，其后续付款不产生佣金。
            <br />
            本协议生效日之前已经建立的邀请关系，按<strong>原「终身有效」条款继续履行</strong>，不适用上述期限，
            平台不追溯变更。
            <br />
            <strong>补绑：</strong>注册时未绑定邀请码的用户，可在登录后于「个人设置 → 邀请关系」或
            首页个人中心内<strong>自行补填一次</strong>邀请码（平台不强制、不影响任何学习权益）。
            补绑成功的，关系自<strong>绑定之日</strong>起算，适用同样的 {ATTRIBUTION_WINDOW_DAYS} 天期限；
            一经绑定<strong>不可更改、不可撤销</strong>。补绑本身不发放任何会员权益或体验时长，
            仅用于确立归因关系。
          </li>
          <li>
            <strong>禁止行为：</strong>您不得通过以下方式推广，否则平台有权撤销相关佣金并封禁账号：
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>虚假宣传、夸大收益或误导性描述平台功能，包括但不限于宣称「零风险」「躺赚」「月入过万」「一年回本」；</li>
              <li>使用垃圾邮件、批量短信、自动化程序等方式发送推广内容；</li>
              <li>通过自注册、刷单或关联账号等方式套取佣金；</li>
              <li>购买或使用他人邀请链接进行自我注册；</li>
              <li>宣传或组织任何形式的层级计酬、团队计酬或下线返利；</li>
              <li>在平台明确禁止的渠道发布推广内容（如在第三方平台恶意引流等）。</li>
            </ul>
          </li>
        </ol>

        <h2 className="text-lg font-semibold mt-10 mb-3">第三条　佣金结算</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>佣金比例：</strong>（按被邀请用户实际购买的产品分档，数值以平台系统结算为准）
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>被邀请用户购买<strong>畅学版</strong>（月度/季度/年度订阅）：<strong>首单</strong>佣金为订单实付金额的 <strong>{commissionPercent(COMMISSION_RATE.subscription.first)}</strong>；此后的<strong>续签</strong>，佣金为订单实付金额的 <strong>{commissionPercent(COMMISSION_RATE.subscription.renewal)}</strong>；</li>
              <li>被邀请用户购买<strong>合伙人版</strong>（终身买断、无续签）：佣金固定为订单实付金额的 <strong>{commissionPercent(COMMISSION_RATE.partner.first)}</strong>；</li>
              <li>未被您邀请的用户（无归因记录）的付款：<strong>不产生佣金</strong>；</li>
              <li>您本人购买的任何套餐不产生自我佣金。</li>
            </ul>
          </li>
          <li>
            <strong>结算时点（无冷静期）：</strong>每笔订单产生的佣金于支付成功<strong>当日生效并转为「可提现」</strong>，平台不设冷静期、冻结期或等待期。若退款发生在佣金提现之前，对应佣金直接撤销（状态变为「已回扣」）；若退款发生在提现之后，按本条第 4 款作为退款回扣处理。
          </li>
          <li>
            <strong>提现规则：</strong>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li><strong>不设最低提现门槛</strong>：佣金入账后即可申请提现，无需攒到固定金额；</li>
              <li>受微信「商家转账到零钱」通道限制，<strong>单笔最低 ¥0.10</strong>；可提现余额低于该金额时，累计达到后即可提取；</li>
              <li><strong>单笔与单日限额</strong>：受支付通道限制，单笔转账上限为 ¥200、每人单日累计可提上限为 ¥2,000（以推广中心页面实时展示为准）。单笔提现金额超过 ¥200 时，系统会自动拆分为多笔转账单，您需要在微信内逐笔确认收款；单日额度用尽的部分可在次日继续提取；</li>
              <li><strong>当日结算</strong>：额度内的提现由系统自动审核，并在提交当日发起微信转账；超过自动审核额度或触发风控的单子转人工审核，仍在当日处理。到账时间以微信收款确认为准；因支付通道原因延迟的，最长不超过 3 个工作日。发起转账前您可联系客服撤回申请；</li>
              <li>提现通道为<strong>微信商家转账</strong>，转账至您绑定的微信账号零钱；</li>
              <li>您可在微信中自行将零钱提现至银行卡，平台不介入银行卡信息；</li>
              <li>提现前须在「个人设置」中完成微信账号绑定以获取 OpenID；</li>
              <li>因您本人原因（如微信账号异常、OpenID 失效等）导致的提现失败，请联系客服处理。</li>
            </ul>
          </li>
          <li>
            <strong>退款回扣：</strong>若被邀请用户发生退款且对应佣金已处于「可提现」状态，平台将从您的可提现余额中扣除等额佣金。若余额不足，平台将暂停您的提现权限，直至补齐差额或人工核查处理完毕。若佣金已提现，平台将通过书面通知方式向您追讨。
          </li>
        </ol>

        <h2 className="text-lg font-semibold mt-10 mb-3">第四条　合作资格管理</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>加入方式（二选一）：</strong>
            ① 开通<strong>合伙人版</strong>会员（现价 {partnerPrice}，终身有效），推广资格随该版本附赠；
            ② 不购买会员，在推广中心页面内<strong>申请免费开通</strong>：需提交推广意愿与推广能力的说明材料
            （文字说明，以及社群/账号/作品等截图，格式与大小以申请页为准），经人工审核通过后获得同样的推广资格。
            两种方式取得的推广权益<strong>完全一致</strong>，均不另行收取推广服务费。
            推广资格是合伙人版的附赠项，可以单独放弃，放弃后不影响任何学习权益。
          </li>
          <li>
            <strong>资格终止：</strong>如您违反本协议条款，平台有权终止您的推广合作资格，并拒绝结算违规行为对应的佣金。
            已依法结算完成的佣金不受影响。推广资格的终止<strong>不影响您已购买的会员权益</strong>；
            会员费用是否退还应按《会员服务协议》的退款规则处理。
          </li>
          <li>
            <strong>账号封禁：</strong>经核查确认存在刷单、虚假注册等恶意行为的，平台有权直接封禁账号，所有未结佣金视为无效。
          </li>
          <li>
            推广合作资格与账号绑定，不可转让或出售。
          </li>
        </ol>

        <h2 className="text-lg font-semibold mt-10 mb-3">第五条　双方权利与义务</h2>
        <p className="font-medium">推广方（您）的义务：</p>
        <ul className="list-disc pl-5 space-y-2 mt-2">
          <li>遵守国家有关互联网营销、广告发布的相关法律法规；</li>
          <li>如实、客观地介绍平台功能与服务，不得夸大宣传或承诺收益；</li>
          <li>保护被邀请用户的个人信息，不得非法收集或传播；</li>
          <li>对自身推广行为产生的法律责任独立承担。</li>
        </ul>
        <p className="font-medium mt-4">平台方（我们）的义务：</p>
        <ul className="list-disc pl-5 space-y-2 mt-2">
          <li>按本协议约定准确核算并展示您的佣金数据；</li>
          <li>在订单支付成功且无退款时，即时将佣金记为「可提现」状态；</li>
          <li>在您发起提现后当日发起转账（到账以微信收款确认为准，最长不超过 3 个工作日）；</li>
          <li>如因平台系统故障导致佣金计算错误，负责核查并补偿差额；</li>
          <li>保护您的推广数据及个人信息，不向第三方出售；</li>
          <li>依法履行个人所得税扣缴义务与涉税信息报送义务（见第六条）。</li>
        </ul>

        <h2 className="text-lg font-semibold mt-10 mb-3">第六条　税务与合规</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>税务扣缴：</strong>依据《中华人民共和国个人所得税法》第九条，
            向您支付佣金所得的平台方为扣缴义务人。平台将就支付的佣金依法履行代扣代缴（或依法代办申报）义务，
            并在结算记录中体现相应的税前、税额与税后金额。
          </li>
          <li>
            <strong>涉税信息报送：</strong>依据《互联网平台企业涉税信息报送规定》，
            平台将按规定周期向税务机关报送您的身份信息与收入信息。您理解并同意平台为此目的使用并报送上述信息。
          </li>
          <li>
            <strong>自行申报：</strong>佣金收入属于个人劳务报酬或经营所得。
            平台依法扣缴后，您仍应按规定完成个人所得税的汇算清缴或自行申报（如适用）。
          </li>
          <li>
            <strong>推广行为合规：</strong>本合作仅设一级推广关系（见第一条）。
            您不得宣传或组织多层级团队计酬，不得以任何名义向下级收取费用，
            不得在推广物料中使用「零风险」「躺赚」「月入过万」「拉人头」「发展下线」「团队计酬」「层级返利」等表述。
          </li>
          <li>
            <strong>风控监测：</strong>平台有权建立风控系统对推广行为进行监测，包括但不限于 IP 检测、注册频率分析等。异常数据将触发人工核查，期间相关佣金暂缓结算。
          </li>
          <li>
            <strong>规则调整：</strong>平台保留调整佣金比例或规则的权利，但调整不追溯影响已结算的历史佣金。如佣金规则发生重大变更，平台将提前 7 日以站内通知或邮件方式告知。
          </li>
        </ol>

        <h2 className="text-lg font-semibold mt-10 mb-3">第七条　附则</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            本协议受中华人民共和国法律管辖。如发生争议，双方应首先协商解决；协商不成的，提交平台运营主体所在地有管辖权的法院诉讼解决。
          </li>
          <li>
            本协议条款如与平台其他规则（如《用户协议》《隐私政策》）存在冲突，就推广合作相关事项以本协议为准。
          </li>
          <li>
            平台方如修订本协议，将在平台公告。修订后您继续参与推广合作即视为同意修订后的协议；如您不同意，可停止推广并终止本合作。
          </li>
          <li>
            如有任何疑问，请通过平台客服渠道联系我们。
          </li>
        </ol>
      </div>
    </div>
  )
}
