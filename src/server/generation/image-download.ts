import { MAX_IMAGE_BYTES } from "@/server/storage/image-validation";
import { PermanentGenerationError, RetryableGenerationError } from "./worker-errors";

export const IMAGE_DOWNLOAD_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

function isRedirect(response: Response) {
  return [301, 302, 303, 307, 308].includes(response.status);
}

function assertHttpsUrl(value: string | URL, base?: string) {
  let url: URL;
  try {
    url = value instanceof URL ? value : new URL(value, base);
  } catch {
    throw new PermanentGenerationError("download_failed");
  }

  if (url.protocol !== "https:") {
    throw new PermanentGenerationError("download_failed");
  }
  return url;
}

function responseStatusError(status: number) {
  if (status === 408 || status === 429 || status >= 500) {
    return new RetryableGenerationError("download_failed");
  }
  return new PermanentGenerationError("download_failed");
}

async function fetchHttpsImage(fetchImpl: typeof fetch, imageUrl: string, signal: AbortSignal) {
  let currentUrl = assertHttpsUrl(imageUrl);

  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const response = await fetchImpl(currentUrl, {
      method: "GET",
      redirect: "manual",
      signal,
    });

    if (isRedirect(response)) {
      if (redirect === MAX_REDIRECTS) {
        throw new PermanentGenerationError("download_failed");
      }
      const location = response.headers.get("location");
      if (!location) {
        throw new PermanentGenerationError("download_failed");
      }
      currentUrl = assertHttpsUrl(location, currentUrl.toString());
      continue;
    }

    if (!response.ok) {
      throw responseStatusError(response.status);
    }

    return response;
  }

  throw new PermanentGenerationError("download_failed");
}

async function readBoundedBody(response: Response) {
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength.trim()) || Number(declaredLength) > MAX_IMAGE_BYTES) {
      throw new PermanentGenerationError("download_failed");
    }
  }

  if (!response.body) {
    return Buffer.alloc(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    totalBytes += result.value.byteLength;
    if (totalBytes > MAX_IMAGE_BYTES) {
      try {
        await reader.cancel();
      } catch {
        // The size decision is final even if transport cancellation fails.
      }
      throw new PermanentGenerationError("download_failed");
    }
    chunks.push(result.value);
  }

  return Buffer.concat(chunks, totalBytes);
}

export async function downloadImage(imageUrl: string, fetchImpl: typeof fetch, timeoutMs: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RetryableGenerationError("download_failed"));
    }, timeoutMs);
  });

  const download = (async () => {
    const response = await fetchHttpsImage(fetchImpl, imageUrl, controller.signal);
    const body = await readBoundedBody(response);
    return {
      body,
      declaredType: response.headers.get("content-type"),
    };
  })();

  try {
    return await Promise.race([download, timeout]);
  } catch (error) {
    if (error instanceof RetryableGenerationError || error instanceof PermanentGenerationError) {
      throw error;
    }
    throw new RetryableGenerationError("download_failed");
  } finally {
    if (timer) clearTimeout(timer);
  }
}
