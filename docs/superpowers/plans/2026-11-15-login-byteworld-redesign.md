# Login Page Byteworld Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the login page’s presentation around the inspected Byteworld two-zone layout, including an accessible mouse-following glow/parallax effect, while preserving every existing authentication flow and not deploying.

**Architecture:** Keep `src/app/login/page.tsx` as the server-owned authentication gate and initial-device/tab selector. Add a small client-only visual wrapper responsible only for pointer coordinates and CSS custom properties; it must never move or re-render the form card. Restyle the existing scoped `.login-ref` surface and adapt the existing banner/form markup rather than changing auth handlers, API calls, QR behavior, consent behavior, or redirects.

**Tech Stack:** Next.js 16 App Router, React 19 client/server components, scoped global CSS imported by the login layout, CSS custom properties, `requestAnimationFrame`, Vitest source-contract tests, existing native CDP/browser validation.

---

## File map and boundaries

- Create `src/components/auth/LoginMotionShell.tsx`: client-only pointer effect. Accept `children: React.ReactNode`; expose `--login-pointer-x`, `--login-pointer-y`, and derived visual variables on the root. Register one passive `pointermove` listener only for fine pointers, coalesce updates with `requestAnimationFrame`, cancel the frame on cleanup, and disable itself for coarse pointers and `prefers-reduced-motion`.
- Modify `src/app/login/page.tsx:114-170`: wrap the existing presentation in `LoginMotionShell` and add only visual landmark classes/data attributes. Preserve server UA logic, redirects, `Suspense`, `LoginForm` props/order, `LoginBanner`, `LoginSupportLinks`, footer, and legal link behavior.
- Modify `src/app/login/login.css`: replace the coupled legacy layout with an explicit `.login-ref`-scoped two-zone design. Include dark background, left brand/feature region, stable white form card, responsive single-column mobile layout, focus-visible states, and pointer-variable glow/parallax. Preserve selectors required by current QR/captcha tests and retain reduced-motion/mobile fallbacks.
- Modify `src/components/auth/LoginBanner.tsx`: retain the four-slide content, homepage link, accessible dot buttons, 3-second autoplay, and reduced-motion stop; adjust only presentational classes/landmarks if needed for the new left zone.
- Modify the presentational JSX section of `src/components/auth/LoginForm.tsx` only: preserve all handlers, callbacks, IDs, ARIA labels, `SmsSlider` placement, QR active/success wiring, consent control, dialogs, contact modal, and dev QR. Add stable visual classes and replace presentation copy only where it does not alter legal/auth semantics.
- Modify `src/__tests__/login-page-redesign.test.ts` or add `src/__tests__/login-motion.test.ts`: source-contract coverage for the motion shell, cleanup/accessibility guards, visual landmarks, and unchanged auth wiring.
- Do not modify auth actions/routes, `WeChatQRCode.tsx`, `SmsSlider.tsx`, phone-gate logic, or deployment files.

## Existing constraints to preserve

- Server behavior: `touchOnly=!wechatInApp&&isTouchPrimaryUserAgent`; WeChat in-app auto OAuth; `bind=1` redirects to the bind gate; authenticated users without a phone go to the bind gate and other authenticated users go to `/home`.
- Existing `LoginForm` callbacks and handlers remain intact, including SMS send/verify, QR `onLoginSuccess`, consent gating, redirect validation, dialogs, ContactModal, and development QR.
- Mobile non-WeChat hides QR through `touchOnly`; WeChat in-app keeps its automatic OAuth behavior.
- Keep exact QR copy `请使用微信扫码关注公众号登录` and `关注公众号后自动登录，无需手动确认`.
- Keep the `<label>验证码</label>` and `<SmsSlider>` in the same code-row contract; `.login-ref .content.code .code-box` must retain `background: #f8fafc` without dashed border or pointer cursor.
- No third-party animation package, no proprietary reference logo/assets, no deployment.

### Task 1: Add the isolated pointer-motion shell

**Files:**
- Create: `src/components/auth/LoginMotionShell.tsx`
- Modify: `src/app/login/page.tsx:1-8,114-170`
- Test: `src/__tests__/login-motion.test.ts`

- [ ] **Step 1: Write source-contract tests for the client boundary and safety guards**

Assert the new file starts with `"use client"`, accepts `children: React.ReactNode`, uses `pointermove`, `requestAnimationFrame`, `cancelAnimationFrame`, and checks both `(pointer: fine)` and `prefers-reduced-motion`. Assert the page imports and renders `<LoginMotionShell>` without changing the existing `LoginForm` props.

- [ ] **Step 2: Run the focused test and verify it fails**

Run:
```bash
../../node_modules/.bin/vitest run src/__tests__/login-motion.test.ts
```
Expected: FAIL because the shell and page integration do not yet exist.

