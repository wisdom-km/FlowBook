import { supportsArkKimiLowReasoning, type AiGatewayPort, type ModelEndpoint } from "@flowbook/core";
import { createOpenAiGateway, type GatewayFetch, type OpenAiGatewayOptions } from "../adapters/ai/openAiGateway";
import { testGateway } from "./testSpacePorts";

export function testKimi(endpoint: ModelEndpoint | null, active: () => boolean, send: GatewayFetch,
  options: Pick<OpenAiGatewayOptions, "logger" | "rateGate">): AiGatewayPort {
  if (!endpoint?.apiKey.trim() || !supportsArkKimiLowReasoning(endpoint)) throw new Error("TestKimiUnavailable");
  const guarded: GatewayFetch = (url, init) => {
    if (!active() || url !== endpoint.baseUrl.replace(/\/$/, "") + "/chat/completions") throw new Error("TestSpaceExpired");
    return send(url, init);
  };
  const real = createOpenAiGateway({ ...options, chat: endpoint, vision: endpoint, assistantStreamFetch: guarded, fetchFn: guarded });
  if (!real.proposeAssistantTool || !real.verifyPersonalPosting) throw new Error("TestKimiUnavailable");
  return { ...testGateway, proposeAssistantTool: real.proposeAssistantTool, verifyPersonalPosting: real.verifyPersonalPosting };
}
