# 配置参考（环境变量）

> 建立于 2026-11-30。来源：对 `src/`、`scripts/` 的 `process.env.*` 全量扫描 + `.env.webhook.example` + 运维手册。
> 只记录**变量名与用途**；值永远不入库（`.gitignore` 的 `.env*` 规则兜底）。

## 配置文件在哪里

| 位置 | 用途 | 注意 |
|---|---|---|
| 本机 `.env.local` | 本地开发 | 不入库。旧备份 4 份（含密钥）已于 2026-11-30 移出仓库至 `~/Documents/typenow-local-backup-2026-11-30/env-backups/`；今后别再把密钥备份留在仓库目录 |
| 新机 `/home/admin/typenow.env`（600） | 新主体线上配置 | 应用目录里只有软链 `.env.production -> ../typenow.env`；放在目录外是因为 rsync 会删应用目录内多余文件（2026-11-06 实测删过一次） |
| 老机应用目录 `.env` | 老主体线上配置 | `deploy.sh` 不动它 |
| 老机 `.env.webhook` | `webhook-server.js` | 模板见根目录 `.env.webhook.example` |

## 通用规则

- `NEXT_PUBLIC_*` 会被打进客户端包，**绝不放密钥**（历史上吃过亏：`NEXT_PUBLIC_SUPABASE_URL` 曾被客户端拿来判断开发态）
- 开发态判断**只由服务端做**：`isDevMode()` = `NODE_ENV === "development" && !DATABASE_URL`；开发态会话 cookie `typenow_session=dev:<userId>` 直接生效
- AI 能力未配 key 必须降级：503 + `code: "unconfigured"`，不要用占位内容冒充真实结果
- `*_ID2` / `*_SECRET2` 后缀（`ALIYUN_ACCESS_KEY_ID2` 等）已确认废弃，代码不读（ops 手册 §1）

## 分域清单

### 数据库（必需）

- `DATABASE_URL` — 唯一必填。本地开发操作生产库走 SSH 隧道 13306（`scripts/dev-db-tunnel.sh`）

### 站点与客户端可见

- `NEXT_PUBLIC_SITE_URL` / `SITE_URL` / `NEXT_PUBLIC_CDN_BASE` / `NEXT_PUBLIC_ICP_BEIAN` / `NEXT_PUBLIC_PHONETICS_MEDIA_BASE` / `NEXT_PUBLIC_WECHAT_REDIRECT_URI` / `NEXT_PUBLIC_DB_CONFIGURED`
- 域名绑定类变量（`WECHAT_PAY_NOTIFY_URL`、OAuth 回调等）切域名时要一起改（ops 手册 §7）

### AI / LLM

- `DEEPSEEK_API_KEY` — 核心句子解析与 AI 对话（**服务端**）
- `CUSTOM_LLM_API_KEY` / `CUSTOM_LLM_BASE_URL` / `CUSTOM_LLM_MODEL`（+脚本侧 `CUSTOM_LLM_MAX_TOKENS`）— 自定义/代理通道
- `ZHIPU_API_KEY` / `DASHSCOPE_API_KEY` / `BAILIAN_KEY` — 主要供 `scripts/` 内容管线（`scripts/llm-provider.ts` 统一路由）
- `DEEPSEEK_MODEL`、`STUDIO_TOKEN_BUDGET` — 脚本参数

### TTS

- `YOUDAO_APP_KEY` / `YOUDAO_APP_SECRET` / `YOUDAO_DICT`；`ESPEAK_BIN`（音素兜底）

### 阿里云短信

- 发码：`ALIYUN_SMS_ACCESS_KEY_ID/SECRET`（优先）→ 回落 `ALIYUN_ACCESS_KEY_ID/SECRET`；`ALIYUN_SMS_SIGN_NAME` / `ALIYUN_SMS_TEMPLATE_CODE`
- 到账/通知类：`ALIYUN_SMS_NOTIFY_ACCESS_KEY_ID/SECRET` / `ALIYUN_SMS_NOTIFY_SIGN_NAME` / `ALIYUN_SMS_NOTIFY_TEMPLATE_CODE` / `ALIYUN_SMS_MONEY_TEMPLATE_CODE`
- ⚠️ 2026-11-30 核查：本机 `.env.local` 与全部 4 份备份**都没有** `ALIYUN_SMS_*`，而 ops 手册 §1 记载的「现存副本」（`.env.local.bak-before-sms-*`）文件已不存在——短信 AK 本机已找不到，需到阿里云控制台或老服务器确认（audit 问题 2）

### 微信 OAuth / 公众号 / 企微客服

- OAuth 登录：`WECHAT_APP_ID` / `WECHAT_APP_SECRET` / `NEXT_PUBLIC_WECHAT_REDIRECT_URI`
- 公众号：`WECHAT_OA_APP_ID/APP_SECRET/TOKEN/ENCODING_AES_KEY/SUBJECT` + 模板消息 `WECHAT_OA_TEMPLATE_*`（feedback_accepted / feedback_resolved / payment_success / settlement_success / withdraw_confirm / withdraw_failed / withdraw_paid）+ `WECHAT_FEEDBACK_ADMIN_OPENID`
- 企微「微信客服」：`WECOM_KF_*` 与 `WECHAT_KF_*` 两套前缀并存于代码，接入状态见 [wechat-kf-bot.md](wechat-kf-bot.md) 与 ops 手册 §13

