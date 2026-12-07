; Onart uninstall wizard page. After the stock welcome page the uninstaller lists what Onart brought onto the PC (the engines, the
; models Onart downloaded, its caches), each with its size and a tick; nothing is ticked at first. The list comes from
; resources\uninstall\offer.ts (scripts/build-installer/uninstall/), which the bundled node.exe runs: only what a record of
; Onart's own says Onart brought is listed, never the gallery, the data or a model the user added, and a row another installed copy
; of Onart still uses is shown without a tick. The ticked keys go to a file; customRemoveFiles (guards.nsh) hands that file back to the
; same script, which computes the list again and removes exactly the listed rows whose key is ticked, before the app's own files go.
;
; Rules, each pinned by scripts/build-installer/uninstall-page.test.ts (what is offered and removed: uninstall-offer.test.ts):
;   a. Nothing is ticked at first and a silent uninstall (no page) ticks nothing: it removes only the app, as before.
;   b. An upgrade (--updated) never shows the page and never runs the removal.
;   c. The page and the removal never name a folder of the user's: the script reads the install folder and nothing else is given to it
;      but the keys the user ticked. There is no "RMDir /r" here: the install folder is never removed recursively (guards.nsh rule 1).
;   d. A failed or empty list skips the page (Abort): the uninstall goes on as it always did.
; Messages are ASCII on purpose (this file is read as ANSI); the words are LangStrings of the generated include.

!ifdef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include WinMessages.nsh

  !define ONART_LVM_INSERTGROUP 0x1091
  !define ONART_LVM_ENABLEGROUPVIEW 0x109D
  !define ONART_LVM_GETCOLUMNWIDTH 0x101D
  !define ONART_LVN_ITEMCHANGED -101
  !define ONART_LV_STYLE 0x5081400D
  !define ONART_ROW_FIELDS 7
  ; The longest the uninstaller waits for the removal script: five minutes, ample for the engine's tens of thousands of files.
  !define ONART_REMOVE_TIMEOUT_MS 300000

  Var onartList
  Var onartSum
  Var onartCount
  Var onartBuffer
  Var onartStruct
  Var onartFile
  Var onartKey
  Var onartId
  Var onartGroup
  Var onartKb
  Var onartFiles
  Var onartKept
  Var onartName
  Var onartText
  Var onartIndex
  Var onartGroupNow
  Var onartGroupId
  Var onartTotal
  Var onartTemp
  Var onartTemp2
  Var onartListFile
  Var onartTickedFile
!endif

