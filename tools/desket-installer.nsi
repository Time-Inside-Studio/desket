Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"

Name "Desket"
OutFile "${SETUP_OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\${INSTALL_ID}"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${INSTALL_ID}"
!define MUI_ABORTWARNING
!define MUI_ICON "${PAYLOAD}\assets\icon.ico"
!define MUI_UNICON "${PAYLOAD}\assets\icon.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\desket-go.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro CheckClosed Filename
  IfFileExists "$INSTDIR\${Filename}" 0 +7
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\${Filename}", i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .r0'
  StrCmp $0 -1 0 +4
  MessageBox MB_OK|MB_ICONEXCLAMATION "请先退出 Desket，再重试。" /SD IDOK
  SetErrorLevel 1
  Abort
  System::Call 'kernel32::CloseHandle(p r0)'
!macroend

Section "Desket"
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${INSTALL_ID}"
  IfFileExists "$INSTDIR\*.*" 0 install_files
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  StrCmp $0 $INSTDIR 0 unmanaged
  !insertmacro CheckClosed "desket-go.exe"
  !insertmacro CheckClosed "desket-runtime.exe"
  GoTo install_files
  unmanaged:
    MessageBox MB_OK|MB_ICONEXCLAMATION "安装目录已存在。请先移走该目录，再重试。" /SD IDOK
    SetErrorLevel 1
    Abort

  install_files:
    SetOutPath "$INSTDIR"
    File /r "${PAYLOAD}\*"
    WriteUninstaller "$INSTDIR\uninstall.exe"
    CreateShortcut "$SMPROGRAMS\${INSTALL_ID}.lnk" "$INSTDIR\desket-go.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${INSTALL_ID}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\desket-go.exe,0"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '$\"$INSTDIR\uninstall.exe$\"'
    WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '$\"$INSTDIR\uninstall.exe$\" /S'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${INSTALL_ID}"
  !insertmacro CheckClosed "desket-go.exe"
  !insertmacro CheckClosed "desket-runtime.exe"
  !include "${UNINSTALL_FILES}"
  Delete "$INSTDIR\uninstall.exe"
  Delete "$SMPROGRAMS\${INSTALL_ID}.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  RMDir "$INSTDIR"
SectionEnd
