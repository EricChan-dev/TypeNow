# 新主体微信支付接入：1004333961 / 北京喵学科技有限公司

> 目标：把 `miaoxueshe.cn` 的收款从旧主体（太原森遥网络 / 1112221005）切到新主体（北京喵学科技有限公司 / 1004333961）。
> 备案号未下，支付宝、OSS/CDN 全部受限 —— 本文档只解决微信支付这一段，并且给出「备案前就能用」的过渡方案。

## 0. 先说清楚：哪一步只能你本人做

申请商户 API 证书 = **商户平台登录 + 超级管理员微信扫码 + 本地生成密钥对**。这三件事都绑定在你的人和手机上：

- 微信支付官方**没有**「首次申请证书」的接口。`POST /v3/certificates` 确实存在，但它要求用**一张已有效的商户证书**去签名，用途是证书**轮换**；新商户手里一张都没有，绕不进去。
- 任何脚本都拿不到你的扫码结果。所以下面第 1 节是一次人工操作，约 5 分钟；剩下的（校验、写环境变量、验活）都已经脚本化。

## 1. 商户平台操作（一次性，5 分钟）

登录 <https://pay.weixin.qq.com>，用**超级管理员**（北京喵学科技有限公司）账号。

| # | 位置 | 做什么 | 产出 |
|---|---|---|---|
| 1 | 账户中心 → 商户信息 | 核对：商户号 `1004333961`、主体 `北京喵学科技有限公司`、超级管理员是你 | — |
| 2 | 产品中心 | 开通 **Native 支付**（备案前唯一能用的线上收款方式）；JSAPI / H5 一并申请，等备案下来再生效；要做提现还要 **商家转账** | — |
| 3 | 账户中心 → API 安全 → **申请 API 证书** | 用浏览器内置证书工具生成（不再需要 Windows 工具） | `apiclient_key.pem`、`apiclient_cert.pem`、证书序列号 |
| 4 | 账户中心 → API 安全 → **设置 APIv3 密钥** | 自己定 32 位字符串，存进密码管理器 | 32 位密钥 |
| 5 | 账户中心 → API 安全 → **微信支付公钥** | 下载公钥文件，记下公钥 ID（`PUB_KEY_ID_011004333961…`） | `pub_key.pem` + 公钥 ID |
| 6 | 产品中心 → **AppID 账号管理** | 把要用的 appid 绑到 `1004333961` | 绑定关系 |

> 第 6 步是最容易卡住的一步：微信要求 appid 与商户号**同主体**，或已完成关联。
> 目前站点用的是 `wxd599f4523c59e4f5`（见 `typenow.env` 的 `WECHAT_PAY_APP_ID` / `WECHAT_OA_APP_ID`），
> 如果这个公众号的主体还是太原森遥，**绑不上**，必须先有北京喵学科技名下的服务号或小程序 appid。
> 已确认的服务号 appid：`wxaa87fcb0ddcbe6ba`。

### 1.5 不想装官方 GUI 工具？用仓库里的离线脚本

`scripts/wechatpay-cert-tool.sh` 做和官方证书工具同样的事，但全程离线、密钥落在指定目录、可复现：

```bash
# 1) 生成密钥对 + 打印证书请求串（贴到商户平台第 3 步）
scripts/wechatpay-cert-tool.sh gen keys/wechatpay-1004333961 --cn 1004333961 --o 北京喵学科技有限公司

# 2) 平台返回「证书串」后存成 cert.txt，转成证书并校验配对
scripts/wechatpay-cert-tool.sh install keys/wechatpay-1004333961 cert.txt

# 3) 复核（序列号 / 主体 / 有效期 / 私钥配对）
scripts/wechatpay-cert-tool.sh verify keys/wechatpay-1004333961

# 4) 生成可直接写进 typenow.env 的变量块
scripts/wechatpay-cert-tool.sh env keys/wechatpay-1004333961 --appid wxaa87fcb0ddcbe6ba
```

关键点：**官方 GUI 工具会自己生成密钥对**，它签出来的证书只跟它自己生成的那把 `apiclient_key.pem` 配对。
混用「脚本的 CSR + GUI 的私钥」（或反过来）照样能拿到证书，但调接口必然 401 —— `install` 子命令用模数比对直接拦住这种混用。