; The functions are defined where the stock script inserts this macro, after MUI2.nsh and the plugin folders: electron-builder
; reads this include before both, so a function body here (MUI_HEADER_TEXT, the StdUtils call behind ${isUpdated}) would not compile.
!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  !insertmacro onartOfferFunctions
  UninstPage custom un.OnartOfferCreate un.OnartOfferLeave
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
    StrCpy $onartId $0
    Call un.OnartReadLine
    StrCpy $onartGroup $0
    Call un.OnartReadLine
    StrCpy $onartKb $0
    Call un.OnartReadLine
    StrCpy $onartFiles $0
    Call un.OnartReadLine
    StrCpy $onartKept $0
    Call un.OnartReadLine
    StrCpy $onartName $0
  FunctionEnd

  ; In: kilobytes in $onartTemp. Out: the size as text in $onartText, GB with one decimal from 100MB up, else MB.
  Function un.OnartSize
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

  ; Out: the words of the row in $onartText: what it is, a build's folder name, the file count of a models row, what keeps it.
  Function un.OnartLabel
    ${Switch} $onartId
      ${Case} "engineComfy"
        StrCpy $onartText "$(onartUnRowEngineComfy)"
        ${Break}
      ${Case} "engineOld"
        StrCpy $onartText "$(onartUnRowEngineOld) $onartName"
        ${Break}
      ${Case} "engineLlama"
        StrCpy $onartText "$(onartUnRowEngineLlama)"
        ${Break}
      ${Case} "modelDiffusion"
        StrCpy $onartText "$(onartUnRowModelDiffusion), $(onartUnFiles) $onartFiles"
        ${Break}
      ${Case} "modelLora"
        StrCpy $onartText "$(onartUnRowModelLora), $(onartUnFiles) $onartFiles"
        ${Break}
      ${Case} "modelLlm"
        StrCpy $onartText "$(onartUnRowModelLlm), $(onartUnFiles) $onartFiles"
        ${Break}
      ${Case} "modelHelper"
        StrCpy $onartText "$(onartUnRowModelHelper), $(onartUnFiles) $onartFiles"
        ${Break}
      ${Default}
        StrCpy $onartText "$(onartUnRowCache)"
        ${Break}
    ${EndSwitch}
  FunctionEnd

  ; Out: the header of the row's group in $onartText, its number in $onartGroupId.
  Function un.OnartGroupHeader
    ${If} $onartGroup == "engine"
      StrCpy $onartGroupId 1
      StrCpy $onartText "$(onartUnGroupEngine)"
    ${ElseIf} $onartGroup == "model"
      StrCpy $onartGroupId 2
      StrCpy $onartText "$(onartUnGroupModel)"
    ${Else}
      StrCpy $onartGroupId 3
      StrCpy $onartText "$(onartUnGroupCache)"
    ${EndIf}
  FunctionEnd

  ; Sets the text of $onartBuffer to $onartText and makes the list item (or subitem $0 of item $onartIndex) say it.
  Function un.OnartItemText
    Exch $0
    System::Call '*$onartBuffer(&t${NSIS_MAX_STRLEN} "$onartText")'
    System::Call '*$onartStruct(i 1, i $onartIndex, i $0, i 0, i 0, p $onartBuffer, i 0, i 0, p 0, i 0, i 0, i 0, p 0)'
    SendMessage $onartList ${LVM_SETITEMTEXTW} $onartIndex $onartStruct
    Pop $0
  FunctionEnd

  ; Takes the checkbox off item $onartIndex (state image 0).
  Function un.OnartNoTick
    System::Call '*$onartStruct(i 8, i $onartIndex, i 0, i 0, i ${LVIS_STATEIMAGEMASK}, p 0, i 0, i 0, p 0, i 0, i 0, i 0, p 0)'
    SendMessage $onartList ${LVM_SETITEMSTATE} $onartIndex $onartStruct
  FunctionEnd

  ; The sum of the ticked rows in the line under the list.
  Function un.OnartShowSum
    StrCpy $onartTotal 0
    StrCpy $onartIndex 0
    ${While} $onartIndex < $onartCount
      ReadINIStr $onartTemp "$PLUGINSDIR\offer.ini" kept $onartIndex
      ${If} $onartTemp == "0"
        SendMessage $onartList ${LVM_GETITEMSTATE} $onartIndex ${LVIS_STATEIMAGEMASK} $onartTemp
        IntOp $onartTemp $onartTemp >> 12
        ${If} $onartTemp == 2
          ReadINIStr $onartTemp "$PLUGINSDIR\offer.ini" kb $onartIndex
          IntOp $onartTotal $onartTotal + $onartTemp
        ${EndIf}
      ${EndIf}
      IntOp $onartIndex $onartIndex + 1
    ${EndWhile}
    ${If} $onartTotal == 0
      StrCpy $onartText "$(onartUnOnlyApp)"
    ${Else}
      StrCpy $onartTemp $onartTotal
      Call un.OnartSize
    ${EndIf}
    ${NSD_SetText} $onartSum "$(onartUnSum): $onartText"
  FunctionEnd

  ; nsDialogs calls this for every notification of the list: a tick that changes moves the sum.
  Function un.OnartOfferNotify
    Pop $0
    Pop $1
    Pop $2
    ${If} $1 = ${ONART_LVN_ITEMCHANGED}
      Call un.OnartShowSum
    ${EndIf}
  FunctionEnd

  Function un.OnartOfferCreate
    ; An upgrade runs this uninstaller too; it removes the old files only.
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\node\node.exe"
    ${OrIfNot} ${FileExists} "$INSTDIR\resources\uninstall\offer.ts"
      Abort
    ${EndIf}
    InitPluginsDir
    StrCpy $onartListFile "$PLUGINSDIR\offer.txt"
    StrCpy $onartTickedFile "$PLUGINSDIR\ticked.txt"
    Delete $onartListFile
    Delete $onartTickedFile
    Delete "$PLUGINSDIR\offer.ini"
    nsExec::ExecToStack `"$INSTDIR\resources\node\node.exe" "$INSTDIR\resources\uninstall\offer.ts" list --install "$INSTDIR" --out "$onartListFile"`
    Pop $0
    Pop $1
    ${If} $0 != 0
    ${OrIfNot} ${FileExists} $onartListFile
      Abort
    ${EndIf}
    FileOpen $onartFile $onartListFile r
    ${If} $onartFile == ""
      Abort
    ${EndIf}
    FileSeek $onartFile 2 SET
    ; The first row decides whether there is anything to offer.
    Call un.OnartReadRow
    ${If} $onartKey == ""
      FileClose $onartFile
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "$(onartUnTitle)" "$(onartUnSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      FileClose $onartFile
      Abort
    ${EndIf}
    nsDialogs::CreateControl SysListView32 ${ONART_LV_STYLE} 0x200 0 0 100% 96u ""
    Pop $onartList
    SendMessage $onartList ${LVM_SETEXTENDEDLISTVIEWSTYLE} 0 0x10424
    SendMessage $onartList ${ONART_LVM_ENABLEGROUPVIEW} 1 0
    ; Two columns: what it is, and its size on the right (a sixth of the list). The first takes what the second and the scroll bar leave.
    System::Call '*(i 0, i 0, i 0, i 0) p .r5'
    System::Call 'user32::GetClientRect(p $onartList, p r5)'
    System::Call '*$5(i, i, i .r7, i)'
    System::Free $5
    System::Call 'user32::GetSystemMetrics(i 2) i .r8'
    IntOp $6 $7 / 6
    IntOp $7 $7 - $6
    IntOp $7 $7 - $8
    System::Call '*(i 3, i 0, i $7, p 0, i 0, i 0, i 0, i 0, i 0, i 0) p .r5'
    SendMessage $onartList ${LVM_INSERTCOLUMNW} 0 $5
    System::Call '*$5(i 3, i 1, i $6, p 0, i 0, i 1, i 0, i 0, i 0, i 0)'
    SendMessage $onartList ${LVM_INSERTCOLUMNW} 1 $5
    System::Free $5
    System::Call '*(&t${NSIS_MAX_STRLEN}) p .s'
    Pop $onartBuffer
    System::Call '*(i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0) p .s'
    Pop $onartStruct
    StrCpy $onartIndex 0
    StrCpy $onartGroupNow ""
    ${While} $onartKey != ""
      ${If} $onartGroup != $onartGroupNow
        StrCpy $onartGroupNow $onartGroup
        Call un.OnartGroupHeader
        System::Call '*$onartBuffer(&t${NSIS_MAX_STRLEN} "$onartText")'
        System::Call '*(i 40, i 0x11, p $onartBuffer, i 0, p 0, i 0, i $onartGroupId, i 0, i 0, i 0) p .r6'
        SendMessage $onartList ${ONART_LVM_INSERTGROUP} -1 $6
        System::Free $6
      ${EndIf}
      Call un.OnartGroupHeader
      Call un.OnartLabel
      System::Call '*$onartBuffer(&t${NSIS_MAX_STRLEN} "$onartText")'
      System::Call '*$onartStruct(i 0x101, i $onartIndex, i 0, i 0, i 0, p $onartBuffer, i 0, i 0, p 0, i 0, i $onartGroupId, i 0, p 0)'
      SendMessage $onartList ${LVM_INSERTITEMW} 0 $onartStruct
      StrCpy $onartTemp $onartKb
      Call un.OnartSize
      Push 1
      Call un.OnartItemText
      ${If} $onartKept == ""
        WriteINIStr "$PLUGINSDIR\offer.ini" kept $onartIndex 0
        WriteINIStr "$PLUGINSDIR\offer.ini" kb $onartIndex $onartKb
      ${Else}
        ; A row another copy keeps has no tick (state image 0, no checkbox) and says who needs it on a line of its own below.
        Call un.OnartNoTick
        WriteINIStr "$PLUGINSDIR\offer.ini" kept $onartIndex 1
        IntOp $onartIndex $onartIndex + 1
        StrCpy $onartText "     $(onartUnKept) ($onartKept)"
        System::Call '*$onartBuffer(&t${NSIS_MAX_STRLEN} "$onartText")'
        System::Call '*$onartStruct(i 0x101, i $onartIndex, i 0, i 0, i 0, p $onartBuffer, i 0, i 0, p 0, i 0, i $onartGroupId, i 0, p 0)'
        SendMessage $onartList ${LVM_INSERTITEMW} 0 $onartStruct
        Call un.OnartNoTick
        WriteINIStr "$PLUGINSDIR\offer.ini" kept $onartIndex 1
      ${EndIf}
      IntOp $onartIndex $onartIndex + 1
      Call un.OnartReadRow
    ${EndWhile}
    FileClose $onartFile
    StrCpy $onartCount $onartIndex
    ${NSD_CreateLabel} 0 100u 100% 16u "$(onartUnNote)"
    Pop $0
    ${NSD_CreateLabel} 0 120u 100% 10u ""
    Pop $onartSum
    Call un.OnartShowSum
    ${NSD_SetFocus} $onartList
    GetFunctionAddress $0 un.OnartOfferNotify
    nsDialogs::OnNotify $onartList $0
    nsDialogs::Show
    System::Free $onartBuffer
    System::Free $onartStruct
  FunctionEnd

  ; Leaving the page forward: the ticked rows' keys go to a file for the removal; nothing ticked leaves no file.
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
      ${If} $onartKept == ""
        SendMessage $onartList ${LVM_GETITEMSTATE} $onartIndex ${LVIS_STATEIMAGEMASK} $onartTemp
        IntOp $onartTemp $onartTemp >> 12
        ${If} $onartTemp == 2
          ${If} $onartTemp2 == ""
            FileOpen $onartTemp2 $onartTickedFile w
            FileWriteUTF16LE /BOM $onartTemp2 ""
          ${EndIf}
          FileWriteUTF16LE $onartTemp2 "$onartKey$\r$\n"
        ${EndIf}
      ${Else}
        IntOp $onartIndex $onartIndex + 1 ; its line of words
      ${EndIf}
      IntOp $onartIndex $onartIndex + 1
      Call un.OnartReadRow
    ${EndWhile}
    ${If} $onartTemp2 != ""
      FileClose $onartTemp2
    ${EndIf}
    FileClose $onartFile
  FunctionEnd

  ; Hands the ticked keys to the script, which removes those rows. Called by customRemoveFiles before the app's own files go.
  Function un.OnartRemoveOffered
    ${If} ${isUpdated}
      Return
    ${EndIf}
    ${IfNot} ${FileExists} "$PLUGINSDIR\ticked.txt"
      Return
    ${EndIf}
    DetailPrint "$(onartUnRemoving)"
    ; A bounded wait: whatever the script does, the uninstall goes on with the app's own files after ONART_REMOVE_TIMEOUT_MS.
    nsExec::ExecToLog /TIMEOUT=${ONART_REMOVE_TIMEOUT_MS} `"$INSTDIR\resources\node\node.exe" "$INSTDIR\resources\uninstall\offer.ts" apply --install "$INSTDIR" --keys-file "$PLUGINSDIR\ticked.txt"`
    Pop $0
    ${If} $0 == "timeout"
      DetailPrint "$(onartUnRemovalTimedOut)"
    ${EndIf}
    Delete "$PLUGINSDIR\ticked.txt"
  FunctionEnd
!macroend
