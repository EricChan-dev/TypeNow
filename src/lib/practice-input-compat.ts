export interface PracticeCompositionState {
  isComposing: boolean
}

export function createPracticeCompositionState(): PracticeCompositionState {
  return { isComposing: false }
}

export function startPracticeComposition(
  state: PracticeCompositionState,
): PracticeCompositionState {
  return { ...state, isComposing: true }
}

export function finishPracticeComposition(
  state: PracticeCompositionState,
): PracticeCompositionState {
  return { ...state, isComposing: false }
}

export function acceptCommittedPracticeText(
  state: PracticeCompositionState,
  text: string,
): { state: PracticeCompositionState; text: string | null } {
  if (state.isComposing) {
    return { state, text: null }
  }

  const trimmed = text.trim()
  return { state, text: trimmed || null }
}

export function containsDisallowedEnglishInput(text: string): boolean {
  return /[\u3400-\u4dbf\u4e00-\u9fff\u{20000}-\u{2ffff}]/u.test(text)
}