- [ ] **Step 3: Implement the minimal client wrapper**

Use a ref to the root element and a `frameRef: { current: number | null }`; on pointer movement, calculate normalized coordinates from `getBoundingClientRect()`, schedule one RAF, and set CSS variables through `style.setProperty`. Gate the listener behind `matchMedia('(pointer: fine)')` and `matchMedia('(prefers-reduced-motion: reduce)')`; on cleanup remove the listener and cancel any pending frame. Render `<div className="login-motion-shell">{children}</div>`.

- [ ] **Step 4: Integrate without changing auth behavior**

Import the shell in `page.tsx` and wrap the current `.login-ref` and `.loginBottom` siblings in it. Keep the server component; the wrapper is the only client boundary. Do not alter lines 71-112 or `LoginForm` prop values.

- [ ] **Step 5: Run focused tests and commit**

Run the focused motion test and `git diff --check`; expected PASS and no whitespace errors. Commit:
```bash
git add src/components/auth/LoginMotionShell.tsx src/app/login/page.tsx src/__tests__/login-motion.test.ts
git commit -m "feat(login): add accessible pointer motion shell"
```

### Task 2: Replace the login surface with the approved responsive visual system

**Files:**
- Modify: `src/app/login/login.css`
- Modify: `src/app/login/layout.tsx` only if the existing CSS import needs no change (prefer no change)
- Test: `src/__tests__/login-page-redesign.test.ts`, `src/__tests__/login-motion.test.ts`

- [ ] **Step 1: Add CSS contract assertions before the rewrite**

Extend tests to require scoped selectors for `.login-ref`, `.login-motion-shell`, `.login-ref__halo`, `.login-ref__form-card` (or the exact classes selected in the JSX), desktop two-zone layout, a `@media (max-width: 767px)` mobile collapse, `@media (prefers-reduced-motion: reduce)`, and explicit `pointer-events: none` on decorative layers.

- [ ] **Step 2: Run the focused contracts and record the expected failure**

Run:
```bash
../../node_modules/.bin/vitest run src/__tests__/login-page-redesign.test.ts src/__tests__/login-motion.test.ts
```
Expected: new visual-contract assertions fail against the legacy CSS.

- [ ] **Step 3: Implement the scoped desktop layout**

Rewrite the stylesheet around these concrete rules: `.login-motion-shell` is `position: relative; min-height: 100dvh; overflow: hidden; background: #0b1220`; `.login-ref` is a centered `min-height: 100dvh` grid with `grid-template-columns: minmax(0,1fr) minmax(360px,420px)`, `gap: clamp(40px,8vw,144px)`, and desktop padding `48px clamp(24px,6vw,96px)`; the left zone uses brand lockup, feature content and decorative glow; the form card is `width: min(100%,420px)`, white, stable (`transform: none`), `border-radius: 20px`, and padded 40px. Use CSS variables from the wrapper for the halo position and left-only subtle transform; all decorative layers have `pointer-events:none`.

- [ ] **Step 4: Implement responsive and motion fallbacks**

At `max-width: 767px`, use one column, hide nonessential banner decoration while retaining the form and brand lockup, set compact padding, and disable transform/glow tracking. In `prefers-reduced-motion: reduce`, set transitions/animations to none and force the halo opacity to zero. Keep the existing QR selector block and captcha layout contracts intact.

- [ ] **Step 5: Run tests and commit the visual system**

Run focused login tests plus `git diff --check`. Expected all login contracts PASS. Commit:
```bash
git add src/app/login/login.css src/__tests__/login-page-redesign.test.ts src/__tests__/login-motion.test.ts
 git commit -m "feat(login): rebuild responsive reference-inspired layout"
```

### Task 3: Adapt presentation markup without touching auth behavior

**Files:**
- Modify: `src/components/auth/LoginBanner.tsx`
- Modify: `src/components/auth/LoginForm.tsx` only in render/className/copy presentation blocks after the handler/state section
- Modify: `src/app/login/page.tsx:114-170` if landmark classes are still needed
- Test: `src/__tests__/login-page-redesign.test.ts`

- [ ] **Step 1: Add preservation assertions**

Assert source still contains `LoginForm` props `initialTab`, `touchOnly`, and `autoWechatOAuth`; the exact QR copy; `<label>验证码</label>`; `<SmsSlider`; `ConsentControl`; QR `onLoginSuccess`; and `LoginSupportLinks`. Assert the page still contains the redirect and device logic identifiers.

- [ ] **Step 2: Add visual landmark classes and brand copy**

Give the left zone explicit semantic classes for eyebrow, headline, supporting copy, banner visual, and slide controls. Give the form area explicit card/header/tab/field/action/agreement classes. Keep existing IDs and ARIA attributes unchanged. Use TypeNow/喵学社 wording and existing `BRAND` values; do not copy Byteworld assets or proprietary text.

