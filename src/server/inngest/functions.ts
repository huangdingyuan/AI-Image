import { z } from "zod";
import { inngest } from "@/server/inngest/client";
import {
  createGenerationProcessorDependencies,
  downloadAndStoreGenerationAttempt,
  expireGenerationAttempt,
  finalizeGenerationAttempt,
  pollGenerationAttempt,
  startGenerationAttempt,
  submitGenerationAttempt,
  type GenerationProcessorDependencies,
} from "@/server/generation/processor";
import { GENERATION_ITEM_REQUESTED_EVENT } from "@/server/generation/service";

const POLL_INTERVAL = "5s";
const MAX_POLL_ATTEMPTS = 60;

export type DurableStepRunner = {
  run<T>(id: string, operation: () => T | Promise<T>): Promise<T>;
  sleep(id: string, duration: string): Promise<void>;
};

type GenerationRequestedData = {
  itemId: string;
};

const generationRequestedDataSchema = z
  .object({
    itemId: z.uuid(),
  })
  .passthrough();

function parseGenerationRequestedData(data: unknown): GenerationRequestedData {
  const parsed = generationRequestedDataSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Invalid generation item event");
  }
  return { itemId: parsed.data.itemId };
}

export async function runGenerationItemWithSteps(
  data: GenerationRequestedData,
  deps: GenerationProcessorDependencies,
  step: DurableStepRunner,
) {
  const started = await step.run("start-generation", () =>
    startGenerationAttempt(deps, data.itemId),
  );
  if (started.kind === "terminal") return started.result;

  const submitted = await step.run("submit-generation", () =>
    submitGenerationAttempt(deps, data.itemId),
  );
  if (submitted.kind === "terminal") return submitted.result;

  for (let pollAttempt = 0; pollAttempt < MAX_POLL_ATTEMPTS; pollAttempt += 1) {
    const polled = await step.run(`poll-generation-${pollAttempt}`, () =>
      pollGenerationAttempt(deps, data.itemId),
    );

    if (polled.kind === "terminal") return polled.result;
    if (polled.kind === "succeeded") {
      const stored = await step.run("download-and-store-generation", () =>
        downloadAndStoreGenerationAttempt(deps, data.itemId, polled.imageUrl),
      );
      if (stored.kind === "terminal") return stored.result;

      const finalized = await step.run("finalize-generation", () =>
        finalizeGenerationAttempt(deps, data.itemId, stored.work),
      );
      return finalized.result;
    }

    await step.sleep(`wait-before-poll-${pollAttempt}`, POLL_INTERVAL);
  }

  const expired = await step.run("expire-generation", () =>
    expireGenerationAttempt(deps, data.itemId),
  );
  return expired.result;
}

export const processGenerationItemFn = inngest.createFunction(
  {
    id: "process-generation-item",
    triggers: [{ event: GENERATION_ITEM_REQUESTED_EVENT }],
    retries: 3,
    idempotency: "event.data.outboxId",
    singleton: {
      key: "event.data.itemId",
      mode: "skip",
    },
    cancelOn: [
      {
        event: "generation/item.cancel",
        match: "data.itemId",
      },
    ],
  },
  async ({ event, step }) => {
    const data = parseGenerationRequestedData(event.data);
    return runGenerationItemWithSteps(
      data,
      createGenerationProcessorDependencies(),
      step as unknown as DurableStepRunner,
    );
  },
);
