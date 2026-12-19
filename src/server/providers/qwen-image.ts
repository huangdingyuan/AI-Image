import {
  ProviderError,
  ProviderRejectedError,
  type ImageProvider,
  type ProviderImageInput,
  type ProviderTaskStatus,
} from "./types";

const DEFAULT_BASE_URL = "https://dashscope-intl.aliyuncs.com";
const DEFAULT_TIMEOUT_MS = 20_000;

const SIZES: Record<ProviderImageInput["aspectRatio"], string> = {
  "1:1": "1328*1328",
  "3:4": "1104*1472",
  "4:3": "1472*1104",
  "16:9": "1664*928",
  "9:16": "928*1664",
};

type JsonRecord = Record<string, unknown>;
type QwenContract = "current" | "legacy";

export type QwenProviderOptions = {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function contractForModel(model: string): QwenContract {
  if (model.startsWith("qwen-image-2.1-") || model.startsWith("qwen-image-3.0")) {
    return "current";
  }
  if (model === "qwen-image" || model.startsWith("wanx")) {
    return "legacy";
  }
  throw rejectedError();
}

function unavailableError() {
  return new ProviderError("provider_unavailable", true, "Image provider unavailable");
}

function timeoutError() {
  return new ProviderError("provider_timeout", true, "Image provider timed out");
}

function rejectedError() {
  return new ProviderRejectedError();
}

function classifyHttpFailure(status: number) {
  if (status === 429 || status >= 500) {
    return unavailableError();
  }
  return rejectedError();
}

function isRetryableProviderCode(code: string) {
  return /Internal|Unavailable|Throttl|RateLimit|Timeout/i.test(code);
}

function collectFailureCodes(output: JsonRecord) {
  const codes: string[] = [];
  if (typeof output.code === "string") {
    codes.push(output.code);
  }

  if (Array.isArray(output.results)) {
    for (const result of output.results) {
      if (isRecord(result) && typeof result.code === "string") {
        codes.push(result.code);
      }
    }
  }

  return codes;
}

function mapFailedStatus(output: JsonRecord): ProviderTaskStatus {
  const retryable = collectFailureCodes(output).some(isRetryableProviderCode);

  return retryable
    ? {
        state: "failed",
        code: "provider_unavailable",
        message: "Image provider unavailable",
        retryable: true,
      }
    : {
        state: "failed",
        code: "provider_rejected",
        message: "Image request was rejected",
        retryable: false,
      };
}

function currentImageUrl(output: JsonRecord) {
  const choices = Array.isArray(output.choices) ? output.choices : [];
  const firstChoice = isRecord(choices[0]) ? choices[0] : null;
  const message = isRecord(firstChoice?.message) ? firstChoice.message : null;
  const content = Array.isArray(message?.content) ? message.content : [];
  const firstContent = isRecord(content[0]) ? content[0] : null;
  return typeof firstContent?.image === "string" ? firstContent.image : null;
}

function legacyImageUrl(output: JsonRecord) {
  const results = Array.isArray(output.results) ? output.results : [];
  const firstResult = isRecord(results[0]) ? results[0] : null;
  return typeof firstResult?.url === "string" ? firstResult.url : null;
}

export function createQwenProvider({
  apiKey,
  model,
  fetchImpl = fetch,
  baseUrl = DEFAULT_BASE_URL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: QwenProviderOptions): ImageProvider {
  const apiBaseUrl = `${baseUrl.replace(/\/+$/, "")}/api/v1`;
  const contract = contractForModel(model);

  async function requestJson(url: string, init: RequestInit): Promise<JsonRecord> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw classifyHttpFailure(response.status);
      }

      const body: unknown = await response.json();
      if (!isRecord(body)) {
        throw unavailableError();
      }
      return body;
    } catch (error) {
      if (error instanceof ProviderError) {
        throw error;
      }
      if (controller.signal.aborted) {
        throw timeoutError();
      }
      throw unavailableError();
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async submit(input) {
      const currentBody = {
        model,
        input: {
          messages: [
            {
              role: "user",
              content: [{ text: input.prompt }],
            },
          ],
        },
        parameters: {
          size: SIZES[input.aspectRatio],
        },
      };
      const legacyBody = {
        model,
        input: { prompt: input.prompt },
        parameters: {
          size: SIZES[input.aspectRatio],
          n: 1,
        },
      };
      const endpoint =
        contract === "current"
          ? "/services/aigc/image-generation/generation"
          : "/services/aigc/text2image/image-synthesis";

      const body = await requestJson(`${apiBaseUrl}${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-DashScope-Async": "enable",
        },
        body: JSON.stringify(contract === "current" ? currentBody : legacyBody),
      });

      const output = isRecord(body.output) ? body.output : null;
      const taskId = typeof output?.task_id === "string" ? output.task_id : null;
      if (!taskId) {
        throw unavailableError();
      }

      return { taskId };
    },

    async getStatus(taskId) {
      const body = await requestJson(`${apiBaseUrl}/tasks/${encodeURIComponent(taskId)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
      });

      const output = isRecord(body.output) ? body.output : null;
      const taskStatus = typeof output?.task_status === "string" ? output.task_status : null;

      if (!output || !taskStatus) {
        throw unavailableError();
      }

      switch (taskStatus) {
        case "PENDING":
          return { state: "queued" };
        case "RUNNING":
          return { state: "processing" };
        case "SUCCEEDED": {
          const imageUrl =
            contract === "current" ? currentImageUrl(output) : legacyImageUrl(output);
          if (!imageUrl) {
            if (collectFailureCodes(output).length > 0) {
              return mapFailedStatus(output);
            }
            throw unavailableError();
          }
          return { state: "succeeded", imageUrl };
        }
        case "FAILED":
          return mapFailedStatus(output);
        case "CANCELED":
        case "UNKNOWN":
          return {
            state: "failed",
            code: "provider_rejected",
            message: "Image request was rejected",
            retryable: false,
          };
        default:
          throw unavailableError();
      }
    },
  };
}
