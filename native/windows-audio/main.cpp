#include <windows.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <wrl.h>
#include <wrl/implements.h>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <cstdint>
#include <fcntl.h>
#include <io.h>
#include <vector>
using namespace Microsoft::WRL;

class Completion final : public RuntimeClass<RuntimeClassFlags<ClassicCom>, IActivateAudioInterfaceCompletionHandler, FtmBase> {
public:
    HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HRESULT result = E_PENDING;
    ComPtr<IAudioClient> client;
    ~Completion() { CloseHandle(done); }
    STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation* operation) override {
        ComPtr<IUnknown> value;
        HRESULT activation = E_FAIL;
        result = operation->GetActivateResult(&activation, &value);
        if (SUCCEEDED(result)) result = activation;
        if (SUCCEEDED(result)) result = value.As(&client);
        SetEvent(done);
        return S_OK;
    }
};
static int fail(const char* stage, HRESULT hr) {
    fprintf(stderr, "%s failed (0x%08lx)\n", stage, static_cast<unsigned long>(hr));
    return 1;
}
struct WindowCheck { HWND selected; DWORD pid; };
static BOOL CALLBACK checkWindow(HWND other, LPARAM data) {
    auto check = reinterpret_cast<const WindowCheck*>(data);
    if (other == check->selected || !IsWindowVisible(other) ||
        (GetWindowLongPtrW(other, GWL_EXSTYLE) & WS_EX_TOOLWINDOW)) return TRUE;
    DWORD owner = 0;
    GetWindowThreadProcessId(other, &owner);
    return owner != check->pid;
}
int wmain(int argc, wchar_t** argv) {
    if (argc != 4) return 2;
    const bool singleWindow = std::wcscmp(argv[3], L"window") == 0;
    if (!singleWindow && std::wcscmp(argv[3], L"application") != 0) return 2;
    wchar_t* end = nullptr;
    auto handle = _wcstoui64(argv[1], &end, 10);
    if (!handle || !end || *end) return 2;
    HWND window = reinterpret_cast<HWND>(static_cast<uintptr_t>(handle));
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (!IsWindow(window) || !pid) return 2;
    DWORD parentPid = wcstoul(argv[2], &end, 10);
    if (!parentPid || !end || *end) return 2;
    WindowCheck check{window, pid};
    if (pid == parentPid || (singleWindow && !EnumWindows(checkWindow, reinterpret_cast<LPARAM>(&check)))) return 2;
    HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, parentPid);
    if (!parent) return 2;
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return fail("COM", hr);
    AUDIOCLIENT_ACTIVATION_PARAMS params{};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams.TargetProcessId = pid;
    params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT activation{};
    activation.vt = VT_BLOB;
    activation.blob.cbSize = sizeof(params);
    activation.blob.pBlobData = reinterpret_cast<BYTE*>(&params);
    auto completion = Make<Completion>();
    ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
    hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient),
        &activation, completion.Get(), &operation);
    if (FAILED(hr)) return fail("Process loopback activation", hr);
    if (WaitForSingleObject(completion->done, 10000) != WAIT_OBJECT_0) return 3;
    if (FAILED(completion->result)) return fail("Process loopback", completion->result);
    auto client = completion->client;
    WAVEFORMATEX format{};
    format.wFormatTag = WAVE_FORMAT_PCM;
    format.nChannels = 2; format.nSamplesPerSec = 48000; format.wBitsPerSample = 16;
    format.nBlockAlign = 4; format.nAvgBytesPerSec = 192000;
    hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
        200000, 0, &format, nullptr);
    if (FAILED(hr)) return fail("Audio initialization", hr);
    ComPtr<IAudioCaptureClient> capture;
    hr = client->GetService(IID_PPV_ARGS(&capture));
    if (FAILED(hr)) return fail("Capture service", hr);
    _setmode(_fileno(stdout), _O_BINARY);
    setvbuf(stdout, nullptr, _IONBF, 0);
    hr = client->Start();
    if (FAILED(hr)) return fail("Capture start", hr);
    _setmode(_fileno(stderr), _O_BINARY);
    fprintf(stderr, "READY\n"); fflush(stderr);
    while (WaitForSingleObject(parent, 0) == WAIT_TIMEOUT) {
        DWORD current = 0;
        GetWindowThreadProcessId(window, &current);
        if (!IsWindow(window) || current != pid) break;
        if (singleWindow && !EnumWindows(checkWindow, reinterpret_cast<LPARAM>(&check))) break;
        UINT32 packet = 0;
        hr = capture->GetNextPacketSize(&packet);
        if (FAILED(hr)) return fail("Packet size", hr);
        while (packet) {
            BYTE* data = nullptr; UINT32 frames = 0; DWORD flags = 0;
            hr = capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr);
            if (FAILED(hr)) return fail("Capture buffer", hr);
            size_t bytes = size_t(frames) * format.nBlockAlign;
            std::vector<BYTE> silence;
            if (flags & AUDCLNT_BUFFERFLAGS_SILENT) { silence.resize(bytes); data = silence.data(); }
            bool written = fwrite(data, 1, bytes, stdout) == bytes;
            capture->ReleaseBuffer(frames);
            if (!written) return 0;
            hr = capture->GetNextPacketSize(&packet);
            if (FAILED(hr)) return fail("Next packet", hr);
        }
        Sleep(10);
    }
    client->Stop();
    return 0;
}
