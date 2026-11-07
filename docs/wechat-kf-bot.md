# 微信客服 AI 机器人（自建）

2026-11 起，微信客服里的自动回复不再依赖后台「智能助手」的关键词问答，而是走我们自己的
DeepSeek 机器人：拉消息 → 生成回复 → 发消息，事实来源与站内「AI 小咪」共用
`src/lib/site-knowledge.ts`。

## 它怎么工作

```
微信客户发消息
   ↓ 企业微信回调  POST /api/wechat/kf/callback   （加密，5 秒内必须回 200）
   ↓ 立刻回 "success"，后台异步处理
   ↓ sync_msg（从上次 cursor 拉）→ 逐条判 origin=0 + text
   ↓ buildKfReply（site-knowledge 手册 top4 + 客服规矩）→ DeepSeek
   ↓ kf/send_msg 发回给客户
   ↓ cursor / 已回 msgid 存 site_config（key = wechat_kf_state）
```

代码位置：

| 文件 | 作用 |
|---|---|
| `src/app/api/wechat/kf/callback/route.ts` | 验签、解密、GET 握手、POST 事件 |
| `src/lib/wechat-kf.ts` | access_token 缓存、sync_msg、send_msg、转人工 |
| `src/lib/kf-process.ts` | 拉取 + 逐条回复 + 存 cursor |
| `src/lib/kf-reply.ts` | 提示词、转人工关键词、频率限制、兜底话术 |
| `src/lib/kf-state.ts` | cursor 与去重（site_config） |
| `src/lib/wechat-crypto.ts` | 与公众号共用的 AES / 签名 |

## 一、企业微信后台要做的四件事

1. **拿 CorpID**：我的企业 → 企业信息 → 企业ID（`ww` 开头）。
2. **拿微信客服的 Secret**：应用管理 → 微信客服 → 「通过 API 管理」→ 获取 Secret。
   ⚠️ 不是自建应用的 secret，也不是公众号的 secret。
3. **配 IP 白名单**：同上页面 → 「企业可信IP」里加上服务器出口 IP
   （`typenow-prod` 的出口 IP，不是域名解析 IP —— 两者可能不同，用 `curl ifconfig.me` 确认）。
   不加会报 `60020 not allow to access from your ip`。
4. **配回调**：微信客服 → 「API 接收消息」→ 设置回调地址
   - URL：`https://typenow.cn/api/wechat/kf/callback`
   - Token：自己生成一串（≤32 位字母数字），和下面 env 里一致
   - EncodingAESKey：点「随机生成」（43 位），和 env 里一致
   - 保存时企业微信会立刻发一次 GET 握手，服务必须已经部署且 env 已配好，否则保存失败

## 二、服务器 env

在 `/home/admin/TypeNow/.env` 追加（不要把真实值提交进仓库）：

```
WECHAT_KF_CORP_ID=ww...
WECHAT_KF_SECRET=...
WECHAT_KF_TOKEN=...            # 与后台回调配置里的 Token 一字不差
WECHAT_KF_ENCODING_AES_KEY=... # 43 位，随机生成那串
WECHAT_KF_SERVICER=            # 可选：转人工给哪个企业成员（userid），留空则只给人工入口文案
```

改完 `pm2 restart typenow` 才生效（Next 只在启动时读 env）。

## 三、验证

```bash
# 1) 未配置时应当 500，说明路由存在
curl -s -o /dev/null -w "%{http_code}\n" https://typenow.cn/api/wechat/kf/callback

# 2) 配好后，按后台的握手参数手工调一次（企业微信保存回调时会自动做）
#    正确返回 echostr 明文，错误返回 403

# 3) 真机：用另一个微信给客服发「你好」，看是否 3 秒内回复
```

服务端日志（`pm2 logs typenow`）里会有：

```
[wechat-kf] 本轮 replied=1 skipped=0 failed=0
```

## 四、它答什么、不答什么

- **答**：价格、会员权益、免费额度、钻石金币、练习模式、进度保存、邀请奖励、错题复习……
  （全部来自 `site-knowledge`，改业务常量会自动跟）
- **不答**：退款 / 发票 / 投诉 / 账号合并 / 封号 —— 命中关键词直接转人工，不问模型
- **兜底**：模型没配 / 调用失败 / 手册没命中 → 回一句人工入口，不假装答上了
- **限流**：同一客户 10 分钟最多 8 条回复，超出后提示走人工（防刷屏与"自问自答"）

## 五、已知限制（先看清楚再上线）

1. **无多轮上下文**：每条消息独立回答。用户问「那季卡呢」这种指代，机器人可能接不上 ——
   接上下文要按 external_userid 存对话历史，属于下一步。
2. **不能保证事实之外的准确性**：提示词强制"手册里没有就说不知道"，但模型仍可能跑偏。
   建议先只把客服账号给自己人测 20 条问法，再对外开放。
3. **单实例内存限流**：pm2 起多实例时每个实例各算各的，限流会放宽 —— 量级不大可接受。
4. **发不了链接按钮**：微信客服文本消息只支持纯文本，所以给的是"登录 typenow.cn，点左侧我的课程"
   这种能照做的句子。
5. **转人工需要 `<userid>`**：不配置 `WECHAT_KF_SERVICER` 时只会给人工入口文案，不会真的转接。
