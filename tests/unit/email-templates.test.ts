import { beforeEach, describe, expect, it } from "vitest";
import {
  clearFakeEmailOutbox,
  getFakeEmailOutbox,
  sendVerificationEmail,
} from "@/server/email/client";
import { renderPasswordResetEmail, renderVerificationEmail } from "@/server/email/templates";

describe("verification email", () => {
  it("renders localized subject and action URL", () => {
    const mail = renderVerificationEmail({
      locale: "en",
      name: "Ada",
      url: "https://example.com/verify?token=abc",
    });
    expect(mail.subject).toBe("Verify your email");
    expect(mail.html).toContain("https://example.com/verify?token=abc");
    expect(mail.html).toContain("Ada");
  });

  it("escapes user-provided content in the HTML template", () => {
    const mail = renderVerificationEmail({
      locale: "en",
      name: "<Ada>",
      url: "https://example.com/verify?token=abc&next=%22bad%22",
    });
    expect(mail.html).toContain("&lt;Ada&gt;");
    expect(mail.html).not.toContain("<Ada>");
    expect(mail.html).toContain("&amp;next=%22bad%22");
  });
});

describe("password reset email", () => {
  it("renders Chinese copy from the locale catalog", () => {
    const mail = renderPasswordResetEmail({
      locale: "zh-CN",
      name: "小艾",
      url: "https://example.com/reset?token=abc",
    });
    expect(mail.subject).toBe("重置密码");
    expect(mail.html).toContain("小艾");
    expect(mail.html).toContain("https://example.com/reset?token=abc");
  });
});

describe("fake email delivery", () => {
  beforeEach(() => {
    clearFakeEmailOutbox();
  });

  it("records verification messages without calling Resend", async () => {
    await sendVerificationEmail({
      to: "ada@example.com",
      name: "Ada",
      locale: "en",
      url: "https://example.com/verify?token=abc",
    });

    expect(getFakeEmailOutbox()).toEqual([
      expect.objectContaining({
        kind: "verification",
        to: "ada@example.com",
        subject: "Verify your email",
      }),
    ]);
  });
});
