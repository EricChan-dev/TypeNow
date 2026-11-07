# 支付宝接入（手机网站 + 电脑网站 + 分账）

> 目标：微信内继续用 JSAPI；**手机浏览器走支付宝 H5**（个体工商户开不出微信 H5 支付）；
> 桌面浏览器给微信扫码 + 支付宝电脑网站。支付宝成交的订单，佣金**当场分账**给合伙人。

## 1. 开通清单

| 能力 | 接口 | 说明 |
|---|---|---|
| 手机网站支付 | `alipay.trade.wap.pay` | 手机浏览器必开 |
| 电脑网站支付 | `alipay.trade.page.pay` | 桌面可选，但建议一起开 |
| 资金分账 | `alipay.trade.order.settle` | **需单独签约**；没开通则佣金留在余额 |
| 分账关系绑定 | `alipay.trade.royalty.relation.bind` | 合伙人首次绑定时调用 |

应用类型选「网页/移动应用」，签约主体用个体工商户营业执照。回调地址必须是
**公网 https**，且与 `.env` 的 `ALIPAY_NOTIFY_URL` 完全一致（含路径）。

## 2. 环境变量

复制 `.env.alipay.example` 到服务器 `.env` 并填四项必填（APP_ID / 应用私钥 /
支付宝公钥 / 可选 SELLER_ID）。没填时：

- `/api/payment/channels` 不会返回 alipay → 前端不显示支付宝按钮；
- `create-order` 收到 `channel=alipay` 返回 503 `ALIPAY_UNCONFIGURED`；
- 其它链路（微信支付、提现、推广中心）完全不受影响。

改完 `.env` 要 `pm2 restart typenow` 才生效。

## 3. 数据库

先执行迁移，**再**部署代码（新代码会 select 新列）：

```bash
mysql -h127.0.0.1 -uroot -p typenow < db/migrations/00070_alipay_and_settle.sql
```

## 4. 验证

```bash
# 渠道（按 UA 返回不同结果）
curl -s https://typenow.cn/api/payment/channels -H 'User-Agent: iPhone' | jq
curl -s https://typenow.cn/api/payment/channels -H 'User-Agent: MicroMessenger' | jq

# 自造一个 1 分钱订单看是否能拿到 pay_url（需要登录态）
# 真实回调：支付宝后台「交易记录」里能看到 notify 返回 success
```

## 5. 分账的边界（重要）

1. **只有支付宝成交的订单能分账。** 微信支付的钱在微信侧，支付宝的
   `trade.order.settle` 碰不到。微信订单的佣金仍然进余额、走提现。
2. **合伙人必须先绑定支付宝**（账号 + 实名），且分账关系已建立；否则
   `settleAlipayCommission` 返回 `skipped`，钱留在余额，不会丢。
3. **分账失败不会影响会员开通**：失败只记 `[settle][CRITICAL]` 日志、佣金保持
   `available`（可提现）。唯一要人工看的是「支付宝已扣款但本地没写成」——
   `out_request_no` 用佣金行 id 做幂等，重试安全。
4. 分账金额是**佣金金额**，不是订单金额；平台账户需留有足够余额（分账从
   交易资金里出，超出部分会失败）。

## 6. 排查

| 现象 | 多半是 |
|---|---|
| 回调一直重试 | 应答不是纯文本 `success`，或验签失败（公钥配错） |
| `isv.invalid-signature` | 应用私钥/支付宝公钥搞反，或私钥带了多余换行 |
| `isv.insufficient-isv-permissions` | 分账没签约 |
| `ACQ.SYSTEM_ERROR` + 金额相关 | `total_amount` 不是「元」两位小数字符串 |
