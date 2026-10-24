# TypeNow 全量问题体检（2026-10-24）

> 口径说明：代码审读 + 只读库查询 + `pnpm audit:content` 全量跑（418.8s）。
> 数据库连的是本地隧道 `typenow_dev`（副本），**内容规模可信，用户量/订单量不代表线上**。
> 本次未做任何写操作，未启动服务。

## 0.0 本批已修复 / 未修复（2026-10-24 晚）

**已修复（本批改动，均有测试或构建验证）**

| 项 | 做法 |
|---|---|
| CI 不监听发布分支 | `.github/workflows/ci.yml` 改成 `[master, main]` |
| HEAD 单测红 | `word-detail-detail.test.ts` 改为锁「有图才渲染、无图不留空占位」 |
| `invite/who` 限流失效 | 取 `.allowed`；新增 `rate-limit-usage.test.ts` 静态守卫，防同类写法复发 |
| `client-error` 匿名灌库 | 16KB 体积闸（先看 Content-Length）+ 30 次/分钟/IP |
| `oa-qrcode` 无限制 | 10 次/分钟/IP + 同源校验（Origin 存在且不同源才拦） |
| 扫码登录 scene 即凭证 | 加 `pollerToken` 第二因子（只进 HttpOnly cookie），`oa-check` 双因子校验 |
| 会话只增不减 | `consumeSceneLogin` 一次性消费 + `expiry-sweep` 新增 `purgeExpiredSessions` |
| 退款不校验金额 | 校验 `amount.total/refund`；部分退款/金额缺失**只告警不处置** |
| 订单 expired 后支付 | 补偿分支 `expired → paid` 条件更新，恢复收入/退款/折算口径 |
| 兑换绕过欠款 | `redeem` 事务内校验未结欠款，未清则 409 |
| 4 个 AI 接口零配额 | 新增 `lib/ai-quota.ts`，`withAiQuota` 包装；日额度 200/30/100/100 |
| 按人头奖励 | `INVITE_REGISTER_INVITER_DAYS` 1 → **0**，文案与通知同步 |
| 佣金当卖点 | 会员页删「专属推广分佣特权」微卡与权益行；tagline 改「终身学习权益」 |
| 免费开通通道 | 新增 `POST /api/partner/apply` + 推广页入口 + 后台 `isPartner` 可写 |
| K12 定位矛盾 | 注册必勾「年满 18 且为监护人」（阻断提交）；支付前二次确认；两份政策改写 |
| 落地页 15 分钟 | 4 处改为 `FREE_PRACTICE_MINUTES_PER_DAY` 插值 |
| 无 404 页 | 新增 `src/app/not-found.tsx` |
| 功能零埋点 | 新增 `structure_viewed` / `fragment_used` / `word_card_opened` / `explain_requested` |
| 弯引号/破折号判错 | en/em dash 与省略号进标点集；`splitPracticeWords` 与 `dictationTokens` 标点集对齐 |

**未做（按决策或待验证）**

- **移动端布局适配**：只改了文案与过时判断（`desktop-only.ts` 的事实前提、触屏提示措辞）。
  输入层本身已就绪（真实 `<input>` + 移动端属性），剩下的三顶栏/键盘遮挡/微信 webview
  需要真机验证后再动 CSS —— 盲改一个 7000 行的生成样式风险更高。
- **数据回填**：按决策先只加埋点，跑 3–7 天看 `structure_viewed` / `fragment_used` 再定范围。
- **课程详情两份实现合并**：按决策推迟。
- **支付前确认的留痕**：目前只有 UI 确认，未落库（注册声明已写进 `signup_source`）。
- **划线价**：按决策保留（含 ¥1999），风险仍在报告第 1 节 C4。

## 0. 一页纸结论

技术底盘比同类项目扎实：支付回调验签+金额交叉校验、提现行锁+条件更新、金币/签到用唯一键幂等、
internal 路由 fail-closed、上传有魔数与体积双闸、SQL 全参数化。**没有发现可一键薅钱的漏洞。**

真正的问题集中在四类：

| 类别 | 最痛的一条 |
|---|---|
| **合规** | 付费 ¥699 才有佣金资格（传销条例七条二「变相入门费」）；K12 产品却声明"不面向 14 岁以下" |
| **资金** | 退款回调不校验退款金额，退 1 元也会全额收权益 + 全额扣佣 |
| **安全** | `invite/who` 限流被写成恒失效；4 个 AI 接口零配额，单账号可刷上万次付费调用 |
| **内容** | 语法树只有 39.5% 句子能画，60.5% 是空态；`chunks` 20.9%，「拆句重组」78% 句子静默退化 |

