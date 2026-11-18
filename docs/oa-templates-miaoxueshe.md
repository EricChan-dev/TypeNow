# 新主体（妙学社）公众号模板消息契约

> 数据来源：2026-11-17 在新主体公众号上直接调用
> `POST /cgi-bin/stable_token`（`force_refresh: false`，与线上 `cgi-bin/token` 的
> access_token **完全隔离、互不影响**）+ `GET /cgi-bin/template/get_all_private_template`
> 拉到的真实返回。字段键就是接口原文，不是从后台的中文字段名猜的。

## 为什么必须分开维护

同一个业务事件，两套主体的字段键**完全不同**：

| 事件 | 旧主体（typenow） | 新主体（miaoxueshe） |
| --- | --- | --- |
| 支付成功 | `character_string2` / `thing3` / `time6` / `amount9` / `thing13` | `character_string2` / `thing3` / `amount4` / `phrase5` / `time6` |
| 提现到账 | `amount1` / `time7` / `character_string5` / `thing8` | `amount1` / `thing2` / `time3` |
| 提现失败 | `time2` / `amount4` / `character_string5` / `time6` | `time2` / `amount4` / `character_string5` |

只换模板 ID、照旧主体的键名拼载荷，微信会整条拒发（40037），而发送失败又被
吞成一行 `warn` —— 线上表现是"用户没收到"，没有任何报错。所以两套载荷必须各写各的。

## 已核对的模板（8 个）

新主体公众号下共 8 个模板，其中 1 个是"订阅模板消息"（`{{content.DATA}}`，与本站无关）。

### 已接线（`src/lib/oa-notify.ts`）

| 事件 | 模板 ID | 字段（键 → 后台中文名） |
| --- | --- | --- |
| 支付成功通知 | `8-u37r4G_Qv43yQlw8N933g26G5PpYcekKkJBLX9zcs` | `character_string2`→订单编号、`thing3`→商品名称、`amount4`→价格、`phrase5`→支付方式、`time6`→支付时间 |
| 提现到账通知 | `iT21V6wyQQLmlOq46I8Z8UnaypWUcC5UexTVyUvcYb4` | `amount1`→到账金额、`thing2`→到账账户、`time3`→到账时间 |
| 提现失败提醒 | `kBygITU0oQIFuKxVJ5fZyGX8m2l-Zr1o0afD7r95n5E` | `time2`→提现时间、`amount4`→提现金额、`character_string5`→提现编号 |

### 已核对字段、但**尚未接线**（本站暂无对应业务事件）

| 事件 | 模板 ID | 字段（键 → 后台中文名） |
| --- | --- | --- |
| 提现申请提交成功通知 | `0BqZN4bsteWcs-oG60Ra5lXNdgK9rn7rpvOC_26Xj80` | `amount1`→提现金额、`time2`→发起时间、`character_string3`→提现账户 |
| 订单完成通知 | `3smq2luRUpJYz9G_OIqKvwA5jT5ZjEFO8Ew9yqZaNf8` | `character_string1`→订单编号、`thing3`→商品名称、`amount8`→订单金额 |
| 账号登录成功通知 | `mAeho8iz7Y-hdc_l_s1wL8yd2bhQX9EEDzpd3HZ2Ak8` | `character_string1`→账号、`time2`→登录时间、`thing3`→用户名、`thing4`→登录设备、`thing7`→登录地区 |
| 退款通知 | `hAbn-3ox-qu_G7wlsURk3qv2YWx3VNChAqgPcV3srag` | `thing2`→退款事由、`time4`→退款时间、`amount7`→退款金额、`character_string8`→订单编号 |

未接线的四个需要**先有业务事件**（退款流程、订单完成时机、登录设备/地区采集、
提现申请的触达策略）。为了"别空着"去借别的模板，只会发出内容错位的通知。

> ⚠️ 账号登录通知的 ID 以 `mAeho8iz7Y-` 开头。此前手工转抄的版本漏了 `Y`
> （`mAeho8iz7-hdc...`），那是个不存在的 ID，发送必然 40037。

## 字段类型上限（超出会被微信拒发）

- `thing`：20 个以内字符（按字符切，不按字节）
- `character_string`：32 位以内数字、字母或符号
- `amount`：10 个以内字符，可带单位（本站统一 `12.34元`）
- `phrase`：**5 个以内汉字**（`支付方式` 只能是「微信支付」「支付宝」「在线支付」这种）
- `time`：24 小时制时间，本站统一 `YYYY-MM-DD HH:mm:ss`（上海时区）

## 新主体没有的模板

旧主体有、新主体**没有**对应模板的事件：提现待确认收款、佣金结算成功、
反馈已受理、反馈处理结果。

这些事件在新主体下**明确跳过**（`send(..., null)`，日志记 `not_configured`），
站点内通知与短信照常。**不要**用相近模板顶替。

## 部署开关

`WECHAT_OA_SUBJECT`：

| 值 | 行为 |
| --- | --- |
| 未设置 / 空 / `legacy` | 旧主体模板（向后兼容，老部署不受影响） |
| `new` | 新主体模板（本文件） |
| 其他任意值 | 全部跳过并记 `invalid not_configured`（打错字绝不回退） |

新主体部署（miaoxueshe）**必须**显式设置 `WECHAT_OA_SUBJECT=new`，
否则会继续拿旧主体模板 ID 去新账号发送 —— 那些 ID 在新账号下不存在，
结果是静默失败。

## 复核方法

不要"发一条试试看"。在公众号后台所在服务器上跑只读列表即可：

```bash
curl -s -X POST https://api.weixin.qq.com/cgi-bin/stable_token \
  -H 'Content-Type: application/json' \
  -d '{"grant_type":"client_credential","appid":"<APPID>","secret":"<SECRET>","force_refresh":false}'
# 再用返回的 access_token 调：
# GET https://api.weixin.qq.com/cgi-bin/template/get_all_private_template?access_token=...
```

`force_refresh` 必须是 `false`：`true` 会让上一个 token 失效，可能打断线上正在发送的进程。