## 2. 拿到材料后，一条命令自检

不用先改生产环境，先在本地（或服务器上任意目录）跑：

```bash
npx tsx scripts/wechatpay-new-entity-check.ts \
  --key ./apiclient_key.pem \
  --cert ./apiclient_cert.pem \
  --apiv3 '<32位APIv3密钥>' \
  --pubkey ./pub_key.pem \
  --pubkey-id 'PUB_KEY_ID_011004333961…' \
  --appid 'wx…' \
  --live
```

它按顺序验四层，任一层不过就不让你往生产写：

1. **私钥与证书是否一对** —— 签一段字，用证书里的公钥验回来。贴错一个字符就会在这里断。
2. **序列号 / APIv3 密钥 / 公钥 ID 是否合规** —— 序列号直接从证书里取，不靠手抄；公钥 ID 必须是 `PUB_KEY_ID_` 开头且含本商户号。
3. **打印将要写入的 env 块**（私钥自动转 base64 单行，和线上格式一致）。
4. **真实接口探活** —— 用这套凭据去查一个不存在的订单，期望 `404 ORDER_NOT_EXIST`。能拿到 404 就说明签名、序列号、商户号全通，**且没有资金副作用**。

想再确认「真的能下单」，加 `--create-order`：它会建一笔 **1 分钱**的 Native 订单，能拿回 `code_url` 就证明 appid 绑定 + Native 产品开通都成立（订单 2 小时后自动过期，不付款不扣钱）。

## 3. 写进生产

```bash
# 在 121.41.207.136 上
cd /home/admin/TypeNow
npx tsx scripts/wechatpay-new-entity-check.ts ... --live \
  --write-env /home/admin/typenow.env
```

`--write-env` 会先备份成 `typenow.env.bak.<时间戳>`，只替换/追加 `WECHAT_PAY_*` 几行，其它变量一个字不动。然后：

```bash
pm2 restart typenow && pm2 logs typenow --lines 30
```

回滚是脚本打印出来的那一行，一条命令的事。

## 4. 变量对照表

| 变量 | 旧值（1112221005） | 新值（1004333961） |
|---|---|---|
| `WECHAT_PAY_MCH_ID` | `1112221005` | `1004333961` |
| `WECHAT_PAY_APP_ID` | `wxd599f4523c59e4f5`（旧公众号） | 新主体 appid（**待定，见第 1 节第 6 步**） |
| `WECHAT_PAY_SERIAL_NO` | `34E960E6FC9F…`（旧证书） | 新证书序列号（脚本自动取） |
| `WECHAT_PAY_PRIVATE_KEY` | 旧证书私钥 base64 | 新证书私钥 base64（脚本自动转） |
| `WECHAT_PAY_API_V3_KEY` | 旧 32 位 | 新 32 位，**只有第一笔真实回调能最终验证对错** |
| `WECHAT_PAY_PUBLIC_KEY_ID` | `PUB_KEY_ID_011112221005…` | `PUB_KEY_ID_011004333961…` |
| `WECHAT_PAY_PUBLIC_KEY_PATH` | `/home/admin/keys/wechatpay_pub_key.pem` | 新建 `/home/admin/keys/wechatpay_pub_key_1004333961.pem` |
| `WECHAT_PAY_PLACEHOLDER` | `false` | 保持 `false`（配齐后） |
| `WECHAT_PAY_NOTIFY_URL` | `https://miaoxueshe.cn/api/payment/notify` | 不变（已切新域） |

## 5. 备案没下来，能用到什么程度

| 支付方式 | 是否需要已备案域名 | 现在能不能用 |
|---|---|---|
| **Native 扫码支付**（PC / 手机浏览器弹二维码） | 不需要授权目录 | ✅ 能，**这是过渡期的唯一线上通道** |
| JSAPI（公众号/微信内直接拉起） | 需要「支付授权目录」= 已备案域名 | ❌ 等备案 |
| H5 支付 | 需要已备案域名 | ❌ 等备案 |