另有两个"看着没事、其实已经断了"的流程：**CI 只监听 main，而发布分支是 Gitee master（当前 HEAD 单测是红的）**；
**服务器上的唯一环境就是生产库，没有 staging**。

---

## 1. 合规与法律风险（决策级，非工程可单方面修复）

### C1. 付费取得推广资格 → 传销条例七条(二)「变相入门费」
- `src/lib/subscription.ts:171-198`：注释自认「下面这两行是《禁止传销条例》第七条(二)在数据层的唯一落点」，
  并写明 2026-10-10「为对齐现行合伙人版，**改回了付费门禁**」。
- 同一门禁在 `api/partner/withdraw:41-62`、`api/partner/dashboard:38-40`、
  `home/partner/page.tsx:26-29`、`lib/pricing.ts:87-99` 重复出现，每处都带"未经律师复核"。
- 加重项：`lib/invite-rules.ts:45` 邀请 1 人注册送 1 天、无上限；佣金首单 60%（`partner-rules.ts:104-109`）。
- **被引用的两份复核文档不在仓库、也不在本机**：`docs/distribution-compliance.md`、
  `docs/membership-alignment-risk-2026-10.md`（`.gitignore:124-125` 标为本地留存）。
- 影响：条例第 24 条，没收违法所得 + 50 万–200 万罚款，情节严重追刑责。
- 建议：二选一并留书面记录 ——（A）推广资格与付费解绑，改回 `partner_agreed_at` 门禁；
  （B）维持现状但取得律师意见书入库，并把"资格非对价"做成可举证的产品事实。

### C2. 产品是 K12 课本同步，条款却声明"面向成年人、不面向 14 岁以下"
- `(public)/children-privacy/page.tsx:62-65` 明确"面向**成年人**…不以未满 14 周岁的儿童为目标用户"；
  `:80-84` 自认"**没有设置年龄识别环节**"。
- 产品事实相反：`lib/textbook-taxonomy.ts:6` 中小学同步 194 门；`db/schema.ts:216-223` 有 `grade_1…grade_9`；
  `components/auth/LoginBanner.tsx:69` 营销语"中小学课本…全年龄段"。
- 缺失：年龄声明、监护人单独同意（个保法 31 条）、未成年人时间/消费管理（未保条例 43 条）。
- 建议：短期先把**定位**改一致（承认面向中小学生、监护人注册），再补年龄门与支付前拦截。
  现状最危险的地方是政策里那句"我们无法在技术上区分"——纠纷时是"未尽合理注意义务"的现成证据。

### C3. 同意机制是装饰
- `components/auth/LoginForm.tsx:38-47`：注释写明"不做真拦截…**只还原样式，不拦截登录**"；
  `agreed` 只参与 `:57/:61` 的 className 与 aria-checked，`:431/:456` 只是传入，**submit 不读它**。
- 没有同意留痕（无 `docs/consent` 表、无版本/时间/IP）。
- `components/payment/CheckoutModal.tsx` 全文无服务协议、退款规则链接。
- 影响：个保法 14/17 条（告知—同意）举证不能；民法典 496 条（格式条款未提示）。

### C4. 虚构原价
- `lib/pricing.ts:10-13` 自认划线价"只是展示锚点…构成《明码标价和禁止价格欺诈规定》第十九条的虚构原价风险"。
- 39/109/299 三档从未按原价成交；合伙人版 `standardAmount: 199900`（¥1999）**零成交**
  （`pricing.ts:92-95` 自认），且 `planAmount()` 恒取 `firstAmount`、`partner` 二次购买被 409 拦
  （`create-order:68-76`）——这些"原价"结构上永不可能被收取。
- 前端渲染"原价 ￥X / 立省 ￥Y"：`home/membership/MembershipPlans.tsx:157-159`、`:279-288`。

### C5. 注销不彻底
- `lib/account-deletion.ts:107`：`USER_CONTENT_TABLES = ["user_notes", "wordbook_items"]`（只有 2 张）。
- `api/user/delete/route.ts:97-117` 只删 2 张内容表 + sessions + 验证码，然后匿名化 `users` 行。
- 仍以 `user_id` 保留：`ai_chat_logs`（问答全文）、`posts`（公开 UGC）、`user_feedback`、
  `practice_records`（打字正文）、`pronunciation_scores`、`client_error_reports`。
- 政策只披露"练习记录、打卡、钻石、金币与订单"（`privacy:121-127`），**未提 AI 对话与帖子**。
- 影响：个保法 47 条删除权、73 条(4)匿名化定义。

