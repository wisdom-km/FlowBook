import type { ModelEndpoint } from "../ports/secretStorePort";

export function supportsArkKimiLowReasoning(endpoint: Pick<ModelEndpoint, "baseUrl" | "model" | "assistantToolMode">): boolean {
  if (endpoint.assistantToolMode !== "json-stream" || endpoint.model !== "kimi-k3.2-flash") return false;
  try {
    const url = new URL(endpoint.baseUrl);
    return url.origin === "https://ark.cn-beijing.volces.com" &&
      /^\/(?:api\/)?plan\/v3\/?$/.test(url.pathname) && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}
