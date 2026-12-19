"use client";

import { useEffect, useRef, useState } from "react";
import type { GenerationBatchResponse, GenerationBatchStatus } from "./schema";

const TERMINAL_BATCH_STATUSES = new Set<GenerationBatchStatus>([
  "completed",
  "partially_failed",
  "failed",
]);

export type UseGenerationPollingOptions = {
  fetchBatch: (batchId: string) => Promise<GenerationBatchResponse>;
  onUpdate?: (batch: GenerationBatchResponse) => void;
  onError?: (error: unknown) => void;
  startedAt?: string | number | Date;
};

export function useGenerationPolling(
  batchId: string,
  { fetchBatch, onUpdate, onError, startedAt }: UseGenerationPollingOptions,
) {
  const [batch, setBatch] = useState<GenerationBatchResponse | null>(null);
  const fetchBatchRef = useRef(fetchBatch);
  const onUpdateRef = useRef(onUpdate);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    fetchBatchRef.current = fetchBatch;
  }, [fetchBatch]);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    let cancelled = false;
    let stopped = false;
    let polling = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const parsedStartedAt = startedAt === undefined ? NaN : new Date(startedAt).getTime();
    const pollingStartedAt = Number.isNaN(parsedStartedAt) ? Date.now() : parsedStartedAt;

    function clearTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
    }

    function schedule() {
      clearTimer();
      if (cancelled || stopped || polling || document.hidden) return;

      const delay = Date.now() - pollingStartedAt < 30_000 ? 2_000 : 5_000;
      timer = setTimeout(poll, delay);
    }

    async function poll() {
      timer = undefined;
      if (cancelled || stopped || polling || document.hidden) return;
      polling = true;

      let nextBatch: GenerationBatchResponse | undefined;
      try {
        nextBatch = await fetchBatchRef.current(batchId);
      } catch (error) {
        if (!cancelled) onErrorRef.current?.(error);
      } finally {
        polling = false;
      }

      if (cancelled) return;
      if (nextBatch) {
        setBatch(nextBatch);
        onUpdateRef.current?.(nextBatch);
        if (TERMINAL_BATCH_STATUSES.has(nextBatch.status)) {
          stopped = true;
          return;
        }
      }
      schedule();
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        clearTimer();
        return;
      }
      if (!cancelled && !stopped && !polling && timer === undefined) {
        void poll();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) schedule();

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [batchId, startedAt]);

  return batch;
}
