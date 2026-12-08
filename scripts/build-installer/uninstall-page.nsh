; Onart uninstall wizard page. The uninstaller has no welcome page: it opens on this one, which lists the five places of Onart on the PC (the program, the
; pictures and projects, the settings, logs and cache, the engines, the models), each with a tick, its size on the right and its
; folder under it, greyed. Every row is ticked at first and the program's tick is on and disabled: a default uninstall takes all of
; Onart. A row another installed copy of Onart still uses has no tick. The list comes from resources\uninstall\offer.ts
; (scripts/build-installer/uninstall/), which the bundled node.exe runs; the ticked keys go to a file, customRemoveFiles
; (guards.nsh) hands that file back to the same script, which computes the list again and removes exactly the listed rows whose key
; is ticked, before the app's own files go, and writes what stayed for the uninstaller's finish page. A folder Onart made (it holds
; its marker) goes whole; any other loses only what Onart's own records name (the page says so under the folder). Before any removal
; customCheckAppRunning (guards.nsh) stops this install's studio through the same script.
;
; Rules, each pinned by scripts/build-installer/uninstall-page.test.ts (what is offered and removed: uninstall-offer.test.ts):
;   a. Every row is ticked at first, the program's tick disabled; a row another copy keeps has no tick and no way to get one.
;   b. A silent uninstall shows no page and takes the app only; an upgrade (--updated) never shows the page, never stops the
;      studio beyond the stock check and never runs the removal.
;   c. The page and the removal never name a folder of the user's: the script reads the install folder and nothing else is given to it
;      but the keys the user ticked. There is no "RMDir /r" here: the install folder is never removed recursively (guards.nsh rule 1).
;   d. An interactive uninstall always shows the page: with the program alone it holds the program's row, and a list that failed or
;      ran out of its time leaves that row and one line saying the rest could not be listed and stays. A silent run and an
;      upgrade show no page (Abort) and take the program's files only.
;   e. The finish page says what was freed and names what stayed: the rows that were not ticked (a row another copy needs, with
;      the reason), the folders that kept files Onart did not make and the folders where not everything could be removed.
; Messages are ASCII on purpose (this file is read as ANSI); the words are LangStrings of the generated include.

!ifdef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include WinMessages.nsh

  !define ONART_ROW_FIELDS 8
  !define ONART_TIMER_MS 50
  ; The heights in dialog units: the line of the tick and the size, the line of the folder under it, and the whole row with a gap.
  ; Five rows and the sum under them fill the page's 130 units: 5 x 21 + 1 + 22 = 128.
  !define ONART_LINE_HEIGHT 10
  !define ONART_FOLDER_HEIGHT 9
  !define ONART_ROW_STEP 21
  ; The longest the uninstaller waits for the removal script: five minutes, ample for the engine's tens of thousands of files.
  !define ONART_REMOVE_TIMEOUT_MS 300000
  ; The longest the page waits for the list script: it counts for a few seconds at most (its own budget), so a minute means it is stuck.
  !define ONART_LIST_TIMEOUT_MS 60000
  ; The longest the stop of the studio may take: its own grace is 45 s, then the programs of the folder are ended by path; the script's
  ; own bounds (three launcher calls of 120 s, three end passes of 60 s) add up to ten minutes, so the page never gives up before it.
  !define ONART_STOP_TIMEOUT_MS 600000
  ; Where a stop that failed writes its reasons, one line each (nothing is written when it succeeds): the clean-PC leg copies it.
  !define ONART_STOP_LOG "$TEMP\onart-uninstall-stop.txt"

  Var onartSum
  Var onartCount
  Var onartFile
  Var onartKey
  Var onartKb
  Var onartKept
  Var onartWhere
  Var onartPartial
  Var onartUnmarked
  Var onartName
  Var onartMore
  Var onartCounting
  Var onartText
  Var onartIndex
  Var onartY
  Var onartPos
  Var onartUnit
  Var onartBox
  Var onartTotal
  Var onartStays
  Var onartProgramKb
  Var onartTemp
  Var onartTemp2
  Var onartListFile
  Var onartTickedFile
!endif

; The functions are defined where the stock script inserts this macro, after MUI2.nsh and the plugin folders: electron-builder
; reads this include before both, so a function body here (MUI_HEADER_TEXT, the StdUtils call behind ${isUpdated}) would not compile.
; The uninstaller has no welcome page: it opens on the choice page. The welcome page used to be the first Modern UI page and so brought
; in the interface (the header's variables and settings) before the functions below; it is brought in here instead, once. The next
; Modern UI page is the removal's, whose header says the removal is on (un.OnartProgressShow).
!macro customUnWelcomePage
  !insertmacro MUI_INTERFACE
  !insertmacro onartOfferFunctions
  UninstPage custom un.OnartOfferCreate un.OnartOfferLeave
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.OnartProgressShow
!macroend

; The stock script inserts this between the removal's page and the finish page: the finish page words what stayed.
!macro customUninstallPage
  !define MUI_FINISHPAGE_TITLE "$(onartUnFinishTitle)"
  !define MUI_FINISHPAGE_BUTTON "$(onartUnDone)"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.OnartFinishShow
!macroend

!macro onartOfferFunctions
  ; In: the text on the stack. Out: the text without its trailing line break.
  Function un.OnartTrim
    Exch $0
    Push $1
    onartTrimLoop:
      StrCpy $1 $0 1 -1
      ${If} $1 == "$\r"
      ${OrIf} $1 == "$\n"
        StrCpy $0 $0 -1
        Goto onartTrimLoop
      ${EndIf}
    Pop $1
    Exch $0
  FunctionEnd

  ; Reads the next line of $onartFile into $0, without its line break ("" at the end of the file).
  Function un.OnartReadLine
    FileReadUTF16LE $onartFile $0
    Push $0
    Call un.OnartTrim
    Pop $0
  FunctionEnd

  ; Reads one row (ONART_ROW_FIELDS lines) of $onartFile into the row variables; $onartKey is "" at the end.
  Function un.OnartReadRow
    Call un.OnartReadLine
    StrCpy $onartKey $0
    ${If} $onartKey == ""
      Return
    ${EndIf}
    Call un.OnartReadLine
    StrCpy $onartKb $0
    Call un.OnartReadLine ; the file count: the page shows none
    Call un.OnartReadLine
    StrCpy $onartKept $0
    Call un.OnartReadLine
    StrCpy $onartWhere $0
    Call un.OnartReadLine
    StrCpy $onartPartial $0
    Call un.OnartReadLine
    StrCpy $onartUnmarked $0
    Call un.OnartReadLine
    StrCpy $onartName $0
  FunctionEnd

  ; In: kilobytes in $onartTemp. Out: the size as text in $onartText, GB with one decimal from 100MB up, else MB.
  Function un.OnartSizeOnly
    IntOp $onartTemp2 $onartTemp / 1024
    ${If} $onartTemp2 >= 100
      IntOp $onartTemp2 $onartTemp2 * 10
      IntOp $onartTemp2 $onartTemp2 / 1024
      IntOp $onartText $onartTemp2 / 10
      IntOp $onartTemp2 $onartTemp2 % 10
      StrCpy $onartTemp "GB"
      StrCpy $onartText "$onartText$(onartUnDecimal)$onartTemp2$onartTemp"
    ${ElseIf} $onartTemp2 >= 1
      StrCpy $onartTemp "MB"
      StrCpy $onartText "$onartTemp2$onartTemp"
    ${Else}
      StrCpy $onartText "$(onartUnLessThanMb)"
    ${EndIf}
  FunctionEnd

  ; In: kilobytes in $onartTemp, "1" in $onartMore when the number is a lower bound. Out: the size as text in $onartText.
  Function un.OnartSize
    Call un.OnartSizeOnly
    ${If} $onartMore == "1"
      StrCpy $onartText "$(onartUnMoreThan) $onartText"
    ${EndIf}
  FunctionEnd

  ; Out: the words of the row in $onartText: what it is, and for the engines what is there.
  Function un.OnartLabel
    ${Switch} $onartKey
      ${Case} "program"
        StrCpy $onartText "$(onartUnRowProgram)"
        ${Break}
      ${Case} "gallery"
        StrCpy $onartText "$(onartUnRowGallery)"
        ${Break}
      ${Case} "data"
        StrCpy $onartText "$(onartUnRowData)"
        ${Break}
      ${Case} "engines"
        StrCpy $onartText "$(onartUnRowEngines)"
        ${If} $onartName != ""
          StrCpy $onartText "$onartText: $onartName"
        ${EndIf}
        ${Break}
      ${Default}
        StrCpy $onartText "$(onartUnRowModels)"
        ${Break}
    ${EndSwitch}
  FunctionEnd

  ; Out: the line under the row in $onartText: its folder, whose folder another copy needs, or what an unmarked folder gives up.
  Function un.OnartFolderLine
    ${If} $onartKept != ""
      StrCpy $onartText "$(onartUnKept) $onartWhere"
    ${ElseIf} $onartUnmarked == "1"
      StrCpy $onartText "$onartWhere $(onartUnOnlyCreated)"
    ${Else}
      StrCpy $onartText "$onartWhere"
    ${EndIf}
  FunctionEnd

  ; Makes the three controls of the row in the row variables at $onartY: its tick with the words, its size on the right and its
  ; folder under it, greyed and clipped in the middle when it is long. The tick's handle goes to the ini file under the row's index.
  Function un.OnartAddRow
    ; nsDialogs reads a plain number as pixels and a number with "u" as dialog units: every place and height here carries the "u",
    ; or the rows would be laid out in pixels and the folder line drawn over the next row.
    StrCpy $onartUnit "u"
    Call un.OnartLabel
    StrCpy $onartPos "$onartY$onartUnit"
    ${NSD_CreateCheckBox} 0 $onartPos 76% ${ONART_LINE_HEIGHT}u "$onartText"
    Pop $onartBox
    StrCpy $onartTemp $onartKb
    StrCpy $onartMore $onartPartial
    Call un.OnartSize
    nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_RIGHT}|${SS_NOPREFIX} 0 76% $onartPos 24% ${ONART_LINE_HEIGHT}u "$onartText"
    Pop $0
    IntOp $onartTemp $onartY + ${ONART_LINE_HEIGHT}
    StrCpy $onartPos "$onartTemp$onartUnit"
    Call un.OnartFolderLine
    nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_PATHELLIPSIS}|${SS_NOPREFIX} 0 4% $onartPos 96% ${ONART_FOLDER_HEIGHT}u "$onartText"
    Pop $0
    SetCtlColors $0 0x808080 transparent
    ${If} $onartKey == "program"
      ; the finish page adds this size to what the removal measured: the program's files go after it
      StrCpy $onartProgramKb $onartKb
      ${NSD_Check} $onartBox
      EnableWindow $onartBox 0
    ${ElseIf} $onartKept != ""
      ; a row another copy keeps has no tick and none can be given; the finish page says why it stayed
      EnableWindow $onartBox 0
      WriteINIStr "$PLUGINSDIR\offer.ini" shared $onartKey 1
    ${Else}
      ${NSD_Check} $onartBox
      ${NSD_OnClick} $onartBox un.OnartTicked
    ${EndIf}
    WriteINIStr "$PLUGINSDIR\offer.ini" hwnd $onartIndex $onartBox
    IntOp $onartY $onartY + ${ONART_ROW_STEP}
  FunctionEnd

  ; Whether the tick of the row at $onartIndex is on: "1" in $onartTemp.
  Function un.OnartIsTicked
    ReadINIStr $onartBox "$PLUGINSDIR\offer.ini" hwnd $onartIndex
    SendMessage $onartBox ${BM_GETCHECK} 0 0 $onartTemp
  FunctionEnd

  ; Out: the size the ticked rows hold, as text in $onartText (a lower bound says so), read from the list file and the ticks.
  Function un.OnartTickedSize
    FileOpen $onartFile $onartListFile r
    FileSeek $onartFile 2 SET
    StrCpy $onartTotal 0
    StrCpy $onartMore ""
    StrCpy $onartIndex 0
    Call un.OnartReadRow
    ${While} $onartKey != ""
      Call un.OnartIsTicked
      ${If} $onartTemp == ${BST_CHECKED}
        IntOp $onartTotal $onartTotal + $onartKb
        ${If} $onartPartial == "1"
          StrCpy $onartMore "1"
        ${EndIf}
      ${EndIf}
      IntOp $onartIndex $onartIndex + 1
      Call un.OnartReadRow
    ${EndWhile}
    FileClose $onartFile
    StrCpy $onartTemp $onartTotal
    Call un.OnartSize
  FunctionEnd

  ; The line under the list: what the ticked rows free.
  Function un.OnartShowSum
    Call un.OnartTickedSize
    ${NSD_SetText} $onartSum "$(onartUnFrees) $onartText"
  FunctionEnd

  ; nsDialogs calls this when a tick is clicked, with the tick's handle on the stack: the sum moves.
  Function un.OnartTicked
    Pop $0
    Call un.OnartShowSum
  FunctionEnd

  ; The page draws at once with a line saying it is counting (the forward button waits); a timer then runs the list script, so the
  ; window is on screen however long the count takes, and un.OnartOfferCount puts the rows in their place.
  Function un.OnartOfferCreate
    ; An upgrade runs this uninstaller too; it removes the old files only.
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ; A silent run shows no page: the program's files only.
    ${If} ${Silent}
      Abort
    ${EndIf}
    InitPluginsDir
    StrCpy $onartProgramKb 0
    StrCpy $onartListFile "$PLUGINSDIR\offer.txt"
    StrCpy $onartTickedFile "$PLUGINSDIR\ticked.txt"
    Delete $onartListFile
    Delete $onartTickedFile
    Delete "$PLUGINSDIR\offer.ini"
    !insertmacro MUI_HEADER_TEXT "$(onartUnTitle)" "$(onartUnSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 24u "$(onartUnCounting)"
    Pop $onartCounting
    ; the forward button removes what is ticked, so it reads as the stock uninstall button rather than as Next
    GetDlgItem $0 $HWNDPARENT 1
    ${NSD_SetText} $0 "$(^UninstallBtn)"
    EnableWindow $0 0
    ${NSD_CreateTimer} un.OnartOfferCount ${ONART_TIMER_MS}
    nsDialogs::Show
  FunctionEnd

  ; Runs on the page's timer, once: the list script's rows go onto the page (with the program alone, its row alone). A script that
  ; failed, ran out of its time or listed nothing leaves the program's row and a line saying the rest could not be listed: the page
  ; is always shown, and the removal is never reached without it.
  Function un.OnartOfferCount
    ${NSD_KillTimer} un.OnartOfferCount
    nsExec::ExecToStack /TIMEOUT=${ONART_LIST_TIMEOUT_MS} `"$INSTDIR\resources\node\node.exe" "$INSTDIR\resources\uninstall\offer.ts" list --install "$INSTDIR" --out "$onartListFile"`
    Pop $0
    Pop $1
    ${If} $0 != 0
    ${OrIfNot} ${FileExists} $onartListFile
      Goto onartOfferUnlisted
    ${EndIf}
    FileOpen $onartFile $onartListFile r
    ${If} $onartFile == ""
      Goto onartOfferUnlisted
    ${EndIf}
    FileSeek $onartFile 2 SET
    StrCpy $onartCount 0
    Call un.OnartReadRow
    ${While} $onartKey != ""
      IntOp $onartCount $onartCount + 1
      Call un.OnartReadRow
    ${EndWhile}
    FileClose $onartFile
    ${If} $onartCount < 1
      Goto onartOfferUnlisted
    ${EndIf}
    ShowWindow $onartCounting ${SW_HIDE}
    FileOpen $onartFile $onartListFile r
    FileSeek $onartFile 2 SET
    StrCpy $onartIndex 0
    StrCpy $onartY 0
    Call un.OnartReadRow
    ${While} $onartKey != ""
      Call un.OnartAddRow
      IntOp $onartIndex $onartIndex + 1
      Call un.OnartReadRow
    ${EndWhile}
    FileClose $onartFile
    StrCpy $onartUnit "u"
    IntOp $onartY $onartY + 1
    StrCpy $onartPos "$onartY$onartUnit"
    ${NSD_CreateLabel} 0 $onartPos 100% 22u ""
    Pop $onartSum
    Call un.OnartShowSum
    GetDlgItem $0 $HWNDPARENT 1
    EnableWindow $0 1
    Return
    onartOfferUnlisted:
    ; no list file is left, so leaving the page ticks nothing but the program's own files, which the uninstaller takes by name
    Delete $onartListFile
    ShowWindow $onartCounting ${SW_HIDE}
    ${NSD_CreateCheckBox} 0 0u 76% ${ONART_LINE_HEIGHT}u "$(onartUnRowProgram)"
    Pop $onartBox
    ${NSD_Check} $onartBox
    EnableWindow $onartBox 0
    nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_PATHELLIPSIS}|${SS_NOPREFIX} 0 4% ${ONART_LINE_HEIGHT}u 96% ${ONART_FOLDER_HEIGHT}u "$INSTDIR"
    Pop $0
    SetCtlColors $0 0x808080 transparent
    ${NSD_CreateLabel} 0 ${ONART_ROW_STEP}u 100% 22u "$(onartUnUnlisted)"
    Pop $0
    GetDlgItem $0 $HWNDPARENT 1
    EnableWindow $0 1
  FunctionEnd

  ; Leaving the page forward: the ticked rows' keys go to a file for the removal; the program's is always among them.
  Function un.OnartOfferLeave
    FileOpen $onartFile $onartListFile r
    ${If} $onartFile == ""
      Return
    ${EndIf}
    FileSeek $onartFile 2 SET
    StrCpy $onartIndex 0
    StrCpy $onartTemp2 ""
    Call un.OnartReadRow
    ${While} $onartKey != ""
      Call un.OnartIsTicked
      ${If} $onartTemp == ${BST_CHECKED}
        ${If} $onartTemp2 == ""
          FileOpen $onartTemp2 $onartTickedFile w
          FileWriteUTF16LE /BOM $onartTemp2 ""
        ${EndIf}
        FileWriteUTF16LE $onartTemp2 "$onartKey$\r$\n"
      ${EndIf}
      IntOp $onartIndex $onartIndex + 1
      Call un.OnartReadRow
    ${EndWhile}
    ${If} $onartTemp2 != ""
      FileClose $onartTemp2
    ${EndIf}
    FileClose $onartFile
  FunctionEnd

  ; Stops this install's studio before anything is removed: the script runs the bundled launcher with this install's data folder
  ; (down --force, reap, status) and ends whatever still runs from $INSTDIR by its path, never by a name. When something still
  ; runs, a box says so: Retry stops it again, Cancel quits with nothing removed. Called by customCheckAppRunning, never for an
  ; upgrade.
  Function un.OnartStopStudio
    ${IfNot} ${FileExists} "$INSTDIR\resources\node\node.exe"
    ${OrIfNot} ${FileExists} "$INSTDIR\resources\uninstall\offer.ts"
      Return
    ${EndIf}
    onartStopAgain:
    DetailPrint "$(onartUnStopping)"
    nsExec::ExecToLog /TIMEOUT=${ONART_STOP_TIMEOUT_MS} `"$INSTDIR\resources\node\node.exe" "$INSTDIR\resources\uninstall\offer.ts" stop --install "$INSTDIR" --log "${ONART_STOP_LOG}"`
    Pop $0
    ${If} $0 != 0
      ; the reasons the stop gives (one line each, in the log file) go to the details; the file stays for whoever looks into it
      DetailPrint "stop: $0"
      FileOpen $1 "${ONART_STOP_LOG}" r
      ${If} $1 != ""
        onartStopReason:
        ClearErrors
        FileRead $1 $2
        ${IfNot} ${Errors}
          Push $2
          Call un.OnartTrim
          Pop $2
          DetailPrint "$2"
          Goto onartStopReason
        ${EndIf}
        FileClose $1
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONSTOP "$(onartUnNotStopped)" /SD IDCANCEL IDRETRY onartStopAgain
      SetErrorLevel 2
      Quit
    ${EndIf}
  FunctionEnd

  ; Hands the ticked keys to the script, which removes those rows and writes what stayed. Called by customRemoveFiles before the
  ; app's own files go.
  Function un.OnartRemoveOffered
    ${If} ${isUpdated}
      Return
    ${EndIf}
    ${IfNot} ${FileExists} "$PLUGINSDIR\ticked.txt"
      Return
    ${EndIf}
    DetailPrint "$(onartUnRemoving)"
    ; A bounded wait: whatever the script does, the uninstall goes on with the app's own files after ONART_REMOVE_TIMEOUT_MS.
    nsExec::ExecToLog /TIMEOUT=${ONART_REMOVE_TIMEOUT_MS} `"$INSTDIR\resources\node\node.exe" "$INSTDIR\resources\uninstall\offer.ts" apply --install "$INSTDIR" --keys-file "$PLUGINSDIR\ticked.txt" --result "$PLUGINSDIR\stayed.txt"`
    Pop $0
    ${If} $0 == "timeout"
      DetailPrint "$(onartUnRemovalTimedOut)"
    ${EndIf}
    Delete "$PLUGINSDIR\ticked.txt"
  FunctionEnd

  ; Out: the words of a row that stayed, in $onartText.
  Function un.OnartStayedRow
    ${Switch} $onartKey
      ${Case} "gallery"
        StrCpy $onartText "$(onartUnRowGallery)"
        ${Break}
      ${Case} "data"
        StrCpy $onartText "$(onartUnRowData)"
        ${Break}
      ${Case} "engines"
        StrCpy $onartText "$(onartUnRowEngines)"
        ${Break}
      ${Default}
        StrCpy $onartText "$(onartUnRowModels)"
        ${Break}
    ${EndSwitch}
  FunctionEnd

  ; The finish page's text label is a variable of the stock finish page, which the stock script declares after this macro: declared
  ; here first (the macro holds the declaration once), so the function below can name it.
  !insertmacro MUI_FINISHPAGE_INTERFACE

  ; The removal's page says, under its stock header, that the removal is on and may take minutes (the title is the finish page's
  ; own once it ends). Runs after the stock page's own header text.
  Function un.OnartProgressShow
    !insertmacro MUI_HEADER_TEXT "$(onartUnProgressTitle)" "$(onartUnProgressSubtitle)"
  FunctionEnd

  ; Out: the finish page's first line in $onartStays, "" when nothing is known to have gone. What went is the size the removal
  ; script measured (the "freed" record) plus the program row's listed size, because the program's own files go right after the
  ; script, by name: a full uninstall reads here what the choice page promised, a partial one less.
  Function un.OnartFreedLine
    StrCpy $onartStays ""
    StrCpy $onartTotal $onartProgramKb
    ${If} ${FileExists} "$PLUGINSDIR\stayed.txt"
      FileOpen $onartFile "$PLUGINSDIR\stayed.txt" r
      FileSeek $onartFile 2 SET
      Call un.OnartReadLine
      ${If} $0 == "freed"
        Call un.OnartReadLine
        IntOp $onartTotal $onartTotal + $0
      ${EndIf}
      FileClose $onartFile
    ${EndIf}
    ${If} $onartTotal > 0
      StrCpy $onartTemp $onartTotal
      StrCpy $onartMore ""
      Call un.OnartSize
      StrCpy $onartStays "$(onartUnFreed) $onartText."
    ${EndIf}
  FunctionEnd

  ; The finish page's text (its title says Onart is removed): the size the removal took away, as the script measured it (the
  ; first record of the file, three lines: "freed", the kilobytes, an empty line), then a record to each place that stayed (three
  ; lines each: what it is, the row, the folder), a row another copy of Onart needs with the reason. A run that measured nothing
  ; and left nothing says only the title.
  Function un.OnartFinishShow
    Call un.OnartFreedLine
    ${If} ${FileExists} "$PLUGINSDIR\stayed.txt"
      FileOpen $onartFile "$PLUGINSDIR\stayed.txt" r
      FileSeek $onartFile 2 SET
      Call un.OnartReadLine
      StrCpy $onartTemp $0
      ${If} $onartTemp == "freed"
        Call un.OnartReadLine ; the kilobytes, which the line above the records already holds
        Call un.OnartReadLine ; the record's empty third line
        Call un.OnartReadLine
        StrCpy $onartTemp $0
      ${EndIf}
      ${If} $onartTemp != ""
        ${If} $onartStays != ""
          StrCpy $onartStays "$onartStays$\r$\n$\r$\n"
        ${EndIf}
        StrCpy $onartStays "$onartStays$(onartUnLeft)"
      ${EndIf}
      ${While} $onartTemp != ""
        Call un.OnartReadLine
        StrCpy $onartKey $0
        Call un.OnartReadLine
        StrCpy $onartWhere $0
        ${If} $onartTemp == "kept"
          Call un.OnartStayedRow
          ReadINIStr $onartTemp2 "$PLUGINSDIR\offer.ini" shared $onartKey
          ${If} $onartTemp2 == "1"
            StrCpy $onartText "$onartText $(onartUnSharedWhy)"
          ${EndIf}
          StrCpy $onartStays "$onartStays$\r$\n$onartText$\r$\n$onartWhere"
        ${ElseIf} $onartTemp == "failed"
          StrCpy $onartStays "$onartStays$\r$\n$onartWhere: $(onartUnLeftFailed)"
        ${Else}
          StrCpy $onartStays "$onartStays$\r$\n$onartWhere: $(onartUnLeftOthers)"
        ${EndIf}
        Call un.OnartReadLine
        StrCpy $onartTemp $0
      ${EndWhile}
      FileClose $onartFile
    ${EndIf}
    ${NSD_SetText} $mui.FinishPage.Text "$onartStays"
  FunctionEnd
!macroend
