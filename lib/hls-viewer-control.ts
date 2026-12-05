import { catalogRequest, orchestratorBaseUrl } from "@/lib/catalog";
import type { ViewerCommand, ViewerCommandAck } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";

type ViewerState = {
	positionSeconds: number;
	durationSeconds?: number;
	paused: boolean;
};

/** Keeps remote viewer control available independently of HLS segment requests. */
export function startHlsViewerControl(
	session: AuthSession,
	viewerId: string,
	getState: () => ViewerState,
	applyCommands: (commands: ViewerCommand[]) => Promise<void>,
) {
	const lifetime = new AbortController();
	let socket: WebSocket | undefined;
	let ready = false;
	let retry: number | undefined;
	let retryDelay = 1000;
	let connectionTimeout: number | undefined;
	let commands = Promise.resolve();

	/** Reports the latest playhead once the server has accepted the connection. */
	const sendState = (commandAcks?: ViewerCommandAck[]) => {
		if (ready && socket?.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify({ ...getState(), commandAcks }));
		}
	};

	/** Retries temporary failures with bounded backoff. */
	function scheduleReconnect() {
		if (lifetime.signal.aborted) return;
		retry = window.setTimeout(connect, retryDelay);
		retryDelay = Math.min(retryDelay * 2, 10_000);
	}

	/** Uses a fresh socket ticket for each connection attempt. */
	async function connect() {
		try {
			const { ticket } = await catalogRequest<{ ticket: string }>(
				session,
				"/api/auth/socket-ticket",
				{ method: "POST", signal: lifetime.signal },
			);
			if (lifetime.signal.aborted) return;
			const url = new URL(orchestratorBaseUrl());
			url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
			url.pathname = `${url.pathname.replace(/\/+$/, "")}/api/ws/playback/viewers/${encodeURIComponent(viewerId)}`;
			url.search = new URLSearchParams({ ticket }).toString();
			const connection = new WebSocket(url);
			socket = connection;
			connectionTimeout = window.setTimeout(() => connection.close(), 10_000);
			connection.onclose = (event) => {
				window.clearTimeout(connectionTimeout);
				ready = false;
				if (event.code !== 1008) scheduleReconnect();
			};
			connection.onmessage = (event) => {
				if (lifetime.signal.aborted || socket !== connection) return;
				let message: { type?: string; commands?: ViewerCommand[] };
				try {
					message = JSON.parse(String(event.data));
				} catch {
					return;
				}
				if (message?.type === "ready") {
					window.clearTimeout(connectionTimeout);
					ready = true;
					retryDelay = 1000;
					sendState();
				} else if (
					message?.type === "commands" &&
					Array.isArray(message.commands)
				) {
					const batch = message.commands;
					commands = commands
						.then(() => applyCommands(batch))
						.catch(() => undefined);
				}
			};
		} catch {
			scheduleReconnect();
		}
	}

	connect();
	return {
		sendState,
		close() {
			lifetime.abort();
			window.clearTimeout(retry);
			window.clearTimeout(connectionTimeout);
			socket?.close();
		},
	};
}
