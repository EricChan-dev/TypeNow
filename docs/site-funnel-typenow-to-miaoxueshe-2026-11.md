# 站点分工与用户迁移：typenow.cn → miaoxueshe.cn

> 2026-11 决议。这份文档是**未来所有部署/加功能/查数据时该看哪台机器**的唯一口径。
> 与 `docs/deploy-miaoxueshe.md`（怎么部署）配套看：那份讲「怎么上去」，这份讲「该上哪台」。

## 1. 一句话结论

| 站点 | 域名 | IP | 角色 | 还部署新代码吗 |
| --- | --- | --- | --- | --- |
| 新主体 | **miaoxueshe.cn** | `121.41.207.136` | **唯一主站**，全部功能、全部数据、全部新代码 | ✅ 只有它 |
| 老站 | typenow.cn | `116.62.228.244` | **引流站**，只做 301 重定向，保留历史数据只读 | ❌ 永不 |

运营主体：**北京喵学科技**（原「码上英语」于 2026-10-08 更名「喵学社」，英文名 TypeNow 不变）。
品牌更名过渡条款已从《用户协议》《隐私政策》《儿童隐私》正文删除（2026-11），
以免用户以为「换了个公司、旧协议失效」。

## 2. 为什么这么分

1. **主体分离**：支付宝/微信的商户资质、短信签名、备案都绑在新主体上。老站继续
   跑业务会让「谁在收款、谁在履约」永远说不清，支付通道一被问就答不上来。
2. **2 vCPU / 2 GiB**：新服务器内存小，构建必须在本机做（见 `deploy-miaoxueshe.md`）。
   两台都跑构建、都占内存，只会互相 OOM。
3. **SEO 不分裂**：同一套内容两个域名同时在线，等于自己和自己抢排名。老站 301
   到新站，权重才会合流。

## 3. 老站 typenow.cn 该做什么（只此三件）

1. **301 到 miaoxueshe.cn**，保留 path 与 query，别做首页硬跳（会丢外链落地页）。
2. **不要再 `git pull` / 不要再 `pnpm build`**，进程冻结在当前版本即可。
3. **数据库转只读**，供迁移核对与历史查证；不要在里面继续产生新订单/新用户。

nginx 侧最省事的写法（老站整站跳，老后台 `/admin` 除外，方便回查历史单）：

```nginx
server {
    listen 80;
    listen 443 ssl http2;
    server_name typenow.cn www.typenow.cn;

    # 老后台保留，只用于查历史数据；确认迁移完成后可一并跳走
    location ^~ /admin/ {
        proxy_pass http://127.0.0.1:3000;
        include /etc/nginx/proxy_params;
    }

    location / {
        return 301 https://miaoxueshe.cn$request_uri;
    }
}
```

> 用 `$request_uri` 而不是 `$uri`：前者带 query string，`/scenes/daily?from=wx`
> 这类带参外链才不会在跳转后丢参数。

DNS：老域名保留 A 记录指向老机（要能 301），**不要**把 typenow.cn 解析到新机，
否则两台机器都会认为自己是 typenow.cn，cookie/备案都对不上。

## 4. 用户数据迁移

### 4.1 现状（2026-11 实测）

| 项 | typenow.cn（老） | miaoxueshe.cn（新） |
| --- | --- | --- |
| `users` | **92**（待迁） | 5 |
| `payment_orders` | wechat 26 / alipay 12，其中 paid 5 | wechat 3，最后一笔 2026-11-16 15:25 |
| `withdrawal_requests` | 4（pending 1 / completed 1 / failed 2） | 0 |
| `partner_commissions` | 0 | 0 |
| `partner_*`（debts / redeems / risk_flags / agreement_acceptances） | 0 | 0 |
| `promoters` 表 | 不存在（推广相关表前缀是 `partner_*`） | 不存在 |

两边库名都叫 `typenow`。老库 `mysql://root:***@typenow.cn:3306/typenow`（3306 对外开放），
新库只能从服务器本机 `mysql://typenow:***@127.0.0.1:3306/typenow`（3306 外部不可达）。

### 4.2 只迁 `users`，不要整库搬

**不要** mysqldump 整库导入。理由：

- 老库的 `course_*` / `lesson_*` 等内容表和新库已经**不是同一套数据**（新课纲重做过），
  整库覆盖会把新站内容冲掉；
- 订单/佣金/提现表绑着老的支付通道与老的商户号，搬过来就是两套账；
- 新库里已经有 5 个真实用户和 3 笔真实支付，覆盖不可逆。

迁移范围就一张表：`users`（用户能登录、能看自己的会员到期，其余历史留在老库只读）。

### 4.3 冲突处理（必须逐条定，不能靠 `INSERT IGNORE` 蒙）

