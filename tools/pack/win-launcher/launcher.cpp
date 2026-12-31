// Tiny native launcher for the portable Windows build.
// Layout: <root>/Open Design.exe, <root>/portable, <root>/Program/Open Design.exe, <root>/Data
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif

#include <windows.h>
#include <shellapi.h>

#include <string>

namespace {

std::wstring directoryName(const std::wstring& path) {
  const size_t slash = path.find_last_of(L"\\/");
  return slash == std::wstring::npos ? std::wstring() : path.substr(0, slash);
}

bool fileExists(const std::wstring& path) {
  const DWORD attributes = GetFileAttributesW(path.c_str());
  return attributes != INVALID_FILE_ATTRIBUTES && (attributes & FILE_ATTRIBUTE_DIRECTORY) == 0;
}

std::wstring commandLineTail() {
  const wchar_t* cursor = GetCommandLineW();
  if (cursor == nullptr) return std::wstring();

  if (*cursor == L'"') {
    ++cursor;
    while (*cursor != L'\0' && *cursor != L'"') ++cursor;
    if (*cursor == L'"') ++cursor;
  } else {
    while (*cursor != L'\0' && *cursor != L' ' && *cursor != L'\t') ++cursor;
  }
  while (*cursor == L' ' || *cursor == L'\t') ++cursor;
  return std::wstring(cursor);
}

void showLaunchError(const std::wstring& message) {
  MessageBoxW(nullptr, message.c_str(), L"Open Design", MB_OK | MB_ICONERROR);
}

}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  std::wstring executablePath(MAX_PATH, L'\0');
  for (;;) {
    const DWORD length = GetModuleFileNameW(nullptr, executablePath.data(), static_cast<DWORD>(executablePath.size()));
    if (length == 0) {
      showLaunchError(L"Open Design could not resolve its installation folder.");
      return 1;
    }
    if (length < executablePath.size()) {
      executablePath.resize(length);
      break;
    }
    executablePath.resize(executablePath.size() * 2);
  }

  const std::wstring root = directoryName(executablePath);
  const std::wstring programDirectory = root + L"\\Program";
  const std::wstring target = programDirectory + L"\\Open Design.exe";
  if (!fileExists(target)) {
    showLaunchError(L"Open Design could not find:\n" + target + L"\n\nKeep Open Design.exe, portable, Program and Data in the same folder.");
    return 1;
  }

  // Updates are permanently disabled in this fork. Clear any inherited value
  // first so an unrelated shell environment cannot point the app elsewhere.
  SetEnvironmentVariableW(L"OD_UPDATE_ENABLED", L"0");
  SetEnvironmentVariableW(L"OD_UPDATE_AUTO_CHECK", L"0");
  SetEnvironmentVariableW(L"OD_UPDATE_AUTO_DOWNLOAD", L"0");
  SetEnvironmentVariableW(L"OD_UPDATE_METADATA_URL", nullptr);
  SetEnvironmentVariableW(L"OD_TELEMETRY_DISABLED", L"1");
  SetEnvironmentVariableW(L"OD_PORTABLE_ROOT", nullptr);

  // Login state lives wherever the vela/AMR CLI resolves its config home.
  // Without an override that is %USERPROFILE%\.amr\config.json — outside the
  // portable tree, so a Windows profile reset or moving the folder to another
  // machine silently signs the user out. Pin it inside Data so credentials
  // travel with the portable install and survive reboots.
  SetEnvironmentVariableW(L"AMR_HOME", nullptr);

  const bool portable = fileExists(root + L"\\portable");
  if (portable) {
    SetEnvironmentVariableW(L"OD_PORTABLE_ROOT", root.c_str());
    const std::wstring amrHome = root + L"\\Data\\amr";
    SetEnvironmentVariableW(L"AMR_HOME", amrHome.c_str());
  }

  std::wstring commandLine = L"\"" + target + L"\"";
  const std::wstring tail = commandLineTail();
  if (!tail.empty()) commandLine += L" " + tail;

  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  PROCESS_INFORMATION process{};
  const DWORD creationFlags = CREATE_UNICODE_ENVIRONMENT;

  if (!CreateProcessW(
        target.c_str(),
        commandLine.data(),
        nullptr,
        nullptr,
        FALSE,
        creationFlags,
        nullptr,
        programDirectory.c_str(),
        &startup,
        &process)) {
    showLaunchError(L"Open Design could not start Program\\Open Design.exe.\nWindows error: " + std::to_wstring(GetLastError()));
    return 1;
  }

  WaitForSingleObject(process.hProcess, INFINITE);
  DWORD exitCode = 0;
  GetExitCodeProcess(process.hProcess, &exitCode);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return static_cast<int>(exitCode);
}
