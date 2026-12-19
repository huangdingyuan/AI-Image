import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorksHistory } from "@/components/works/works-history";
import type { WorksHistoryResponse } from "@/features/works/types";

const data: WorksHistoryResponse = {
  batches: [
    {
      batchId: "71111111-1111-4111-8111-111111111111",
      status: "completed",
      prompt: "A quiet gallery",
      requestedCount: 1,
      aspectRatio: "1:1",
      createdAt: "2026-12-19T10:00:00.000Z",
      completedAt: "2026-12-19T10:01:00.000Z",
      items: [
        {
          itemId: "81111111-1111-4111-8111-111111111111",
          status: "succeeded",
          errorCode: null,
          refunded: false,
          work: {
            id: "91111111-1111-4111-8111-111111111111",
            width: 1024,
            height: 1024,
            mimeType: "image/png",
            sizeBytes: 2048,
            createdAt: "2026-12-19T10:01:00.000Z",
          },
        },
      ],
    },
    {
      batchId: "72222222-2222-4222-8222-222222222222",
      status: "partially_failed",
      prompt: "A failed gallery",
      requestedCount: 2,
      aspectRatio: "4:3",
      createdAt: "2026-12-18T10:00:00.000Z",
      completedAt: "2026-12-18T10:01:00.000Z",
      items: [
        {
          itemId: "82222222-2222-4222-8222-222222222222",
          status: "failed",
          errorCode: "provider_timeout",
          refunded: true,
          work: null,
        },
        {
          itemId: "83222222-2222-4222-8222-222222222222",
          status: "succeeded",
          errorCode: null,
          refunded: false,
          work: null,
        },
      ],
    },
  ],
  nextCursor: null,
};

describe("WorksHistory", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders protected download and confirmed delete controls", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200 }) as Response);
    vi.stubGlobal("fetch", fetchMock);

    render(<WorksHistory locale="en" initialData={data} />);

    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/api/works/91111111-1111-4111-8111-111111111111/download",
    );
    expect(screen.getByRole("img", { name: /A quiet gallery/ })).toHaveAttribute(
      "src",
      "/api/works/91111111-1111-4111-8111-111111111111/image",
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete work" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm delete" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/works/91111111-1111-4111-8111-111111111111",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
  });

  it("shows retry only for an actual failed item", () => {
    render(<WorksHistory locale="en" initialData={data} />);

    const retryLinks = screen.getAllByRole("link", { name: "Retry" });
    expect(retryLinks).toHaveLength(1);
    expect(retryLinks[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/en?prompt=A%20failed%20gallery&aspectRatio=4%3A3&count=1"),
    );
    expect(screen.queryByText("Credit refunded")).toBeInTheDocument();
    expect(
      screen.getByText("This work was deleted or is no longer available."),
    ).toBeInTheDocument();
  });
});
