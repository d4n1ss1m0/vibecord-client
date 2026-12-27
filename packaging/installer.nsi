Unicode true
!include "FileFunc.nsh"
Name "VibeCord"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\VibeCord"
RequestExecutionLevel user
Icon "${ICON}"
UninstallIcon "${ICON}"
SetCompressor /SOLID lzma
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "VibeCord"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\VibeCord.lnk" "$INSTDIR\VibeCord.exe" "" "$INSTDIR\vibecord.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VibeCord" "DisplayName" "VibeCord"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VibeCord" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VibeCord" "DisplayIcon" "$INSTDIR\vibecord.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VibeCord" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  IfSilent 0 launch
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/VibeUpdate" $1
  IfErrors done
  launch:
  Exec '"$INSTDIR\VibeCord.exe"'
  done:
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VibeCord"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "VibeCord"
  SetRegView lastused
  Delete "$SMPROGRAMS\VibeCord.lnk"
  !include "${CLEANUP}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VibeCord"
SectionEnd