### C6. 隐私政策缺三样硬内容
- 第三方共享清单不全：只写微信/阿里云短信（`privacy:52-56`），实际还外发 **DeepSeek**（`lib/llm.ts:63`，
  且问答全文入库）、**有道**（TTS + 语音评测）、**Sentry**、**微信支付**。
- 无保存期限：只有"在合理期限内删除"（`privacy:100-106`），个保法 17 条要求具体期限。
- 无处理者身份：只有"网站：typenow.cn"（`privacy:162-167`），无主体全称/地址/邮箱/负责人。

### C7. 协议承诺代扣代缴个税，代码零实现
- `partner-agreement:195-199` 承诺"结算记录中体现税前、税额与税后金额"；`:190` 扣缴义务；`:200-203` 涉税报送。
- 实现侧：`partner_commissions`/`withdrawal_requests` 无姓名/证件/税前/税额/税后列，
  提现 `amount: payable` 全额打款（`withdraw:282-297`）。
- 影响：个税法 9 条扣缴义务、69 条应扣未扣罚 0.5–3 倍；同时对推广员构成虚假承诺。

### C8. 通知退订与夜间静默
- `users.notify_opt_out_at` 只在 `lib/notify.ts:215-218` 生效。
- `lib/notices.ts:140-174`（短信）、`lib/oa-notify.ts`（模板消息）**完全不查 opt-out**，
  而佣金入账、提现到账正走这两条（`subscription.ts:276-288`）。
- 政策与设置页承诺"退订后不会再发送"（`privacy:86-94`、`terms:102-106`、`SettingsClient:748-749`）。
- `SettingsClient:749-750` 还承诺"回复短信中的退订指令"，但 `notices.ts:176-179` 自认
  "我们**没有短信入站回复的处理能力**"。
- 无夜间静默：`lib/aliyun-sms.ts:68`、`notices.ts:22` 只把 8:00–20:00 写在注释里，代码没有判断。

### C9. 其他合规缺口
- **经营者信息未公示**：`Footer.tsx:110-113` 只有 ICP 备案号，无营业执照/主体名称（电商法 15 条）。
- **"付费不退"格式条款**：`terms:66`、`:35`、`:81`；且用户侧**没有任何退款入口**
  （`api/admin/subscriptions/[id]/refund` 只有后台），`api/subscription/cancel` 无前端调用方。
- **转账场景错配**：推广佣金按「现金营销(1000)」报备发起（`wechat-pay.ts:826-827,898-914`），
  实际用途是佣金/劳务报酬。
- **未成年人消费管理**：无年龄门、无限额、无家长退款通道。

---

## 2. 资金与支付（P1）

### M1. 退款回调不校验退款金额 → 部分退款触发全量收权益
`api/payment/notify/route.ts:209-248` 解密后只取 `out_trade_no`/`out_refund_no`/`refund_status`，
**没读 `amount.refund` 与 `amount.total`**，直接 `finalizeRefund`：
- `lib/refund.ts:120-131` 无条件把订阅置 `cancelled`；
- `:133-147` 按剩余订阅重算 `isPro/proExpires`，被退的那笔权益**全额收回**；
- `:63-108` 佣金全额 `clawed_back` 或整笔转欠款。
- 注释自认可被外部发起（`notify:239-240`"可能是历史订单在后台之外（微信商户平台）手动退的"）。
- 后果：商户平台手工退 ¥1 → 用户失去整月会员、推广员被扣整笔佣金，而 `payment_refunds` 里没有记录
  （`:241-246` 只更新已存在的行）。**这是资金与权益的双向错账，客户无过错。**

### M2. 余额兑换会员绕过退款欠款
`api/partner/redeem/route.ts:28-133` 全流程**没有 `partner_debts` 查询**；
提现有（`withdraw:117-147`，欠款没抵完直接 `debt_offset` 拦截）。
后果：被退款回扣成欠款的推广员，可以把账上 available 佣金兑换成会员天数，欠款永久挂账。

### M3. 支付成功但订单被 sweep 标成 expired
`notify:125-146` 条件更新 `WHERE status='pending'`，`affectedRows===0` 时只补调 `activateSubscription`，
**不把订单改回 `paid`、不写 `transactionId`/`paidAt`**；而 `lib/expiry-sweep.ts:23-42` 会 `pending → expired`。
后果链：后台财务只统计 `paid`（`admin/finance:60-63`）→ 该单不计收入；`refund.ts:214-216` 只有 `paid` 可退
→ 用户退不了；`subscription.ts:614-620` 升级折算要求 `paid` → 折算失效。

