# Desktop media trial

This client consumes backend contract 0.5.0. Sign in with an invited account; the first administrator uses the one-time bootstrap invite created by infrastructure. Account sessions stay inside Electron and are encrypted with an OS credential store when available. Linux without a secure desktop keyring keeps the session only in memory. After sign-in the app opens the community overview and reports online members, their voice room and whether they are sharing. LiveKit is connected only after selecting a voice room. The backend must configure the room IDs `lounge` and `games` before room switching is available. Switching obtains a new single-room LiveKit token; it does not place one participant in both rooms.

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

In a voice room, use the sliders button beside a participant in the channel list to change their voice level or mute them locally. Voice levels range from 0 to 200% using the LiveKit Web Audio gain graph. Levels are saved on this device per signed-in account. Stream volume is controlled in its viewer.

Start muted. Enable the microphone, select a screen or window and opt in separately to each friend's broadcast. Muting stops and unpublishes the microphone track. Screen audio has its own publication and stays attached to its viewer. Opening settings lists devices without starting microphone capture. Deafen also mutes the microphone. Undeafen restores the preference. The capture size, FPS and bitrate controls set targets. The measurements show encoder/receiver RTP readings and the selected ICE candidate when reported. Missing values appear as dashes. A published audio track can still be silent. Verify audible output at a second machine with the publisher microphone muted.

Use **Показать экран** to pick an application window or the entire desktop, request system audio and set capture quality. For an entire desktop, Windows uses Electron desktop loopback with `restrictOwnAudio`, which excludes VibeCord playback so viewers do not hear their own voices echoed back. Linux captures the PipeWire output monitor and currently includes VibeCord playback; use isolated window audio or disable system audio to avoid returning voice chat. For a window, Linux first tries the X11 window-to-audio association and then offers playback streams when that association is unavailable. Windows window capture is video-only; choose the entire desktop to include system audio. The live status and warning banner report whether a screen-audio track was actually published.

Linux window audio requires PipeWire, WirePlumber, `pw-dump` and `pw-loopback`. Automatic selection requires a unique playback node labelled by its application with the chosen X11 window ID and display. Wayland portal handles do not provide that mapping to the client. When automatic matching is unavailable, the sharing flow offers available playback streams as a fallback. Start playback first so the stream exists. Some browsers mix multiple tabs into one stream. Each trial route targets the chosen node serial, prohibits fallback and is checked before audio publication. Closing the share or leaving the room releases the temporary route.

For acceptance, play distinguishable sounds in two windows and a second application with the microphone muted. Check that the selected stream alone is audible, including when its player closes, and verify a stop/restart. Repeat using two windows of the same application to check whether it provides separate streams. Test Wayland and X11 separately. Run `node --test tests/window-audio.test.cjs` to check stream selection and graph validation.

The relay-only checkbox in the community overview sets the ICE transport policy for the next join. Validate the selected candidate, connectivity and TLS fallback using the infrastructure trial guide.

## Deferred voice settings

Let each participant see the active microphone and select an available input device. Verify the selection by checking that the other participant hears speech from the chosen microphone. Implementation and the two-way voice retest are deferred while screen sharing is tested.

## Window sharing audio behavior

The sharing dialog combines source type, audio intent and quality. Linux first associates an X11 window with its playback node and falls back to a native list of application playback streams when the OS cannot identify it. Linux desktop audio uses a named PipeWire output monitor. Windows desktop audio uses system loopback with Electron `restrictOwnAudio` to omit VibeCord playback; Windows window audio uses a bundled WASAPI process-loopback helper for the selected window PID and its children. Windows 11 is the supported target. Shared audio processes may include multiple windows or provide silence if the audio process is outside the selected process tree. See native/windows-audio/README.md for build and acceptance instructions. The automatic and fallback routes still need real-session acceptance on Wayland, X11 and Windows. Verify two simultaneous audio sources with the microphone muted; only the selected source should reach viewers.

## Build the standalone packages

On a Linux x86-64 build host, run `npm ci`, `npm run build` and `node --test tests/*.test.cjs`. Use Python 3.11+, NSIS makensis for Windows, and appimagetool with a type-2 x86-64 runtime for Linux. Supply the official Electron ZIP for the platform and the version in package.json. The script checks the archive against the checksums shipped in the locked Electron package and writes the distributable to release/.

```sh
python3 packaging/build.py win32 --origin "$MEDIA_ORIGIN" --electron-zip "$WINDOWS_ELECTRON_ZIP"
python3 packaging/build.py linux --origin "$MEDIA_ORIGIN" --electron-zip "$LINUX_ELECTRON_ZIP" \
  --runtime-file "$APPIMAGE_RUNTIME" --pipewire-prefix "$PIPEWIRE_PREFIX"
```

Set MEDIA_ORIGIN to the public HTTPS origin before building. Only the origin is written to the package. PIPEWIRE_PREFIX points at the extracted usr directory from the Debian pipewire-bin package, with its bin and share/doc directories. For 0.1.1 the build used NSIS 3.11, Debian pipewire-bin 1.4.2-1~bpo12+1 (amd64), appimagetool SHA-256 `e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03` and type-2 runtime SHA-256 `617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`. The trial packages are unsigned.

The stream viewer groups video, stream audio, viewers and fullscreen controls in a single card. Double-click video to toggle fullscreen. Voice amplification and stream volume are independent. Boosting already loud voices can clip.

Linux window sharing now uses the selected playback stream to identify its application by PipeWire application name and binary. All matching playback streams are captured and mixed, with discovery every second for new browser tabs. Different profiles or instances with the same application identity are included. Stop and restart sharing to select a different application. This route needs real-session acceptance across multiple Firefox tabs.

Linux application audio uses playback metadata for the chosen X11 window, or its _NET_WM_PID (via host xprop) and /proc executable. All matching application streams are mixed. There is one video source picker and no second audio picker. Ambiguous or unavailable attribution leaves video without application audio and shows a notice. Wayland portals may not expose the selected application identity. Start playback before sharing.
