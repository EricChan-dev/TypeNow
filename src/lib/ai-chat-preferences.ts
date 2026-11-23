export const AI_CHAT_VISIBILITY_KEY = "typenow_ai_chat_visible"
export const AI_CHAT_VISIBILITY_EVENT = "typenow-ai-chat-visibility-change"

export function readAiChatVisible(): boolean {
  try {
    return localStorage.getItem(AI_CHAT_VISIBILITY_KEY) !== "0"
  } catch {
    return true
  }
}

export function writeAiChatVisible(visible: boolean): void {
  try {
    localStorage.setItem(AI_CHAT_VISIBILITY_KEY, visible ? "1" : "0")
    window.dispatchEvent(new CustomEvent(AI_CHAT_VISIBILITY_EVENT, { detail: visible }))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory state useful.
  }
}