| 冲突 | 处理 |
| --- | --- |
| 手机号相同 | **保留新库那条**，把老库的会员到期时间取 `max(新, 老)` 合进去 |
| `openid` 相同（同一个人两边都授权过） | 保留新库 `id`，老库 `openid/unionid` 合并到新记录（唯一索引可能要求先清空老的） |
| 只在老库存在 | 直接插入，`created_at` 保留老值（注册时间影响「老用户」判定与活动资格） |
| 密码 | **两边都没有 `password` 列**（2026-11 实测，全靠微信授权 + 短信验证码登录），无迁移风险 |
| 会员到期已过 | 照迁，`is_member` 由到期时间算出，不要写死 true |

**好消息（2026-11 实测）**：两库 `users` 表**列完全相同**（各 37 列，仅顺序不同），
字段名一个都没改。所以迁移就是一条 `INSERT ... ON DUPLICATE KEY UPDATE` 能表达的事，
不需要写字段映射层。

```sql
-- 在新库执行。冲突键是 id / phone / wechat_openid / wechat_unionid / invite_code
-- 五个唯一索引中的任意一个，所以用 INSERT IGNORE 先保住老用户，再单独补会员时长。
INSERT IGNORE INTO users (
  id, phone, email, name, avatar,
  wechat_openid, wechat_openid_appid, wechat_unionid,
  level, total_score, is_pro, pro_expires, trial_claimed_at,
  role, invite_code, referred_by, referred_at, referral_locked_until,
  is_partner, partner_tier, partner_agreed_at,
  alipay_account, alipay_real_name, alipay_bound_at, alipay_relation_bound,
  notify_opt_out_at, last_expiry_at, diamonds, coins, check_in_goal,
  signup_channel, signup_source, created_at
)
SELECT
  id, phone, email, name, avatar,
  wechat_openid, wechat_openid_appid, wechat_unionid,
  level, total_score, is_pro, pro_expires, trial_claimed_at,
  role, invite_code, referred_by, referred_at, referral_locked_until,
  is_partner, partner_tier, partner_agreed_at,
  alipay_account, alipay_real_name, alipay_bound_at, alipay_relation_bound,
  notify_opt_out_at, last_expiry_at, diamonds, coins, check_in_goal,
  signup_channel, signup_source, created_at
FROM old_users;   -- 老库 users 先落到一张临时表
```

`INSERT IGNORE` 会**静默丢**掉冲突行，所以插完必须用 4.5 的对账 SQL 查
「老库独有但没进新库」的人，逐个手工决定 —— 不要看到 `Query OK` 就当迁完了。

> 注意 `wechat_access_token` / `wechat_refresh_token` **不迁**：那是老商户号换来的
> 令牌，拿到新主体也用不了，迁过去只是脏数据。上面 INSERT 已刻意漏掉这三列。

### 4.4 迁移步骤（在服务器上做，不经过本机）

```bash
# 1) 老库导出 users（只在老机执行，导出为 CSV 便于逐行核对）
mysql -h typenow.cn -u root -p -e "
  select id, phone, openid, unionid, nickname, avatar, password,
         member_expire_at, created_at
  from typenow.users" > /tmp/users-old.tsv

# 2) 传到新机（新机 3306 不对外开放，只能 scp 到新机再导入）
scp /tmp/users-old.tsv root@121.41.207.136:/tmp/

# 3) 新机先备份，再按 4.3 的规则逐类处理
ssh root@121.41.207.136 '
  mysqldump typenow users > /tmp/users-new-backup-$(date +%F).sql
'

# 4) 导入后必须对账，两个数必须相等
#    users 总数、会员数、以及 unionid 是否还有重复
```

> **迁移脚本不放进仓库自动跑**。这是**一次性、不可逆、涉及真实用户登录**的操作，
> 必须人工执行 + 人工对账。仓库里只沉淀规则（本节）与对账 SQL。

### 4.5 对账 SQL

```sql
-- 总数：期望 = 新库原有 + 老库独有
select count(*) as total,
       sum(member_expire_at > now()) as active_members
from users;

-- 唯一键冲突残留检查（两个都应为 0）
select phone, count(*) c from users where phone is not null
group by phone having c > 1;
select unionid, count(*) c from users where unionid is not null
group by unionid having c > 1;
```

## 5. 代码层面的约定（以后照着做）

1. **任何新功能只在 miaoxueshe.cn 上线**。`DEPLOY_HOST` 永远填 `121.41.207.136`。
2. **不要在代码里判断「当前是哪个域名」来决定功能**。旧代码里若有
   `SITE_URL` / host 分支，一律按新站口径写死，不要留双站兼容分支 ——
   留着就会有人以为老站还在跑业务。
3. `SITE_URL` 只允许 `https://miaoxueshe.cn`。sitemap / 分享卡 / 短信里的短链
   全部指向新站，不要指回 typenow.cn（否则用户跳到 301，白多一跳）。
