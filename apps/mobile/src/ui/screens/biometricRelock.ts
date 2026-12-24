export function shouldRelockOnForeground(previous: string | null | undefined, next: string): boolean {
  return previous === "background" && next === "active";
}
