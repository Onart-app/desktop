; Onart installer guards (the uninstaller must never wipe the gallery).
;
; electron-builder includes this file (config key nsis.include) ahead of its stock script, and the
; stock script calls the macros below. The rules, each pinned by scripts/build-installer/guards.test.ts:
;
;   1. The uninstaller never runs "RMDir /r $INSTDIR". customRemoveFiles deletes the files and the two
;      folders the installer puts in, by name (the lists are INSTALLED_FILES and INSTALLED_FOLDERS in
;      guards.ts, and the build fails when win-unpacked holds a name that is in neither), then
;      "RMDir $INSTDIR" without /r, which succeeds only on an empty folder. Anything else in the
;      install folder stays. It also refuses a folder that holds no installed Onart.exe + app.asar.
;   2. customRemoveFiles deletes the HKCU Run values that start this install's Onart.exe (autostart),
;      whatever their name; an upgrade (--updated) keeps them, because the new install does
;      not write them back.
;   3. customInit sets no default folder: the stock per-user default (%LOCALAPPDATA%\Programs\${PRODUCT_NAME}) stands, an earlier
;      install keeps its registered folder, and /D= wins over both. No drive letter is ever guessed (a card reader or a
;      stick can be E:).
;   4. The directory page refuses a folder that exists, is not empty and holds no earlier Onart
;      install (.onVerifyInstDir turns the Install button off); a silent install refuses it in
;      customInit, exit code 2, nothing written. "Earlier Onart install" = the registered
;      InstallLocation, or a folder with both Onart.exe and its uninstaller, or a folder whose
;      entries are all leftovers of an earlier uninstall (KEPT_FILES in guards.ts: the shell's pointer
;      onart-data.json), so a reinstall into the same folder works.
;   5. The studio's data lives in one root outside the install folder (by default %USERPROFILE%\${PRODUCT_NAME}; the data,
;      engine, models and gallery folders are under it): nothing here creates, reads or names a folder of it, and the
;      uninstaller deletes only names it installed. The pointer file onart-data.json is the one thing the app
;      keeps in the install folder: the app writes it, the installer never installs it, so an upgrade and an uninstall
;      leave it where it is; only the reinstall allowlist names it.
;   6. customInstall deletes the copy of the installer that electron-builder's template leaves in
;      %LOCALAPPDATA%\<package>-updater (APP_INSTALLER_STORE_FILE; 142 MB, on C:) and that folder: the stock store, which
;      nothing of ours reads. The studio's own updater keeps its installers in <root>\data\updates, never there, so this
;      clears only the stock store.
;
;   7. customInit refuses a registered InstallLocation whose path lacks ${APP_FILENAME}: the stock
;      instFilesPre would append "\${APP_FILENAME}" to it, so an install made under another product name
;      would be left behind with its data, engine and models. Exit code 2, nothing written.
;
;   8. customRemoveFiles takes the entry `$INSTDIR\resources\cmd` (the folder of the `onart` command's launchers, the studio's
;      `commandDir`) out of the user's PATH (HKCU\Environment, kept as REG_EXPAND_SZ) unless the run is an upgrade. A PowerShell
;      step: NSIS has no string split, and `setx` would truncate the PATH.
;
;   9. After the removal, customRemoveFiles says where the root stays, in one line: PowerShell reads the pointer
;      onart-data.json (the root, or an earlier build's data folder) or takes the default root and writes the line to a file;
;      the uninstaller shows it in a box of its own unless it was started with /S (the explicit /S is read from the command
;      line). No program the uninstaller starts opens a window: nsExec waits on it with no bound, and a box of another process
;      is not the uninstaller's to answer. It only reads; it deletes nothing. Not on an upgrade.
;
;  10. The uninstaller also deletes the files the stock installer script writes into the install folder (INSTALLER_WRITTEN_FILES in
;      guards.ts: uninstallerIcon.ico), by name: any file left there made a reinstall into the folder refuse it as "full".
;      A folder the installer made is taken away again: when the install went into the default %LOCALAPPDATA%\Programs\${PRODUCT_NAME}
;      and this install made %LOCALAPPDATA%\Programs (customInit reads its creation time), customInstall notes that in the install's own registry key
;      (MadeProgramsFolder, which the uninstaller deletes with the key), and customRemoveFiles then runs a plain RMDir of
;      %LOCALAPPDATA%\Programs: it succeeds only when empty, so a folder other programs use is never touched. A folder that
;      was there before the install is never removed. Not on an upgrade.
;
;  11. When customInit refuses the install (rule 7 or rule 4's silent refusal), it first takes away the default folder
;      %LOCALAPPDATA%\Programs\${PRODUCT_NAME} that the stock init
;      made before our checks ran (SetOutPath on the default folder, even when /D= names another): only when its creation
;      time is this run's (ten minutes) and by a plain RMDir, which succeeds only on an empty folder. An older folder, or
;      one that holds anything, stays. %LOCALAPPDATA%\Programs goes after it by a plain RMDir when this install made it
;      too (rule 10's flag).
;
;  12. The uninstall wizard's page (uninstall-page.nsh) lists what Onart brought (the engines, the models it downloaded, its caches),
;      nothing ticked at first, and customRemoveFiles runs the ticked rows first, before the app's own files go (only the rows
;      scripts/build-installer/uninstall/offer.ts offers; rule 1 stands: no recursive removal of the install folder). A silent
;      uninstall shows no page and removes only the app; an upgrade (--updated) shows nothing and removes nothing more.
;
; The folder checked is the one the stock script will install into: the directory page adds
; "\${APP_FILENAME}" to a path that does not contain it (instFilesPre in assistedInstaller.nsh); .onVerifyInstDir
; does the same before it looks. Messages are ASCII on purpose (this file is read as ANSI).

!include LogicLib.nsh

; The longest the uninstaller waits for one of its PowerShell steps (the PATH, the line where the root stays): a minute, ample for
; a cold PowerShell; after it the uninstall goes on and the details say which step ran out.
!define ONART_STEP_TIMEOUT_MS 60000

; The text above the folder field of the directory page and the label of the field: LangStrings of the generated include (the translation trees' words).
!ifndef BUILD_UNINSTALLER
  ; 1 when this install made %LOCALAPPDATA%\Programs (or an earlier install of ours did): rule 10.
  Var /GLOBAL onartProgramsNew
  !define MUI_DIRECTORYPAGE_TEXT_TOP "$(onartFolderText)"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "$(onartFolderDestination)"
!endif

; The install is for the current user always: the stock script then shows no install-mode page ("anyone who uses this computer"
; or "only for me") between the welcome and the folder pages, and asks nothing about it. It is the documented hook of the stock
; script (customInstallMode), run in the installer's init; nothing else of the per-user install changes.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    ; In: the folder on the stack. Out: "" when Onart may be installed into it, "full" when it exists,
    ; is not empty and holds no earlier Onart install.
    Function OnartFolderProblem
      Exch $0
      Push $1
      Push $2
      Push $3
      StrCpy $1 ""
      ${IfNot} ${FileExists} "$0\*.*"
        Goto onartFolderDone
      ${EndIf}
      ReadRegStr $2 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $2 == $0
        Goto onartFolderDone
      ${EndIf}
      ReadRegStr $2 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $2 == $0
        Goto onartFolderDone
      ${EndIf}
      ${If} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
      ${AndIf} ${FileExists} "$0\${UNINSTALL_FILENAME}"
        Goto onartFolderDone
      ${EndIf}
      FindFirst $2 $3 "$0\*.*"
      onartFolderLoop:
        StrCmp $3 "" onartFolderEmpty
        StrCmp $3 "." onartFolderNext
        StrCmp $3 ".." onartFolderNext
        StrCmp $3 "onart-data.json" onartFolderNext
        FindClose $2
        StrCpy $1 "full"
        Goto onartFolderDone
      onartFolderNext:
        FindNext $2 $3
        Goto onartFolderLoop
      onartFolderEmpty:
        FindClose $2
      onartFolderDone:
      StrCpy $0 $1
      Pop $3
      Pop $2
      Pop $1
      Exch $0
    FunctionEnd

    ; Rule 11: called where customInit refuses. Exit code 1 of PowerShell says the default
    ; folder was made in the last ten minutes; anything else (older, not there, a failed PowerShell) leaves it. SetOutPath moves
    ; the installer out of it first. The parent goes after it only when this install made that too (customInit's flag); both
    ; are plain RMDir, which succeeds only on an empty folder.
    Function OnartDropInitFolder
      Push $0
      SetOutPath $TEMP
      nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Join-Path $$env:LOCALAPPDATA 'Programs\${PRODUCT_NAME}'; if ((Test-Path -LiteralPath $$p) -and ((Get-Item -LiteralPath $$p).CreationTime -gt (Get-Date).AddMinutes(-10))) { exit 1 } else { exit 0 }"`
      Pop $0
      ${If} $0 == "1"
        RMDir "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
      ${EndIf}
      ${If} $onartProgramsNew == 1
        RMDir "$LOCALAPPDATA\Programs"
      ${EndIf}
      Pop $0
    FunctionEnd

    ; The directory page calls this on every change of the folder; Abort turns the Install button off.
    Function .onVerifyInstDir
      Push $0
      Push $1
      Push $2
      StrCpy $0 $INSTDIR
      onartTrim:
      StrCpy $1 $0 1 -1
      ${If} $1 == "\"
        StrCpy $0 $0 -1
        Goto onartTrim
      ${EndIf}
      ${StrContains} $1 "${APP_FILENAME}" $0
      ${If} $1 == ""
        StrCpy $0 "$0\${APP_FILENAME}"
      ${EndIf}
      Push $0
      Call OnartFolderProblem
      Pop $2
      ${If} $2 != ""
        Pop $2
        Pop $1
        Pop $0
        Abort
      ${EndIf}
      Pop $2
      Pop $1
      Pop $0
    FunctionEnd
  !endif
!macroend

!macro customInit
  Push $0
  Push $1
  ; Rule 10. The stock .onInit has already run SetOutPath on the default folder, which makes %LOCALAPPDATA%\Programs when it is
  ; missing, so "was it there" is read from its creation time: made in the last ten minutes means this install made it.
  ; Exit code 1 says so; anything else (an older folder, a failed PowerShell) says no, and nothing is removed later.
  StrCpy $onartProgramsNew 0
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Join-Path $$env:LOCALAPPDATA 'Programs'; if ((Test-Path -LiteralPath $$p) -and ((Get-Item -LiteralPath $$p).CreationTime -gt (Get-Date).AddMinutes(-10))) { exit 1 } else { exit 0 }"`
  Pop $1
  ${If} $1 == "1"
    StrCpy $onartProgramsNew 1
  ${EndIf}
  ReadRegStr $1 HKCU "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder
  ${If} $1 == "1"
    StrCpy $onartProgramsNew 1
  ${EndIf}
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $0 == ""
    ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${EndIf}
  ; Rule 7: a registered install folder whose path lacks the app's sub-folder name would get that name
  ; appended by the stock instFilesPre, hiding the data, engine and models beside it (a folder an
  ; earlier build with another product name made). It is refused, never appended to.
  ${If} $0 != ""
    ${StrContains} $1 "${APP_FILENAME}" $0
    ${If} $1 == ""
      ${IfNot} ${Silent}
        MessageBox MB_OK|MB_ICONSTOP "An install of an earlier build is registered in $0. Uninstall it first, then run this installer again; nothing was changed."
      ${EndIf}
      Call OnartDropInitFolder
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
  ${If} ${Silent}
    StrCpy $0 $INSTDIR
    onartInitTrim:
    StrCpy $1 $0 1 -1
    ${If} $1 == "\"
      StrCpy $0 $0 -1
      Goto onartInitTrim
    ${EndIf}
    Push $0
    Call OnartFolderProblem
    Pop $1
    ${If} $1 != ""
      Call OnartDropInitFolder
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend

!macro customInstall
  ${If} $onartProgramsNew == 1
  ${AndIf} "$INSTDIR" == "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder "1"
  ${EndIf}
  !ifdef APP_INSTALLER_STORE_FILE
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    RMDir "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
  !endif
!macroend

!macro customRemoveFiles
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  SetOutPath $TEMP
  ; Rule 12: what the user ticked on the wizard's page goes first, while resources\uninstall and node.exe are still here.
  !ifdef BUILD_UNINSTALLER
    Call un.OnartRemoveOffered
  !endif
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${AndIf} ${FileExists} "$INSTDIR\resources\app.asar"
    Delete "$INSTDIR\LICENSE.electron.txt"
    Delete "$INSTDIR\LICENSES.chromium.html"
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Delete "$INSTDIR\chrome_100_percent.pak"
    Delete "$INSTDIR\chrome_200_percent.pak"
    Delete "$INSTDIR\d3dcompiler_47.dll"
    Delete "$INSTDIR\dxcompiler.dll"
    Delete "$INSTDIR\dxil.dll"
    Delete "$INSTDIR\ffmpeg.dll"
    Delete "$INSTDIR\icudtl.dat"
    Delete "$INSTDIR\resources.pak"
    Delete "$INSTDIR\snapshot_blob.bin"
    Delete "$INSTDIR\v8_context_snapshot.bin"
    Delete "$INSTDIR\vk_swiftshader.dll"
    Delete "$INSTDIR\vk_swiftshader_icd.json"
    Delete "$INSTDIR\vulkan-1.dll"
    Delete "$INSTDIR\uninstallerIcon.ico"
    RMDir /r "$INSTDIR\locales"
    RMDir /r "$INSTDIR\resources"
    Delete "$INSTDIR\${UNINSTALL_FILENAME}"
    RMDir "$INSTDIR"
  ${Else}
    DetailPrint "$INSTDIR holds no installed ${APP_EXECUTABLE_FILENAME}: no files removed"
  ${EndIf}
  ${IfNot} ${isUpdated}
    StrCpy $R0 0
    StrLen $R1 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    onartRunLoop:
      EnumRegValue $R2 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" $R0
      StrCmp $R2 "" onartRunDone
      ReadRegStr $R3 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" $R2
      StrCpy $R4 $R3 1
      StrCpy $R5 0
      ${If} $R4 == "$\""
        StrCpy $R5 1
      ${EndIf}
      StrCpy $R4 $R3 $R1 $R5
      IntOp $R5 $R5 + $R1
      StrCpy $R6 $R3 1 $R5
      StrCpy $R7 0
      ${If} $R4 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${If} $R6 == ""
        ${OrIf} $R6 == " "
        ${OrIf} $R6 == "$\""
          StrCpy $R7 1
        ${EndIf}
      ${EndIf}
      ${If} $R7 == 1
        ClearErrors
        DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" $R2
        ; A value that will not go is stepped past and named: the same index would otherwise come back for ever.
        ${If} ${Errors}
          DetailPrint "$(onartUnRunValueKept) $R2"
          IntOp $R0 $R0 + 1
        ${EndIf}
      ${Else}
        IntOp $R0 $R0 + 1
      ${EndIf}
      Goto onartRunLoop
    onartRunDone:
  ${EndIf}
  ${IfNot} ${isUpdated}
    ; Rule 8: the `onart` command's folder (the studio puts it on the user's PATH) leaves the PATH with the install.
    ; Only that entry goes: the rest of the text, %VARS% and order included, is written back as stored. The no-op
    ; SetEnvironmentVariable is the .NET call that broadcasts WM_SETTINGCHANGE. A failure leaves the PATH as it was.
    ; The folder reaches PowerShell through the environment: a quote or a `$` in the install path is then no part of the script.
    System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_CMD_DIR", t "$INSTDIR\resources\cmd")i'
    nsExec::ExecToLog /TIMEOUT=${ONART_STEP_TIMEOUT_MS} `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:ONART_CMD_DIR.TrimEnd('\'); $$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $$true); if ($$k) { $$p = $$k.GetValue('Path', $$null, 'DoNotExpandEnvironmentNames'); if ($$p) { $$n = ($$p -split ';' | Where-Object { $$_.Trim().Trim([char]34).TrimEnd('\') -ine $$d }) -join ';'; if ($$n -cne $$p) { $$k.SetValue('Path', $$n, 'ExpandString'); [Environment]::SetEnvironmentVariable('ONART_PATH_REFRESH', $$null, 'User') } } }"`
    Pop $R0
    ${If} $R0 == "timeout"
      DetailPrint "$(onartUnPathTimedOut)"
    ${EndIf}
  ${EndIf}
  ${IfNot} ${isUpdated}
    ; Rule 10: the folder this install made in AppData goes again, but only when it is empty (a plain RMDir).
    ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder
    ${If} $R0 == "1"
    ${AndIf} "$INSTDIR" == "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
      RMDir "$LOCALAPPDATA\Programs"
    ${EndIf}
  ${EndIf}
  ${IfNot} ${isUpdated}
    ; Rule 9: one line saying where the root stays. PowerShell only finds the folder and writes its path (the folder and the file
    ; reach it through the environment); the words come from the uninstaller's LangString, in its language, with the path after
    ; them. The box is the uninstaller's own, owned by its window. A box PowerShell opened would be a window of another
    ; process, which nsExec waits on with no bound: the progress page would stand still until someone found that box.
    ; A pointer that cannot be read leaves the file empty: no line is better than a wrong one.
    ClearErrors
    ${GetParameters} $R0
    ${GetOptions} $R0 "/S" $R1
    ${If} ${Errors}
      StrCpy $R1 ""
    ${Else}
      StrCpy $R1 "1"
    ${EndIf}
    InitPluginsDir
    System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_INSTALL_DIR", t "$INSTDIR")i'
    System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_LINE_FILE", t "$PLUGINSDIR\root-line.txt")i'
    nsExec::ExecToLog /TIMEOUT=${ONART_STEP_TIMEOUT_MS} `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$f = Join-Path $$env:ONART_INSTALL_DIR 'onart-data.json'; $$r = Join-Path $$env:USERPROFILE '${PRODUCT_NAME}'; if (Test-Path -LiteralPath $$f) { $$r = $$null; try { $$j = Get-Content -LiteralPath $$f -Raw -Encoding UTF8 | ConvertFrom-Json; if ($$j.root) { $$r = [string]$$j.root } elseif ($$j.dataDir) { $$r = [string]$$j.dataDir } } catch { } }; if (-not $$r) { $$r = '' }; [IO.File]::WriteAllText($$env:ONART_LINE_FILE, $$r, [Text.Encoding]::Unicode)"`
    Pop $R0
    ${If} $R0 == "timeout"
      DetailPrint "$(onartUnRootLineTimedOut)"
    ${EndIf}
    ; The folder is read from the file in UTF-16 (past its BOM): a root outside ASCII would come through the console mangled.
    ${If} $R1 != "1"
      FileOpen $R2 "$PLUGINSDIR\root-line.txt" r
      ${If} $R2 != ""
        FileSeek $R2 2 SET
        FileReadUTF16LE $R2 $R3
        FileClose $R2
        ${If} $R3 != ""
          MessageBox MB_OK|MB_ICONINFORMATION "$(onartUnRootLine) $R3" /SD IDOK
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend
