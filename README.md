# Desktop media trial

This client consumes backend contract 1.1.0. Sign in with an invited account; the first administrator uses the one-time bootstrap invite created by infrastructure. Account sessions stay inside Electron and are encrypted with an OS credential store when available. Linux without a secure desktop keyring keeps the session only in memory. After a temporary network or keyring failure, the client retries restoration while the login form is untouched. **Повторить вход без пароля** retries manually. If a password login succeeds while storage is locked, unlock GNOME Keyring or KWallet and click **Сохранить сессию** in the warning before quitting. No plaintext fallback is used. Logout or an HTTP 401 during session validation clears the local token. After sign-in the app opens the community overview and reports online members, their voice room, sharing state, and whether their microphone or headphones are off. LiveKit is connected only after selecting a voice room. Room names and IDs come from the server. Switching obtains a new single-room LiveKit token; it does not place one participant in both rooms.

On Hyprland, VibeCord selects `--password-store=gnome-libsecret` before Electron starts unless you explicitly select a password store. This requires a working Secret Service provider on the user session bus (for example, an unlocked GNOME Keyring). Check it from the same desktop session with `busctl --user get-property org.freedesktop.secrets /org/freedesktop/secrets/aliases/default org.freedesktop.Secret.Collection Locked`. Expect `b false` for an unlocked default collection. After setting up a provider, fully quit and restart VibeCord, sign in, then quit via the tray and reopen to verify persistence. Signing out explicitly clears the session.

## Install the desktop build

The x64 Windows installer installs VibeCord for the current user, creates a Start menu shortcut and registers an uninstaller. On x86-64 Linux, make the AppImage executable and open it from your desktop. Both packages include Electron and the configured HTTPS server origin. Sign in with the username and password created from an invite. Development tools and the source checkout are only required on the build machine.

Linux requires a graphical desktop with the system libraries supported by Electron, working user namespaces for the Chromium sandbox and a working audio session. The AppImage includes fallback PipeWire command-line tools for isolated window audio. AppImage mounting requires FUSE; the runtime also supports `--appimage-extract-and-run` on hosts without FUSE.

## Development

Install Node 24.12+ or 26 and npm. From this checkout run:

```sh
npm ci
npm run build
MEDIA_ORIGIN=https://media.example.org npm start
```

On Windows PowerShell, set `$env:MEDIA_ORIGIN = "https://media.example.org"` then run `npm start`. Substitute the deployment hostname. The renderer consumes the API contract identified by contract.lock. The main process accepts account credentials only from the bundled top-level page and sends them to the configured HTTPS origin. Session tokens never enter the renderer and are persisted only through Electron safeStorage when its OS-backed store is available. The SFU uses WSS on that same host.

Click a member in the voice channel list or the right roster to open their profile. The card shows live presence, voice room and audio state. Use it to mention them in chat, change their voice level or mute them locally. Click outside or press Escape to close. Voice levels range from 0 to 200% using the LiveKit Web Audio gain graph. Levels are saved on this device per signed-in account. Stream volume is controlled in its viewer.

The first voice join is muted. Subsequent joins restore the last microphone choice for this account on this device, including after an app restart. Leaving while deafened keeps the next join muted. Starting the app alone never activates the microphone. If capture fails, you stay connected as a listener. Select a screen or window and opt in separately to each friend's broadcast. Muting stops and unpublishes the microphone track. Screen audio has its own publication and stays attached to its viewer. Opening settings lists devices without starting microphone capture. Deafen also mutes the microphone. Undeafen restores the preference. The capture size, FPS and bitrate controls set targets. The measurements show encoder/receiver RTP readings and the selected ICE candidate when reported. Missing values appear as dashes. A published audio track can still be silent. Verify audible output at a second machine with the publisher microphone muted.

Use **Показать экран** to pick an application window or the entire desktop, request system audio and set capture quality. For an entire desktop, Windows uses Electron desktop loopback with `restrictOwnAudio`, which excludes VibeCord playback so viewers do not hear their own voices echoed back. Linux captures the PipeWire output monitor and currently includes VibeCord playback; use isolated window audio or disable system audio to avoid returning voice chat.

Linux requires PipeWire, WirePlumber, `pw-dump` and `pw-loopback` for window audio. No window mode falls back to the microphone or output monitor.

