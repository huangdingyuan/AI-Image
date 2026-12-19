import { describe, expect, it } from "vitest";
import { safeReturnPath } from "@/lib/return-path";

describe("safeReturnPath", () => {
  it("keeps internal localized paths", () => {
    expect(safeReturnPath("/zh-CN/works?status=completed")).toBe("/zh-CN/works?status=completed");
  });

  it("rejects external and protocol-relative targets", () => {
    expect(safeReturnPath("https://evil.example")).toBe("/zh-CN");
    expect(safeReturnPath("//evil.example")).toBe("/zh-CN");
  });

  it("rejects internal paths without a supported locale prefix", () => {
    expect(safeReturnPath("/works")).toBe("/zh-CN");
    expect(safeReturnPath("/fr/works")).toBe("/zh-CN");
  });
});