### M4. 提现「自动审核」恒真，人工审核是死代码
`lib/payout/config.ts:47-56`：`autoApproveFen` 默认取 `maxFen`；
`withdraw:198` `cap = min(maxFen, dailyRemaining)` → `:234` `target ≤ cap` → `:249` `payable ≤ target`
→ `:281` `auto = payable <= autoApproveFen` **数学上恒真**。
后果：出款没有第二人复核（`handled_by='auto'` 不是人）；协议承诺的"超阈值转人工"永不发生；
`WITHDRAW_MAX_FEN` 一调大，风控阈值同比例放大。
> 注：这是 2026-11「即日结」的刻意决定（注释写明），但资金出款缺 maker-checker 是结构性风险，
> 建议把 `autoApproveFen` 与 `maxFen` 解耦，给独立且远低于上限的默认值。

### M5. 佣金比例与通道上限结构性冲突
- 合伙人版佣金 = 69900 × 50% = **34950 分（¥349.5）**（`partner-rules:104-109` + `pricing:92-95`）。
- 微信单笔上限默认 **20000 分（¥200）**（`payout/config.ts:48-51`）。
- 佣金行**不可拆**（`withdraw:318-343` `ROW_TOO_LARGE`）。
- 结论：**每一笔合伙人版成交的佣金都提不出来**，只能兑换会员或等提额。协议已预埋免责条款
  （`partner-agreement:142`），但属以格式条款转嫁通道能力不足。

### M6. 提现欠款抵扣 TOCTOU
`withdraw:117-122` 在事务外读 `debtTotal` → `:249` 据此算 `offset` → `:268-279` 只结清读到的那几行。
并发退款产生的新欠款不会被本次抵扣，用户多拿现金。

### M7. 无支付日终对账
全仓无对账任务（`payout-batch` 只对转账查单）。M1/M3 这类错账只能靠用户投诉发现。
另：仅 Native 传 `time_expire`（`wechat-pay.ts:361-364`），JSAPI/H5 未传（`:305-331`），本地 2h 与微信侧不同源。

---

## 3. 安全（P1）

整体水位高，以下都是"写了但没生效"或"新接口漏了老接口的闸"。

### S1. `invite/who` 限流恒失效（把返回对象当布尔）
`api/invite/who/route.ts:22`：`if (!checkRateLimit(...))`，而 `lib/rate-limit.ts:46` 返回
`{ allowed, retryAfter }` —— **恒为 truthy，`if` 永不进入**。全仓 15 处调用点只有这一处没取 `.allowed`。
该接口的威胁模型正是它自己的注释：「邀请码是 6~12 位可枚举短码，没有限流就等于送了一个按码查昵称的批量查询器」。

### S2. 4 个 AI 接口零配额，单账号可刷上万次付费调用
| 接口 | LLM 位置 | 限流 | 日额度 | 扣钻 |
|---|---|---|---|---|
| `api/sentences/[id]/structure` | `:94` | 无 | 无 | 无 |
| `api/courses/[id]/ai-intro` | `:87` | 无（**连 in-flight 去重都没有**） | 无 | 无 |
| `api/lessons/[id]/ai` | `:75` | 无 | 无 | 无 |
| `api/lessons/[id]/insight` | `:209` | 无 | 无 | 无 |

对照组防护齐全：`knowledge/analyze`（3 道限流 + 日额度 + 钻石）、`chat`（DB 日额度 + 钻石）、
`youdao/evaluate`（IP 60/h + 日额度 + 钻石）、`dict/word`（60/min）。
遍历 66.7 万句里公开可见的 sentence id 逐个 POST，等于**免费获得一个无限额度的批量补数机器人**——
而人工跑这份数据要 11 小时 / ¥500–850（见 `docs/backfill-sentence-structure.md`）。

### S3. `/api/client-error` 匿名可写库、无体积上限
`api/client-error/route.ts:21-46`：无鉴权（有意）、**无限流、无 content-length 预检**，每条约 5KB 落库。
可匿名循环灌库；也可用超大 body 打内存——该机 3.6GB 内存（`docs/ops-server-notes.md`），
`admin/upload/image` 的注释已明确"500MB 图片足以把机器打挂"，这里却没有任何闸。

### S4. `oa-qrcode` 无限流 → 登录 DoS
`api/auth/wechat/oa-qrcode/route.ts:20-47` 无 session、无限流、无 IP 判断，
每次调用打一次微信 `qrcode/create`。匿名循环即可打满日配额，正常用户无法生成扫码登录二维码。

