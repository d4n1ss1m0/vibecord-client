# Development checkpoint — 2026-12-25

Desktop 0.12.0 was built from `bbf2786` on `release/client-v0.12.0`. The local remote-tracking ref for that release points to the same commit. The client uses REST and WSS 0.11.0 from backend `cf2a173`, with infrastructure pin `03c4930`. Local checkpoint branches are named `checkpoint/vibecord-0.12.0`.

- Chat includes direct conversations, replies, reactions, server emoji and video previews. Profiles support avatars, banners and signatures. Presence adds manual modes, automatic idle and notification suppression in DND.
- The tray keeps calls active when hiding the window. PiP floats a single video track and leaves audio in the main viewer. F8 and Insert support opt-in global microphone toggling. Single letters and digits stay local outside editors.
- Linux artifact `release/VibeCord-0.12.0-x86_64.AppImage` has SHA-256 `0c58fc5a99164d4bb415e138e12d357f35f6855e58f1101491f0ec2d54632046`. The build used the verified Electron 45.8.2 ZIP, the previous 0.8.2 AppImage runtime and PipeWire tools, and a temporary SquashFS packer. Extracted files matched staging. Keep the binary and checksum separately from Git.
- Production build, typecheck and 38 client tests passed. Browser checks used test data and a synthetic video stream. Native Electron launch was blocked by the local sandbox. Windows installer workflow runs on release branch pushes. Its latest result and artifact remain unverified.
- VPS output confirmed backend 0.11.0, migrations 001–009 and HTTP 401 on unauthenticated emoji, direct and status routes. Do not downgrade to a backend without DM authorization against live private messages.
- Next check the Windows installer artifact, then test authenticated DMs and attachments with two accounts, third-party access denial, status changes, tray restore, PiP and global shortcuts on Windows and Linux. See [proposed improvements](IMPROVEMENTS.md).

---

# Development checkpoint — 2026-12-24

Desktop 0.8.2 uses REST and WSS contract 0.8.0 from backend commit 0424622. The local checkpoint branch in each repository is checkpoint/vibecord-0.8.2.

- Admin-created text and voice channels, persistent unread counts, mentions, private attachments, background notifications and the offline roster are implemented.
- Consecutive posts share a heading within five minutes. Chat supports basic Markdown, external links and opt-in image previews. Member cards contain local mute and voice gain up to 200%.
- Linux build at release/VibeCord-0.8.2-x86_64.AppImage has SHA-256 d9097d2ae4111543838c4afbb02951305dc4a655926edc19cfee3ab917fed6de. Windows 0.8.2 remains unbuilt.
- Client build, 25 tests, typecheck, browser profile checks with test data, Go race tests, vet, standalone PostgreSQL migration and counter checks, and Compose validation passed. Full HTTP integration with PostgreSQL still requires CI. Check real devices, live voice levels, uploads and notifications with two accounts after rollout.
- The VPS was last reported running general chat. The new channel list failed to load in the latest screenshot. Verify the deployed backend and proxy before diagnosing the client. The new image is pending. Follow infrastructure/docs/channels-rollout.md in the infrastructure repository.

---

# Development checkpoint — 2026-12-23

## Current versions

- Desktop client: 0.5.13. Contract lock: backend REST 0.5.0.
- Backend: watched-stream presence implemented in commit 466bb10 on the local release/backend-v0.5.0 branch.
- Infrastructure: correct published backend digest pinned in commit bcc8b67 on local fix/backend-published-digest.
- Backend image: ghcr.io/d4n1ss1m0/vibecord-backend@sha256:dd3cb3e08b5e1304dbb6c0509d216be4348e44872eae724e34838e8de8ec96db (commit tag sha-a92507d).
- User confirmed deployment succeeded and users in other voice rooms became visible. Latest production state has not been independently queried.

## Implemented in client