4. 老站的静态资源、二维码、海报模板不再更新；如需改，改新站的那一份。

## 6. 待确认 / 未完成

- [x] 老站 nginx 301 已配置并逐条验证（2026-11-18，详见第 7 节）。
- [x] `users` 待迁 92 行；两库 `users` 列完全相同（各 37 列），无 `password` 列。
- [ ] 92 行里有几行与现有 5 行冲突（phone / openid / unionid / invite_code），需执行前先跑一遍冲突统计。
- [x] 老站的 4 笔 `withdrawal_requests`（含 1 笔 pending ¥11.60、失败原因
      `WeChat Pay error 403`）与 5 笔已支付订单：**2026-11 用户决策 —— 不用管、也不用迁**，
      作为历史数据留在老库只读。
- [ ] 迁移完成后老站数据库正式转只读的时间点。
- [x] unionid 认人：**已确认不可行，而且不需要**（2026-11-18 实测 + 用户确认）。
      新公众号已经绑了微信开放平台，但两个公众号**主体不同** → 必然落在两个开放平台
      账号下 → 同一个人拿到的是两个不同的 unionid，永远不会与老库的 `oILewt1Ze0…`
      相等。这不是配置问题，是微信的身份域隔离，重新绑定也救不回来。
      替代路径（已存在于代码里）：微信登录成功但没有手机号 → 服务端硬闸送
      `/bind-phone`（`src/app/api/auth/wechat/callback/route.ts:281-296`）→ 撞号时
      由 `src/lib/phone-gate.ts` 的 `decideBindCollision` 把微信身份转到手机号账号上、
      清空壳账号 → 有手机号的老用户扫码后自动落回迁移过来的老账号，数据不丢。
      实测影响面：46 个有手机号的老用户里 25 人有资产（会员/金币/钻石/积分），
      全部可回收；47 个无手机号的里只有 **14 人有钻石**（0 会员、0 金币、0 佣金，
      最大 4619），用户已决定不追（2026-11-18）。

## 7. 已完成记录（2026-11-18）

- 迁移已执行：`users` 5 → **94**（发 90 条，插入 89 条）。
  - 排除：`16634482010`（CHENCYS，本人，新站已有）、`开发测试用户`。
  - 跳过 1 条：`19958836124`，新站已有同号账号；老账号仅 60 钻石，无会员/佣金，
    判定不值得合并，已放弃。
  - 唯一键零冲突（phone / openid / unionid / invite_code 四项均为 0）。
  - 备份：`/tmp/users-backup-20261118-151013.sql`（服务器上，7.7 KB）。
  - 迁移后画像：66 人有 unionid、69 人有 openid、2 个合伙人、4 个会员在有效期内。
- 部署已执行：本地构建 → 上传 `.next`（排除 `.next/dev` 3.3G 与 `.next/cache`，
  实际约 205 MB）→ `pm2 restart typenow` → `/login` 健康检查 200 通过，
  线上 `.deploy-rev` = `16d65b10`。
- **运维口径纠正**：`pm2 ls` 必须用 **admin 用户**查（`su - admin -c "pm2 ls"`），
  root 的 pm2 是空的。线上进程名 `typenow`，cwd `/home/admin/TypeNow`，
  nginx 80/443 → `127.0.0.1:3000`。`/srv/miaoxueshe` 那套从未启用。
- **老站 301 已配置并验证**（2026-11-18，`116.62.228.244`，nginx 1.14.1）：
  - 备份：`/etc/nginx/conf.d/typenow.conf.bak-pre301-20261118-152357`。
  - 443 与 80 两个 server 块的 `location /` 都改成
    `return 301 https://miaoxueshe.cn$request_uri;`，用 `$request_uri` 保 query。
  - **刻意保留在本机、不跳转**的四类请求：
    - 静态资源 `/images/ /uploads/ /captcha/ /mimi/ /brand/`（`root` 直出，
      旧页面、公众号图文、用户收藏里还有指向这些绝对地址的图片，
      301 成 HTML 会变裂图）；
    - `/webhook` → `127.0.0.1:9000`（支付回调，POST 不跟随 301，跳走就丢回调）。
  - 验证结果：`/`、`/home?tab=1`、`http://…/login`、`www.…/course/abc`
    全部 `301 → https://miaoxueshe.cn/<原路径><原 query>`；
    `/images/courses/*.webp` 仍 `200 image/webp`；`POST /webhook` 返回 403
    （打到 9000，未被 301 拦走）；`https://miaoxueshe.cn/` 与 `/login` 均 200。
  - 老站 Node 进程（原先 `127.0.0.1:3000`）**未停**，作为回滚兜底；
    页面流量已经不再经过它。要回收内存可 `pm2 stop`，回滚就只能靠上面的备份文件。
