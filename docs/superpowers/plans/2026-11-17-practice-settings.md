# Practice Settings Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the eight legacy “更多设置” controls into the existing four-tab practice settings panel, preserve every existing preference key/default/scope, and remove the duplicate modal入口 while keeping review-page behavior consistent.

**Architecture:** Keep `PracticeSettingsPanel` as a controlled presentation component, but extend its controlled value/callback surface for the eight settings. `DictationPractice` remains the integration owner: it hydrates the lesson-scoped Chinese setting and global legacy preferences, writes the original localStorage keys on every change, and mirrors the values into the unified `tn_practice_settings` snapshot where useful. Do not replace legacy keys; they are the compatibility source of truth for existing users and for shared consumers such as `ReviewClient`.

**Tech Stack:** Next.js 16, React 19, TypeScript, Vitest, existing React/CSS components, `localStorage`, `useSyncExternalStore`.

---

## File map and ownership

- Modify `src/lib/practice-settings.ts`: add normalized fields/defaults for the eight controls that belong in the unified panel model; preserve existing normalization and `tn_practice_settings` compatibility.
- Modify `src/lib/practice-prefs.ts`: keep all legacy key constants and loader/saver encodings unchanged; add no new keys. If a shared typed aggregate/helper is needed, it must delegate to these existing functions.
- Modify `src/components/home/learn/PracticeSettingsPanel.tsx`: render the eight controls in the existing Appearance/Practice tabs, using controlled props and callbacks; remove the footer “更多设置” action and related props.
- Modify `src/components/home/learn/DictationPractice.tsx`: make the panel the sole UI owner of these eight settings, hydrate values, bridge panel updates to legacy persistence and runtime state, and delete the old modal/entry/row implementations without changing effect timing.
- Modify `src/components/home/ReviewClient.tsx` only if needed to subscribe/re-read a shared preference after panel changes; retain its existing `loadShowPhonetics()` and `loadNextPreview()` behavior and SSR-safe hydration.
- Create `src/__tests__/practice-settings-consolidation.test.ts`: source-level and helper-level regression coverage for rendering, duplicate-entry removal, persistence/scope, and review sharing, following the repository’s existing text-contract test style for the large practice component.
- Optionally modify `src/app/home/learn/practice-settings-panel.css` only for layout needed by the added rows; reuse existing `.psx-*` controls before adding CSS.

## Data contract to preserve

- `showChinese`: lesson-scoped key `lesson_${lessonId}_showChinese`; default `true`; use `loadShowChinese(lessonId)`/`saveShowChinese(lessonId, value)`.
- `showPhonetics`: global `show_phonetics`; default `true`; use `loadShowPhonetics`/`saveShowPhonetics`.
- `slotPhonetics` (“输入框音标”): global `slot_phonetics`; default `false`; use `loadSlotPhonetics`/`saveSlotPhonetics` (`1`/`0` encoding).
- `showCourseImage` (“显示练习配图”): global `sentence_image_enabled`; default `true`; use `loadSentenceImage`/`saveSentenceImage` (`off` disables).
- `nextPreview`: global `next_sentence_preview`; default `true`; use `loadNextPreview`/`saveNextPreview`.
- `confetti`: global `confetti_effect`; default `true`; use `loadConfetti`/`saveConfetti`.
- `audioVisualizer`: global `audio_visualizer`; default `true`; use `loadAudioVisualizer`/`saveAudioVisualizer`.
- `toolbarDensity`: global `practice_toolbar_density`; default `normal`; use `loadToolbarDensity`/`saveToolbarDensity` (`compact` vs all other values normal).

The panel must never invent an alternate localStorage encoding. Existing defaults, immediate state effects, and the existing “下一句预览” activation timing remain unchanged.

---

### Task 1: Extend the unified settings model without changing legacy storage

**Files:**
- Modify: `src/lib/practice-settings.ts:42-77,157-217,255-376`
- Test: `src/__tests__/practice-settings-consolidation.test.ts`

