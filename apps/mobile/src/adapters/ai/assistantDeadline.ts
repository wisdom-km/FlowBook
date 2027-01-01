// Some native transports acknowledge abort without settling the pending promise.
export async function withinAssistantDeadline<T>(signal: AbortSignal, task: Promise<T>): Promise<T> {
  let abort!: () => void;
  const deadline = new Promise<never>((_, reject) => {
    abort = () => reject(new Error("Assistant deadline exceeded"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  try {
    const result = await Promise.race([task, deadline]);
    if (signal.aborted) throw new Error("Assistant deadline exceeded");
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
