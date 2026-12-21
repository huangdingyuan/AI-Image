export const ASPECT_RATIOS = [
  { value: "1:1", label: "1:1", size: "1328*1328" },
  { value: "3:4", label: "3:4", size: "1104*1472" },
  { value: "4:3", label: "4:3", size: "1472*1104" },
  { value: "16:9", label: "16:9", size: "1664*928" },
  { value: "9:16", label: "9:16", size: "928*1664" },
] as const;

export type AspectRatio = (typeof ASPECT_RATIOS)[number]["value"];

export const MAX_PROMPT_LENGTH = 1000;
export const MAX_PROVIDER_MINUTES = 5;
