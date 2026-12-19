import { describe, expect, it, vi } from "vitest";
import qwenSubmitFixture from "../fixtures/qwen-submit.json";
import qwenSuccessFixture from "../fixtures/qwen-success.json";
import { createFakeImageProvider } from "@/server/providers/fake";
import { createImageProvider } from "@/server/providers/factory";
import { createQwenProvider } from "@/server/providers/qwen-image";
import { ProviderError } from "@/server/providers/types";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Qwen image provider", () => {
  it("submits a prompt through the asynchronous DashScope contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(qwenSubmitFixture));
    const provider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      fetchImpl: fetchMock,
    });

    await expect(
      provider.submit({ prompt: "a quiet harbor", aspectRatio: "16:9" }),
    ).resolves.toEqual({ taskId: "task-1" });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe(
      "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis",
    );
    expect(init.method).toBe("POST");
    expect(headers.get("authorization")).toBe("Bearer secret");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-dashscope-async")).toBe("enable");
    expect(JSON.parse(String(init.body))).toEqual({
      model: "qwen-image",
      input: { prompt: "a quiet harbor" },
      parameters: {
        size: "1664*928",
        n: 1,
      },
    });
    expect(String(init.body)).not.toContain("secret");
    expect(url).not.toContain("secret");
  });

  it("maps a completed Qwen response to a provider-neutral result", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(qwenSuccessFixture));
    const provider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      fetchImpl: fetchMock,
    });

    await expect(provider.getStatus("task-1")).resolves.toEqual({
      state: "succeeded",
      imageUrl: "https://result.example/image.png",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://dashscope-intl.aliyuncs.com/api/v1/tasks/task-1",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer secret" },
      }),
    );
  });

  it.each([
    ["PENDING", { state: "queued" }],
    ["RUNNING", { state: "processing" }],
  ] as const)("maps %s into the provider-neutral state", async (taskStatus, expected) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ output: { task_status: taskStatus } }));
    const provider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      fetchImpl: fetchMock,
    });

    await expect(provider.getStatus("task-1")).resolves.toEqual(expected);
  });

  it.each([
    ["InternalError", "provider_unavailable", true],
    ["InvalidParameter", "provider_rejected", false],
  ] as const)(
    "returns a safe, classified failure for Qwen code %s",
    async (providerCode, code, retryable) => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          output: {
            task_status: "FAILED",
            code: providerCode,
            message: "raw provider detail that must not escape",
          },
        }),
      );
      const provider = createQwenProvider({
        apiKey: "secret",
        model: "qwen-image",
        fetchImpl: fetchMock,
      });

      const result = await provider.getStatus("task-1");
      expect(result).toEqual({
        state: "failed",
        code,
        message: retryable ? "Image provider unavailable" : "Image request was rejected",
        retryable,
      });
      expect(JSON.stringify(result)).not.toContain("raw provider detail");
    },
  );

  it.each([
    ["a rate limit", jsonResponse({ message: "provider detail" }, 429), "provider_unavailable"],
    ["a server error", jsonResponse({ message: "provider detail" }, 503), "provider_unavailable"],
  ] as const)(
    "classifies %s as retryable without leaking provider details",
    async (_name, response, code) => {
      const fetchMock = vi.fn().mockResolvedValue(response);
      const provider = createQwenProvider({
        apiKey: "secret",
        model: "qwen-image",
        fetchImpl: fetchMock,
      });

      const error = await provider
        .submit({ prompt: "test", aspectRatio: "1:1" })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ code, retryable: true });
      expect((error as Error).message).not.toContain("provider detail");
    },
  );

  it("classifies a rejected request as non-retryable", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ message: "raw validation detail" }, 400));
    const provider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      fetchImpl: fetchMock,
    });

    await expect(provider.submit({ prompt: "test", aspectRatio: "1:1" })).rejects.toMatchObject({
      code: "provider_rejected",
      retryable: false,
      message: "Image request was rejected",
    });
  });

  it("classifies network failures and aborted requests as retryable", async () => {
    const networkProvider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      fetchImpl: vi.fn().mockRejectedValue(new Error("socket detail")),
    });
    await expect(networkProvider.getStatus("task-1")).rejects.toMatchObject({
      code: "provider_unavailable",
      retryable: true,
      message: "Image provider unavailable",
    });

    const timeoutProvider = createQwenProvider({
      apiKey: "secret",
      model: "qwen-image",
      timeoutMs: 5,
      fetchImpl: vi.fn(
        (_url: string | URL | Request, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("aborted", "AbortError"));
            });
          }),
      ) as typeof fetch,
    });
    await expect(timeoutProvider.getStatus("task-1")).rejects.toMatchObject({
      code: "provider_timeout",
      retryable: true,
      message: "Image provider timed out",
    });
  });
});

describe("fake image provider", () => {
  it("moves deterministically from processing to a configured fixture URL", async () => {
    const provider = createFakeImageProvider({
      fixtureUrl: "http://localhost:3000/fixtures/generated.png",
    });

    await expect(provider.submit({ prompt: "a red bicycle", aspectRatio: "1:1" })).resolves.toEqual(
      { taskId: "fake-task-1" },
    );
    await expect(provider.getStatus("fake-task-1")).resolves.toEqual({ state: "processing" });
    await expect(provider.getStatus("fake-task-1")).resolves.toEqual({
      state: "succeeded",
      imageUrl: "http://localhost:3000/fixtures/generated.png",
    });
  });

  it("returns a non-retryable failure for FAIL_ONE prompts", async () => {
    const provider = createFakeImageProvider({
      fixtureUrl: "http://localhost:3000/fixtures/generated.png",
    });

    const { taskId } = await provider.submit({
      prompt: "FAIL_ONE partial batch item",
      aspectRatio: "1:1",
    });

    await expect(provider.getStatus(taskId)).resolves.toEqual({
      state: "failed",
      code: "provider_rejected",
      message: "Image request was rejected",
      retryable: false,
    });
  });

  it("can be selected only through server runtime configuration", async () => {
    const provider = createImageProvider(
      {
        IMAGE_PROVIDER: "fake",
        QWEN_API_KEY: "unused",
        QWEN_MODEL: "qwen-image",
      },
      { fakeFixtureUrl: "http://localhost:3000/fake.png" },
    );

    const { taskId } = await provider.submit({ prompt: "factory fake", aspectRatio: "1:1" });
    await provider.getStatus(taskId);
    await expect(provider.getStatus(taskId)).resolves.toEqual({
      state: "succeeded",
      imageUrl: "http://localhost:3000/fake.png",
    });
  });
});
