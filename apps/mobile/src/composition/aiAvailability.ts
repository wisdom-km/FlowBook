import type { AiDualModelConfig, AiGatewayPort } from "@flowbook/core";

export function gatewayOrNull(
  config: AiDualModelConfig | null,
  open: (config: AiDualModelConfig) => AiGatewayPort,
): AiGatewayPort | null {
  if (config === null || config.chat.apiKey.trim().length === 0) {
    return null;
  }
  return open(config);
}
