; Onart installer guards (the uninstaller deletes the install folder by name, never recursively, and never what the user left unticked).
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
;   3. The program goes into <Onart folder>\${ONART_PROGRAM_FOLDER}. A fresh install takes the Onart folder from the folder page
;      (folders-page.nsh) or, silent, from /D= (else %USERPROFILE%\${PRODUCT_NAME}), with the folder for engines and models at
;      <Onart folder>\${ONART_HEAVY_FOLDER}. An install of Onart that is registered (its InstallLocation) is updated where it is,
;      whatever /D= says: an old install in %LOCALAPPDATA%\Programs\${PRODUCT_NAME} keeps its place and its folders. No drive
;      letter is ever guessed (a card reader or a stick can be E:).
;   4. A fresh install refuses an Onart folder that is not empty and holds no earlier Onart (the page turns the Install button off
;      and says why; a silent install quits in customInit, exit code 2, nothing written). "Earlier Onart" = every entry is one an
;      Onart folder holds (ONART_FOLDER_ENTRIES in guards.ts), a file only Onart writes is there (ONART_FOLDER_MARKS), and its program
;      folder is empty, holds Onart.exe and its uninstaller, or holds only leftovers of an uninstall (KEPT_FILES: the pointer
;      onart-data.json). So a reinstall into an Onart folder that kept its data and projects works and uses them as they are.
;   5. The studio's data lives beside the program in the Onart folder (data, projects; the app finds them by its own layout) and
;      its engines and models in the folder for them: nothing here creates, reads or names a folder of those, and this script
;      deletes only names it installed; their folders go only through the uninstall page's script (rule 12). The pointer
;      file onart-data.json is the one thing the app keeps in the program folder: the app writes it, the installer never installs
;      it, so an upgrade leaves it where it is, an uninstall leaves it unless the data row is ticked (that script then takes it
;      with the data folder), and only the reinstall allowlist names it here.
;   6. customInstall deletes the copy of the installer that electron-builder's template leaves in
;      %LOCALAPPDATA%\<package>-updater (APP_INSTALLER_STORE_FILE; 142 MB, on C:) and that folder: the stock store, which
;      nothing of ours reads. The studio's own updater keeps its installers in <root>\data\updates, never there, so this
;      clears only the stock store.
;
;   7. customInit refuses a registered InstallLocation whose path neither holds ${APP_FILENAME} nor ends in
;      \${ONART_PROGRAM_FOLDER}: an install made under another product name would be taken over with its data, engine and
;      models. Exit code 2, nothing written.
;
;   8. customRemoveFiles takes the entry `$INSTDIR\resources\cmd` (the folder of the `onart` command's launchers, the studio's
;      `commandDir`) out of the user's PATH (HKCU\Environment, kept as REG_EXPAND_SZ) unless the run is an upgrade. A PowerShell
;      step: NSIS has no string split, and `setx` would truncate the PATH.
;
;   9. Before any removal the uninstaller (not an upgrade) stops this install's studio: customCheckAppRunning, which the stock
;      script runs first, calls the uninstall page's script with `stop`; it runs the bundled launcher with this install's data
;      folder (down --force, reap, status) and ends what still runs from $INSTDIR by its path, never by a name. When something
;      still runs, a box says so and the uninstaller quits with nothing removed. The installer keeps the stock check (the macro
;      is defined for the uninstaller only), and an upgrade's uninstaller waits as the stock one does. The uninstaller's own
;      finish page says what went and names each folder that stayed (the uninstall page's script writes the list). No program
;      the uninstaller starts opens a window: nsExec waits on it with no bound, and a box of another process is not the
;      uninstaller's to answer.
;
;  10. The uninstaller also deletes the files the stock installer script writes into the install folder (INSTALLER_WRITTEN_FILES in
;      guards.ts: uninstallerIcon.ico), by name: any file left there made a reinstall into the folder refuse it as "full".
;      For an old install in the default %LOCALAPPDATA%\Programs\${PRODUCT_NAME}: when this install made %LOCALAPPDATA%\Programs
;      (customInit reads its creation time), customInstall notes that in the install's own registry key (MadeProgramsFolder, which
;      the uninstaller deletes with the key), and customRemoveFiles then runs a plain RMDir of %LOCALAPPDATA%\Programs: it succeeds
;      only when empty, so a folder other programs use is never touched. Not on an upgrade.
;
;  11. The stock init makes the default folder %LOCALAPPDATA%\Programs\${PRODUCT_NAME} (SetOutPath on it, even when /D= names
;      another) and %LOCALAPPDATA%\Programs before our checks run. When customInit refuses the install (rule 4's silent refusal,
;      rule 7) and when a fresh install went into its Onart folder, they are taken away again (OnartDropInitFolder): the default
;      folder only when its creation time is this run's (ten minutes) and by a plain RMDir, which succeeds only on an empty folder,
;      Programs after it by a plain RMDir when this install made it too (rule 10's flag). An older folder, or one that holds
;      anything, stays.
;
;  12. The uninstall wizard's page (uninstall-page.nsh) lists the five places of Onart (the program, the pictures and projects, the
;      data, the engines, the models), every one ticked at first, and customRemoveFiles runs the ticked rows first, before the
;      app's own files go (only the rows scripts/build-installer/uninstall/offer.ts offers; rule 1 stands: no recursive removal of
;      the install folder). A silent uninstall shows no page and removes only the app; an upgrade (--updated) shows nothing and
;      removes nothing more.
;
;  13. A fresh install hands its two folders to the app's first start: customInstall writes them to
;      $INSTDIR\resources\${ONART_FOLDERS_FILE} (removed with resources; the app reads it once and deletes it), through PowerShell
;      with the folders in the environment, so any character of a path is data. An update and a run over a registered install
;      write none.
;
;  14. A fresh install notes in its own registry key the Onart folder and the folder for engines and models it found missing or
;      empty when the folders were taken (MADE_FOLDER_VALUES in guards.ts; an empty one is a folder made with the Browse dialog's
;      New folder). The uninstaller (not an upgrade) removes each by a plain RMDir after everything else: gone when empty, kept
;      whole when a row the user unticked, or a file Onart did not write, left something in it. An update (and a run over a registered
;      install) carries the values over: customInit reads them before the old uninstaller deletes the key, customInstall writes
;      them back, as rule 10 does with MadeProgramsFolder.
;
; Messages are ASCII on purpose (this file is read as ANSI).

