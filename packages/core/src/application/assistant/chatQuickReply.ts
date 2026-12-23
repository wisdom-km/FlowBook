const CONFIRMATIONS = new Set(["好", "好的", "收到", "谢谢", "谢谢你", "嗯", "知道了"]);

function exactSentence(text: string): string {
  return text.trim().replace(/[。！!？?，,、.]+$/u, "");
}

export function chatQuickReply(text: string): string | null {
  if (CONFIRMATIONS.has(exactSentence(text))) {
    return "收到。";
  }
  return null;
}
