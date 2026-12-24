export function createIdGenerator(prefix: string, now: () => number): () => string {
  let seq = 0;
  return () => `${prefix}_${now()}_${++seq}`;
}