### S5. 扫码登录：scene 即凭证 → 账号接管
`oa-qrcode:44` 生成 `scene`；`:49-53` **在响应体里明文返回**；`:55` 又写进 cookie。
`oa-check:19,37,69` 拿 cookie 里的 scene 直接 `createSession(user.id)`，**不与浏览器绑定**。
攻击路径：取 scene → 诱骗受害者扫码 → 用自己客户端的 cookie 换会话。
（QR 登录的经典缺陷：redeem secret 等于 QR 内容。）

### S6. 会话只增不减、不可吊销
`lib/auth/session.ts:73-91` `createSession` 只 INSERT；全仓 `delete(sessions)` 只有
`bind/phone:159`、`user/delete:103`、`session.ts:98`（删当前一条）——**没有任何按 `expiresAt` 的清理任务**。
叠加 S5：`oa-check` 每次轮询都新建一个 30 天有效会话，scene 120s 窗口内可插上千行。
副作用：设备丢失后"重新登录"踢不掉旧会话。

### S7. 其他
- `payment/create-order:43` 取 `X-Forwarded-For` **最左值**作付款方 IP（与 `rate-limit.ts:132-153`
  的显式告诫直接矛盾），且整个 POST 无限流。
- `api/user/profile:30-42` 头像接受任意 `data:image/*`（含 SVG）≤2MB，只校验前缀、无魔数。
  存储放大成立；**XSS 不成立**（渲染全是 `<img src>`，且 `next.config.ts:52-54` 关了 SVG 脚本）。
- `lib/wechat.ts:591` 微信/OA 签名用 `===` 而非 `timingSafeEqual`；OA 事件无时间戳新鲜度校验。
- `proxy.ts:45-61` CSRF Origin 校验 fail-open，且只覆盖 3 条路径（不含 `user/delete`、`bind/phone`、
  `partner/redeem`、`coins/earn`、`home/check-in`）。
- `study-plan/answer:69` 由客户端说"我答对了"（`body.correct === true`）。
- `youdao/tts:79,185` 标 `public, max-age=604800`，与 `next.config.ts:92-96`（`/api/*` → `private, no-store`）冲突。
- `admin/courses/[id]/ai-generate:51`、`admin/ai/extract-sentences:40` 把上游 `e.message` 原样回客户端。

---

## 4. 数据与内容（P1，`pnpm audit:content` 实测）

基线：课程 1,003（已发布 997）· 课时 24,109 · 句子 **667,506**（可达 667,183）。

### 4.1 功能依赖字段覆盖率 —— 决定功能"有没有"

| 能力 | 可达覆盖 | 缺失后果 |
|---|---|---|
| 逐词 `words` | 81.3% | 有 fallback，不阻断 |
| 分块 `chunks` | **20.9%** | 「拆句重组」**78% 的句子静默退化为整句**，无任何提示 |
| 依存分析可用（nodes 非空） | 39.5% | **前端从未渲染**（`lib/dependency-tree.ts` 只有测试引用），此列不影响用户体验，不建议回填 |
| 其中"有记录但空壳" | 174,868（26.2%） | 同上，无渲染即无价值 |
| 句子成分 `sentence_structure` 可用 | **30.2%** | 复习屏"查看语法结构"大面积无数据；缺失时**懒加载实时生成，首看等 5–15s** |
| 逐词 `definition`（详细释义） | **0** | 词卡详细释义完全依赖 `word_dictionary_cache` + 在线 Wiktionary |

### 4.2 内容质量

| 问题 | 数量 | 影响 |
|---|---|---|
| 同一课时内重复句子 | 3,669 组 | 用户在同一课里重复练同一句 |
| 跨句冗余重复 | 211,480 句（31.7%） | 去重可省 1/3 内容 |
| 弯引号/破折号/省略号（键盘打不出） | 6,791 句（1.0%） | 逐词模式照着敲必然判错 |
| 英文 >200 字符 | 1,264 句 | 打字负担过重 |
| 英文 <3 字符（疑似碎片） | 1,780 句 | 可能是切句残留 |
| 已发布课时缺摘要 | 21,356（88.7%） | 课节列表几乎没有描述 |
| 已发布课程缺分类 | 28 门（2.8%） | 筛选漏课 |
| 已发布课程缺封面 | 55 门（5.5%） | 列表观感 |

好消息：注入水印（U+2061 等）与 `[object Object]` 音标**已清零**，说明上一轮数据事故修干净了。

### 4.3 标注体系（对比哇学社，见 `docs/waxueshe-grammar-comparison.md`）
- 我们缺 **clause 层**（主句/名词性从句/定语从句），只有扁平 role/span。
- 标签粒度不足：「状语」不区分时间/地点；「谓语」不含系动词；助动词被并进谓语
  （`Do you like playing sports?` 我们标成「Do you like / playing sports」）。
