import { describe, expect, it, vi } from "vitest";
import { db } from "@/server/db/client";
import { resetDatabase } from "./helpers";

describe("resetDatabase", () => {
  it.each(["ai_image_prod", "ai_image_test_prod", "contest", "latest"])(
    "refuses to reset the resolved %s database",
    async (databaseName) => {
      const execute = vi.fn().mockResolvedValue([{ name: databaseName }]);
      const unsafeDatabase = { execute } as unknown as typeof db;

      await expect(resetDatabase(unsafeDatabase)).rejects.toThrow(
        "Refusing destructive database operation",
      );
      expect(execute).toHaveBeenCalledTimes(1);
    },
  );
});
