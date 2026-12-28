export const AI_SERVICE_CONFIG = Symbol('AI_SERVICE_CONFIG');

export interface AiServiceConfig {
  baseUrl: string;
  internalToken: string;
  timeoutMs: number;
  enabled: boolean;
}

export function aiServiceConfig(
  env: NodeJS.ProcessEnv = process.env,
): AiServiceConfig {
  const baseUrl = (env.AI_SERVICE_URL?.trim() ?? '').replace(/\/+$/, '');
  const internalToken = env.AI_SERVICE_INTERNAL_TOKEN?.trim() ?? '';

  const timeoutRaw = env.AI_SERVICE_TIMEOUT_MS?.trim() ?? '10000';
  const timeoutMs = Number(timeoutRaw);
  if (!/^\d+$/.test(timeoutRaw) || timeoutMs <= 0) {
    throw new Error('Invalid AI_SERVICE_TIMEOUT_MS');
  }

  return {
    baseUrl,
    internalToken,
    timeoutMs,
    enabled: Boolean(baseUrl && internalToken),
  };
}
