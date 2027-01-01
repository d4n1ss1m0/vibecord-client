#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <cstring>

// Report the monitor center, plus only the foreground executable basename in games mode.
// No game hooks, window titles, executable paths, or screen capture.
static bool foregroundMonitor(DWORD owner, POINT& center, char* name) {
    HWND window = GetForegroundWindow();
    if (!window || window == GetShellWindow() || window == GetDesktopWindow() ||
        !IsWindowVisible(window) || IsIconic(window)) return false;
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (!pid || pid == owner) return false;
    wchar_t kind[128] = {};
    GetClassNameW(window, kind, 128);
    if (!wcscmp(kind, L"Progman") || !wcscmp(kind, L"WorkerW") || !wcscmp(kind, L"Shell_TrayWnd")) return false;
    MONITORINFO info = {sizeof(MONITORINFO)};
    if (!GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONULL), &info)) return false;
    const RECT& r = info.rcMonitor;
    center = {(r.left+r.right)/2, (r.top+r.bottom)/2};
    if (name) {
        HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        if (!process) return false;
        wchar_t path[32768];
        DWORD length = 32768;
        const BOOL ok = QueryFullProcessImageNameW(process, 0, path, &length);
        CloseHandle(process);
        if (!ok) return false;
        const wchar_t* last = std::wcsrchr(path, L'\\');
        return last && WideCharToMultiByte(CP_UTF8, 0, last+1, -1, name, 1024, nullptr, nullptr) > 0;
    }
    RECT client;
    POINT origin = {};
    if (!GetClientRect(window, &client) || !ClientToScreen(window, &origin)) return false;
    if (origin.x > r.left+2 || origin.y > r.top+2 ||
        origin.x+client.right < r.right-2 || origin.y+client.bottom < r.bottom-2) return false;
    return true;
}

int main(int argc, char** argv) {
    if (argc != 3) return 1;
    const bool games = std::strcmp(argv[2], "games")==0;
    const DWORD owner = std::strtoul(argv[1], nullptr, 10);
    if (!owner) return 1;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, owner);
    if (!parent) return 1;
    do {
        POINT p;
        char name[1024] = {};
        if (foregroundMonitor(owner,p,games ? name : nullptr))
            std::printf("%ld %ld%s%s\n",p.x,p.y,games ? " " : "",name);
        else std::puts("-");
        if (std::fflush(stdout) != 0) break;
    } while (WaitForSingleObject(parent, 600) == WAIT_TIMEOUT);
    CloseHandle(parent);
    return 0;
}