For acceptance, play distinguishable sounds in two windows and a second application with the microphone muted. Check that the selected stream alone is audible, including when its player closes, and verify a stop/restart. Repeat using two windows of the same application to check whether it provides separate streams. Test Wayland and X11 separately. Run `node --test tests/window-audio.test.cjs` to check stream selection and graph validation.

The relay-only checkbox in the community overview sets the ICE transport policy for the next join. Validate the selected candidate, connectivity and TLS fallback using the infrastructure trial guide.

## Deferred voice settings

Let each participant see the active microphone and select an available input device. Verify the selection by checking that the other participant hears speech from the chosen microphone. Implementation and the two-way voice retest are deferred while screen sharing is tested.

## Window sharing audio behavior

Choose **Окно** and then **Выбрать окно**. Quality options are collapsed by default. Audio is separate from the microphone and the local preview is silent.

- X11 automatically follows all playback nodes with the selected XID and display. Missing metadata means silence, even if the application is audible. The route is checked periodically and can attach after playback starts. Optional **Звук всего приложения** groups by application name and binary, using xprop for attribution if necessary.
- Wayland portal handles do not reliably identify an audio owner. With sound enabled, start playback and select the application once before picking the video source. The list groups playback streams by name and binary. Every matching window and tab may be audible, including newly started ones. The selected app is independent of the portal video choice. Disable audio to share video alone.
- Windows 11 uses the packaged WASAPI helper. The default checks for additional visible non-tool windows owned by the selected PID and stops audio when detected. The optional application mode permits them. Process-tree audio may include tabs, subprocesses or background playback. It cannot guarantee per-window separation. Rebuild the helper with this version of the client.

## Build the standalone packages

The desktop icons live in `packaging/`. Use `vibecord.png` for windows, notifications and AppImage, `vibecord-tray.png` for the system tray and `vibecord.ico` for the Windows executable, installer and shortcuts.

