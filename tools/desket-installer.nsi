Unicode true
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"

Name "Desket"
Caption "安装 Desket · ${APP_VERSION}"
BrandingText "Desket  /  ${APP_PUBLISHER}"
OutFile "${SETUP_OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\${INSTALL_ID}"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${INSTALL_ID}"
!if "${INSTALL_ID}" == "Desket"
  !define CLASSES "Software\Classes"
!else
  !define CLASSES "Software\${INSTALL_ID}\Classes"
!endif
!define EXT "${CLASSES}\.petpkg"
!define PROGID "${INSTALL_ID}.PetPackage"
!define PROVIDER "{3E90AB9E-0A5A-4F2A-B0DF-3FC66C7F02B7}"
!define THUMBNAIL "ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}"
!define DLL "desket-thumbnail-${THUMB_HASH}.dll"
!define MUI_ABORTWARNING
!define MUI_ICON "${PAYLOAD}\assets\icon.ico"
!define MUI_UNICON "${PAYLOAD}\assets\icon.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${ART}\header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "${ART}\header.bmp"
!define MUI_TEXTCOLOR "29272C"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Var ProgressWindow
!macro Progress Stage
  ${If} $ProgressWindow != 0
    SendMessage $ProgressWindow 32769 ${Stage} 0 /TIMEOUT=1000
  ${EndIf}
!macroend

!macro CheckClosed Filename
  IfFileExists "$INSTDIR\${Filename}" 0 +7
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\${Filename}", i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .r0'
  StrCmp $0 -1 0 +4
  MessageBox MB_OK|MB_ICONEXCLAMATION "请先退出 Desket，再重试。" /SD IDOK
  SetErrorLevel 10
  Abort
  System::Call 'kernel32::CloseHandle(p r0)'
!macroend

!macro RemoveOldProvider
  ReadRegStr $1 HKCU "${CLASSES}\CLSID\${PROVIDER}\InprocServer32" ""
  ${If} $1 != ""
  ${AndIf} $1 != "$INSTDIR\${DLL}"
    FindFirst $2 $3 "$INSTDIR\desket-thumbnail-????????????????.dll"
    ${DoWhile} $3 != ""
      ${If} $1 == "$INSTDIR\$3"
        Delete "$INSTDIR\$3"
        ${ExitDo}
      ${EndIf}
      FindNext $2 $3
    ${Loop}
    FindClose $2
  ${EndIf}
!macroend

!macro RemoveAssociation
  !insertmacro RemoveOldProvider
  ReadRegStr $0 HKCU "${EXT}" ""
  ${If} $0 == "${PROGID}"
    DeleteRegValue HKCU "${EXT}" ""
  ${EndIf}
  ReadRegStr $0 HKCU "${EXT}\${THUMBNAIL}" ""
  ${If} $0 == "${PROVIDER}"
    DeleteRegValue HKCU "${EXT}\${THUMBNAIL}" ""
    DeleteRegKey /ifempty HKCU "${EXT}\${THUMBNAIL}"
    DeleteRegKey /ifempty HKCU "${EXT}\ShellEx"
  ${EndIf}
  DeleteRegValue HKCU "${EXT}\OpenWithProgids" "${PROGID}"
  DeleteRegKey /ifempty HKCU "${EXT}\OpenWithProgids"
  DeleteRegKey /ifempty HKCU "${EXT}"
  DeleteRegKey HKCU "${CLASSES}\${PROGID}"
  DeleteRegKey HKCU "${CLASSES}\CLSID\${PROVIDER}"
  DeleteRegKey /ifempty HKCU "${CLASSES}\CLSID"
  Delete "$INSTDIR\${DLL}"
  Delete "$INSTDIR\thumbnail-notices.json"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

Section "Desket 主程序" Main
  SectionIn RO
  !insertmacro Progress 2
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${INSTALL_ID}"
  IfFileExists "$INSTDIR\*.*" 0 install_files
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  StrCmp $0 $INSTDIR 0 unmanaged
  !insertmacro CheckClosed "desket.exe"
  !insertmacro CheckClosed "runtime.exe"
  !insertmacro CheckClosed "desket-go.exe"
  !insertmacro CheckClosed "desket-runtime.exe"
  GoTo install_files
  unmanaged:
    MessageBox MB_OK|MB_ICONEXCLAMATION "安装目录已存在。请先移走该目录，再重试。" /SD IDOK
    SetErrorLevel 11
    Abort

  install_files:
    !insertmacro Progress 3
    SetOutPath "$INSTDIR"
    File /r "${PAYLOAD}\*"
    !insertmacro Progress 4
    Delete "$INSTDIR\desket-go.exe"
    Delete "$INSTDIR\desket-runtime.exe"
    WriteUninstaller "$INSTDIR\uninstall.exe"
    CreateShortcut "$SMPROGRAMS\${INSTALL_ID}.lnk" "$INSTDIR\desket.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${INSTALL_ID}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\desket.exe,0"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '$\"$INSTDIR\uninstall.exe$\"'
    WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '$\"$INSTDIR\uninstall.exe$\" /S'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section /o "创建桌面快捷方式" Desktop
  CreateShortcut "$DESKTOP\${INSTALL_ID}.lnk" "$INSTDIR\desket.exe"
