import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalogRequest, orchestratorBaseUrl } from "@/lib/catalog";
import { startHlsViewerControl } from "@/lib/hls-viewer-control";

vi.mock("@/lib/catalog", () => ({
	catalogRequest: vi.fn(),
	orchestratorBaseUrl: vi.fn(),
}));

class TestWebSocket {
	static readonly OPEN = 1;
	static instances: TestWebSocket[] = [];
	readyState = TestWebSocket.OPEN;
	onmessage?: (event: MessageEvent) => void;
	onclose?: (event: CloseEvent) => void;
	send = vi.fn();

	constructor(readonly url: URL) {
		TestWebSocket.instances.push(this);
	}

	emit(data: string) {
		this.onmessage?.(new MessageEvent("message", { data }));
	}

	close(code = 1000) {
		this.readyState = 3;
		this.onclose?.(new CloseEvent("close", { code }));
	}
}

const session = { token: "session", userId: "user", username: "Alex" };
const viewerState = {
	positionSeconds: 51.25,
	durationSeconds: 120,
	paused: true,
};
const readState = () => viewerState;

describe("HLS viewer control", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("WebSocket", TestWebSocket);
		TestWebSocket.instances = [];
		vi
			.mocked(orchestratorBaseUrl)
			.mockReturnValue("https://example.test/server/");
		vi.mocked(catalogRequest).mockResolvedValue({ ticket: "ticket+/=" });
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.resetAllMocks();
	});

	it("authenticates and sends actual state and acknowledgments after readiness", async () => {
		const applyCommands = vi
			.fn<Parameters<typeof startHlsViewerControl>[3]>()
			.mockResolvedValue();
		const control = startHlsViewerControl(
			session,
			"viewer/id",
			readState,
			applyCommands,
		);
		await vi.advanceTimersByTimeAsync(0);
		const [socket] = TestWebSocket.instances;
		expect(socket.url.toString()).toBe(
			"wss://example.test/server/api/ws/playback/viewers/viewer%2Fid?ticket=ticket%2B%2F%3D",
		);
		control.sendState();
		expect(socket.send).not.toHaveBeenCalled();
		socket.emit("invalid JSON");
		socket.emit('{"type":"commands","commands":null}');
		socket.emit('{"type":"ready"}');
		expect(socket.send).toHaveBeenCalledWith(JSON.stringify(viewerState));

		const resume = { id: "resume-1", action: "resume" };
		const pause = { id: "pause-1", action: "pause" };
		applyCommands.mockRejectedValueOnce(
			new Error("player temporarily unavailable"),
		);
		socket.emit(JSON.stringify({ type: "commands", commands: [resume] }));
		socket.emit(JSON.stringify({ type: "commands", commands: [pause] }));
		await vi.advanceTimersByTimeAsync(0);
		expect(applyCommands.mock.calls).toEqual([[[resume]], [[pause]]]);
		const commandAcks = [{ id: pause.id, success: true }];
		control.sendState(commandAcks);
		expect(socket.send).toHaveBeenLastCalledWith(
			JSON.stringify({ ...viewerState, commandAcks }),
		);
		control.close();
		socket.emit(JSON.stringify({ type: "commands", commands: [pause] }));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(applyCommands).toHaveBeenCalledTimes(2);
		expect(TestWebSocket.instances).toHaveLength(1);
	});

	it("retries ticket failures and stalled connections, then stops on policy close", async () => {
		vi.mocked(orchestratorBaseUrl).mockReturnValue("http://example.test");
		vi
			.mocked(catalogRequest)
			.mockRejectedValueOnce(new Error("network unavailable"));
		const control = startHlsViewerControl(session, "viewer", readState, vi.fn());
		await vi.advanceTimersByTimeAsync(999);
		expect(TestWebSocket.instances).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(TestWebSocket.instances[0].url.protocol).toBe("ws:");
		await vi.advanceTimersByTimeAsync(12_000);
		expect(TestWebSocket.instances).toHaveLength(2);
		TestWebSocket.instances[1].close(1008);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(TestWebSocket.instances).toHaveLength(2);
		control.close();
	});

	it("reports state on a ping and falls back when the server goes quiet", async () => {
		const onReadyChange = vi.fn();
		const control = startHlsViewerControl(
			session,
			"viewer",
			readState,
			vi.fn(),
			onReadyChange,
		);
		await vi.advanceTimersByTimeAsync(0);
		const [socket] = TestWebSocket.instances;
		socket.emit('{"type":"ready","keepaliveIntervalMs":15000}');
		await vi.advanceTimersByTimeAsync(15_000);
		socket.emit('{"type":"ping"}');
		expect(socket.send).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(34_999);
		expect(onReadyChange.mock.calls).toEqual([[true]]);
		await vi.advanceTimersByTimeAsync(1_001);
		expect(onReadyChange.mock.calls).toEqual([[true], [false]]);
		expect(TestWebSocket.instances).toHaveLength(2);
		control.close();
	});

	it("aborts a pending ticket without opening a socket", async () => {
		const ticket = Promise.withResolvers<{ ticket: string }>();
		vi.mocked(catalogRequest).mockReturnValueOnce(ticket.promise);
		const control = startHlsViewerControl(session, "viewer", readState, vi.fn());
		control.close();
		ticket.resolve({ ticket: "late-ticket" });
		await vi.advanceTimersByTimeAsync(10_000);
		expect(TestWebSocket.instances).toHaveLength(0);
	});
});