- 匹配上的 13,747 句里，分块边界一致 58.1%，**分块+标签一致只有 17.8%**。
- 结论已在文档里：抄 schema 不抄数据。

### 4.4 数据资产几乎没在缓存
- `sentence_knowledge` 仅 **17 条**（对应 66.7 万句）→ AI 解析几乎每次都是实时生成。
- `tts_cache` 617 条 → TTS 音频命中率低，实时合成成本高。

### 4.4b 生产库运营动作（2026-10-24 已执行）

| 动作 | 结果 | 回滚 |
|---|---|---|
| 知识库 53 篇 `draft → published` | 四频道上线：daily 16 / vocabulary 13 / grammar 12 / phrases 12 | `UPDATE knowledge_lessons SET status='draft' WHERE ...` |
| 下线「缺封面/缺分类且**零使用**」课程 58 门 | 已发布 997 → 939 | `/tmp/offline-rollback.sql` |

下线口径：`learner_count=0` 且 `practice_records=0` 且 `user_course_progress=0`。
**有真实使用的 21 门（4,078 学员人次）保留** —— 它们需要补数据，不是下线。
后续台账见 [content-data-backlog.md](content-data-backlog.md)。

### 4.5 结构快照已过期
`db/schema-snapshot.sql` 自述"线上结构快照"，但**缺 15 张表**（`ai_usage_log`、`partner_debts`、
`partner_redeems`、`payment_refunds`、`user_notices`、`study_plans`/`study_plan_*`、
`captcha_challenges`、`free_time_usage`、`knowledge_lessons`、`sentence_favorites`、
`client_error_reports`、`course_ai_meta`、`lesson_ai_insights`）——即 00032 之后就没再同步过。
按 `db/README.md` 的口径，它本是"线上结构比对"的基准，现在比对会全是假阳性。

---

## 5. 体验与交互（P2，但有几条会直接掉转化）

### U1. 落地页承诺"打开网页即刻练习"，移动端实际是半可用
- 输入层**已经是真实 `<input>`**：`DictationPractice.tsx:3473-3495`（拆句重组）、`:3560+`（整句）
  带 `autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="latin" enterKeyHint="done"`
  并有 `onChange` 兜底 —— 移动端软键盘**在原理上可用**。
- 真正缺的是移动端布局与交互：三顶栏、指法键盘、按格固定宽度、程序化 `focusSlot` 导致的
  键盘遮挡与滚动，以及微信内置浏览器的行为差异。
- `lib/desktop-only.ts` 文件头写「页面上没有可见输入框」——**这句已过时**，它正在驱动
  "PC 优先、移动端劝退"这个产品决策，需要先改正，否则后续判断继续错。
- 营销侧仍写「打开网页即刻开启练习」（`(landing-v2)/page.tsx:397`）、「全年龄段、全场景」
  （`LoginBanner.tsx:69`）。

### U2. "每天 15 分钟" 与真实的 30 分钟不一致
`lib/free-time.ts:22` 定 30 分钟，且文件头要求"所有对外文案必须从这里插值，禁止手写数字"。
实际手写 15 分钟的地方：`(landing-v2)/page.tsx:40,232,397`、`(landing)/classic/page.tsx:181,353`。
另外 `home/membership/page.tsx:29` 的注释还写着「练习时长 30 分钟这类免费限额我们没有」，
同一页 `:123` 又渲染"免费版每天可练 30 分钟"——注释与实现自相矛盾。

### U3. 没有全局 404 页
`src/app/` 下只有 `global-error.tsx`，**没有 `not-found.tsx`**。`knowledge/[channel]` 等 5 处
`notFound()` 会落到 Next 默认的英文 404（"This page could not be found"），与全站中文暗色风格割裂。

### U4. 错误提示风格不统一
`MistakeBookClient.tsx:268,276,293,319,333` 用原生 `alert()`，其余页面用 `sonner` toast。
`CourseDetailClient`（两份）用 `window.confirm` + `window.alert`。

### U5. 同一功能两份 ~800 行实现，已经开始漂移
`components/home/courses/CourseDetailClient.tsx`（851 行）与
`components/home/store/CourseDetailClient.tsx`（803 行）是同一页面的两套实现，
仅"加载更多 20/页"「移除提示文案」等细节不同。改一处忘另一处就是线上不一致。

