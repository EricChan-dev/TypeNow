/**
 * 「先听再看」：把英文（和数字）替换成等长的星号，保留空格、标点与中文。
 *
 * 只遮 Latin 字母与数字，是为了不破坏句子节奏：用户仍然能看到有几个词、
 * 哪里是问号/逗号，但必须靠听或点「提示」才能拿到内容。
 */
export function maskEnglishForListening(text: string): string {
  return text.replace(/[A-Za-z0-9]/g, "*")
}
