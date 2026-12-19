import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerationBatchResponse } from "@/features/generation/schema";
import { useGenerationPolling } from "@/features/generation/use-generation-polling";

let documentHidden = false;

function setDocumentHidden(hidden: boolean) {
  documentHidden = hidden;
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useGenerationPolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00.000Z"));
    documentHidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => documentHidden,
    });
  });

  afterEach(() => {
    cleanup();
    delete (document as { hidden?: boolean }).hidden;
    vi.useRealTimers();
  });

  it("polls every two seconds, slows to five seconds, and stops at completion", async () => {
    const responses: GenerationBatchResponse[] = [
      { batchId: "batch-1", status: "processing", requestedCount: 1, items: [] },
      { batchId: "batch-1", status: "processing", requestedCount: 1, items: [] },
      { batchId: "batch-1", status: "completed", requestedCount: 1, items: [] },
    ];
    const fetchBatch = vi.fn(
      async () =>
        responses.shift() ?? {
          batchId: "batch-1",
          status: "completed" as const,
          requestedCount: 1,
          items: [],
        },
    );

    renderHook(() => useGenerationPolling("batch-1", { fetchBatch }));

    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(5000);

    expect(fetchBatch).toHaveBeenCalledTimes(3);
  });

  it("slows polling from two seconds to five seconds after thirty seconds", async () => {
    const fetchBatch = vi.fn(async () => ({
      batchId: "batch-1",
      status: "processing" as const,
      requestedCount: 1,
      items: [],
    }));

    renderHook(() => useGenerationPolling("batch-1", { fetchBatch }));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchBatch).toHaveBeenCalledTimes(15);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchBatch).toHaveBeenCalledTimes(15);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchBatch).toHaveBeenCalledTimes(16);
  });

  it("pauses while hidden and resumes immediately when visible", async () => {
    const fetchBatch = vi.fn(async () => ({
      batchId: "batch-1",
      status: "processing" as const,
      requestedCount: 1,
      items: [],
    }));

    renderHook(() => useGenerationPolling("batch-1", { fetchBatch }));

    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchBatch).toHaveBeenCalledTimes(1);

    setDocumentHidden(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchBatch).toHaveBeenCalledTimes(1);

    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchBatch).toHaveBeenCalledTimes(2);
  });

  it("cleans up its timer when unmounted", async () => {
    const fetchBatch = vi.fn(async () => ({
      batchId: "batch-1",
      status: "processing" as const,
      requestedCount: 1,
      items: [],
    }));
    const { unmount } = renderHook(() => useGenerationPolling("batch-1", { fetchBatch }));

    unmount();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchBatch).not.toHaveBeenCalled();
  });

  it.each(["partially_failed", "failed"] as const)(
    "stops polling on terminal status %s",
    async (terminalStatus) => {
      const fetchBatch = vi.fn(async () => ({
        batchId: "batch-1",
        status: terminalStatus,
        requestedCount: 1,
        items: [],
      }));

      renderHook(() => useGenerationPolling("batch-1", { fetchBatch }));

      await vi.advanceTimersByTimeAsync(2_000);
      await vi.advanceTimersByTimeAsync(20_000);

      expect(fetchBatch).toHaveBeenCalledTimes(1);
    },
  );
});
