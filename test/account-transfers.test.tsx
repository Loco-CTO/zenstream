import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccountTransfers } from "@/components/account/account-transfers";
import { authenticatedFetch } from "@/lib/authenticated-request";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/authenticated-request", () => ({
	authenticatedFetch: vi.fn(),
}));

const request = vi.mocked(authenticatedFetch);
const path = "/api/account/consolidation-preparations";
const preparation = {
	operationId: "operation",
	serverInstanceId: "server",
	sourceAccountId: "source",
	destinationAccountId: "destination",
	state: "preparing",
};
const review = {
	...preparation,
	reviewId: "review",
	nativeRevision: "paired",
	serverChanges: {
		sourceRecords: { user_playlists: 1 },
		history: "keep-separate",
	},
	deviceChanges: { device: { client: "ZenStream Desktop" } },
	collisionChoices: { native: { device: { episode: "keep-destination" } } },
};
const source = { token: "", userId: "source", username: "Source" };
const destination = {
	token: "",
	userId: "destination",
	username: "Destination",
};

describe("account transfer review", () => {
	beforeEach(() => request.mockReset());

	it("uses native staging, binds approval and commit to the same review, and removes the submitted password", async () => {
		const stage = vi.fn().mockResolvedValue({ state: "staged" });
		request
			.mockResolvedValueOnce(Response.json({ preparations: [preparation] }))
			.mockResolvedValueOnce(Response.json(review))
			.mockResolvedValueOnce(Response.json({ approved: true }))
			.mockResolvedValueOnce(
				Response.json({ detail: "Both accounts must approve." }, { status: 403 }),
			)
			.mockResolvedValueOnce(
				Response.json({ ...preparation, state: "committed" }),
			);
		render(<AccountTransfers session={source} stage={stage} />);

		fireEvent.click(
			await screen.findByRole("button", { name: "Prepare this device" }),
		);
		expect(stage).not.toHaveBeenCalled();
		expect(screen.getByText(/pauses changes to downloads/)).toBeVisible();
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(stage).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Prepare this device" }));
		fireEvent.click(
			screen.getByRole("button", { name: "Confirm device preparation" }),
		);
		expect(stage).toHaveBeenCalledExactlyOnceWith(preparation.operationId);
		await screen.findByText(/preparation was recorded/);

		fireEvent.click(screen.getByRole("button", { name: "Review transfer" }));
		const password = await screen.findByLabelText("Current password");
		expect(screen.getByText(/Watch history stays separate/)).toBeVisible();
		expect(
			screen.queryByRole("button", { name: "Commit account transfer" }),
		).toBeNull();
		fireEvent.change(password, { target: { value: "current-password" } });
		fireEvent.click(screen.getByRole("button", { name: "Approve this review" }));
		const commit = await screen.findByRole("button", {
			name: "Commit account transfer",
		});
		expect(password).toHaveValue("");
		expect(commit).toBeDisabled();
		expect(request).toHaveBeenNthCalledWith(
			3,
			source,
			`${path}/operation/approve`,
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({
					reviewId: "review",
					currentPassword: "current-password",
				}),
			}),
		);
		fireEvent.click(screen.getByRole("checkbox"));
		fireEvent.click(commit);
		expect(await screen.findByRole("alert")).toHaveTextContent(
			/Both approvals must be current/,
		);
		expect(commit).toBeEnabled();
		fireEvent.click(commit);
		expect(await screen.findByRole("status")).toHaveTextContent(
			/server completed the transfer/,
		);
		expect(request).toHaveBeenLastCalledWith(
			source,
			`${path}/operation/commit`,
			expect.objectContaining({ body: '{"reviewId":"review"}' }),
		);
	});

	it("lets the destination approve and keeps the source-only commit action hidden", async () => {
		request
			.mockResolvedValueOnce(Response.json({ preparations: [preparation] }))
			.mockResolvedValueOnce(Response.json(review))
			.mockResolvedValueOnce(Response.json({ approved: true }));
		render(<AccountTransfers session={destination} />);
		fireEvent.click(
			await screen.findByRole("button", { name: "Review transfer" }),
		);
		fireEvent.change(await screen.findByLabelText("Current password"), {
			target: { value: "destination-password" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Approve this review" }));
		await screen.findByRole("status");
		expect(
			screen.queryByRole("button", { name: /commit account transfer/i }),
		).toBeNull();
		expect(
			screen.queryByRole("button", { name: /prepare this device/i }),
		).toBeNull();
	});

	it("rejects a plan from another server and never offers an approval form", async () => {
		request
			.mockResolvedValueOnce(Response.json({ preparations: [preparation] }))
			.mockResolvedValueOnce(
				Response.json({ ...review, serverInstanceId: "other" }),
			);
		render(<AccountTransfers session={source} />);
		fireEvent.click(
			await screen.findByRole("button", { name: "Review transfer" }),
		);
		await screen.findByRole("alert");
		expect(screen.queryByLabelText("Current password")).toBeNull();
		await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
	});
});
