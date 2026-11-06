# 接入支付宝支付 · 实施清单

> 目标：在现有微信支付之外**增加**一条支付渠道（不替换）。用户在同价位下任选微信或支付宝付款，履约（开通会员）走同一套逻辑。
>
> 结论先给：**没有认证费**（见 [支付宝开放平台](https://open.alipay.com) 的签约流程，认证/实名/签约产品都不收费），成本只有开发和 0.6% 费率。真正的门槛是签约前置条件，不是钱。

---

## 0. 前置（不写代码，先办完，否则后面全是空转）

- [ ] **主体**：营业执照（企业或个体工商户）。个人身份开不了「电脑网站支付」。
- [ ] **创建应用**：支付宝开放平台 → 控制台 → 网页/移动应用 → 填应用名称、图标、简介；记录 `APPID`。
- [ ] **添加能力**：应用 → 产品绑定 → 「电脑网站支付」（PC 站用）；若要手机浏览器也能付，再加「手机网站支付」（wap）。
- [ ] **设置接口加签方式**：RSA2。本机生成 `openssl genrsa -out app_private_key.pem 2048`，把**应用公钥**上传到开放平台，**应用私钥**只留服务器；上传后平台会给你**支付宝公钥**（验签用，注意它不是你的应用公钥）。
- [ ] **网站信息**：填站点地址 `https://typenow.cn`，需已备案且能正常访问，内容与经营范围一致。教育/数字商品类目若要求补充资质，按审核意见给。
- [ ] **签约**：产品签约审核通过后，应用的「电脑网站支付」才会从"待签约"变可用。

> 沙箱可以并行做：开放平台 → 沙箱，拿到沙箱 APPID 与沙箱买家账号，网关 `https://openapi-sandbox.dl.alipaydev.com/gateway.do`。**沙箱不校验网站备案**，适合先跑通代码。

## 1. 数据模型

现有 `payment_orders` 的渠道枚举只有微信三种（[src/lib/db/schema.ts:637](src/lib/db/schema.ts#L637)）：

```ts
paymentChannel: mysqlEnum("payment_channel", ["native", "jsapi", "h5"]).notNull().default("native")
```

改动：

- [ ] 迁移：`ALTER TABLE payment_orders MODIFY payment_channel ENUM('native','jsapi','h5','alipay_page','alipay_wap') NOT NULL DEFAULT 'native';`
- [ ] schema 同步改成六值枚举，并更新 `db/schema-snapshot.sql`（仓库有快照，漏改会让后续迁移 diff 漂移）。
- [ ] `out_trade_no` 沿用现有 `TYPENOW-...` 可以，但**建议给支付宝单独生成**：支付宝要求 ≤64 位、只建议字母数字，现有格式带连字符（[src/lib/wechat-pay.ts:779-783](src/lib/wechat-pay.ts#L779-L783) 的 `generateOutTradeNo`）。新函数 `TN + 时间戳base36 + 随机6位大写`，避免连字符在两家网关里行为不一致。
- [ ] `payment_refunds` 无需改结构：退款流水按 `out_refund_no` 已经能唯一定位；**但如果后台要按渠道筛退款，加一列 `channel` 更省事**（可选，先不加也行）。

## 2. 新增 `src/lib/alipay.ts`

结构照抄 `wechat-pay.ts` 的分层（配置 → 签名 → 请求 → 业务方法），但**不要复用它的错误类型语义以外的任何东西**——两家网关的签名算法、报文格式、回调形式完全不同。

必须实现的：

| 函数 | 说明 |
|---|---|
| `isAlipayConfigured()` | 四个环境变量齐了才算配好 |
| `buildPagePayForm(params)` | `alipay.trade.page.pay`：返回一段 `<form>` 的 method/action/inputs，前端直接提交跳转。**不需要后端渲染页面** |
| `buildWapPayForm(params)` | `alipay.trade.wap.pay`，手机浏览器用 |
| `verifyNotify(form)` | **异步通知验签**：RSA2，参数去掉 `sign`/`sign_type` 后按 key 字典序拼 `k=v&...`，用**支付宝公钥**验 `sign` |
| `verifyReturn(form)` | 同步跳转的验签（同算法）。**它只用于展示，不能用来开通会员** |
| `queryTrade(outTradeNo)` | `alipay.trade.query`，用于回调丢失时兜底 |
| `refund(params)` | `alipay.trade.refund`（全额退款用） |

关键实现细节（踩过就知道的）：

- **金额格式**：支付宝收的是「元」字符串（`"29.00"`），不是分。`(amountFen / 100).toFixed(2)`，**禁止用浮点累加**。
- **sign_type**：一律 `RSA2`（SHA256withRSA）。RSA1 已不推荐，沙箱也别用。
- **参数排序**：按参数名 ASCII 升序；跳过空值、`sign`、`sign_type`；值不做 URL 编码参与签名。
- **网关**：生产 `https://openapi.alipay.com/gateway.do`，沙箱 `https://openapi-sandbox.dl.alipaydev.com/gateway.do`。用环境变量切，别写死。
- **超时**：`timeout_express: "30m"`，与本地 `expires_at`（现在 2 小时，见 [create-order](src/app/api/payment/create-order/route.ts#L259)）对齐或干脆统一改 30 分钟——两边不一致会出现"微信端还能付、支付宝端已关单"的错觉。

环境变量（照微信那套命名习惯）：

```
ALIPAY_APP_ID=
ALIPAY_APP_PRIVATE_KEY=        # PKCS8 PEM 或 base64(PEM)
ALIPAY_PUBLIC_KEY=             # 支付宝公钥，验签用
ALIPAY_NOTIFY_URL=https://typenow.cn/api/payment/alipay-notify
ALIPAY_RETURN_URL=https://typenow.cn/home/checkout/result
ALIPAY_GATEWAY=                # 留空用生产，沙箱环境填 openapi-sandbox...
```

## 3. 下单：`src/app/api/payment/create-order/route.ts`

- [ ] 请求体加 `channel`（`"wechat" | "alipay"`），**默认 wechat**，不改老客户端行为。
- [ ] **微信内浏览器（MicroMessenger）强制只给微信支付**：微信会拦支付宝跳转，选了也付不了。判断已有：`isWechatBrowser`（[:49](src/app/api/payment/create-order/route.ts#L49)）。请求 `channel=alipay` 且 `isWechatBrowser` 时直接 400 + 明确文案，不要静默降级（用户会以为点了没反应）。
- [ ] 支付宝分支：PC → `buildPagePayForm`；移动浏览器 → `buildWapPayForm`。返回 `{ form_html, out_trade_no, amount, payment_channel }`。
- [ ] **金额闸必须复用**：现有的两道闸（`amount !== expectedFen`、`isAllowedChargeAmount`，[:167-184](src/app/api/payment/create-order/route.ts#L167-L184)）在支付宝分支**原样再走一遍**——这是钱，不是渠道的事。
- [ ] 落库：`paymentChannel` 写 `alipay_page` / `alipay_wap`，`codeUrl`/`h5Url` 留空，`payerOpenid` 留空。
- [ ] 促销名额、首购判定、升级折算的逻辑一行都不用改（它们与渠道无关）。

## 4. 回调：**新开** `src/app/api/payment/alipay-notify/route.ts`

不要塞进 `notify/route.ts`：微信那条是 JSON+加密 resource + 头部验签，支付宝是 form-urlencoded + 表单内 `sign`，混在一起只会互相污染。

- [ ] 读 body：`await request.formData()`（不是 `.json()`）。
- [ ] 验签失败 → 返回 **纯文本 `fail`**（400）；支付宝会重试。
- [ ] 校验四件事，缺一不可：
  1. `app_id` 等于我们的 APPID；
  2. `out_trade_no` 在库里存在；
  3. `total_amount` 与 `order.amount`（分转元）一致；
  4. `trade_status` 是 `TRADE_SUCCESS` 或 `TRADE_FINISHED`。
- [ ] 幂等：复用微信那套**条件更新**——`UPDATE ... SET status='paid' WHERE id=? AND status='pending'`，`affectedRows === 0` 就走补偿分支（订单已 paid/expired 时重放 `activateSubscription`，逻辑照抄 [notify/route.ts:130-165](src/app/api/payment/notify/route.ts#L130-L165)，包括 `expired → paid` 纠正那段）。
- [ ] 履约：`activatePaidOrderSafely`（[src/lib/payment-activation.ts:43](src/lib/payment-activation.ts#L43)）+ `awardInvitePurchaseSafely`，与微信路径完全一致。
- [ ] 成功后返回**纯文本 `success`**（不是 JSON）。返回别的字符支付宝会当作失败并重试几十次。
- [ ] 通知会重复投递，且**不保证顺序**——所以只按 `out_trade_no` 定位订单，不要依赖 `notify_id` 去重（要防重放，用 `notify_id` 落一张小表也行，但幂等已经兜住了）。

## 5. 同步跳转：`src/app/api/payment/alipay-return/route.ts`

- [ ] 只做「验签 → 302 到结果页」，**绝不开通会员**。同步跳转是浏览器地址栏，用户可手改参数。
- [ ] 结果页照旧轮询 `order-status`（已有 `/api/payment/order-status`），由它兜底查单。

## 6. 退款

- [ ] 后台退款入口（`src/app/admin/payments` 相关）按 `paymentChannel` 分流：微信走 `createRefund`（[src/lib/wechat-pay.ts:388](src/lib/wechat-pay.ts#L388)），支付宝走 `alipay.trade.refund`。
- [ ] 支付宝退款**同步返回**结果（`fund_change=Y` 即成功），没有微信那种 REFUND.SUCCESS 回调可依赖（如后续要异步，用 `alipay.trade.refund.depositback` 通知或查单）。
- [ ] 退款成功后仍调用 `finalizeRefund`（[src/lib/refund.ts]），收权益 + 佣金回扣的逻辑与渠道无关，**一行都不要复制**。
- [ ] 现阶段只做全额退款（与微信一致），部分退款继续按"需人工处理"处理。

## 7. 前端：`src/app/home/checkout/CheckoutClient.tsx`

- [ ] 收银台加渠道选择：微信 / 支付宝。
- [ ] 微信内隐藏支付宝选项（并给一句"请在浏览器中打开以使用支付宝"）。
- [ ] 支付宝分支的 `form_html` 用 `dangerouslySetInnerHTML` 塞进一个 `<div>` 后 `form.submit()` 跳走——不要 `window.open`（会被拦截）。
- [ ] 提交后回到结果页的文案要区分"支付中/已支付"，别让用户以为失败了又付一次。

## 8. 对账与兜底

- [ ] 定时任务（日）：`alipay.trade.query` 扫最近 24h 的 `pending` 支付宝订单，已支付的补激活——微信侧同职责的是 `/api/internal/order-sweep`，加一个渠道即可。
- [ ] 月对账：`alipay.data.dataservice.bill.downloadurl.query` 拉账单，与 `payment_orders(paid)` 比对，只报差异不自动改账。
- [ ] 告警：回调验签失败、金额不一致、订单不存在，三条都要进日志（现有 `console.error` 已有，接 error 上报即可，见 `sentry.server.config.ts`）。

## 9. 测试计划（沙箱先行）

1. 沙箱下单 → 电脑网站支付 → 用**沙箱买家账号**付款 → 收到异步通知 → 订单变 paid → 会员开通。
2. 重复投递同一条通知 3 次 → 会员时长只加一次。
3. 篡改 `total_amount` 后重放 → 验签通过但金额校验拦住，订单不变（日志有记录）。
4. 手改同步跳转参数 → 不能开通会员。
5. 用户付款完成但通知丢了 → 定时查单能补开。
6. 退款 → 权益收回 + 佣金回扣。
7. 微信内浏览器点支付宝 → 被拦并给出可读提示。
8. 生产灰度：先只对内部账号开放支付宝渠道 1-2 天，看回调成功率。

## 10. 上线顺序与工作量

| 步骤 | 内容 | 预估 |
|---|---|---|
| 1 | 签约 + 应用配置（后台操作） | 1-3 个工作日（等审核） |
| 2 | `lib/alipay.ts` + 单测（签名/验签/金额格式） | 1 天 |
| 3 | 迁移 + 下单/回调/同步跳转路由 | 1 天 |
| 4 | 前端渠道选择 + 微信内拦截 | 0.5 天 |
| 5 | 退款分流 + 定时查单 | 0.5 天 |
| 6 | 沙箱全流程 + 生产灰度 | 1 天 |

**合计约 4-5 个工作日工程 + 等审核**，比接入一家新支付渠道应有的成本低，因为履约、定价、幂等、退款这套已经在微信侧理顺了，支付宝只是"多一个下单入口 + 一个回调解析器"。

## 11. 风险与已知限制

1. **微信内不可用**：这是平台限制，只能引导用户复制链接到浏览器。别指望绕过。
2. **通知重试密集**：支付宝对未回 `success` 的通知会重试（间隔递增，持续较久），所以回调必须**快速返回**——所有耗时操作（发模板消息、邀请奖励）在返回之后或异步做，别在验签通过后同步做一堆事。
3. **金额双单位**：分（微信）/ 元字符串（支付宝）混用是最容易出错的点，建议所有对外转换只走一个函数，并加单测。
4. **签约类目**：教育/数字商品若要求资质而没给，签约会卡住——这是唯一可能让整件事停摆的前置，先办。
5. **不要动微信链路**：本次是纯增量，任何对 `wechat-pay.ts` 的改动都应该单独立项。

## 12. 验收标准

- 同一账号分别用微信、支付宝各买一次月卡，两笔订单在后台都可见、渠道字段正确、会员时长正确累加；
- 支付宝订单的回调在日志里能看到 `验签通过 → 金额一致 → 条件更新 → 激活成功` 四步；
- 退款两渠道各跑一次，权益与佣金都正确回收；
- 用户在微信内点支付宝，得到明确提示而不是无反应。