### 微信支付

- 商户三件套：`WECHAT_PAY_MCH_ID` / `WECHAT_PAY_APP_ID` / `WECHAT_PAY_API_V3_KEY` + `WECHAT_PAY_SERIAL_NO` / `WECHAT_PAY_PRIVATE_KEY`
- 平台公钥（v3 验签）：`WECHAT_PAY_PUBLIC_KEY` / `WECHAT_PAY_PUBLIC_KEY_ID` / `WECHAT_PAY_PUBLIC_KEY_PATH`；公钥文件在服务器 `/home/admin/keys/wechatpay_pub_key.pem`，**不要删**；本机副本在 `keys/wechatpay-1004333961/`
- 回调：`WECHAT_PAY_NOTIFY_URL` / `WECHAT_PAY_AUTH_NOTIFY_URL` / `WECHAT_PAY_TRANSFER_NOTIFY_URL` / `WECHAT_PAY_TRANSFER_SCENE`
- 开关：`WECHAT_PAY_H5_ENABLED` / `WECHAT_PAY_SANDBOX` / `WECHAT_PAY_PLACEHOLDER`

### 支付宝（收款 + 佣金出款）

- 基础：`ALIPAY_APP_ID` / `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` / `ALIPAY_ENCRYPT_KEY` / `ALIPAY_GATEWAY` / `ALIPAY_SELLER_ID` / `ALIPAY_MOCK`
- 证书：`ALIPAY_APP_CERT_PEM/SN` / `ALIPAY_ROOT_CERT_PEM/SN`
- 回调：`ALIPAY_NOTIFY_URL` / `ALIPAY_RETURN_URL`
- 佣金转账：`ALIPAY_TRANSFER_BIZ_SCENE/IDENTITY_TYPE/PRODUCT_CODE/SCENE_ID/SCENE_NAME/SCENE_REPORT_INFOS`
- 通道开关：**出款通道唯一权威是 `PAYOUT_MODE`**（`wechat` | `alipay` | `both`；`PAYOUT_*_ENABLED` 已废弃）；收款 `PAYMENT_ALIPAY_ENABLED` / `PAYMENT_ALIPAY_DISABLED`
- 提现限额：`WITHDRAW_AUTO_APPROVE_FEN` / `WITHDRAW_DAILY_MAX_FEN` / `WITHDRAW_MERCHANT_DAILY_MAX_FEN` / `WITHDRAW_ALIPAY_AUTO_APPROVE_FEN` / `WITHDRAW_ALIPAY_MAX_FEN` / `WITHDRAW_ALIPAY_DAILY_MAX_FEN` / `PAYOUT_ALIPAY_SETTLE_ENABLED` / `REDEEM_FEN_PER_DAY`
- 接入步骤：[alipay-setup.md](alipay-setup.md)、[alipay-integration-plan.md](alipay-integration-plan.md)；开通时序见 ops 手册 §14

### 分销身份核验

- `PARTNER_APPLY_IDENTITY_KEY` / `PARTNER_APPLY_IDENTITY_REVIEWERS`

### 监控 / 运维 / 内部

- `SENTRY_DSN`（接入在 `sentry.{client,server,edge}.config.ts`）
- `CRON_SECRET` / `LIFECYCLE_ENABLED` / `ENCRYPTION_KEY` / `MIAOXUESHE_TEST_ACCOUNT_ENABLED` / `AI_TALK_PREVIEW`
- 仅开发态：`ADMIN_DEV_BYPASS` / `DEV_ADMIN_PHONES` / `ADMIN_PHONES`

### 脚本与部署专用（不进应用）

- OSS：`OSS_BUCKET` / `OSS_COVER_BASE` / `OSS_MEDIA_BASE`（脚本读 `ALIYUN_ACCESS_KEY_ID/SECRET`）
- 产物发布：`DEPLOY_HOST` / `DEPLOY_USER` / `DEPLOY_DIR` / `PM2_APP` / `KEEP_ROLLBACK` / `DEPLOY_SSH_OPTS` / `PYTHON_BIN` / `SKIP_BUILD` / `DRY_RUN`；老机 `deploy.sh` 用 `DEPLOY_REMOTE` / `DEPLOY_BRANCH`
- webhook（`.env.webhook`）：`GITEE_WEBHOOK_TOKEN` / `WEBHOOK_SECRET` / `DEPLOY_BRANCH`
- 其余一次性参数（`PIXEL_*` / `ASR_PYTHON` / `E2E_PORT` / `CONCURRENCY` 等）见 [scripts-reference.md](scripts-reference.md)

## 修改线上配置怎么生效

- 新机：改 `/home/admin/typenow.env` → `pm2 restart typenow --update-env`
- 渠道开关改动示例（支付宝开通时）：见 [ops-miaoxueshe.md](ops-miaoxueshe.md) §14
- 改完先 curl 一个依赖该变量的接口冒烟（如 `/api/payment/channels`）
