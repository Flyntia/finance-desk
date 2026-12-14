import "server-only";
import { AnthropicProvider, type AssistantProvider } from "@finance-desk/assistant";

/** The provider exists only when the server is configured for it. No key is ever read by, or shown to, the browser. */
export function providerFromEnv(): AssistantProvider | null {
  return serverConfigured() ? new AnthropicProvider() : null;
}
export const serverConfigured = () => process.env.AI_PROVIDER === "anthropic" && Boolean(process.env.ANTHROPIC_API_KEY?.trim());
