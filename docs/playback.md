# Video and audio playback

## Ownership

Video playback is owned by the video player components and `lib/` playback helpers. Audio playback is owned by the album and artist routes plus `components/audio/audio-player-provider.tsx`, whose queue survives navigation between route branches. Keep these state machines separate.

## Audio behavior

The Watch History account preference controls playback reporting, not the active audio stream. Changing it should preserve the current track, position, and playback state.

- Audio routes are `/album/:albumId` and `/artist/:artistId`. The provider owns the selected queue, current entry, and shuffle/repeat pass. The Lyrics tab requests lyrics from the Orchestrator when visible, with NetEase available as a fallback for tracks without embedded or sidecar lyrics.
- Starting a specifically selected queue entry starts it at zero; selecting the current entry resumes it. Preserve the stable queue entry identity when reordering or changing routes. Toggling a track’s favorite does not restart playback or change the current position.
- Keep audio out of the video hero, SyncPlay, and full-screen video player.
- With an audio track selected, Space on the page toggles play/pause without scrolling. Focused controls, editable fields, open dialogs, and the video player keep their own behavior. The letter shortcuts stay scoped to the audio player bar.
- A play request starts audio when its source is assigned, including native HLS on supported browsers. When using hls.js, the player instead waits for the manifest. Adding to the queue alone does not start audio.
- Music Data Saver is off by default and is stored per account in this browser. Turning it on changes only the next music source start. A compatible Orchestrator confirms a suitable direct source or a 128 kbps AAC target over HLS; the target does not include transport overhead. If the server cannot confirm the mode, playback does not silently fall back to Original quality.
- Audio sound preferences are browser-local and stored separately from video sound preferences. They do not belong in Orchestrator account preferences.
- Music artwork colors and artist/release credits use the shared helpers in `lib/music.ts` and the existing authenticated artwork routes.
- Removing the current entry selects its replacement without changing whether playback is playing or paused.
- If source negotiation fails, an explicit Play retries the current entry without rebuilding the queue. A browser gesture restriction still offers Resume for the existing source.

## Video behavior

- Direct Play and HLS share the authenticated viewer WebSocket. The video player reports live state and receives controls there, with an HTTP heartbeat fallback for older servers and unavailable sockets. Continue Watching and SyncPlay room presence remain independent of that connection.

- A successfully completed HLS worker can be played if Orchestrator confirms its playlist exists. Short transcodes need not still be running when the client checks readiness.
- Playback negotiation and media readiness determine whether a source is usable. Preference loading is best-effort and must not prevent playback when it fails or is aborted.
- Attach the active media as soon as the negotiated source is ready. Skip markers and timeline previews load independently and must not restart or delay playback.
- Keep autoplay-next-episode separate from autoplay-browse. The browse setting gates hover previews; it does not authorize automatic episode transitions.
- Preserve the mini-player as a video-only continuation surface. Changes to mini-player persistence or navigation should keep the active source and its negotiated access valid.
- A failed initial video source request or negotiation exposes Retry without leaving the player. Retrying preserves the item, selected tracks, and resume point; it does not automatically repeat a failed negotiation.
- When a personal resume starts an HLS worker partway into a file, hls.js first requests that worker’s starting segment. The video still seeks to the exact saved position, and the full timeline remains available. Native HLS and SyncPlay keep their existing startup behavior.
- **Show diagnostics** in player settings enables this tab only. Startup timings begin with the next video start or retry: negotiation duration, source readiness after negotiation, delivery, and time to the first browser frame callback. Without the callback, the panel labels the first loaded frame separately; that event does not prove presentation. Only the current attempt is held in memory, timings are capped at two minutes, and Hide diagnostics clears them. Nothing is sent to a server.
- **Network-aware Video Auto** is an optional browser-local setting under Settings > Playback. When enabled, a new solo video may start at 480p or 720p if the browser reports a constrained link and Orchestrator advertises the corresponding profile. Unknown or fast estimates keep the normal source decision. This does not measure your connection, infer billing, change quality mid-stream, affect SyncPlay starts, or override manual quality changes. If the suggested profile fails to start, Retry with default quality makes one new start request without the profile.
- While focus is in the video player, press **I** to skip an active intro or **O** to skip an active outro. The skip buttons' tooltips show the keys. Open **Settings → Show keyboard shortcuts** or press **?** to see the shortcuts for markers available on the current video.
- SyncPlay is for video playback. Do not add audio queue state to its protocol.

## Change and verification route

Use the nearest player or audio tests under `test/` as the starting point. Read the relevant provider and helper before changing behavior; update focused tests when the user-visible playback contract changes. Orchestrator owns source negotiation and access contracts.
