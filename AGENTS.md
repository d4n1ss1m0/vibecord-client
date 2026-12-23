# AGENTS.md — Desktop Client

## Role and stack
Independent desktop client repository for a private six-person app; read ../AGENTS.md when present. Electron, Vue 3, TypeScript, Vite, Pinia, Tailwind CSS, shadcn-vue, official LiveKit JavaScript SDK. Windows and Linux. Pin maintained compatible versions and commit the selected package manager lockfile. Use Chromium capture capabilities; verify APIs against installed Electron/LiveKit types rather than assuming support.

```text
electron/
  main/
  preload/
src/
  features/
    auth/
    messaging/
    channels/
    presence/
    voice/
    screen-share/
    soundboard/
  shared/
    api/
    realtime/
    ui/
tests/
docs/
README.md
.env.example
```
Adapt to actual structure. Keep Electron main/preload separate from renderer, typed Vue Composition API, explicit feature boundaries, reusable components without needless abstraction. Provide an original dark UI (not a pixel-for-pixel Discord copy); Russian labels by default.

## Product behavior
- Invite-only sign-in and persistent sessions, profile/avatar, status control including invisible, member list, private community, categories, text/voice channels, admin controls.
- DMs and channel chat with paginated history, unread state, typing, edit/delete own messages, planned replies/reactions, image previews, attachment progress/download and error feedback. No threads. Render untrusted messages as safe text/controlled formatting; no raw HTML.
- Voice: join/leave one voice channel, display active room/participants/speaking, select microphone and output, per-user volume, voice activation, push-to-talk and supported noise suppression.
- Mute stops microphone transmission. Deafen disables incoming voice, stream audio and soundboard audio AND microphone; undeafen restores the preceding microphone mute preference (never unexpectedly unmute). Mute/deafen controls reflect actual state; deafen must apply to new tracks too. Screen-share publishing is independent; keep its system-audio state explicit.
- Show connecting/reconnecting/disconnected states; clean up tracks, listeners, timers, subscriptions and audio devices on switching/unmount/logout. Handle permission denied, unavailable devices and device changes.
- View/share monitor or window with available system audio. Quality presets 720p/1080p and 30/60 FPS; default target 1080p60 at 12 Mbps, configurable up to 20 Mbps, adaptive to bandwidth. Prefer hardware encoding where supported, negotiate codecs (start with H.264 or VP8 and Opus), do not force unsupported settings.
- Users opt in to remote screen subscriptions; allow multiple authorized publishers, fullscreen and independent viewer volume. Unsubscribe when leaving viewer; do not subscribe to every expensive stream automatically. Distinguish intended settings from measured capture/receive resolution, FPS, bitrate, dropped frames and packet loss.
- Test Windows capture/system audio and Linux PipeWire/portal (Wayland/X11 where relevant) separately. If system audio or a capture mode is not exposed, show a clear limitation and investigate platform-specific solutions; don't transmit mic as a substitute or claim 60 FPS without actual stats. Require explicit user choice and show active sharing with stop control.
- Soundpad: load authorized clips, local preview, sound names/icons where supported, hotkeys, per-user opt-out, global/clip volume. Play backend-authorized room events locally with best-effort synchronization using event IDs/timestamps; do not mix into microphone by default. Dedup stale/replayed events, stop audio when room changes, respect deafen and do not play outside room. Support backend limits (defaults 5 MB/10 s per clip).
- Tray, desktop notifications, supported global shortcuts; autostart and secure automatic updates once stable. Wayland global shortcuts and audio routing may be limited. Avoid exposing message contents in notifications without user controls.

## Integration contracts
Consume backend REST and WSS schemas from an explicitly pinned release/commit of contracts/openapi.yaml and contracts/asyncapi.yaml. Generate types or a typed client reproducibly; do not manually edit generated files. No sibling repository dependency in CI, no floating schema refs. Coordinate new fields/commands with backend before changing consumers; document compatible backend versions. Keep UI state separate from server state. Use stable machine-readable errors, cursor pagination, idempotency IDs, dedup event IDs and resync after reconnect rather than relying on event replay.
Connect to LiveKit directly using the backend's authorized room tokens; keep application chat/presence state separate from LiveKit participant/track events, reconcile on reconnect. No API secret embedded in client. Never route media via application WS. Environment config must allow approved API/WSS and LiveKit endpoints; no hardcoded production domains or user credentials. Mocks are for tests/development only, never hidden production behavior.

## Electron security and performance
Enable contextIsolation, disable nodeIntegration, sandbox renderers where compatible. Use narrow typed preload IPC; validate sender, payload and privileges on every handler. Do not expose raw filesystem, shell, IPC or arbitrary network access. Restrict navigations, window creation and external URL protocols; use CSP, secure session storage/OS credential storage for persistent secrets where supported, least-privilege media permissions. Do not let remote content use privileged preload. Avoid logging tokens or personal messages. Handle file downloads with safe destination naming and user-approved paths; no auto-execution. Sign/verify update artifacts where applicable.
Avoid retaining stale tracks, object URLs, large buffers and excessive reactive updates. Keep chat history bounded/virtualized as needed and avoid main-process blocking I/O.

## Workflow and acceptance
Start with minimal Electron/Vue media-room spike connecting to deployed LiveKit via Go token endpoint; test with six users and concurrent voice + one 1080p60 stream with audio. Record actual stats and OS-specific capture limitations. Then auth/foundation, text/presence, voice controls, production screen sharing, attachments/Soundpad, desktop integration and packaging.
Run repository scripts for typecheck, lint, unit tests and production build; add integration/E2E tests for authentication, text events, reconnect/dedup, permission errors, mute/deafen state, device switches, playback opt-out, attachment limits/progress and capture lifecycle. Smoke-test packaged app on Windows and Linux; synthetic tests do not establish native capture support. Test TURN/reconnect on external networks. Update README, config examples and relevant compatibility notes. Report test commands/results and unverified platforms. Ask before changing product scope, security/contract design, publishing releases or deploying.
