import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountSettings } from "@/components/auth/account-settings";

vi.mock("@/components/sign-out-button", () => ({
  SignOutButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

describe("AccountSettings", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("requires the exact account email before sending account deletion", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetchMock);

    render(<AccountSettings locale="en" email="owner@example.com" sessionFresh />);

    const input = screen.getByLabelText("Type your email to confirm");
    fireEvent.change(input, { target: { value: "wrong@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete account permanently" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The typed email does not match this account.",
    );

    fireEvent.change(input, { target: { value: "owner@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete account permanently" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/account",
        expect.objectContaining({
          method: "DELETE",
          body: JSON.stringify({ confirmationEmail: "owner@example.com" }),
        }),
      );
    });
  });

  it("blocks deletion when the authenticated session is not recent", () => {
    render(<AccountSettings locale="en" email="owner@example.com" sessionFresh={false} />);

    expect(screen.getByText("Sign in again before deleting")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete account permanently" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});
