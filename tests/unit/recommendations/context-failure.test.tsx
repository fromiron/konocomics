// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecommendationsFlow } from "@/features/recommendations/recommendations-flow";

const worker = vi.hoisted(() => ({ profile: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => "",
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/features/recommendations/session-plan", () => ({
  sessionRecommendationWorker: () => worker,
}));
vi.mock("@/infrastructure/db", () => {
  const state = {
    status: { state: "ready" },
    userWorks: [],
    adjustments: { axes: {}, themes: {} },
    policies: {
      preferCompleted: false,
      preferHidden: false,
      preferVerified: false,
      excludeIncomplete: false,
    },
  };
  return { usePersistence: () => state };
});

afterEach(cleanup);
describe("Recommendation profile loading", () => {
  it("retries the Worker asset request after a failure", async () => {
    worker.profile.mockRejectedValue(new Error("Catalog unavailable"));
    render(<RecommendationsFlow />);
    expect(
      await screen.findByRole("heading", { name: "おすすめを計算できませんでした。" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    await waitFor(() => expect(worker.profile).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("list")).toBeNull();
  });
});
