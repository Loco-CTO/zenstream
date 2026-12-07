import { catalogRequest, orchestratorBaseUrl } from "@/lib/catalog";
import type { ViewerCommand, ViewerCommandAck } from "@/lib/media-api";
import type { AuthSession } from "@/lib/session";

type ViewerState = {
	positionSeconds: number;
	durationSeconds?: number;
	paused: boolean;
};

/** Connects the player to its server-side viewer session. */
export function startHlsViewerControl(
	session: AuthSession,
	viewerId: string,
	getState: () => ViewerState,
	applyCommands: (commands: ViewerCommand[]) => Promise<void>,
	onReadyChange?: (ready: boolean) => void,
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
		if (!ready || socket?.readyState !== WebSocket.OPEN) return false;
		socket.send(JSON.stringify({ ...getState(), commandAcks }));
		return true;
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
			let keepaliveTimeout: number | undefined;
			/** Clears the active connection and lets the player resume HTTP heartbeats. */
			const disconnect = (reconnect: boolean) => {
				if (socket !== connection) return;
				socket = undefined;
				window.clearTimeout(connectionTimeout);
				if (ready) {
					ready = false;
					if (!lifetime.signal.aborted) onReadyChange?.(false);
				}
				if (reconnect) scheduleReconnect();
			};
			/** Requires a handshake or a fresh keepalive before this timer expires. */
			const armTimeout = (delay: number) => {
				window.clearTimeout(connectionTimeout);
				connectionTimeout = window.setTimeout(() => {
					disconnect(true);
					connection.close();
				}, delay);
			};
			armTimeout(10_000);
			connection.onclose = (event) => disconnect(event.code !== 1008);
			connection.onmessage = (event) => {
				if (lifetime.signal.aborted || socket !== connection) return;
				let message: {
					type?: string;
					commands?: ViewerCommand[];
					keepaliveIntervalMs?: number;
				};
				try {
					message = JSON.parse(String(event.data));
				} catch {
					return;
				}
				if (message?.type === "ready") {
					const interval = message.keepaliveIntervalMs;
					if (interval && interval >= 1_000 && interval <= 20_000)
						keepaliveTimeout = interval * 2 + 5_000;
					window.clearTimeout(connectionTimeout);
					ready = true;
					retryDelay = 1000;
					sendState();
					onReadyChange?.(true);
				} else if (message?.type === "ping") {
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
				if (ready && keepaliveTimeout) armTimeout(keepaliveTimeout);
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