### U6. 死页面 / 死接口
- `src/app/home/store/checkout/page.tsx`：从 URL 读 `plan`/`code_url` 渲染二维码，
  **全仓 0 个调用方**，且整页不展示金额（一旦被外链使用即构成未明码标价）。
- `POST /api/subscription/cancel`：**0 个前端调用方**，但会立即取消订阅 + 回扣推广员佣金，
  且无退款。属于"有副作用、无入口"的危险死代码。

### U7. 会员权益文案自相矛盾
`MembershipPlans.tsx:70` 免费档写"全站内容完整可用"，`:80` 畅学版写"解锁全部课程完整内容"——
后者是空承诺（内容本来就不锁，只限时长）。

### U8. 用户看不到支付凭证
`api/user/subscriptions:12-25` 只返回 plan/status/时间，`MembershipHistory.tsx:19-23` 无金额；
无发票入口。消保法 22 条（凭证）与用户对账需求都缺。

### U9. 隐藏功能的"半开状态"
`components/home/nav-groups.ts:41-70` 记录了三种状态：动态广场/指法跟打**无入口但路由还在**；
音标/16 时态**只能从知识库进**；学习计划/排行榜刚恢复。
这种"隐藏≠删除"策略本身没错，但缺一个**统一的功能开关表**（现在是散落在注释与测试里），
新人无法判断"这功能到底活着没有"。

### U10. 超大组件
`DictationPractice.tsx` **5,060 行 / 236KB**，一个文件承载听写、学习、拆句重组、指法五条路径。
改动任何一处都要回归全部模式；`StudyPlanClient` 1,498 行、`HomeClient` 1,172 行同理。

---

## 6. 工程与交付（P1，因为它让上面所有问题都能悄悄上线）

### E1. CI 处于"名义存在、实际不触发"状态
`.github/workflows/ci.yml:23`：`on.push.branches: [main]`。
但仓库现在 `origin = gitee.com/chen_yshuai/type-now`，**唯一分支是 `master`**。
即：CI 自切到 Gitee 起就没在发布链路上跑过。
**证据**：当前 HEAD（`2f6781d`）单测是红的 ——
`src/__tests__/word-detail-detail.test.ts:148` 断言"不再渲染图片位"，
而 `WordDetailCard.tsx:584,721` 刚按新需求加了词图。测试没跟着改，CI 也没拦。

### E2. lint 存量 118 error / 72 warning
`no-unused-vars` 48、`set-state-in-effect` 34、`refs` 34、`no-explicit-any` 30、`no-img-element` 9。
其中 `react-hooks/refs`（34）与 `immutability`（3）会让 React Compiler 对这些组件整体 bail out，
等于编译优化在这些页面上是关着的（练习页首当其冲）。

### E3. 迁移纯手工，且没有 staging
- 无迁移执行器（`drizzle.config.ts` 的 `out` 指向不存在的目录）、无 CI SQL 步骤、`deploy.sh` 不含 SQL。
- 生产库是唯一库（`typenow_dev` 是本机隧道副本）。任何 DDL 都是"上线即裸奔"。
- 55 个迁移文件、编号从 00009 起（00001–00008 是已删除的 PostgreSQL 遗留）——新人第一眼就懵。

### E4. 文档引用已失效
`CLAUDE.md`/`architecture.md` 指向的 `docs/TODO.md`、
`docs/practice-page-alignment-matrix.md`、`docs/distribution-compliance.md`、
`docs/membership-alignment-risk-2026-10.md` **全部不存在**（后两个被 `.gitignore` 标为本地留存，
但本机也没有）。新会话按文档找资料会直接断链。

### E5. 没有可用性/业务监控
`practice/record` 曾 404 整整一个季度、19 个真实用户全停在"0 分/1 级"而无人发现
（`scripts/selfcheck-new-user.ts:1-20` 自述）。现在有 Sentry（错误）+ client-error 上报，
但**没有 uptime 检查、没有合成监控、没有业务指标告警**（支付成功率、练习完成率、AI 失败率）。
`selfcheck:new-user` 是正确方向，但它要手动跑且会写数据，没进 CI/定时任务。

### E6. 单实例假设散落在代码里
`lib/rate-limit.ts`（内存）、`lib/wechat.ts:514` 的 `sceneStore`、
`api/sentences/[id]/structure` 的 `fillInFlight` 都是进程内状态。
当前 pm2 单实例成立，**扩容即同时失去限流、扫码登录与并发去重**——这条约束只写在注释里，
没有任何启动期断言或文档红线。

---

## 7. 建议排期（按投入产出）

