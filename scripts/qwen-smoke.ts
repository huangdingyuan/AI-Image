import { config as loadEnv } from "dotenv";
import { PRODUCT_RULES } from "../src/config/product";
import { MAX_IMAGE_BYTES, validateGeneratedImage } from "../src/server/storage/image-validation";

loadEnv();

const { createQwenProvider } = await import("../src/server/providers/qwen-image");

const POLL_INTERVAL_MS = 5_000;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const DEFAULT_MODEL = "qwen-image-2.1-turbo";
const DEFAULT_API_BASE_URL = "https://dashscope-intl.aliyuncs.com";

async function sleep(milliseconds: number) {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function downloadImage(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error("Image download failed");
  }

  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
    throw new Error("Image download is too large");
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  return validateGeneratedImage(buffer, response.headers.get("content-type"));
}

async function run() {
  const apiKey = process.env.QWEN_API_KEY;
  const model = process.env.QWEN_MODEL || DEFAULT_MODEL;
  const baseUrl = process.env.QWEN_API_BASE_URL || DEFAULT_API_BASE_URL;
  if (!apiKey) {
    throw new Error("QWEN_API_KEY is required");
  }
  if (!URL.canParse(baseUrl)) {
    throw new Error("QWEN_API_BASE_URL must be a URL");
  }

  const provider = createQwenProvider({ apiKey, baseUrl, model });
  const { taskId } = await provider.submit({
    prompt: "A small still life of a blue ceramic cup on a wooden table",
    aspectRatio: "1:1",
  });

  const deadline = Date.now() + PRODUCT_RULES.maxProviderMinutes * 60 * 1_000;

  while (Date.now() < deadline) {
    const status = await provider.getStatus(taskId);
    if (status.state === "succeeded") {
      const image = await downloadImage(status.imageUrl);
      console.log(JSON.stringify({ state: status.state, byteSize: image.byteLength }));
      return;
    }
    if (status.state === "failed") {
      throw new Error("Image generation failed");
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error("Image generation timed out");
}

try {
  await run();
} catch {
  console.error("Qwen smoke test failed");
  process.exitCode = 1;
}
