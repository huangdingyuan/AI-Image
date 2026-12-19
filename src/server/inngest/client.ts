import { Inngest } from "inngest";
import { env } from "@/server/env";

export const inngest = new Inngest({
  id: "ai-image-generator",
  eventKey: env.INNGEST_EVENT_KEY,
});
