import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearGenerationDraft,
  composeGenerationPrompt,
  fetchGenerationBatch,
  GENERATION_DRAFT_STORAGE_KEY,
  GenerationRequestError,
  normalizeGenerationErrorCode,
  readGenerationDraft,
  requestGeneration,
  saveGenerationDraft,
} from "@/features/generation/schema";

describe("generation client schema", () => {
  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("normalizes known error codes and maps unknown values to internal_error", () => {
    expect(normalizeGenerationErrorCode("provider_timeout")).toBe("provider_timeout");
    expect(normalizeGenerationErrorCode("unauthorized")).toBe("unauthorized");
    expect(normalizeGenerationErrorCode("RAW_PROVIDER_SECRET")).toBe("internal_error");
    expect(normalizeGenerationErrorCode(null)).toBeNull();
  });

  it("saves and restores a validated generation draft", () => {
    saveGenerationDraft(window.sessionStorage, {
      prompt: "  A sunlit gallery  ",
      aspectRatio: "16:9",
      count: 3,
      templateId: "41111111-1111-4111-8111-111111111111",
    });

    expect(window.sessionStorage.getItem(GENERATION_DRAFT_STORAGE_KEY)).not.toBeNull();
    expect(readGenerationDraft(window.sessionStorage)).toEqual({
      prompt: "A sunlit gallery",
      aspectRatio: "16:9",
      count: 3,
      templateId: "41111111-1111-4111-8111-111111111111",
    });

    clearGenerationDraft(window.sessionStorage);
    expect(readGenerationDraft(window.sessionStorage)).toBeNull();
  });

  it("discards an invalid stored draft", () => {
    window.sessionStorage.setItem(GENERATION_DRAFT_STORAGE_KEY, '{"prompt":""}');

    expect(readGenerationDraft(window.sessionStorage)).toBeNull();
    expect(window.sessionStorage.getItem(GENERATION_DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("prepends a selected template prompt exactly once", () => {
    const draft = {
      prompt: "A glass pavilion",
      aspectRatio: "4:3" as const,
      count: 1,
      templateId: "41111111-1111-4111-8111-111111111111",
    };

    expect(
      composeGenerationPrompt(draft, {
        promptPrefix: "Editorial architectural photograph",
      }),
    ).toBe("Editorial architectural photograph\nA glass pavilion");
    expect(composeGenerationPrompt(draft, null)).toBe("A glass pavilion");
  });

  it("posts a generation request and parses its 202 response", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 202,
      json: async () => ({
        batchId: "41111111-1111-4111-8111-111111111111",
        itemIds: ["51111111-1111-4111-8111-111111111111"],
      }),
    })) as unknown as typeof fetch;

    await expect(
      requestGeneration(
        {
          prompt: "A glass pavilion",
          aspectRatio: "4:3",
          count: 1,
          idempotencyKey: "61111111-1111-4111-8111-111111111111",
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      batchId: "41111111-1111-4111-8111-111111111111",
      itemIds: ["51111111-1111-4111-8111-111111111111"],
    });
    expect(fetchImpl).toHaveBeenCalledWith("/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "A glass pavilion",
        aspectRatio: "4:3",
        count: 1,
        idempotencyKey: "61111111-1111-4111-8111-111111111111",
      }),
    });
  });

  it("turns fetch and non-2xx failures into standard UI error codes", async () => {
    const networkFailure = vi.fn(async () => {
      throw new TypeError("RAW_NETWORK_SECRET");
    }) as unknown as typeof fetch;
    const rateLimited = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: "rate_limited" }),
    })) as unknown as typeof fetch;
    const input = {
      prompt: "A glass pavilion",
      aspectRatio: "4:3" as const,
      count: 1,
      idempotencyKey: "61111111-1111-4111-8111-111111111111",
    };

    await expect(requestGeneration(input, networkFailure)).rejects.toMatchObject({
      name: "GenerationRequestError",
      code: "network_error",
    });
    await expect(requestGeneration(input, rateLimited)).rejects.toMatchObject({
      name: "GenerationRequestError",
      code: "rate_limited",
    });
    await expect(requestGeneration(input, networkFailure)).rejects.toBeInstanceOf(
      GenerationRequestError,
    );
  });

  it("parses polled batch status and normalizes unknown item errors", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        batchId: "41111111-1111-4111-8111-111111111111",
        status: "partially_failed",
        requestedCount: 2,
        items: [
          {
            itemId: "51111111-1111-4111-8111-111111111111",
            status: "failed",
            errorCode: "RAW_PROVIDER_SECRET",
            workId: null,
          },
        ],
      }),
    })) as unknown as typeof fetch;

    await expect(
      fetchGenerationBatch("41111111-1111-4111-8111-111111111111", fetchImpl),
    ).resolves.toEqual({
      batchId: "41111111-1111-4111-8111-111111111111",
      status: "partially_failed",
      requestedCount: 2,
      items: [
        {
          itemId: "51111111-1111-4111-8111-111111111111",
          status: "failed",
          errorCode: "internal_error",
          workId: null,
        },
      ],
    });
  });
});
