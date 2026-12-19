import type { ReactNode } from "react";

export type AuthFrameProps = {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthFrame({ title, description, children, footer }: AuthFrameProps) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8 sm:py-12">
      <section className="border-border bg-surface rounded-lg border p-5 sm:p-7">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description ? <p className="text-muted mt-2 text-sm leading-6">{description}</p> : null}
        <div className="mt-6">{children}</div>
        {footer ? <div className="border-border mt-6 border-t pt-4 text-sm">{footer}</div> : null}
      </section>
    </main>
  );
}
