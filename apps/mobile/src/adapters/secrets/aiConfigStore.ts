import {
  REASON,
  domainError,
  err,
  ok,
  type AiDualModelConfig,
  type AppLogger,
  type DomainError,
  type ModelEndpoint,
  type Result,
  type SecretStorePort,
} from "@flowbook/core";

const MODULE = "mobile.secrets";
const CHAT_STORE_NAME = "flowbook.ai.chat";
const VISION_STORE_NAME = "flowbook.ai.vision";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readEndpoint(value: unknown): ModelEndpoint | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.baseUrl !== "string" || typeof value.model !== "string" || typeof value.apiKey !== "string") {
    return null;
  }
  const mode = value.assistantToolMode;
  return { baseUrl: value.baseUrl, model: value.model, apiKey: value.apiKey,
    ...(value.assistantToolReasoning === "low" || value.assistantToolReasoning === "default"
      ? { assistantToolReasoning: value.assistantToolReasoning } : {}),
    ...(mode === "native" || mode === "json" || mode === "json-stream" || mode === "off" ? { assistantToolMode: mode } : {}) };
}

function readStored(raw: string): Result<ModelEndpoint, DomainError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return err(domainError(REASON.gatewayFailed, "已保存的模型配置无法读取。请重新保存。"));
    }
    throw error;
  }
  const endpoint = readEndpoint(parsed);
  if (!endpoint) {
    return err(domainError(REASON.gatewayFailed, "已保存的模型配置无法读取。请重新保存。"));
  }
  return ok(endpoint);
}

export async function readChatEndpoint(store: SecretStorePort): Promise<ModelEndpoint | null> {
  const raw = await store.getSecret(CHAT_STORE_NAME);
  if (!raw) return null;
  const endpoint = readStored(raw);
  return endpoint.ok ? endpoint.value : null;
}

export async function loadAiConfig(store: SecretStorePort): Promise<Result<AiDualModelConfig | null, DomainError>> {
  const chatRaw = await store.getSecret(CHAT_STORE_NAME);
  const visionRaw = await store.getSecret(VISION_STORE_NAME);
  if (chatRaw === null || visionRaw === null) {
    return ok(null);
  }
  const chat = readStored(chatRaw);
  if (!chat.ok) {
    return err(chat.error);
  }
  const vision = readStored(visionRaw);
  if (!vision.ok) {
    return err(vision.error);
  }
  return ok({ chat: chat.value, vision: vision.value });
}

export async function saveAiConfig(
  store: SecretStorePort,
  config: AiDualModelConfig,
  logger: AppLogger,
  requestId: string,
): Promise<void> {
  await store.setSecret(CHAT_STORE_NAME, JSON.stringify(config.chat));
  await store.setSecret(VISION_STORE_NAME, JSON.stringify(config.vision));
  if (requestId.trim().length === 0) {
    return;
  }
  logger.info("settings_saved", requestId, MODULE, {
    chat_configured: config.chat.apiKey.trim().length > 0,
    vision_configured: config.vision.apiKey.trim().length > 0,
  });
}
