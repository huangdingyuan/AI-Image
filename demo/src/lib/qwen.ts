import type { AspectRatio } from "./options";

const DEFAULT_BASE_URL = "https://dashscope-intl.aliyuncs.com";
const DEFAULT_MODEL = "qwen-image-2.1-turbo";
const DEFAULT_TIMEOUT_MS = 20_000;

const SIZES: Record<AspectRatio, string> = {
  "1:1": "1328*1328",
  "3:4": "1104*1472",
  "4:3": "1472*1104",
  "16:9": "1664*928",
  "9:16": "928*1664",
};

type JsonRecord = Record<string, unknown>;

export type ProviderStatus =
  | { state: "queued" }
  | { state: "processing" }
  | { state: "succeeded"; imageUrl: string }
  | { state: "failed"; code: string; retryable: boolean };

export class ProviderError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "ProviderError";
  }
}

type RuntimeConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRetryableCode(code: string) {
  return /Internal|Unavailable|Throttl|RateLimit|Timeout/i.test(code);
}

function collectFailureCodes(output: JsonRecord) {
  const codes: string[] = [];
  if (typeof output.code === "string") codes.push(output.code);

  if (Array.isArray(output.results)) {
    for (const result of output.results) {
      if (isRecord(result) && typeof result.code === "string") {
        codes.push(result.code);
      }
    }
  }

  return codes;
}

function providerFailure(output: JsonRecord): ProviderStatus {
  const retryable = collectFailureCodes(output).some(isRetryableCode);
  return retryable
    ? { state: "failed", code: "provider_unavailable", retryable: true }
    : { state: "failed", code: "provider_rejected", retryable: false };
}

function imageUrlFromOutput(output: JsonRecord) {
  const choices = Array.isArray(output.choices) ? output.choices : [];
  const choice = isRecord(choices[0]) ? choices[0] : null;
  const message = isRecord(choice?.message) ? choice.message : null;
  const content = Array.isArray(message?.content) ? message.content : [];
  const first = isRecord(content[0]) ? content[0] : null;
  if (typeof first?.image === "string") return first.image;

  const results = Array.isArray(output.results) ? output.results : [];
  const result = isRecord(results[0]) ? results[0] : null;
  return typeof result?.url === "string" ? result.url : null;
}

export function hasQwenConfig() {
  return Boolean(process.env.QWEN_API_KEY?.trim());
}

export function getQwenConfig(): RuntimeConfig {
  const apiKey = process.env.QWEN_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderError("missing_provider_config", false);
  }

  const baseUrl = (process.env.QWEN_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(
    /\/+$/,
    "",
  );
  if (!URL.canParse(baseUrl)) {
    throw new ProviderError("missing_provider_config", false);
  }

  return {
    apiKey,
    baseUrl,
    model: process.env.QWEN_MODEL?.trim() || DEFAULT_MODEL,
  };
}

async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<JsonRecord> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new ProviderError(
        retryable ? "provider_unavailable" : "provider_rejected",
        retryable,
      );
    }

    const body: unknown = await response.json();
    if (!isRecord(body)) {
      throw new ProviderError("provider_unavailable", true);
    }
    return body;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(controller.signal.aborted ? "provider_timeout" : "provider_unavailable", true);
  } finally {
    clearTimeout(timeout);
  }
}

export async function submitGeneration(prompt: string, aspectRatio: AspectRatio) {
  const config = getQwenConfig();
  const apiBase = `${config.baseUrl}/api/v1`;
  const isLegacy = config.model === "qwen-image" || config.model.startsWith("wanx");

  const endpoint = isLegacy
    ? "/services/aigc/text2image/image-synthesis"
    : "/services/aigc/image-generation/generation";
  const body = await requestJson(`${apiBase}${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      "X-DashScope-Async": "enable",
    },
    body: JSON.stringify(
      isLegacy
        ? {
            model: config.model,
            input: { prompt },
            parameters: { size: SIZES[aspectRatio], n: 1 },
          }
        : {
            model: config.model,
            input: {
              messages: [{ role: "user", content: [{ text: prompt }] }],
            },
            parameters: { size: SIZES[aspectRatio] },
          },
    ),
  });

  const output = isRecord(body.output) ? body.output : null;
  const taskId = typeof output?.task_id === "string" ? output.task_id : null;
  if (!taskId) throw new ProviderError("provider_unavailable", true);
  return taskId;
}

export async function getGenerationStatus(taskId: string): Promise<ProviderStatus> {
  const config = getQwenConfig();
  const body = await requestJson(
    `${config.baseUrl}/api/v1/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${config.apiKey}` },
    },
  );

  const output = isRecord(body.output) ? body.output : null;
  const taskStatus = typeof output?.task_status === "string" ? output.task_status : null;
  if (!output || !taskStatus) throw new ProviderError("provider_unavailable", true);

  switch (taskStatus) {
    case "PENDING":
      return { state: "queued" };
    case "RUNNING":
      return { state: "processing" };
    case "SUCCEEDED": {
      const imageUrl = imageUrlFromOutput(output);
      if (!imageUrl) return providerFailure(output);
      return { state: "succeeded", imageUrl };
    }
    case "FAILED":
      return providerFailure(output);
    default:
      return { state: "failed", code: "provider_rejected", retryable: false };
  }
}
