import type { ImageProvider, ProviderTaskStatus } from "./types";

export type FakeImageProviderOptions = {
  fixtureUrl: string;
  initialStatus?: "processing" | "succeeded";
  failurePromptPrefix?: string | null;
};

type FakeTask = {
  prompt: string;
  polls: number;
};

export function createFakeImageProvider({
  fixtureUrl,
  initialStatus = "processing",
  failurePromptPrefix = "FAIL_ONE",
}: FakeImageProviderOptions): ImageProvider {
  const tasks = new Map<string, FakeTask>();
  let nextTaskNumber = 1;

  return {
    async submit(input) {
      const taskId = `fake-task-${nextTaskNumber++}`;
      tasks.set(taskId, { prompt: input.prompt, polls: 0 });
      return { taskId };
    },

    async getStatus(taskId): Promise<ProviderTaskStatus> {
      const task = tasks.get(taskId);
      if (!task) {
        return {
          state: "failed",
          code: "provider_rejected",
          message: "Image request was rejected",
          retryable: false,
        };
      }

      if (failurePromptPrefix && task.prompt.startsWith(failurePromptPrefix)) {
        return {
          state: "failed",
          code: "provider_rejected",
          message: "Image request was rejected",
          retryable: false,
        };
      }

      task.polls += 1;
      if (initialStatus === "processing" && task.polls === 1) {
        return { state: "processing" };
      }

      return { state: "succeeded", imageUrl: fixtureUrl };
    },
  };
}
