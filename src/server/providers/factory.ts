import { env } from "@/server/env";
import { createFakeImageProvider } from "./fake";
import { createQwenProvider } from "./qwen-image";
import type { ImageProvider } from "./types";

export type ProviderRuntimeConfig = {
  IMAGE_PROVIDER: "qwen" | "fake";
  QWEN_API_KEY: string;
  QWEN_API_BASE_URL?: string;
  QWEN_MODEL: string;
  BETTER_AUTH_URL?: string;
};

export type ProviderFactoryOptions = {
  fetchImpl?: typeof fetch;
  fakeFixtureUrl?: string;
};

export function createImageProvider(
  config: ProviderRuntimeConfig = env,
  options: ProviderFactoryOptions = {},
): ImageProvider {
  if (config.IMAGE_PROVIDER === "fake") {
    const fixtureUrl =
      options.fakeFixtureUrl ??
      new URL(
        "/fixtures/fake-generated.png",
        config.BETTER_AUTH_URL ?? "http://localhost:3000",
      ).toString();
    return createFakeImageProvider({ fixtureUrl });
  }

  return createQwenProvider({
    apiKey: config.QWEN_API_KEY,
    baseUrl: config.QWEN_API_BASE_URL,
    model: config.QWEN_MODEL,
    fetchImpl: options.fetchImpl,
  });
}