On a Linux x86-64 build host, run `npm ci`, `npm run build` and `node --test tests/*.test.cjs`. Use Python 3.11+, NSIS makensis and [rcedit 2.0.0](https://github.com/electron/rcedit/releases/tag/v2.0.0) for Windows (set RCEDIT to the executable or a Wine wrapper when cross-building), and appimagetool with a type-2 x86-64 runtime for Linux. Supply the official Electron ZIP for the platform and the version in package.json. The script checks the archive against the checksums shipped in the locked Electron package and writes the distributable to release/.

```sh
python3 packaging/build.py win32 --origin "$MEDIA_ORIGIN" --electron-zip "$WINDOWS_ELECTRON_ZIP"
python3 packaging/build.py linux --origin "$MEDIA_ORIGIN" --electron-zip "$LINUX_ELECTRON_ZIP" \
  --runtime-file "$APPIMAGE_RUNTIME" --pipewire-prefix "$PIPEWIRE_PREFIX"
```

Set MEDIA_ORIGIN to the public HTTPS origin before building. Only the origin is written to the package. PIPEWIRE_PREFIX points at the extracted usr directory from the Debian pipewire-bin package, with its bin and share/doc directories. For 0.1.1 the build used NSIS 3.11, Debian pipewire-bin 1.4.2-1~bpo12+1 (amd64), appimagetool SHA-256 `e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03` and type-2 runtime SHA-256 `617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`. The trial packages are unsigned.

In fullscreen, move the pointer to reveal the call controls at the bottom center. You can mute, deafen, start or stop your own share and leave the room without first exiting fullscreen. Stream volume stays separate.

The stream viewer groups video, stream audio, viewers and fullscreen controls in a single card. Click the eye count in the video header to see viewers, including on your own preview. The sidebar also shows the count when your preview is hidden. Counts reflect visible members reporting that stream in the same room through presence. Invisible accounts and clients that omit viewer metadata are not counted. Double-click video to toggle fullscreen. Voice amplification and stream volume are independent. Boosting already loud voices can clip.



### Local screen preview

Starting a share opens a silent preview of the published video. Use the screen row under «Трансляции» to hide or reopen it, or double-click the video for fullscreen. Closing the preview leaves the broadcast running. The monitor button in the call controls stops the broadcast. The preview uses only the local video track, consumes no additional subscription and does not count as a viewer. Sharing the display containing VibeCord can show a recursive image.

Voice tiles use a dark tint sampled locally from the visible avatar on image load. Initials keep the default tile colors. The call toolbar holds microphone, deafen, screen sharing and disconnect controls. The people icon in the header toggles the community roster. During playback the voice tiles remain below the streams. Hover over the video or focus a player control with Tab to show the overlay.

### Voice feedback

The profile and call toolbar share microphone and headphone controls. Green outlines follow local and received microphone levels sampled every 25 ms, with a 160 ms hold and a 120 ms fade. The analyser taps existing tracks without requesting microphone access or playing audio. LiveKit speaker state is used when analysis is unavailable. Screen-share audio is excluded from the analyser. Local microphone, headphone and connection cues use the selected output and can be disabled under **Настройки → Уведомления**. They are never published as a voice track. Desktop loopback can still pick up local playback. The WAV files in `public/sounds` come from the supplied voice-chat-sfx-v2 pack. The notification panel previews all nine cues, including the message cue used for direct mentions. Voice room joins, departures and screen-share start/stop events use separate sounds.

### Watching multiple shares

Select each publisher under **Трансляции** or click **Смотреть все** to subscribe to all current remote shares in the room. Future shares still require selection. Each viewer keeps its own volume, mute and fullscreen controls. Close one viewer to unsubscribe from that share alone. The silent local preview is independent. The grid adapts to the available space for up to six tiles, including the preview. Concurrent subscriptions increase network and decode load.

### Microphone processing

In **Голос и звук**, WebRTC noise suppression and echo cancellation default to on. Automatic gain defaults to off to avoid raising background noise during pauses. Check the warning below the switches with the microphone active if the OS does not confirm the requested settings. These controls apply on the sender and do not process shared application audio.

**Активация по голосу** is opt-in. The mono gate opens at the saved RMS threshold (−70 to −12 dBFS, default −48), holds down to 6 dB below that level and fades out over 40 ms after 180 ms of quiet. It cannot remove noise mixed with speech. Test with quiet words, pauses, mute/unmute and an input switch. Disable it if soft syllables disappear.

**Проверить микрофон** starts a separate local capture with the selected input and processing. The meter shows pre-gate RMS and playback follows the gate and selected output. Wear headphones. A live call mic stays live, so mute it first for a private test. Closing settings, hiding the app or changing devices ends the test.

### Call diagnostics

Click the signal bars in the voice panel. LiveKit supplies the connection rating. While open, the panel samples WebRTC about once a second using the pinned SDK’s transport manager. It shows the highest selected-pair RTT to the SFU, highest incoming jitter, cumulative inbound loss across current streams, highest recent outbound loss fraction reported by the peer, transport payload rates and available video dimensions/FPS. Missing reports display a dash. Recheck transport access when upgrading LiveKit.

### Settings and microphone shortcut

Open **Настройки** next to your profile. **Голос и звук** manages the input, output, voice volume and microphone processing. Devices refresh when the list changes. **Уведомления** controls local cues and offers a playback check.

In **Горячие клавиши**, press one physical key or combine it with Ctrl, Alt, Shift or Super. Supported keys include letters, digits, punctuation, F1–F24, navigation, media and numpad keys. Num − and the regular minus are distinct, as are numpad and number-row digits. Re-record a previously saved number-row shortcut to target the numpad. Numpad Enter and Enter share a binding. Esc cancels recording. Use **Назначить Esc** during recording to bind it. Standalone modifiers are not accelerators.

Ctrl+Shift+M toggles the microphone unless deafened or busy. Ctrl+Shift+D toggles deafen and restores the previous microphone preference on return. Both bindings and background switches persist independently on this device. Enable **Работать в фоне** for each action that should work in another app during calls. Single keys can be intercepted system-wide, including while typing in other apps. Printable keys pause in focused VibeCord editors and register again when the window loses focus. The settings panel shows registration failure and the last input path. Reserved shortcuts, Num Lock and Wayland compositor or portal support may affect delivery.

### Desktop controls (0.12.0)

Chat hides the central call toolbar while keeping the sidebar voice controls available. Click a recognized @mention to open the member card. Messages containing only Unicode or server emoji use a larger size.

**Настройки → Автозапуск** controls per-user launch at desktop login. It is off by default. Automatic launches start hidden unless tray setup fails. A manual launch opens the window as usual. The Windows installer build uses the current user's login items. If registration creates no entry, the client can use VibeCord-autostart.lnk in the user's Startup folder. A disabled registry entry does not trigger this fallback. On Linux the client creates a managed `vibecord.desktop` in the XDG autostart directory pointing to the AppImage or extracted AppRun. Disable it before moving or removing the application, then enable it from the new location. Linux development mode uses the checkout's Electron binary and configured HTTPS origin. No session credentials are included in startup entries.

Minimizing uses the desktop’s normal taskbar and Alt+Tab behavior. Closing the main window hides it in the tray without a confirmation dialog when a tray is available. Hiding keeps the current voice, microphone, sharing and viewing state. Reopen through the tray or by launching the same app profile again. Use **Выйти из VibeCord** in the tray menu to quit. If tray creation fails the close button exits normally. On Linux, VibeCord checks for a registered StatusNotifier host using gdbus at hidden startup and before hiding. Without a confirmed host, autostart shows the window, minimize keeps it on the taskbar and close quits. GNOME may require an AppIndicator extension. Launching VibeCord again restores a hidden window even after the panel goes away.

Use **Картинка в картинке** next to fullscreen to float a shared screen or local preview. The resizable window reuses the active video track and leaves audio in the main viewer. Choosing a different broadcast replaces the floating video. Double-click the video or use the fullscreen button in the frameless window. Escape exits fullscreen first, then closes the floating window without unsubscribing. Viewer controls hide after two seconds of inactivity or immediately on blur. Ending the stream, closing the viewer or leaving the call closes its floating window. Always-on-top behavior depends on the window manager.

To check on Windows and Linux, join a test room, assign F8, check mute once per press with the app focused and hidden, and verify that leaving releases the binding. Test Alt+2 and a single M while typing. Switch between two PiP sources, verify silent local preview, remote volume and deafen, hide and restore the app, then exit via tray.

### Shared channels

Select **# общий** with or without joining voice. Switching views keeps voice and existing stream subscriptions active. Press Enter to send, Shift+Enter for a line break. Type @ and search by nickname or username. Use arrows and Tab or Enter to complete, or click a name in the roster or chat. Mentions use the account login. A highlighted row, unread badge and optional message sound identify incoming mentions. Old history does not play sounds. Read position follows your account across devices. A focused channel at the bottom advances its cursor. Scrolling up pauses automatic following. Use **К последним** to resume. When testing history, check that loading older pages or an image above the viewport keeps the same message in view. Administrators can use + beside each section to create channels. The right roster includes offline accounts.

The main process holds credentials, obtains short-lived WebSocket tickets, and fetches authenticated pages after change notifications. A periodic REST refresh catches missed events. Sending the same unchanged draft after a network error reuses its client UUID. Deploy backend 0.8.0 and update the proxy before upgrading clients. Desktop notifications show the sender, channel or DM and a short message or attachment preview by default. Clicking opens the conversation. Disable **Показывать автора и текст** in **Настройки → Уведомления** to keep notifications generic, including on the lock screen. With previews disabled no extra message lookup is made.

Paste, drop or pick up to ten files (100 MiB combined). Review local thumbnails above the composer, click to zoom, or remove individual files before sending. With backend 0.18.0 one send creates a single message with a shared caption, reply and reactions. Photos appear in a grid and each attachment opens independently. On failure the full selection stays in the draft. Older clients display only the first file. PNG, JPEG, GIF and WebP files up to 16 MiB preview inline without file labels. Hover the image or focus its save button with Tab to download it. The first direct HTTPS image link per message (GIF, PNG, JPEG or WebP) previews only after a click. The external host can see the viewer’s IP address. Downloads require selecting a new filename if the destination exists.

### Attachment playback

Press play on an audio or video attachment in a conversation or in the gallery's Files tab. The player uses native controls for seeking, volume and video fullscreen. Only one attachment plays at a time. Closing the player or leaving its conversation stops playback. Use the download button if the recording uses an unsupported codec.

The main process issues a temporary media URL and forwards byte ranges to the authenticated file endpoint. The URL expires when playback is closed, replaced or the session ends. The reverse proxy must preserve Range and Content-Range for seeking.

### Editing, deletion and typing (contract 0.12.0)

Hover your own message to edit it or confirm deletion for everyone. Enter saves, Shift+Enter inserts a newline, Escape cancels. An edited message carries a timestamp and deleted messages retain a placeholder for replies. Attachment downloads are blocked after deletion. Both shared chats and DMs support typing indicators. No draft content leaves the composer before sending. Indicators expire after six seconds without an update. These actions require a server advertising message_version.

### Chat formatting (desktop 0.8.1)

Adjacent messages from the same account in one channel share a heading when the gap is at most five minutes and the local calendar date is unchanged. Hover a continuation to see its time. This also applies to existing history. Individual message IDs and unread counts are unchanged.

Use **bold**, *italic*, ~~strikethrough~~, double underscores for underline, backticks for inline code and triple backticks for code blocks. Raw HTML stays plain text. HTTP, HTTPS and www links open in the system browser. Markdown links display the destination host alongside the label. Arbitrary web pages are never fetched automatically. No additional backend migration is needed for formatting.

### Voice mute indicators

Members who are in a voice room show microphone-off and headphones-off icons in the room list and online roster. Their state is sent through the authenticated presence heartbeat and refreshed immediately after a local toggle.

### Profile editor (0.9.0)

Click your avatar in the bottom left, choose Мой профиль in settings or edit from your own member card. Select a static PNG, WebP or JPEG up to 10 MiB and 32 megapixels, adjust the crop, then save. Names and signatures are visible to all community members. Login and mentions keep using the original username. The profile editor requires REST 0.9.0.

### Emoji, reactions and replies (0.10.0)

Use the smile button to insert Unicode or server emoji at the caret. The picker and upload form identify the text channel’s server. Each server can assign its own image to the same shortcode for messages and reactions. Direct messages keep using the home catalog. Admins can add PNG, JPEG or WebP images up to 5 MiB. The client fits them into static transparent 64×64 PNGs. Type a registered name between colons (for example `:cat:`) to use it inline. Hover a message or tab to its actions to react or reply. Click a reaction to toggle it, hover to see names, or click a quote to jump to the original. Escape cancels a pending reply. Replies do not automatically ping the author.

With backend 0.17.0, server administrators can also upload a local animated GIF under **Эмодзи → + Добавить → Выбрать файл эмодзи**. The client decodes up to 16 MiB, 10 seconds, 500 frames and 100 million cumulative source pixels, then previews up to 24 frames at 64×64. A single-frame GIF becomes a static emoji. Only resized frames are uploaded. The catalog supplies animated PNGs to the picker, messages and reactions. Older clients receive still images.

### Video link previews

The first supported public video link among the first 32 links in a message gets a clickable card near the viewport. YouTube (including Shorts, live and youtu.be), Vimeo and Dailymotion open in the system browser at the original URL. The desktop client automatically requests oEmbed metadata and an optional cover from fixed provider and CDN hosts. These hosts see the viewer IP and the public video ID. No chat credentials, provider cookies, tracking parameters or message text are sent. The client ignores remote HTML, rejects redirects and caches up to 32 results in memory. An unavailable preview leaves the link usable. No server update is required for cards.

### Direct messages and presence (0.11.1)

Use backend 0.11.1 for viewer lists and DMs with registration-issued account IDs. If a 0.11.0 server rejects watched IDs, the desktop client retries without viewer metadata, preserving voice and online status. It retries the complete list after one minute.

Click another member, including an offline member, and choose **Написать сообщение**. Use the home icon above the servers to reopen **Личные сообщения**. Its badge counts unread DMs. Drag either sidebar edge to resize it, or double-click to reset. Widths persist locally. The call panel above the profile also lets you start or stop sharing and disconnect while reading chat. Each dialog has its own draft, history, unread count, attachments, replies and reactions. Switching channels keeps pending sends with their draft during the session. Retries reuse the same client UUID, and history can confirm delivery after a timeout. Server-side access is limited to the pair. Server operators with database access can read messages.

Click your name at the bottom left to set a saved status. Online automatically switches to idle after five minutes without system input on all active sessions, subject to OS idle reporting and the 15-second heartbeat. Manual idle stays until changed. DND suppresses chat sounds and desktop alerts while unread counts continue. Invisible appears offline in the roster. Joining voice still exposes your presence to participants in that call. See [proposed improvements](docs/IMPROVEMENTS.md).

### Windows release branches

A push to `release/client-v*` triggers **Windows installer** for the configured trial origin. The workflow compiles the native window audio helper, runs tests, verifies the Electron ZIP, and uploads the NSIS installer as **VibeCord-Windows-x64**. Manual dispatch accepts a custom HTTPS origin. Pull requests run compilation and tests only.

## Private servers

The left rail appears with API 0.13.0. Use **+** to create a server or redeem a server invitation after signing in. The shared home server contains every registered account. Click a server name to manage its appearance, issue invitations, view local roles or mute its notifications on this device. Owners can delegate admin rights. Only global account admins display the Developer badge. Category labels group channels by kind. Switching text channels across servers keeps the active LiveKit room until you explicitly join another voice channel or leave. DMs remain account-wide and use the home emoji palette.

### Chat image viewer

Right-click a loaded attachment or external preview in chat, the gallery or the enlarged viewer and choose **Копировать изображение**. Electron copies the image to the system clipboard without fetching the URL again. Paste with Ctrl+V. For animated GIFs use the save button to keep the animation.

Click an inline attachment or an approved external image preview to fit it to the window. Click a detail to zoom 2.5× and drag to pan. A further click restores the fitted view. The wheel and buttons allow up to 6×. Escape, the close button and the backdrop dismiss the viewer. External previews still require an explicit load action. Attachments above the existing 16 MiB inline limit remain download-only.

### Chat media gallery

The gallery button in the chat header opens the current channel or DM history, newest first. Pictures and GIF attachments have separate grids. Other attachments appear under Files. Links, including direct image URLs, use the chat parser and open externally on request. The gallery never fetches external previews. Supported image attachments up to 16 MiB use the in-app viewer. Larger or unsupported images remain downloadable.

On pre-0.14 servers, browsing scans up to four history pages per action. Search matches all words across the author, username, caption, filename or link, ignoring case. The optional date uses the local calendar day. Filters persist across tabs. On older servers, filtered searches scan up to 20 pages per action and stop once past the selected day. Results are shared across tabs until the gallery closes. Use the load button to continue through older messages. Reopen to include newly sent messages. On 0.14 and above, the gallery requests filtered pages directly from the search endpoint.

### Message search

Use the magnifier in the chat header. The default scope is the current server's text channels or just the current DM. Select a channel, author, media type and local date range or combine up to 20 words with `от:@alice`, `в:"общий чат"`, `с:25.12.2026`, `до:26.12.2026`, `есть:картинка` (also GIF, ссылка, файл). Both calendar dates are inclusive. Inline filters override the corresponding controls. Select a result to open its channel and highlight it. Requires API 0.14.0.

### Developer panel (0.15.0)

Global admins can open **Настройки → Developer** for aggregate activity, attachment quota, database size, free space, account invitation generation, server metadata and active sessions. Account controls include login timer reset, individual or bulk session revocation, suspension, reactivation and setting a replacement password. The latter three require the global admin's own password. Use a private channel to deliver a replacement password. Closing the panel clears the inputs. No credentials or invitation codes are saved by the panel.

A single versioned announcement is distributed through channel sync, normally within 15 seconds. Users can dismiss it for the current client session. Older clients do not display it.

### Favorite GIFs

Use GIF next to the emoji button or star a GIF in chat. API 0.16.0 stores up to 200 private favorites per account (direct HTTPS .gif links and files up to 16 MiB). The client syncs on login and picker open. Existing device favorites are imported automatically, including local files. Each local entry is retired only after server confirmation. Sign in on each device that has old favorites. API 0.15.x keeps device-only storage until upgraded.

Opening the picker loads external previews from their original hosts, which see your IP. Files are fetched with authentication as they enter view. Sending reuses the saved file or posts the original link and preserves your draft. Removing a favorite leaves sent messages intact.

## Signed desktop updates (0.16.0+)

Install 0.16.0 manually once. Packaged Windows x64 and Linux x64 AppImage clients check the configured HTTPS origin at /updates/{platform}-x64.json after startup and every six hours. **Настройки → Обновления** also checks on demand. A newer release downloads automatically into the per-user cache. Installation requires a click outside a call. No authentication data is sent. Extracted Linux builds and development launches require manual upgrades.

The Electron main process verifies the exact UTF-8 payload with the bundled Ed25519 public key, checks origin, platform, numeric version and filename, and verifies the size (up to 512 MiB) and SHA-256 before installation. Windows runs the per-user installer with /S /VibeUpdate after exit. On Linux, save the download as VibeCord.AppImage. Updates keep this local filename and store a rollback copy with suffix .previous-<old version>. The updater migrates legacy VibeCord-X.Y.Z-x86_64.AppImage names once, updating enabled managed autostart and leaving a symlink for existing shortcuts. Custom names stay unchanged. Keep the AppImage directory writable and on a filesystem with hard link support.

Keep electron/update-public.pem in source control. Back up the private signing key offline. The default private path is ../.vibecord-signing/release.pem relative to the repository. Override it with VIBECORD_SIGNING_KEY outside the checkout. Never put it in CI artifacts, the client, the server or Git. A new trust root requires a manual bootstrap. Only a new independent deployment without a key pair should run `node packaging/sign-update.cjs init`.

Bump package.json and package-lock.json before every release. Build from the trusted checkout and place both platform artifacts in release/. Sign locally with `node packaging/sign-update.cjs linux-x64 https://vibe.musiq.su` or substitute win32-x64. The infrastructure runbook docs/desktop-updates.md covers HTTPS setup and the combined signing and SSH publication helper. This signature authenticates client updates. It does not provide Windows Authenticode signing for a manual installation.

### Automated packages

The windows.yml workflow also builds VibeCord-Linux-x64 on pushes to main or a client release branch and on manual runs. The local release operator downloads both artifacts from the same successful main run. Signing and SSH publication remain local. The Linux job verifies the AppImage tool against the pinned checksum before running it and uses its embedded type-2 runtime. If the upstream continuous asset changes, review the new tool and update the pin before retrying. Never skip checksum verification.

### Voice moves (contract 0.18.0)

Drag another visible participant from the voice list onto another voice channel on the same server. Server owners, delegated admins and global admins who belong to that server can move members. Both clients need the update. Migration 016 adds session fields for a per-join UUID and a 15-second pending destination. The receiving client checks its presence list every two seconds, obtains a room-scoped token before leaving and joins muted with sharing stopped. Deafen stays on if previously enabled. This is a cooperative move, not a forced LiveKit transfer. Offline, invisible and legacy sessions cannot be moved. Check the roster for arrival.

### Voice channel duration (contract 0.18.0)

The green timer beside an occupied voice channel shows M:SS or H:MM:SS. Hover for the participant count. Migration 017 shares the first heartbeat time across active sessions in that room. The timer survives the first participant leaving and resets after the last participant leaves. A lost connection can keep a session active for up to 45 seconds. Before the first presence response, or on an older backend, the client can only time the locally observed call.

### Soundpad (contract 1.0.0)

In a voice call, open the waveform button. Upload authorized audio up to 5 MiB and ten seconds. The client converts to mono 24 kHz PCM. Headphones preview locally. Click a tile or press 1–9 while the panel is open to play in the channel. The server allows ten quick taps and refills one per second. Reopen or refresh to see other members’ uploads.

Listening defaults to 60%. Master mute, sender levels and clip levels persist locally per account. Zero silences a sender or clip independently of speech. Deafen, leaving or changing rooms stops playback. Clips load on demand and remain in memory for the call. Keep system clocks synchronized as events expire after five seconds.

### Server mentions (contract 1.0.0)

Type `@everyone` in a server text channel or select **Все участники сервера** from the mention menu. The tag uses normal mention alerts and unread counts. Server mute, notification preferences and Do Not Disturb still apply. DMs do not broadcast.

### Voice invitations (contract 1.0.0)

While in voice, open another server member’s profile and click **Пригласить в «…»**. A private message names your active room and server, even when browsing another server. The recipient clicks **Присоединиться** to enter or switch calls. The button is disabled for inaccessible rooms and the current room. Switching ends the previous call and any active screen share.

### Message forwarding and game overlay

Choose **Переслать** on a message, search for a person or channel and confirm the destination. The server (contract 1.1.0, migration 021) copies the text, original nickname and timestamp, and the complete album. Deleting the original leaves the copy in place. Voice invitations cannot be forwarded. Forwarding does not trigger mentions.

**Настройки → Оверлей** is off by default. Choose a corner and preview it for seven seconds. During calls the click-through window shows the room, microphone/deafen state and up to six active speakers. Settings and game names stay local per account. Fullscreen detection also matches video players. For windowed games or to exclude browsers, enter up to 32 comma-separated executable basenames on Windows or window classes on Linux. Matching is exact and case-insensitive.

Windows builds require both CMake executables from native/windows-audio in electron/bin. The foreground helper reports the monitor center and, only in selected-games mode, the executable basename. X11 requires xprop (WM_CLASS). Hyprland uses hyprctl (activewindow class). Linux positions the overlay on the pointer's display. Other Wayland sessions can try always-on during calls. The compositor controls placement and stacking. Prefer borderless games since exclusive fullscreen may hide the overlay. No process injection or capture is used. Sharing a whole monitor may expose the overlay.