SectionEnd

Section "关联 .petpkg 并显示缩略图" Packages
  SetOutPath "$INSTDIR"
  !insertmacro RemoveOldProvider
  SetOverwrite off
  File /oname=${DLL} "${THUMB_DLL}"
  SetOverwrite on
  File /oname=thumbnail-notices.json "${NOTICES}"
  WriteRegStr HKCU "${CLASSES}\CLSID\${PROVIDER}\InprocServer32" "" "$INSTDIR\${DLL}"
  WriteRegStr HKCU "${CLASSES}\CLSID\${PROVIDER}\InprocServer32" "ThreadingModel" "Apartment"
  WriteRegStr HKCU "${CLASSES}\${PROGID}" "" "Desket 资源包"
  WriteRegStr HKCU "${CLASSES}\${PROGID}" "TypeOverlay" ""
  WriteRegDWORD HKCU "${CLASSES}\${PROGID}" "Treatment" 0
  WriteRegStr HKCU "${CLASSES}\${PROGID}\DefaultIcon" "" "$INSTDIR\desket.exe,0"
  WriteRegStr HKCU "${CLASSES}\${PROGID}\shell\open\command" "" '$\"$INSTDIR\desket.exe$\" --open-petpkg $\"%1$\"'
  WriteRegStr HKCU "${CLASSES}\${PROGID}\${THUMBNAIL}" "" "${PROVIDER}"
  WriteRegStr HKCU "${EXT}\OpenWithProgids" "${PROGID}" ""
  !if "${INSTALL_ID}" == "Desket"
    ReadRegStr $0 HKCR ".petpkg" ""
  !else
    ReadRegStr $0 HKCU "${EXT}" ""
  !endif
  ${If} $0 == ""
    WriteRegStr HKCU "${EXT}" "" "${PROGID}"
  ${EndIf}
  !if "${INSTALL_ID}" == "Desket"
    ReadRegStr $0 HKCR ".petpkg\${THUMBNAIL}" ""
  !else
    ReadRegStr $0 HKCU "${EXT}\${THUMBNAIL}" ""
  !endif
  ${If} $0 == ""
    WriteRegStr HKCU "${EXT}\${THUMBNAIL}" "" "${PROVIDER}"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section -Preferences
  ${If} ${SectionIsSelected} ${Desktop}
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "Desktop" 1
  ${Else}
    ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "Desktop"
    ${If} $0 == 1
      Delete "$DESKTOP\${INSTALL_ID}.lnk"
    ${EndIf}
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "Desktop" 0
  ${EndIf}
  ${If} ${SectionIsSelected} ${Packages}
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "Packages" 1
  ${Else}
    ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "Packages"
    ${If} $0 == 1
      !insertmacro RemoveAssociation
    ${EndIf}
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "Packages" 0
  ${EndIf}
SectionEnd

Function .onInit
  SetRegView 64
  ReadEnvStr $ProgressWindow DESKET_SETUP_WINDOW
  ReadEnvStr $0 DESKET_SETUP_DESKTOP
  ${If} $0 == 1
    !insertmacro SelectSection ${Desktop}
  ${EndIf}
  ReadEnvStr $0 DESKET_SETUP_PACKAGES
  ${If} $0 == 0
    !insertmacro UnselectSection ${Packages}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${INSTALL_ID}"
  !insertmacro CheckClosed "desket.exe"
  !insertmacro CheckClosed "runtime.exe"
  ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "Packages"
  ${If} $0 == 1
    !insertmacro RemoveAssociation
  ${EndIf}
  ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "Desktop"
  ${If} $0 == 1
    Delete "$DESKTOP\${INSTALL_ID}.lnk"
  ${EndIf}
  !if "${INSTALL_ID}" != "Desket"
    DeleteRegKey /ifempty HKCU "${CLASSES}"
    DeleteRegKey /ifempty HKCU "Software\${INSTALL_ID}"
  !endif
  !include "${UNINSTALL_FILES}"
  Delete "$INSTDIR\uninstall.exe"
  Delete "$SMPROGRAMS\${INSTALL_ID}.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  RMDir "$INSTDIR"
SectionEnd