!include LogicLib.nsh

; The longest the uninstaller waits for one of its PowerShell steps (the PATH, the line where the root stays): a minute, ample for
; a cold PowerShell; after it the uninstall goes on and the details say which step ran out.
!define ONART_STEP_TIMEOUT_MS 60000

!ifndef BUILD_UNINSTALLER
  ; Rule 7 asks whether a path holds the app's name.
  !include StrContains.nsh
  ; 1 when this install made %LOCALAPPDATA%\Programs (or an earlier install of ours did): rule 10.
  Var /GLOBAL onartProgramsNew
  ; The folders a fresh install chose (the folder page or a silent run's); both "" on an update or a run over a registered install.
  Var /GLOBAL onartOnart
  Var /GLOBAL onartHeavy
  ; The folders this install or an earlier one of ours made or found empty (MADE_FOLDER_VALUES), "" for none: rule 14.
  Var /GLOBAL onartMadeOnart
  Var /GLOBAL onartMadeHeavy
!endif

; The install is for the current user always: the stock script then shows no install-mode page ("anyone who uses this computer"
; or "only for me") between the welcome and the folder pages, and asks nothing about it. It is the documented hook of the stock
; script (customInstallMode), run in the installer's init; nothing else of the per-user install changes.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    ; Rule 4. In: the Onart folder on the stack. Out: "" when Onart may be installed into it, "full" when it exists, is not empty
    ; and holds no earlier Onart.
    Function OnartFolderProblem
      Exch $0
      Push $1
      Push $2
      Push $3
      Push $4
      StrCpy $1 ""
      StrCpy $4 0
      ${IfNot} ${FileExists} "$0\*.*"
        Goto onartFolderDone
      ${EndIf}
      FindFirst $2 $3 "$0\*.*"
      onartFolderLoop:
        StrCmp $3 "" onartFolderListed
        StrCmp $3 "." onartFolderNext
        StrCmp $3 ".." onartFolderNext
        IntOp $4 $4 + 1
        StrCmp $3 "app" onartFolderNext
        StrCmp $3 "data" onartFolderNext
        StrCmp $3 "projects" onartFolderNext
        StrCmp $3 "local" onartFolderNext
        StrCmp $3 "engine" onartFolderNext
        StrCmp $3 "engines" onartFolderNext
        StrCmp $3 "models" onartFolderNext
        FindClose $2
        StrCpy $1 "full"
        Goto onartFolderDone
      onartFolderNext:
        FindNext $2 $3
        Goto onartFolderLoop
      onartFolderListed:
        FindClose $2
      ${If} $4 == 0
        Goto onartFolderDone
      ${EndIf}
      Push $0
      Call OnartFolderMarked
      Pop $2
      ${If} $2 != 1
        StrCpy $1 "full"
        Goto onartFolderDone
      ${EndIf}
      Push "$0\${ONART_PROGRAM_FOLDER}"
      Call OnartProgramProblem
      Pop $1
      onartFolderDone:
      StrCpy $0 $1
      Pop $4
      Pop $3
      Pop $2
      Pop $1
      Exch $0
    FunctionEnd

    ; Rule 4. In: an Onart folder on the stack. Out: 1 when it holds a file only Onart writes (ONART_FOLDER_MARKS in guards.ts: the
    ; data's database, the program or the pointer an uninstall leaves in the program folder, the marker of the projects folder or of
    ; a project folder in it), else 0: folders of the same names that another program made are not an earlier Onart.
    Function OnartFolderMarked
      Exch $0
      Push $1
      Push $2
      Push $3
      StrCpy $1 1
      ${If} ${FileExists} "$0\data\studio.db"
      ${OrIf} ${FileExists} "$0\app\${APP_EXECUTABLE_FILENAME}"
      ${OrIf} ${FileExists} "$0\app\onart-data.json"
      ${OrIf} ${FileExists} "$0\projects\.onart-made.json"
        Goto onartMarkedDone
      ${EndIf}
      StrCpy $1 0
      ${IfNot} ${FileExists} "$0\projects\*.*"
        Goto onartMarkedDone
      ${EndIf}
      FindFirst $2 $3 "$0\projects\*.*"
      onartMarkedLoop:
        StrCmp $3 "" onartMarkedListed
        StrCmp $3 "." onartMarkedNext
        StrCmp $3 ".." onartMarkedNext
        ${If} ${FileExists} "$0\projects\$3\.onart-made.json"
          StrCpy $1 1
          Goto onartMarkedListed
        ${EndIf}
      onartMarkedNext:
        FindNext $2 $3
        Goto onartMarkedLoop
      onartMarkedListed:
        FindClose $2
      onartMarkedDone:
      StrCpy $0 $1
      Pop $3
      Pop $2
      Pop $1
      Exch $0
    FunctionEnd

    ; Rule 4. In: the program folder on the stack. Out: "" when it is missing, empty, an earlier install (the executable and its
    ; uninstaller) or holds only leftovers of an uninstall; "full" otherwise.
    Function OnartProgramProblem
      Exch $0
      Push $1
      Push $2
      Push $3
      StrCpy $1 ""
      ${IfNot} ${FileExists} "$0\*.*"
        Goto onartProgramDone
      ${EndIf}
      ${If} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
      ${AndIf} ${FileExists} "$0\${UNINSTALL_FILENAME}"
        Goto onartProgramDone
      ${EndIf}
      FindFirst $2 $3 "$0\*.*"
      onartProgramLoop:
        StrCmp $3 "" onartProgramEmpty
        StrCmp $3 "." onartProgramNext
        StrCmp $3 ".." onartProgramNext
        StrCmp $3 "onart-data.json" onartProgramNext
        FindClose $2
        StrCpy $1 "full"
        Goto onartProgramDone
      onartProgramNext:
        FindNext $2 $3
        Goto onartProgramLoop
      onartProgramEmpty:
        FindClose $2
      onartProgramDone:
      StrCpy $0 $1
      Pop $3
      Pop $2
      Pop $1
      Exch $0
    FunctionEnd

    ; Rule 11: called where customInit refuses and after a fresh install went into its Onart folder. Exit code 1 of PowerShell says
    ; the default folder was made in the last ten minutes; anything else (older, not there, a failed PowerShell) leaves it.
    ; SetOutPath moves the installer out of it first. The parent goes after it only when this install made that too (customInit's
    ; flag); both are plain RMDir, which succeeds only on an empty folder.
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

    ; Rules 13 and 11, after a fresh install's files are in: the two folders go into the handoff file, and the default folder the
    ; stock init made goes again.
    Function OnartHandFolders
      Push $0
      ; The folders reach PowerShell through the environment: a quote or a `$` in a path is then no part of the script.
      System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_FOLDERS_FILE", t "$INSTDIR\resources\${ONART_FOLDERS_FILE}")i'
      System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_ONART", t "$onartOnart")i'
      System::Call 'Kernel32::SetEnvironmentVariable(t "ONART_HEAVY", t "$onartHeavy")i'
      nsExec::ExecToLog /TIMEOUT=${ONART_STEP_TIMEOUT_MS} `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "[IO.File]::WriteAllText($$env:ONART_FOLDERS_FILE, (ConvertTo-Json ([ordered]@{ onart = $$env:ONART_ONART; heavy = $$env:ONART_HEAVY })))"`
      Pop $0
      ${If} $0 != "0"
        DetailPrint "The folders for the first start were not written ($0): engines and models start beside the data."
      ${EndIf}
      Call OnartDropInitFolder
      Pop $0
    FunctionEnd
  !endif
!macroend

!macro customInit
  Push $0
  Push $1
  Push $2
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
  ; Rule 14: an earlier install's made folders, which the old uninstaller an update runs deletes with the key.
  ReadRegStr $onartMadeOnart HKCU "${INSTALL_REGISTRY_KEY}" MadeOnartFolder
  ReadRegStr $onartMadeHeavy HKCU "${INSTALL_REGISTRY_KEY}" MadeHeavyFolder
  StrCpy $onartOnart ""
  StrCpy $onartHeavy ""
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $0 == ""
    ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${EndIf}
  ${If} $0 != ""
    ; Rule 7: a registered install folder that is neither an old layout's (its path holds the app's name) nor a program folder
    ; of an Onart folder is another product's: it is refused, never taken over.
    ${StrContains} $1 "${APP_FILENAME}" $0
    StrLen $2 "\${ONART_PROGRAM_FOLDER}"
    IntOp $2 0 - $2
    StrCpy $2 $0 "" $2
    ${If} $1 == ""
    ${AndIf} $2 != "\${ONART_PROGRAM_FOLDER}"
      ${IfNot} ${Silent}
        MessageBox MB_OK|MB_ICONSTOP "An install of an earlier build is registered in $0. Uninstall it first, then run this installer again; nothing was changed."
      ${EndIf}
      Call OnartDropInitFolder
      SetErrorLevel 2
      Quit
    ${EndIf}
    ; Rule 3: the registered install is updated where it is.
    StrCpy $INSTDIR $0
  ${ElseIf} ${Silent}
    ; Rule 3: a silent fresh install takes /D= as its Onart folder, else the default one; rule 4 refuses a folder of other files.
    !insertmacro GetDParameter $1
    ${If} $1 == ""
      StrCpy $1 "$PROFILE\${PRODUCT_NAME}"
    ${EndIf}
    Push $1
    Call OnartTrimFolder
    Pop $1
    Push $1
    Push "onart"
    Call OnartJudge
    Pop $2
    ${If} $2 != ""
      Call OnartDropInitFolder
      SetErrorLevel 2
      Quit
    ${EndIf}
    StrCpy $onartOnart $1
    StrCpy $onartHeavy "$1\${ONART_HEAVY_FOLDER}"
    Call OnartTakeFolders
  ${EndIf}
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro customInstall
  ${If} $onartProgramsNew == 1
  ${AndIf} "$INSTDIR" == "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder "1"
  ${EndIf}
  ${If} $onartHeavy != ""
    Call OnartHandFolders
  ${EndIf}
  ${If} $onartMadeOnart != ""
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeOnartFolder "$onartMadeOnart"
  ${EndIf}
  ${If} $onartMadeHeavy != ""
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeHeavyFolder "$onartMadeHeavy"
  ${EndIf}
  !ifdef APP_INSTALLER_STORE_FILE
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    RMDir "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
  !endif
!macroend

; Rule 9. Defined for the uninstaller only: the installer's pass has no such macro, so the stock script keeps its own check there.
!ifdef BUILD_UNINSTALLER
  !macro customCheckAppRunning
    ${If} ${isUpdated}
      ; an upgrade's installer has already stopped the old app by the stock check: only a moment for it to let go of its files
      Sleep 300
    ${Else}
      Call un.OnartStopStudio
    ${EndIf}
  !macroend
!endif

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
    ; Rule 14: the folders a fresh install made go last, each only when empty (a plain RMDir); the heavy one may lie in the other.
    ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeHeavyFolder
    ${If} $R0 != ""
      RMDir "$R0"
    ${EndIf}
    ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeOnartFolder
    ${If} $R0 != ""
      RMDir "$R0"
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
