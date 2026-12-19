import { Resend } from "resend";
import { env } from "@/server/env";
import {
  renderPasswordResetEmail,
  renderVerificationEmail,
  type RenderedEmail,
} from "@/server/email/templates";

export type EmailDeliveryInput = {
  to: string;
  name: string;
  locale: string;
  url: string;
};

export type EmailOutboxMessage = RenderedEmail & {
  kind: "verification" | "password-reset";
  to: string;
  from: string;
  sentAt: Date;
};

const fakeOutbox: EmailOutboxMessage[] = [];
let resendClient: Resend | undefined;

function getResendClient() {
  resendClient ??= new Resend(env.RESEND_API_KEY);
  return resendClient;
}

async function deliverEmail(kind: EmailOutboxMessage["kind"], to: string, rendered: RenderedEmail) {
  const message: EmailOutboxMessage = {
    ...rendered,
    kind,
    to,
    from: env.EMAIL_FROM,
    sentAt: new Date(),
  };

  if (env.EMAIL_DRIVER === "fake") {
    fakeOutbox.push(message);
    return;
  }

  const response = await getResendClient().emails.send({
    from: message.from,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
  });

  if (response.error) {
    throw new Error("Email delivery failed");
  }
}

export async function sendVerificationEmail(input: EmailDeliveryInput) {
  await deliverEmail("verification", input.to, renderVerificationEmail(input));
}

export async function sendPasswordResetEmail(input: EmailDeliveryInput) {
  await deliverEmail("password-reset", input.to, renderPasswordResetEmail(input));
}

export function getFakeEmailOutbox(): readonly EmailOutboxMessage[] {
  return [...fakeOutbox];
}

export function clearFakeEmailOutbox() {
  fakeOutbox.length = 0;
}