- Community online list on the right and participants beneath each voice room on the left.
- Presence list polling every two seconds, refresh on focus/network recovery, main-process heartbeat and flushing changed state after an in-flight heartbeat.
- Voice input/output selection, processing preferences and output volume.
- Microphone mute stops and unpublishes the microphone track. Opening settings no longer starts a microphone permission stream.
- Per-participant local voice mute and 0–200% gain using LiveKit Web Audio. Preferences are stored per signed-in account on this device.
- Multiple opt-in stream viewers, independent stream audio controls, fullscreen, viewer names and revised stream cards/icons.
- Correct offline indicator CSS and neutral connection indicators when state is unconfirmed.
- Registration checks matching current server requirements and trimming surrounding invite whitespace.

## Audio capture limitations and unfinished work

X11 follows playback nodes tagged with the selected XID and display by default. Application-wide matching is opt-in. On Wayland, the user explicitly selects one playing application before selecting the portal video source. Its windows and tabs can share audio. Automatic per-window attribution remains unresolved on Wayland.

Linux desktop monitor capture can include VibeCord playback and cause echo. Source isolation, microphone leakage reports and sustained playback still require acceptance on actual machines. Audio publications alone do not prove audible or correctly isolated sound.

Windows process-loopback helper source, IPC/AudioWorklet integration and Windows installer Actions workflow are prepared. The helper is not compiled or verified on Windows in this session. It captures the selected window PID and its descendants. Default mode rejects a second visible non-tool window of that PID. Shared-process tabs cannot be separated. It does not automatically find the browser's main process or all independent browser processes. Multiple-window/browser behavior needs Windows acceptance. See native/windows-audio/README.md. Packaging rejects Windows builds without the compiled helper.

## Validation and artifacts

During implementation, npm run build (vue-tsc and Vite), existing node --test tests/*.test.cjs and git diff --check passed at recorded checkpoints. JavaScript syntax checks passed for capture modules. A mocked-track check covered local mute, gain restoration and isolation from stream audio before the 200% change. Tests do not establish native capture behavior. Vite reports a large JS chunk warning.

- Latest built Linux artifact: release/VibeCord-0.5.13-x86_64.AppImage.
- Latest built Windows artifact: release/VibeCord-0.5.8-Setup-x64.exe. It predates native Windows window-audio capture and later updates.
- Newer Windows installers require the Windows installer workflow after these source changes are pushed and merged.
- No sustained six-client media metrics, TURN recovery acceptance or full platform matrix were completed.

## Deployment and operations

Backend main builds a private GHCR image. Infrastructure release manifest is updated with both image digest and commit tag. Merge of releases/backend-image.env triggers the labelled VPS runner. Workflow-only changes require a manual run. Deployment pulls the tag, verifies the pinned digest locally and starts Compose with pulls disabled. The prior failures were caused by transposed digest characters (216eb vs correct 216be).

VPS deployment directory is /opt/vibecord-media-trial. PostgreSQL listens on loopback port 5433; use that port explicitly for psql and pg_dump. The runner is installed as vibecord-runner with Docker access. A pre-0.4.0 PostgreSQL dump was listed successfully by pg_restore during rollout.

There is no password-reset UI or supported admin CLI. A manual VPS reset procedure was provided using Python Argon2id (m=65536,t=3,p=2, 16-byte salt, 32-byte hash), updating the exact username and revoking sessions in one SQL statement. Usernames have no @ prefix. A reset using @hitoki matched zero rows and changed nothing; a later successful reset was not confirmed. Login rate limits are currently in backend memory, eight attempts per 15-minute window. Backend restart clears counters and briefly interrupts API access. Restart execution was not confirmed.

## Next priorities

1. Resolve Wayland selected-window to application attribution without a second picker. Preserve explicit audio intent and avoid guessing an unrelated application.
2. Reproduce microphone/stream audio interaction on both real PCs and measure results.
3. Run Windows CI native compilation and two-machine capture acceptance on Windows 11.
4. Check 200% gain, local mute, output selection, deafen and reconnect together in a live call.
5. Add usable account recovery/admin password reset and clearer login rate-limit feedback.

Messaging, uploads, Soundpad, automatic updates and the complete v1 status/profile/channel-management features remain outside the completed slice. No release push or production deployment is implied by this checkpoint.
