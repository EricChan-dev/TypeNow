# 输入框处理对比：typlingo 句子练习页 vs 喵学社练习页

对比对象：
- **typlingo**：`/practice`（`PracticeView-4lzLml1f.js`，5,090 行美化后）—— 普通逐句听写/中译英练习
- **我们**：`src/components/home/learn/DictationPractice.tsx`（7,275 行）

结论先行：**两边都对「安卓 IME 的 229 现象」做过专门处理，但方向相反** —— typlingo 用一个隐形输入框把一切文本流收成一条「合成按键」管线，绕开输入法的语义；我们保留每格受控 input，靠「组词期同步文本 + 空白即提交」把丢字问题压住。焦点与移动端健壮性上，typlingo 明显更狠（重试聚焦、点空白回焦、pinch 兜底），我们有几处可以直接补。

---

## 1. 输入架构：双层 vs 单层

### typlingo：每格一个「显示 input」+ 全页唯一的「键盘陷阱 input」

| 层 | 元素 | 职责 |
| --- | --- | --- |
| 显示层 | `<input data-practice-blank>`，每词一个 | 只负责显示字母、画下划线/方框、高亮错词 |
| 输入层 | `<input class="practice-key-trap" data-practice-key-trap>`，全页唯一 | 真正接系统键盘、接 IME、接粘贴 |

移动端点某个格子时，把 trap **绝对定位盖到那个格子上**，再把焦点给它：

```js
// pv.js Rs()
t.style.top = `${Math.max(0, n.top)}px`
t.style.left = `${n.left}px`
t.style.width = `${Math.max(n.width, 44)}px`
t.style.height = `${Math.max(n.height, 28)}px`
t.style.margin = "0"
t.style.pointerEvents = "auto"
```

所以触屏上「点格子」其实是点在 trap 上，系统键盘的 caret 天然落在正确位置，而每格 input 只做展示，永远不会被输入法直接写。

所有文本最终都从 trap 的三个回调出来，并被翻译成**合成的 KeyboardEvent**：

- `onBeforeinput={jo}` —— 先判 `Ia(e)` 的 kind（space / enter / backspace / delete），命中就 `preventDefault` 并合成对应键；
- `onInput={Os}` —— 组词期拿目标文本与影子缓冲 `Qe` 做 diff，只补增量；
- `kt(target, "a")` 造的假事件带 `key` / `code` / `keyCode` / `isComposing:false`，统一交给主键盘处理器 `bn()`。

好处：**屏幕键盘、物理键盘、粘贴、语音输入、指法模式全走同一条路径**，业务逻辑只认「按键」。
代价：一整套影子状态（`Qe` / `Ye` / `Ie` / `Pr` / `composing`）+ 合成事件，出问题极难调。

### 我们：单层受控 input，IME 统一在 `<main>` 上拦

`DictationPractice.tsx:5354` 起每格一个真 input，`onChange={handleInput}` 直接进 state：

```tsx
<input
  className={`word-input${...}`}
  type="text" lang="en" inputMode={"latin" as unknown as "text"}
  enterKeyHint="done" autoComplete="off" autoCorrect="off"
  autoCapitalize="off" spellCheck={false}
  readOnly={slot.readonly} value={slot.value}
  style={{ width: `${slotWidths[i] ?? baseWidths[i] ?? 80}px` }}
  onChange={(e) => handleInput(i, e)}
/>
```

`onCompositionStart/End` 只挂在 `<main>` 上（`:5069`），靠冒泡覆盖所有渲染位。注释写明了理由：**逐个 input 挂一遍，将来新增一处渲染位就会漏**。

好处：没有第二份状态，不受控/受控不同步这类问题不存在。
代价：必须自己处理「受控 input 被计时器重渲染抹掉」这类 React 专属坑（见第 3 节）。

---

## 2. 焦点管理

### typlingo：四道保险

1. **重试聚焦循环**（`kn()`）—— iOS 在页面 settle 前会静默拒绝 `focus()`，所以用 rAF 重试到 24 帧（≈400ms）：

   ```js
   const e = (t = 0) => {
     const n = T.value
     if (n && m.value === "practice" && d.value !== "correct") {
       n.focus(K.value ? void 0 : { preventScroll: !0 })
       return
     }
     t < 24 && requestAnimationFrame(() => e(t + 1))
   }
   ```

2. **焦点丢失自动抢回**（`focusout` → `Ws()`）—— 用 rAF 重新聚焦，但放过 `.practice-footer` 等交互元素。

3. **点空白不丢键盘**（根节点 `onPointerdown={Ks}`）—— 点在非交互元素、且不在 `.practice-scroll` 里，就 `preventDefault()` + 立刻回焦：

   ```js
   t && (t.closest('input, textarea, select, button, a, [role="button"], label, .practice-footer')
     || U.value && (t.closest(".practice-scroll") || (e.preventDefault(), Ge())))
   ```

