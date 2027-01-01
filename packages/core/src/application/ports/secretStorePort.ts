export interface SecretStorePort {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

export interface ModelEndpoint {
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  readonly assistantToolReasoning?: "default" | "low";
  readonly assistantToolMode?: "native" | "json" | "json-stream" | "off";
}

export interface AiDualModelConfig {
  readonly chat: ModelEndpoint;
  readonly vision: ModelEndpoint;
}