- [ ] **Step 1: Add failing normalization/default assertions.** Assert that `PracticeSettings`/`DEFAULT_PRACTICE_SETTINGS` expose the eight panel values, with `slotPhonetics` false, `toolbarDensity` normal, and the other boolean defaults true. Assert normalization accepts only `normal|compact` for toolbar density and boolean values for the seven booleans.
- [ ] **Step 2: Run the focused test and verify it fails.** Run `pnpm exec vitest run src/__tests__/practice-settings-consolidation.test.ts`; expected failure is missing fields/model behavior.
- [ ] **Step 3: Implement the smallest model change.** Add the fields (use the existing state names: `showChinese`, `showPhonetics`, `slotPhonetics`, `showCourseImage`, `nextPreview`, `confetti`, `audioVisualizer`, `toolbarDensity`), defaults, and normalization lists. Do not make `showChinese` globally persisted by this object: the object is a UI snapshot, while its actual write remains lesson-scoped in `practice-prefs`.
- [ ] **Step 4: Run the focused test.** Confirm the model assertions pass and existing `practice-settings` tests still pass.

### Task 2: Move controls into `PracticeSettingsPanel`

**Files:**
- Modify: `src/components/home/learn/PracticeSettingsPanel.tsx:88-122,371-480,644-672`
- Modify: `src/app/home/learn/practice-settings-panel.css` only if required
- Test: `src/__tests__/practice-settings-consolidation.test.ts`

- [ ] **Step 1: Write failing render-contract assertions.** Assert the panel source contains labels for all eight controls, uses controlled values/callbacks, and no longer contains `onOpenMoreSettings`, `moreSettingsCount`, or the footer “更多设置” link.
- [ ] **Step 2: Run the focused test and verify it fails.** Run the same Vitest command; expected failure is the existing footer and missing controls.
- [ ] **Step 3: Extend props and render controls.** Keep `onChange(patch)` for unified fields, and add explicit callbacks for lesson/global legacy fields where persistence/scope cannot be represented by a simple unified patch (for example `onShowChineseChange(next)` and callbacks for legacy boolean/density changes). Place controls by meaning: display/image/toolbar in 外观; phonetics, Chinese visibility, next preview, confetti, and audio spectrum in 练习. Use existing `SwitchRow`, `ChoiceGroup`, and select styling. Show current values and accessible labels.
- [ ] **Step 4: Remove the old footer API.** Delete the optional `onOpenMoreSettings` and `moreSettingsCount` props, the footer button, and comments claiming TypeNow-only settings must remain in a fifth modal.
- [ ] **Step 5: Run TypeScript/lint for the component.** Run `pnpm exec tsc --noEmit` (or the repository’s documented type-check command) and `pnpm lint`; fix only errors caused by this change, documenting any known pre-existing lint noise.

### Task 3: Make `DictationPractice` the single integration path

**Files:**
- Modify: `src/components/home/learn/DictationPractice.tsx:640-737,1951-1974,6250-6660`
- Modify: `src/lib/practice-settings.ts` if bridging helpers are needed
- Test: `src/__tests__/practice-settings-consolidation.test.ts`

- [ ] **Step 1: Add failing integration assertions.** Assert hydration still calls all eight existing loaders, `showChinese` receives `lessonId`, updates call the matching saver, the old modal markup/entry is absent, and `PracticeSettingsPanel` is the only rendered owner of the eight labels.
- [ ] **Step 2: Run the focused test and verify it fails.** Run `pnpm exec vitest run src/__tests__/practice-settings-consolidation.test.ts`; expected failure is the old `moreSettingsOpen` path and missing update bridges.
- [ ] **Step 3: Hydrate one canonical state per setting.** Preserve the existing `useEffect([lessonId])` hydration. Ensure the unified snapshot is initialized from legacy values on the client without overwriting a lesson’s Chinese preference with another lesson’s value. Keep SSR-safe defaults so the first server render remains deterministic.
- [ ] **Step 4: Bridge every update immediately.** Extend `updatePracticeSettings` or dedicated callbacks so each UI change performs both state update and the exact legacy save:
  - `showPhonetics` → `saveShowPhonetics` and existing shell/review consumers;
  - `slotPhonetics` → `saveSlotPhonetics` and existing input rendering;
  - `showChinese` → `saveShowChinese(lessonId, next)` only;
  - `showCourseImage` → `saveSentenceImage`, `setSentenceImage`, and existing image rendering;
  - `nextPreview` → `saveNextPreview` without changing when the preview is applied;
  - `confetti` → `saveConfetti` and existing completion-fireworks gate;
  - `audioVisualizer` → `saveAudioVisualizer` and existing spectrum animation gate/rAF cleanup;
  - `toolbarDensity` → `saveToolbarDensity` and existing footer class/layout state.
  Keep toasts and effect behavior equivalent to the old modal.
