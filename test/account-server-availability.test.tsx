import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedFetch } from "@/lib/authenticated-request";
import { useAccountServerAvailability } from "@/lib/use-account-server-availability";

vi.mock("@/lib/authenticated-request", () => ({
	authenticatedFetch: vi.fn(),
	orchestratorBaseUrl: () => "https://server.example",
}));

const session = { token: "", userId: "user-1", username: "Alex" };
function response(userId: string) {
	return { ok: true, json: async () => ({ user: { id: userId } }) } as Response;
}

describe("account server availability", () => {
	beforeEach(() => {
		vi.mocked(authenticatedFetch).mockReset();
		Object.defineProperty(navigator, "onLine", {
			configurable: true,
			value: true,
		});
	});
	afterEach(() => {
		vi.restoreAllMocks();
		Object.defineProperty(navigator, "onLine", {
			configurable: true,
			value: true,
		});
	});

	it("requires a matching authenticated server response and recovers after an outage", async () => {
		vi
			.mocked(authenticatedFetch)
			.mockRejectedValueOnce(new TypeError("server unreachable"))
			.mockResolvedValueOnce(response("other-user"))
			.mockResolvedValueOnce(response("user-1"));
		const { result } = renderHook(() =>
			useAccountServerAvailability(session, true),
		);
		expect(result.current.available).toBe(false);
		await waitFor(() => expect(authenticatedFetch).toHaveBeenCalledTimes(1));
		act(() => window.dispatchEvent(new Event("online")));
		await waitFor(() => expect(authenticatedFetch).toHaveBeenCalledTimes(2));
		expect(result.current.available).toBe(false);
		act(() => window.dispatchEvent(new Event("focus")));
		await waitFor(() => expect(result.current.available).toBe(true));
		Object.defineProperty(navigator, "onLine", {
			configurable: true,
			value: false,
		});
		act(() => window.dispatchEvent(new Event("offline")));
		expect(result.current.available).toBe(false);
	});

	it("does not reuse a previous check after the desktop goes offline", async () => {
		vi.mocked(authenticatedFetch).mockResolvedValue(response("user-1"));
		const { result, rerender } = renderHook(
			({ permitted }) => useAccountServerAvailability(session, permitted),
			{ initialProps: { permitted: true } },
		);
		await waitFor(() => expect(result.current.available).toBe(true));
		rerender({ permitted: false });
		expect(result.current.available).toBe(false);
		let finish!: (value: Response) => void;
		vi.mocked(authenticatedFetch).mockReturnValueOnce(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		rerender({ permitted: true });
		expect(result.current.available).toBe(false);
		await act(async () => finish(response("user-1")));
		await waitFor(() => expect(result.current.available).toBe(true));
	});

	it("expires a suspended tab's check before allowing another change", async () => {
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);
		vi.mocked(authenticatedFetch).mockResolvedValue(response("user-1"));
		const { result } = renderHook(() =>
			useAccountServerAvailability(session, true),
		);
		await waitFor(() => expect(result.current.available).toBe(true));
		let finish!: (value: Response) => void;
		vi.mocked(authenticatedFetch).mockReturnValueOnce(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		now += 30_000;
		expect(result.current.isAvailable()).toBe(false);
		act(() => window.dispatchEvent(new Event("focus")));
		expect(result.current.available).toBe(false);
		await act(async () => finish(response("user-1")));
		await waitFor(() => expect(result.current.available).toBe(true));
	});
});