4. **触屏上不在 pointerdown 里 focus**（`qs()`）—— iOS 只认受信任手势，先 `blur()`，再挂一次性 `pointerup` 才 `focus()`；非触屏直接 `focus({preventScroll:true})`。

另外 `inputMode` 随模式动态切 `latin` / `none`（`:2588`、`:2597`）：指法、拼图这类不需要系统键盘的场景直接告诉系统「别弹」。

### 我们：聚焦门槛很严，但没有抢回机制

自动聚焦要过 `shouldAutoFocusPracticeInput({touchPrimary, hardwareKeyboard})`（`:1580`），iPad 上还要区分实体键盘与软键盘：

- 触屏默认**不**自动聚焦（避免换句时软键盘反复弹）；
- 例外：`currentIndex === 0`，或刚从课时底部「下一课」进来（`NEXT_LESSON_AUTOFOCUS_KEY` 用 sessionStorage 传一次性标记）；
- iPad 接实体键盘时恢复自动聚焦 —— 判据是「软键盘没展开时的 keydown 只可能来自实体键盘」（`:1440`）；
- `focusedKeyRef` 记录「已为哪一句 + 哪个阶段抢过焦点」，防 `slots` 每次变化都把光标拽回第一格。

还有一条只读槽兜底（`:5063` `onFocusCapture`）：人名/数字槽是 `readOnly` 不是 `disabled`，点进去能聚焦但打不了字，于是用 focusin 捕获阶段把焦点挪到最近的可编辑格 —— 否则表现为「遇到人名就卡住」。

**缺的两块**：点空白不抢回焦点（点了就收键盘，回到页面要再点一次格子）；没有 rAF 重试（iOS 首帧拒绝 focus 的窗口没兜住，只能靠 effect 重跑来救）。

---

## 3. IME / 组词：两种相反的取舍

### typlingo：组词期把输入法「拆成按键」

- 影子缓冲 `Qe`，只留 `[a-zA-Z'-]`；
- 文本前缀增长 → 补发 `insertText` 的字符；回退 → 补发 N 个 `Backspace`；
- `compositionend` 时把 `value` 清空再重放（`Hs()`）；
- keydown 过滤器 `Hn()` 直接丢掉 `isTrusted === false`、`isComposing`、`key === ""`、`keyCode === 229`、`key.length !== 1` 的事件：

  ```js
  return !o || o.isTrusted !== !0 || typeof o.key != "string" || !o.key || o.isComposing
    || o.key === "Unidentified" || o.keyCode === 229 || o.key.length !== 1 || r ? null : !0
  ```

- blur 时手动 `composing = !1`（Chrome 老版本不补 `compositionend` 的坑）。

### 我们：组词期照样同步文本，但不同步「跳词/提交」

原实现是 `if (imeComposingRef.current) return`，2026-11 修「手机打不进字」时改成（`:2921` 注释）：

> 安卓的实测链路是「所有 keydown 都是 keyCode 229，而 compositionend 未必会来」—— 文本就此被永久丢弃。丢弃的后果比「没反应」更糟：输入框是受控组件（`value={slot.value}`），而本页每秒有一次计时器重渲染，于是**刚打进去的字母一秒内被 React 抹掉**。

现在的处理：

```tsx
if (imeComposingRef.current) {
  const composing = raw.replace(/\s+/g, "")
  if (composing !== raw) el.value = composing
  if (composing) { sfxTyping(); setSlotValue(index, composing) }
  // 「出现空白」= 这个词已上屏，不再等 compositionend
  if (composing === raw) return
  imeComposingRef.current = false
}
```

关键取舍：**只同步文本，不在这里做跳词/提交**，空格与回车仍由 keydown 分支和空白扫描决定，语义不变。

快捷键入口也先过滤 IME（`:2740`）：`if (e.nativeEvent.isComposing || e.key === "Process") return`。

---

## 4. 移动端与软键盘

### typlingo：探测 + 锁滚动 + 二次校准 + pinch 兜底

- 自研键盘开合探测 `ql(visualViewport, baseline, compact)` → `{ keyboardOpen, height, offset }`；命中就 `documentElement/body overflow = hidden`，并加 `.practice-root--kb` 类，关闭时恢复且 `scrollTop = 0`。
- 基准高度取 `max(innerHeight, vv.height)`，躲开工具栏收展带来的漂移。
- **48ms 延迟二次校准**（`fo()`）：键盘动画期间 `vv.height` 还在变，量到的位置不对就递归重试，最多到稳定为止。
- **双指缩放**（`visualViewport.scale > 1.01`）→ `practice-root--pinched`，临时解掉 overflow 锁定并禁用 touchmove；`touchstart` 检测到两指即视为 pinch。
- `pagehide` 时清理所有监听。

### 我们：只认「resize-content 内核的签名」，其余不锁

