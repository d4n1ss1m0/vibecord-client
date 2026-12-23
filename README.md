# Desktop media trial

This client consumes backend contract 0.4.0. Sign in with an invited account; the first administrator uses the one-time bootstrap invite created by infrastructure. Account sessions stay inside Electron and are encrypted with an OS credential store when available. Linux without a secure desktop keyring keeps the session only in memory. After sign-in the app opens the community overview and reports online members, their voice room and whether they are sharing. LiveKit is connected only after selecting a voice room. The backend must configure the room IDs `lounge` and `games` before room switching is available. Switching obtains a new single-room LiveKit token; it does not place one participant in both rooms.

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

Start muted. Enable the microphone, select a screen or window and opt in separately to each friend's broadcast. Deafen also mutes the microphone. Undeafen restores the preference. The capture size, FPS and bitrate controls set targets. The measurements show encoder/receiver RTP readings and the selected ICE candidate when reported. Missing values appear as dashes. A published audio track can still be silent. Verify audible output at a second machine with the publisher microphone muted.

Choose Window or Entire screen before opening the OS picker. Desktop loopback (Windows) and output monitors (Linux) are available for full-screen capture. Windows window sharing currently publishes video only. On Linux, grant media permission and refresh output monitors for full-screen audio. Keep the existing output monitor if it works with your desktop.

Linux window audio requires PipeWire, WirePlumber, `pw-dump` and `pw-loopback`. Automatic selection requires a unique playback node labelled by its application with the chosen X11 window ID and display. Wayland portal handles do not provide that mapping to the client. With an unavailable or ambiguous match the video continues silently. The optional manual mode lets the user explicitly choose one playback stream after selecting the window. Start playback first so the stream exists. Some browsers mix multiple tabs into one stream. Each trial route targets the chosen node serial, prohibits fallback and is checked before audio publication. Closing the share or leaving the room releases the temporary route.

For acceptance, play distinguishable sounds in two windows and a second application with the microphone muted. Check that the selected stream alone is audible, including when its player closes, and verify a stop/restart. Repeat using two windows of the same application to check whether it provides separate streams. Test Wayland and X11 separately. Run `node --test tests/window-audio.test.cjs` to check stream selection and graph validation.

The relay-only checkbox in the community overview sets the ICE transport policy for the next join. Validate the selected candidate, connectivity and TLS fallback using the infrastructure trial guide.

## Deferred voice settings

Let each participant see the active microphone and select an available input device. Verify the selection by checking that the other participant hears speech from the chosen microphone. Implementation and the two-way voice retest are deferred while screen sharing is tested.

## Window sharing usability requirement

Make sharing a window with its own audio one action in the usual case. Use the same selection for picture and audio when the association is unambiguous. When the OS cannot identify the matching stream, offer the available choices in the sharing flow, with recognizable application names and a silent option. The user should not need terminal commands or PipeWire node IDs. The whole-desktop mix requires explicit full-screen selection. Acceptance includes two simultaneous audio sources, with only the chosen source audible to the viewer.

## Build the standalone packages

On a Linux x86-64 build host, run `npm ci`, `npm run build` and `node --test tests/*.test.cjs`. Use Python 3.11+, NSIS makensis for Windows, and appimagetool with a type-2 x86-64 runtime for Linux. Supply the official Electron ZIP for the platform and the version in package.json. The script checks the archive against the checksums shipped in the locked Electron package and writes the distributable to release/.

```sh
python3 packaging/build.py win32 --origin "$MEDIA_ORIGIN" --electron-zip "$WINDOWS_ELECTRON_ZIP"
python3 packaging/build.py linux --origin "$MEDIA_ORIGIN" --electron-zip "$LINUX_ELECTRON_ZIP" \
  --runtime-file "$APPIMAGE_RUNTIME" --pipewire-prefix "$PIPEWIRE_PREFIX"
```

Set MEDIA_ORIGIN to the public HTTPS origin before building. Only the origin is written to the package. PIPEWIRE_PREFIX points at the extracted usr directory from the Debian pipewire-bin package, with its bin and share/doc directories. For 0.1.1 the build used NSIS 3.11, Debian pipewire-bin 1.4.2-1~bpo12+1 (amd64), appimagetool SHA-256 `e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03` and type-2 runtime SHA-256 `617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`. The trial packages are unsigned.