所以过渡期策略：**微信内不给支付入口**（或提示「复制链接到浏览器打开」），PC 端走 Native 扫码。等备案下来再把 JSAPI/H5 打开，那时只需要在商户平台补授权目录，代码不用改。

⚠️ `notify_url` 必须是公网可达的 https 地址。已实测 `miaoxueshe.cn` 公网解析到 `121.41.207.136` 且返回 200，这一条满足。

## 6. 两个必须一起处理的事

1. **老机还在用旧商户号**。`typenow.cn`（116.62.228.244）的 `typenow` 进程与 `1112221005` 仍然在线并且能真实收款。新站切到 `1004333961` 之后，两台机器的收款主体就不一致了 —— 要么尽快把老站降级成「只读 + 跳转」，要么明确它继续收旧主体的钱（合规上很难解释）。
2. **提现链路**。`src/lib/payout/*` 用的是「商家转账到零钱」，新商户号需要单独开通并完成实名，否则佣金算得出来、打不出去。开通前建议把 `PAYOUT_MODE` 留空、`payout-batch` cron 停掉，避免一堆 `uncertain` 状态的提现单。

## 7. 已知坑（都踩过或代码里写死了）

- `WECHAT_PAY_PRIVATE_KEY` **只认环境变量**，没有 `..._PATH` 变体（公钥才有）。私钥必须 base64 单行塞进 env。
- 新商户默认是**公钥模式**，没有平台证书。`WECHAT_PAY_PUBLIC_KEY_ID` 不配，回调验签会直接拒绝（`src/lib/wechat-pay.ts` 的 `verifyWechatPaySignature`）。
- APIv3 密钥写错时**任何接口都不报错**，直到第一笔真实回调解不开密 —— 所以第一笔小额真实支付（1 分钱）务必人工盯一次 `pm2 logs`。
- 商户号里 `WECHAT_PAY_APP_ID` 与 `WECHAT_OA_APP_ID` 目前是同一个 appid（`wxd599f4523c59e4f5`）。切新主体时这两个值要分别确认，别一起替换。
- 新机 `WECHAT_OA_APP_SECRET` 目前与 `WECHAT_OA_APP_ID` 不配对（详见审计报告），公众号侧还没修好，别把它和支付混在一起排查。

## 8. 切换完成记录（2026-11-11）

线上 `121.41.207.136` 的 `typenow` 已从 `1112221005` 切到新主体，环境变量在 `/home/admin/typenow.env`，改前备份 `typenow.env.bak.20261111181931`。

| 项 | 值 |
|---|---|
| 商户号 | `1004333961`（北京喵学科技有限公司） |
| appid | `wxaa87fcb0ddcbe6ba`（新主体服务号，已在商户平台「AppID 授权管理」完成授权） |
| 证书序列号 | `13359773DC898D899DF088AAA034FC591F5CDE1F` |
| 证书有效期 | 2026-11-11 → 2031-11-10 |
| 微信支付公钥 ID | `PUB_KEY_ID_0117527978122026111100182194003200` |
| 公钥文件 | 服务器 `/home/admin/keys/wechatpay_pub_key_1004333961.pem`；本机 `keys/wechatpay-1004333961/` |

验证记录：

1. 本地 `scripts/wechatpay-new-entity-check.ts --live --create-order` → 404 鉴权通过 + Native 下单拿到 `code_url`
2. 服务器上用 `/home/admin/typenow.env` 实际变量跑了一次 Native 下单 → `HTTP 200`、回执验签 `OK`、`code_url` 正常
3. `pm2 restart typenow --update-env` 后站点 200

回滚：

```bash
cp /home/admin/typenow.env.bak.20261111181931 /home/admin/typenow.env
su - admin -c 'pm2 restart typenow --update-env'
```

> 勘误：曾以为「微信支付公钥 ID 里编码了商户号」（`PUB_KEY_ID_01` + mchid），实际不成立——本次公钥 ID 中间段是 `1752797812`，与 mchid 无关。判断公钥是否属于某商户号，唯一可靠的办法是拿它去验一条真实回执的签名（自检脚本已内置）。