`:1392` 起的 effect 只在两个条件同时成立时把外壳钉死：

```tsx
if (vv.height < stable - 120 && window.innerHeight < stable - 120) { /* 锁高 */ }
```

- 120px 阈值滤掉浏览器工具栏收展；
- `resizes-visual` 内核（只有 `vv` 缩、`innerHeight` 不缩）**不锁** —— 避免 px 钉死与 `dvh` 在工具栏动画时差几像素；
- 被键盘盖住的内容是**明示可接受**的（用户可以自己滚），配合 `preventScroll: true`，聚焦绝不带页面滚。

没有 pinch 处理，没有键盘动画期的二次校准，`scrollTop` 归零由换句 effect 单独做。

---

## 5. 输入属性与自动填充加固

共同部分：`type="text"`、`lang="en"`、`inputmode="latin"`、`enterkeyhint="done"`、`autocomplete/autocorrect/autocapitalize=off`、`spellcheck=false`。

typlingo 多出来的（都在 `:4148`、`:4484` 附近的模板上）：

| 属性 | 挡谁 |
| --- | --- |
| 根节点 `autocomplete="off"` + `data-form-type="other"` | 浏览器表单记忆 |
| `data-lpignore="true"` | LastPass |
| `data-1p-ignore="true"` | 1Password |
| `data-bwignore="true"` | Bitwarden |
| `name="practice-answer"` | 给密码管理器一个「不像登录」的名字 |
| trap 输入框 `tabindex="-1"` + 非触屏时 `aria-hidden="true"` | Tab 键与读屏 |

我们多出来的：

- `readOnly` 而不是 `disabled`（保证可聚焦，才有 `onFocusCapture` 兜底）；
- `data-was-incorrect` 驱动错词标红；
- 宽度按字符宽度动态算（`slotWidths`），不用 `size` 属性；
- `inputMode={"latin" as unknown as "text"}` —— React 的 `inputMode` 类型联合里没有 `latin`，必须强转（注释里写明了，且属性名必须是驼峰 `inputMode`，写成小写会报 `Invalid DOM property`）。

---

## 6. 粘贴

- typlingo：`onPaste={yi}` 自己接管，按字符重放，不整段塞进 input。
- 我们：没有 `onPaste`，粘贴直接落进受控 input 的 `onChange`，再由 `handleInput` 逐字同步；超长/带空格的粘贴会被空白扫描当成「提交」，行为上不崩，但边界不如对方明确。

---

## 7. 建议（按性价比排序）

| 优先级 | 事项 | 理由 | 成本 |
| --- | --- | --- | --- |
| 1 | 点空白回焦（根节点 pointerdown 兜底） | 移动端体验差距最大的一处：现在点了空白键盘就收，用户得再点格子 | ~20 行 |
| 2 | rAF 重试聚焦（≤24 帧） | 直接治「进页面不自动聚焦」的偶发，iOS 首帧拒绝 focus 的窗口目前没人兜 | ~15 行 |
| 3 | 触屏 pointerup 再 focus | iOS 只认受信任手势，pointerdown 里 focus 常弹不出键盘 | ~15 行 |
| 4 | pinch 缩放兜底 | 双指放大后布局错位，目前无处理 | ~30 行 |
| 5 | 自动填充加固属性 | 密码管理器在练习框上弹「保存密码」很出戏 | 1 行 ×4 |
| 6 | 粘贴接管 | 边界更明确，但现状不出错 | ~25 行 |
| — | **不建议**照搬隐形 trap 输入 | 它是为「每格独立 input + 指法模式」服务的老架构；我们单层受控 input 的 IME 坑已用「组词期同步 + 空白判定」绕开，改 trap 等于重写整套 `handleInput` | 大 |

---

## 附：证据索引

| 主题 | typlingo（`/tmp/pretty/pv.js`） | 我们（`DictationPractice.tsx`） |
| --- | --- | --- |
| trap 定位 | `Rs()` ~:2600 | 无 |
| 重试聚焦 | `kn()` ~:2795 | 无 |
| focusout 抢回 | `Ws()` ~:2560 | 无 |
| 点空白回焦 | `Ks()` ~:2565 | 无 |
| 点格子（触屏 pointerup） | `qs()` ~:2617 | `:1594` 直接 `focus({preventScroll:true})` |
| keydown IME 过滤 | `Hn()` ~:209 | `:2740` `isComposing \|\| key === "Process"` |
| 组词 diff | `Os()` ~:2765 | `:2940` 组词期同步文本 |
| 键盘开合探测 | `Wt()` ~:1939 / `ql()` | `:1392` 阈值 120px |
| 二次校准 | `fo()` ~:1967 | 无 |
| pinch | `Wt()` 内 `Xr()` ~:1905 | 无 |
| 输入属性 | `:4148` / `:4484` | `:5362` / `:5481` |
| 粘贴 | `yi` （`onPaste`） | 无 |