- [ ] **Step 5: Remove duplicate UI and dead state.** Delete the standalone `moreSettingsOpen` modal, all eight old modal rows, the old “更多设置” `InfoCard`, `onOpenMoreSettings` wiring, and the stale count/comment. Do not remove unrelated settings cards such as personalization, shortcuts, membership, keyboard style, or fragment-specific settings.
- [ ] **Step 6: Preserve overlay behavior.** Update Escape/outside-click handling so the panel closes through its existing `onClose` path and no deleted modal state is referenced. Ensure opening the gear no longer leaves a second settings dropdown/modal path active.
- [ ] **Step 7: Run focused tests and type-check.** Run `pnpm exec vitest run src/__tests__/practice-settings-consolidation.test.ts src/__tests__/review-phonetics-preview.test.ts src/__tests__/practice-page.test.ts`, then `pnpm exec tsc --noEmit`.

### Task 4: Remove the duplicate image setting and verify shared review behavior

**Files:**
- Modify: `src/components/home/ReviewClient.tsx` only if a live synchronization gap is found
- Modify: `src/components/home/learn/DictationPractice.tsx` and `src/components/home/learn/PracticeSettingsPanel.tsx` as needed
- Test: `src/__tests__/practice-settings-consolidation.test.ts`, `src/__tests__/review-phonetics-preview.test.ts`

- [ ] **Step 1: Add tests for scope and compatibility.** Mock `localStorage` and verify a saved legacy value is displayed after hydration, changing it writes the same key, and a new lesson changes only `lesson_<id>_showChinese`; global keys remain unchanged. Assert `sentence_image_enabled` appears once as the panel’s image control and is not represented by a second duplicate image setting.
- [ ] **Step 2: Verify review consumers.** Keep `ReviewClient` reading `loadShowPhonetics()` and `loadNextPreview()` after mount. If live cross-page updates are required while both views are mounted, add a `storage`/custom preference event subscription in `practice-prefs`; otherwise rely on the existing refresh/navigation contract and document that the current page’s state updates immediately while review reads the persisted shared key on mount.
- [ ] **Step 3: Run review regression tests.** Run `pnpm exec vitest run src/__tests__/review-phonetics-preview.test.ts src/__tests__/practice-settings-consolidation.test.ts`; expected result PASS.

### Task 5: Full verification and acceptance review

**Files:**
- No new business files; update the plan/test only if a verified defect requires it.

- [ ] **Step 1: Run all relevant tests.** Run `pnpm test` and confirm no regression in existing practice/review tests. If the repository’s full test command is unavailable, run `pnpm exec vitest run` and record the exact command/result.
- [ ] **Step 2: Run static checks.** Run `pnpm exec tsc --noEmit` and `pnpm lint`; separate pre-existing lint failures from changes introduced by this work.
- [ ] **Step 3: Manually verify UI behavior.** In a browser, open the practice gear and confirm all eight labels render across the intended tabs, no “更多设置” entry/modal remains, and image appears only once. Toggle each setting and verify immediate effect; reload and verify persistence. Change lesson and verify Chinese visibility isolation; verify global settings remain shared. Open the review page and verify phonetics/next-preview follow the same saved preferences.
- [ ] **Step 4: Check spec coverage.** Confirm defaults, legacy localStorage compatibility, immediate effects, lesson/global isolation, duplicate image removal, standalone modal removal, shared review behavior, and unchanged next-preview timing against `docs/superpowers/specs/2026-11-17-practice-home-oa-design.md:7-9,28-32`.