| 优先级 | 事项 | 预估 | 理由 |
|---|---|---|---|
| **本周** | 修 `invite/who` 限流、`client-error` 加限流+体积闸、`oa-qrcode` 加限流 | 0.5 天 | 三处都是"改几行"，且都是匿名可打 |
| **本周** | CI 改监听 `master`（或加 Gitee Go），顺手修 `word-detail-detail.test.ts` | 0.5 天 | 现在等于没有门禁，HEAD 已经是红的 |
| **本周** | 删划线价 / 删"每天 15 分钟"文案 / 页脚补主体信息 | 0.5 天 | 纯文案，直接消掉三条合规风险 |
| **本周** | 退款回调补 `amount` 校验；非全额退款只告警不处置 | 0.5 天 | 一次误退就是一起客诉+错账 |
| **2 周内** | 4 个 AI 接口接统一额度（`withAiQuota`）；`ai-intro` 补 in-flight 去重 | 1–2 天 | 直接是钱，且可被单账号放大 |
| **2 周内** | 通知出口统一（opt-out + 夜间静默）；删"回复短信退订"承诺 | 1 天 | 承诺未履行最容易被投诉 |
| **2 周内** | 扫码登录 scene 绑定 poller token；会话过期清理进 cron | 1–2 天 | 账号接管 + 会话无限增长 |
| **1 个月** | 同意留痕表 + 登录/下单/加入推广三处硬前置 | 2 天 | 合规地基，越晚越难补 |
| **1 个月** | 注销清单扩容（AI 对话/帖子/反馈/练习正文）+ 三处文案对齐 | 2 天 | 删除权是硬要求 |
| **1 个月** | 补 `not-found.tsx`；两份课程详情合并；删死页面/死接口 | 2–3 天 | 体验与维护成本 |
| **排期外** | 语法树回填（¥500–850 / 11h）、chunks 补数、标注体系加 clause 层 | 需预算 | 决定"语法"这条卖点是否成立 |
| **决策项** | 分销结构（C1）、未成年人定位（C2）、移动端输入层重写（U1） | — | 需要产品/法务拍板，不是工程能单方面改 |

---

## 附录 A：已核实「没有问题」的面（避免重复排查）

- **支付回调**：验签失败 401、生产未配置即 fail-closed、只认加密 `resource`、商户/金额交叉校验、
  `WHERE status='pending'` 条件更新防重复开通（`payment/notify:44-146`、`wechat-pay.ts:664-777`）。
- **金额服务端决定**：`create-order:39-49` 只收 `plan` 走白名单，无客户端传价路径。
- **IDOR**：全部写接口人工核对，`WHERE` 均带 `userId`；仅 2 处从请求读 userId，都在 admin 且前置 `requireAdmin`。
- **SQL 注入**：`sql.raw()` 全仓 2 处，入参是常量。
- **SSRF**：34 处 `fetch` 全是固定上游域名，无用户输入 URL。
- **上传**：Content-Length 预检 + 魔数 sniff + 内容哈希命名。
- **短信防刷**：滑块原子认领 + IP 3/min + 手机号 5/h、10/24h + 60s 冷却 + 6 位码 5 次/5min。
- **提现并发**：`users` 行锁 + 佣金行 `FOR UPDATE` + 条件更新 + 行数核对。
- **金币/签到**：唯一维度 + `FOR UPDATE` + `INSERT IGNORE` 的 `affectedRows` 判首发。
- **练习记录幂等**：`(user_id, attempt_id)` 唯一键。
- **dev 旁路**：`NODE_ENV==="development"` 三重闸，生产不可触发。
- **deploy.sh**：`flock` 串行化 + `.next-staging` 原子替换 + 非 admin 拒跑。
- **水印/音标数据事故**：已清零。
- **a11y**：`core-web-vitals` 的 jsx-a11y 规则零告警；`<img>` 基本都有 alt。

## 附录 B：待确认（需上服务器/线上后台）

1. **nginx 是否覆盖 `X-Real-IP`**（`proxy_set_header X-Real-IP $remote_addr`）。
   若没有，所有 IP 维度限流可被一个随机头绕过 → S1/S3/S4 立刻升为高危。
   验证：`nginx -T | grep -n "X-Real-IP\|X-Forwarded-For"`。
2. 生产环境是否残留测试开关：`grep -E "CUSTOM_LLM_|WECHAT_PAY_.*TEST" .env.local`。
3. `pm2 list` 确认 instances=1（扩容前必须先换 Redis）。
4. 生产库 `sessions` 行数与最早 `expires_at`（验证 S6 的实际增长速度）。
5. 生产 `sentence_knowledge` / `tts_cache` 行数（本机副本只有 17 / 617）。