- [ ] **Step 3: Preserve banner behavior while fitting the left zone**

Do not change `SLIDES`, `AUTOPLAY_MS`, `useEffect` reduced-motion behavior, homepage `Link`, `aria-current`, or dot click handlers. Only change class names or presentational wrappers needed by the CSS.

- [ ] **Step 4: Preserve all form behavior while fitting the card**

Do not reorder or rewrite callbacks, effects, state, fetches, redirect validation, modal rendering, QR activation, or consent handling. Apply classes to existing elements and change only visible labels where legal meaning remains exact.

- [ ] **Step 5: Run focused contracts and commit**

Run:
```bash
../../node_modules/.bin/vitest run src/__tests__/login-page-redesign.test.ts src/__tests__/login-motion.test.ts src/__tests__/captcha-wiring.test.ts src/__tests__/qr-login-analytics.test.ts
```
Expected PASS. Commit:
```bash
git add src/app/login/page.tsx src/components/auth/LoginBanner.tsx src/components/auth/LoginForm.tsx src/__tests__/login-page-redesign.test.ts
 git commit -m "feat(login): fit auth presentation to new card layout"
```

### Task 4: Browser validation at desktop and mobile sizes

**Files:**
- Create temporarily: `tmp-login-browser-check.mjs` (remove before final commit)
- Generated only: `.screenshots/login-*` (remove before final commit)

- [ ] **Step 1: Start or reuse the approved local preview**

Use the existing checkout’s supported localhost setup and port; do not start a replacement server over the main GUI. Confirm the exact URL and process before browser checks.

- [ ] **Step 2: Inspect desktop DOM and computed layout**

At 1440×1000, verify the login card is stable and visible, left feature area is present, form input/button/QR content exists, and decorative halo has `pointer-events: none`. Move the pointer between at least two locations and verify the shell CSS variables change while the form card’s computed transform remains `none`.

- [ ] **Step 3: Inspect mobile and accessibility fallbacks**

At 390px width, verify the page is one column, no horizontal overflow exists, and mouse-following variables do not drive transforms. Emulate `prefers-reduced-motion: reduce` and verify animation/transition durations are disabled and the halo is hidden. Verify keyboard focus visibly reaches phone/code controls, tabs, submit, agreement, and support buttons.

- [ ] **Step 4: Record failures and fix only presentation defects**

If a browser check fails, adjust scoped markup/CSS only; do not bypass or weaken auth behavior. Re-run the affected viewport after each fix.

### Task 5: Static verification, build, review, and cleanup

**Files:**
- Remove: `tmp-login-browser-check.mjs` and any generated screenshots from the worktree
- No production/deployment files

- [ ] **Step 1: Run login-focused tests**

Run:
```bash
../../node_modules/.bin/vitest run src/__tests__/login-page-redesign.test.ts src/__tests__/login-motion.test.ts src/__tests__/captcha-wiring.test.ts src/__tests__/qr-login-analytics.test.ts src/__tests__/consent-dialog-wiring.test.ts
```
Expected: all new and relevant wiring tests pass; document any known stale baseline failures separately rather than changing auth code.

- [ ] **Step 2: Run type/build validation**

Run the repository’s approved production build from the isolated worktree using the existing environment. Expected: Next compilation, type checking, and page generation succeed. If the build fails, fix only errors introduced by the login changes and rerun.

- [ ] **Step 3: Review the diff against the preservation checklist**

Inspect `git diff HEAD~N -- src/app/login/page.tsx src/components/auth/LoginForm.tsx src/components/auth/LoginBanner.tsx src/app/login/login.css src/components/auth/LoginMotionShell.tsx`. Confirm no auth route/API/handler changes, no proprietary assets, no third-party animation dependency, no `100vh` regression in shared home layout, and no temporary files remain.

- [ ] **Step 4: Run final whitespace/status checks and commit cleanup**

Run:
```bash
git diff --check
git status --short
```
Expected: only intended committed login changes; no browser scripts/screenshots. Commit any final test-only or cleanup changes with a focused message.

- [ ] **Step 5: Submit for review and merge without deployment**

Request separate specification and quality reviews of the final feature branch. Address P1/P2 findings, rerun focused tests/build, then merge the reviewed branch into the current main checkout without stashing, resetting, or overwriting unrelated main work. Do not run deployment or claim production release.

## Verification summary

Acceptance requires: desktop two-zone reference-inspired layout; stable white card; pointer-following ambient glow and subtle left-zone parallax; no pointer effect on mobile/coarse pointers or reduced-motion users; preserved banner and support behavior; preserved all auth wiring and exact QR/captcha contracts; focused tests pass; build passes; isolated branch is reviewed and merged; no deployment performed.
