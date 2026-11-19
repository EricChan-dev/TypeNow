import { BRAND } from "@/lib/brand"
import { COMPANY } from "@/lib/company"
import { ICP_BEIAN, SITE_HOST } from "@/lib/site"

/**
 * 运营主体披露块：用户协议 / 隐私政策 / 儿童隐私保护政策 三个页面共用。
 *
 * ── 为什么要单独抽出来 ───────────────────────────────────────────────────────
 * 「本服务由谁提供」是这三份文件里唯一不能含糊的一句话：用户要投诉、要行使
 * 个人信息权利、监管要核查，落到最后都得是一个能送达的主体，而不是「喵学未来
 * 运营方」这种指代。2026-11 之前三页都只写 `{BRAND.nameEn} 运营方`、联系方式
 * 只有一个裸域名 —— 等于没披露。
 *
 * 主体信息本来就在 `lib/company.ts`（合伙人申请页一直在用），这里只是把它
 * 摆到该在的位置。抽成组件是为了三页共用同一份事实，避免以后改公司名时漏改。
 *
 * 联系方式只列真实存在的渠道：客服电话已于 2026-11 撤下（见 layout/Footer 的
 * 注释），站内唯一稳定的对外通道是公众号，所以写「公众号留言」，不编一个
 * 打不通的号码或没人看的邮箱。
 */
export function OperatorDisclosure() {
  return (
    <section>
      <h2 className="text-lg font-semibold mt-8 mb-3">运营主体与联系方式</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>运营主体：{COMPANY.name}</li>
        <li>统一社会信用代码：{COMPANY.creditCode}</li>
        <li>注册地址：{COMPANY.publicAddress}</li>
        <li>
          网站备案：{ICP_BEIAN}（
          <a
            href="https://beian.miit.gov.cn"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            工信部备案查询
          </a>
          ）
        </li>
        <li>
          联系渠道：在「{BRAND.nameZh}」公众号内直接留言，或访问 {SITE_HOST} 联系我们。
          涉及个人信息查询、更正、删除、注销等权利请求，我们将在 15 个工作日内回复。
        </li>
      </ul>
    </section>
  )
}
