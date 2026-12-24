# Windows application audio

Targets Windows 11 x64. Maps the selected desktopCapturer window handle to a PID and captures that process tree using WASAPI process loopback. PCM16 stereo at 48 kHz is sent through a private pipe, bounded IPC batches and an AudioWorklet into the LiveKit ScreenShareAudio publication. No virtual audio driver is required.

The helper accepts HWND, parent PID and window or application mode. Window mode rejects other visible non-tool windows owned by the same PID and rechecks during capture. Windows can share audio processes between windows. Capture can include multiple windows of one app, or be silent if the audio process is outside the selected tree. There is no microphone or system mix fallback.

## Build

Use Actions > Windows installer > Run workflow on main. Set the HTTPS origin and download VibeCord-Windows-x64 from the completed run's Artifacts. Extract the ZIP and run the Setup installer. The workflow compiles and bundles the helper. Packaging refuses a Windows installer without it.

For local development install Node matching package.json, Python 3.12+, CMake and Visual Studio 2022 Build Tools with Desktop development with C++ and Windows SDK 10.0.20348 or newer. From the client checkout in PowerShell:

```powershell
npm ci
cmake -S native/windows-audio -B native/windows-audio/build -A x64
cmake --build native/windows-audio/build --config Release
New-Item -ItemType Directory -Force electron/bin
Copy-Item native/windows-audio/build/Release/vibecord-window-audio.exe electron/bin/
npm run build
$env:MEDIA_ORIGIN = "https://vibe.musiq.su"
npm start
```

## Acceptance

Use Windows 11 as publisher and a second computer with headphones as viewer.

1. Play distinguishable audio in two unrelated apps, for example browser and VLC.
2. Share a window of one app with audio enabled and VibeCord microphone off.
3. Confirm only the selected app is heard. Speak into the microphone and verify speech is absent.
4. Toggle microphone and confirm stream audio continues.
5. Restart sharing with audio disabled and confirm silence.
6. Close the captured app, stop sharing, disconnect and reconnect. Verify old audio does not resume.
7. Test multiple browser windows and record shared-process behavior. If an app is silent, record app and version.

The native helper has not yet been compiled or run on Windows. The workflow must pass and this real-machine acceptance must be completed before claiming Windows audio routing works.
