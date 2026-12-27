import type { WorkspaceKind } from "./tokens";
export const chatSurface = { canvas: "#F1F5F7", white: "#FFFFFF", body: "#182532", muted: "#435268" } as const;
export function chatAccent(kind: WorkspaceKind): string {
  return kind === "company" ? "#203F85" : "#075F58";
}
