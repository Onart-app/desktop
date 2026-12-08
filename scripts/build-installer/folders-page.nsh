; Onart installer folder page: where Onart lives. Two fields, each with its Browse button and a line under it: the Onart folder
; (the program goes into <Onart folder>\${ONART_PROGRAM_FOLDER}, the app keeps its data and projects beside it) and the folder for
; engines and models (by default <Onart folder>\${ONART_HEAVY_FOLDER}). It replaces the stock directory page and stands after the
; stock install-mode page, so the folder it sets is the one the install section uses.
;
; Rules, each pinned by scripts/build-installer/folders-page.test.ts (the refusals are the table FOLDER_REFUSALS of plan.ts):
;   a. The Onart folder starts as %USERPROFILE%\${PRODUCT_NAME}, the second field as <Onart folder>\${ONART_HEAVY_FOLDER}.
;   b. An update (--updated) and a run over a registered install show no page: their folders stay as they are (guards.nsh rule 3).
;   c. The second field follows the first while it holds what it was last given; once edited it stays as the user left it.
;   d. A refused field shows its reason on the line under it and the Install button is off; otherwise the line says what is
;      needed and the room free on the field's drive. Leaving the page judges both again, so no key press installs past a refusal.
;   e. The same judge (OnartJudge) refuses a silent install's Onart folder in customInit (guards.nsh).
; Messages are ASCII on purpose (this file is read as ANSI); the words are LangStrings of the generated include.

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh

  Var onartFoldersTemp
  Var onartOnartField
  Var onartHeavyField
  Var onartOnartLine
  Var onartHeavyLine
  Var onartOnartReason
  Var onartHeavyReason
  ; What the second field was last given by following the first (rule c).
  Var onartFollowed
  ; Set by OnartJudge: the drive's letter and the room free on it as text ("" when it cannot be read).
  Var onartDrive
  Var onartFree
  ; The program's size as text.
  Var onartNeeded
!endif

; The functions are defined where the stock script inserts this macro, after MUI2.nsh and StdUtils: electron-builder reads this
; include before both, so a function body at the top (MUI_HEADER_TEXT, the StdUtils call behind ${isUpdated}) would not compile.
!macro customPageAfterChangeDir
  !insertmacro onartFoldersFunctions
  Page custom OnartFoldersCreate OnartFoldersLeave
!macroend

; In OnartJudge: REASON when FOLDER is BASE or lies in it.
!macro onartRefuseWithin FOLDER BASE REASON
  Push "${FOLDER}"
  Push "${BASE}"
  Call OnartWithin
  Pop $3
  ${If} $3 == 1
    StrCpy $2 "${REASON}"
    Goto onartJudged
  ${EndIf}
!macroend

!macro onartFoldersFunctions
  ; In: a folder on the stack. Out: the folder without the backslashes and spaces at its end ("D:\" gives "D:").
  Function OnartTrimFolder
    Exch $0
    Push $1
    onartTrimFolderLoop:
      StrCpy $1 $0 1 -1
      ${If} $1 == "\"
      ${OrIf} $1 == " "
        StrCpy $0 $0 -1
        Goto onartTrimFolderLoop
      ${EndIf}
    Pop $1
    Exch $0
  FunctionEnd

  ; In: a folder, then a base on top of the stack. Out: 1 when the folder is the base or lies in it (any case), else 0.
  Function OnartWithin
    Exch $1
    Exch
    Exch $0
    Push $2
    Push $3
    StrCpy $2 0
    ${If} $1 != ""
      StrLen $3 $1
      StrCpy $2 $0 $3
      ${If} $2 == $1
        StrCpy $2 $0 1 $3
        ${If} $2 == ""
        ${OrIf} $2 == "\"
          StrCpy $2 1
        ${Else}
          StrCpy $2 0
        ${EndIf}
      ${Else}
        StrCpy $2 0
      ${EndIf}
    ${EndIf}
    StrCpy $0 $2
    Pop $3
    Pop $2
    Exch $0
    Exch
    Pop $1
  FunctionEnd

  ; In: a folder on the stack. Out: the room free on its drive in MB, read at the nearest folder of it that is there ("" when it
  ; cannot be read).
  Function OnartFreeMb
    Exch $0
    Push $1
    Push $2
    Push $3
    onartFreeUp:
    StrLen $1 $0
    ${If} $1 <= 2
      StrCpy $0 "$0\"
    ${Else}
      ${IfNot} ${FileExists} "$0\*.*"
        StrCpy $2 $1
        onartFreeCut:
          IntOp $2 $2 - 1
          StrCpy $3 $0 1 $2
          ${If} $3 != "\"
          ${AndIf} $2 > 0
            Goto onartFreeCut
          ${EndIf}
        StrCpy $0 $0 $2
        Goto onartFreeUp
      ${EndIf}
    ${EndIf}
    System::Call 'kernel32::GetDiskFreeSpaceExW(w r0, *l .r1, p 0, p 0)i .r2'
    ${If} $2 == 0
      StrCpy $0 ""
    ${Else}
      System::Int64Op $1 / 1048576
      Pop $0
    ${EndIf}
    Pop $3
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  ; In: a size in MB on the stack. Out: the size as text, GB with one decimal from 100MB up, else MB.
  Function OnartSizeText
    Exch $0
    Push $1
    ${If} $0 >= 100
      IntOp $0 $0 * 10
      IntOp $0 $0 / 1024
      IntOp $1 $0 % 10
      IntOp $0 $0 / 10
      StrCpy $0 "$0$(onartFoldersDecimal)$1GB"
    ${Else}
      StrCpy $0 "$0MB"
    ${EndIf}
    Pop $1
    Exch $0
  FunctionEnd

  ; In: a folder, then its field ("onart" or "heavy") on top of the stack. Out: why the folder is refused (a reason of
  ; FOLDER_REFUSALS), "" when it is not. Sets $onartDrive and $onartFree. The heavy field is judged against $onartOnart.
  Function OnartJudge
    Exch $1
    Exch
    Exch $0
    Push $2
    Push $3
    Push $4
    StrCpy $2 ""
    StrCpy $onartFree ""
    StrCpy $onartDrive $0 1
    StrLen $3 $0
    ${If} $3 == 2
      StrCpy $3 $0 1 1
      ${If} $3 == ":"
        StrCpy $2 "top"
        Goto onartJudged
      ${EndIf}
    ${EndIf}
    StrCpy $3 $0 2 1
    ${If} $3 != ":\"
      StrCpy $2 "path"
      Goto onartJudged
    ${EndIf}
    StrCpy $3 3
    onartJudgeChar:
      StrCpy $4 $0 1 $3
      ${If} $4 != ""
        ${If} $4 == "*"
        ${OrIf} $4 == "?"
        ${OrIf} $4 == "$\""
        ${OrIf} $4 == "<"
        ${OrIf} $4 == ">"
        ${OrIf} $4 == "|"
        ${OrIf} $4 == ":"
        ${OrIf} $4 == "/"
          StrCpy $2 "path"
          Goto onartJudged
        ${EndIf}
        IntOp $3 $3 + 1
        Goto onartJudgeChar
      ${EndIf}
    ; The deepest path the install writes under a folder must stay within the Windows limit: the Onart folder's by the packed
    ; files (plan.ts longestOnartFolder), the folder for engines and models' by the engine's (infra's engineFolderLimits).
    StrLen $3 $0
    StrCpy $4 ${ONART_FOLDER_MAX_LENGTH}
    ${If} $1 == "heavy"
      StrCpy $4 ${ONART_HEAVY_MAX_LENGTH}
    ${EndIf}
    ${If} $3 > $4
      StrCpy $2 "long"
      Goto onartJudged
    ${EndIf}
    ; 0 is a drive of no known kind, 1 a drive with no root: neither is there to install on.
    System::Call 'kernel32::GetDriveTypeW(w "$onartDrive:\")i .r3'
    ${If} $3 <= 1
      StrCpy $2 "drive"
      Goto onartJudged
    ${EndIf}
    ; 4 is a network drive: the studio's database and files stay on a drive of this PC, as the shell's data folder must.
    ${If} $3 == 4
      StrCpy $2 "path"
      Goto onartJudged
    ${EndIf}
    !insertmacro onartRefuseWithin $0 $WINDIR "system"
    !insertmacro onartRefuseWithin $0 $PROGRAMFILES "system"
    !insertmacro onartRefuseWithin $0 $PROGRAMFILES64 "system"
    ReadEnvStr $4 ProgramData
    !insertmacro onartRefuseWithin $0 $4 "system"
    ${If} $0 == $PROFILE
      StrCpy $2 "system"
      Goto onartJudged
    ${EndIf}
    ${If} $1 == "heavy"
      !insertmacro onartRefuseWithin $0 "$onartOnart\${ONART_PROGRAM_FOLDER}" "inside"
      !insertmacro onartRefuseWithin $0 "$onartOnart\data" "inside"
      !insertmacro onartRefuseWithin $0 "$onartOnart\projects" "inside"
    ${EndIf}
    Push $0
    Call OnartFreeMb
    Pop $3
    ${If} $3 != ""
      Push $3
      Call OnartSizeText
      Pop $onartFree
      ${If} $1 == "onart"
        IntOp $4 ${APP_64_UNPACKED_SIZE} / 1024
        ${If} $3 < $4
          StrCpy $2 "room"
          Goto onartJudged
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${If} $1 == "onart"
      Push $0
      Call OnartFolderProblem
      Pop $2
    ${EndIf}
    onartJudged:
    StrCpy $0 $2
    Pop $4
    Pop $3
    Pop $2
    Exch $0
    Exch
    Pop $1
  FunctionEnd

  ; In: a reason of FOLDER_REFUSALS on the stack. Out: its words.
  Function OnartReasonWord
    Exch $0
    ${Switch} $0
      ${Case} "path"
        StrCpy $0 "$(onartFoldersNoPath)"
        ${Break}
      ${Case} "long"
        StrCpy $0 "$(onartFoldersLong)"
        ${Break}
      ${Case} "top"
        StrCpy $0 "$(onartFoldersTop)"
        ${Break}
      ${Case} "drive"
        StrCpy $0 "$(onartFoldersNoDrive)"
        ${Break}
      ${Case} "system"
        StrCpy $0 "$(onartFoldersSystem)"
        ${Break}
      ${Case} "inside"
        StrCpy $0 "$(onartFoldersInside)"
        ${Break}
      ${Case} "room"
        StrCpy $0 "$(onartFoldersRoom)"
        ${Break}
      ${Case} "full"
        StrCpy $0 "$(onartFoldersFull)"
        ${Break}
    ${EndSwitch}
    Exch $0
  FunctionEnd

  ; In: a folder on the stack. Out: 1 when it is missing or holds nothing (a folder made with the Browse dialog's New folder), else 0.
  Function OnartEmptyFolder
    Exch $0
    Push $1
    Push $2
    Push $3
    StrCpy $1 1
    ${If} ${FileExists} "$0\*.*"
      FindFirst $2 $3 "$0\*.*"
      onartEmptyLoop:
        StrCmp $3 "" onartEmptyListed
        StrCmp $3 "." onartEmptyNext
        StrCmp $3 ".." onartEmptyNext
        StrCpy $1 0
        Goto onartEmptyListed
      onartEmptyNext:
        FindNext $2 $3
        Goto onartEmptyLoop
      onartEmptyListed:
        FindClose $2
    ${EndIf}
    StrCpy $0 $1
    Pop $3
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  ; The chosen folders are taken: the program goes into the Onart folder's program folder, and each chosen folder that is missing
  ; or empty is noted for the uninstaller, which removes it when it is empty again (guards.nsh rule 14).
  Function OnartTakeFolders
    StrCpy $onartMadeOnart ""
    StrCpy $onartMadeHeavy ""
    Push $onartOnart
    Call OnartEmptyFolder
    Pop $onartFoldersTemp
    ${If} $onartFoldersTemp == 1
      StrCpy $onartMadeOnart $onartOnart
    ${EndIf}
    Push $onartHeavy
    Call OnartEmptyFolder
    Pop $onartFoldersTemp
    ${If} $onartFoldersTemp == 1
      StrCpy $onartMadeHeavy $onartHeavy
    ${EndIf}
    StrCpy $INSTDIR "$onartOnart\${ONART_PROGRAM_FOLDER}"
  FunctionEnd

  ; Rule d: reads both fields, judges each, writes its line (the reason in red, or what is needed and the room free in grey) and
  ; turns the Install button on only when neither is refused.
  Function OnartFoldersCheck
    ${NSD_GetText} $onartOnartField $onartFoldersTemp
    Push $onartFoldersTemp
    Call OnartTrimFolder
    Pop $onartOnart
    ${NSD_GetText} $onartHeavyField $onartFoldersTemp
    Push $onartFoldersTemp
    Call OnartTrimFolder
    Pop $onartHeavy
    Push $onartOnart
    Push "onart"
    Call OnartJudge
    Pop $onartOnartReason
    ${If} $onartOnartReason == ""
      StrCpy $onartFoldersTemp "$(onartFoldersNeeds) $onartNeeded"
      ${If} $onartFree != ""
        StrCpy $onartFoldersTemp "$onartFoldersTemp $(onartFoldersFreeOn) $onartDrive: $onartFree"
      ${EndIf}
      SetCtlColors $onartOnartLine 0x808080 transparent
    ${Else}
      Push $onartOnartReason
      Call OnartReasonWord
      Pop $onartFoldersTemp
      SetCtlColors $onartOnartLine 0xC00000 transparent
    ${EndIf}
    ${NSD_SetText} $onartOnartLine $onartFoldersTemp
    Push $onartHeavy
    Push "heavy"
    Call OnartJudge
    Pop $onartHeavyReason
    ${If} $onartHeavyReason == ""
      StrCpy $onartFoldersTemp "$(onartFoldersHeavyFirst)"
      ${If} $onartFree != ""
        StrCpy $onartFoldersTemp "$onartFoldersTemp $(onartFoldersFreeOn) $onartDrive: $onartFree"
      ${EndIf}
      SetCtlColors $onartHeavyLine 0x808080 transparent
    ${Else}
      Push $onartHeavyReason
      Call OnartReasonWord
      Pop $onartFoldersTemp
      SetCtlColors $onartHeavyLine 0xC00000 transparent
    ${EndIf}
    ${NSD_SetText} $onartHeavyLine $onartFoldersTemp
    GetDlgItem $onartFoldersTemp $HWNDPARENT 1
    ${If} $onartOnartReason == ""
    ${AndIf} $onartHeavyReason == ""
      EnableWindow $onartFoldersTemp 1
    ${Else}
      EnableWindow $onartFoldersTemp 0
    ${EndIf}
  FunctionEnd

  ; Rule c: the second field follows the first while it holds what it was last given.
  Function OnartOnartChanged
    Pop $onartFoldersTemp
    ${NSD_GetText} $onartOnartField $onartFoldersTemp
    Push $onartFoldersTemp
    Call OnartTrimFolder
    Pop $onartOnart
    ${NSD_GetText} $onartHeavyField $onartFoldersTemp
    ${If} $onartFoldersTemp == $onartFollowed
      StrCpy $onartFollowed "$onartOnart\${ONART_HEAVY_FOLDER}"
      ${NSD_SetText} $onartHeavyField $onartFollowed
    ${EndIf}
    Call OnartFoldersCheck
  FunctionEnd

  Function OnartHeavyChanged
    Pop $onartFoldersTemp
    Call OnartFoldersCheck
  FunctionEnd

  Function OnartOnartBrowse
    Pop $onartFoldersTemp
    nsDialogs::SelectFolderDialog "$(onartFoldersOnart)" "$onartOnart"
    Pop $onartFoldersTemp
    ${If} $onartFoldersTemp != "error"
      ${NSD_SetText} $onartOnartField $onartFoldersTemp
    ${EndIf}
  FunctionEnd

  Function OnartHeavyBrowse
    Pop $onartFoldersTemp
    nsDialogs::SelectFolderDialog "$(onartFoldersHeavy)" "$onartHeavy"
    Pop $onartFoldersTemp
    ${If} $onartFoldersTemp != "error"
      ${NSD_SetText} $onartHeavyField $onartFoldersTemp
    ${EndIf}
  FunctionEnd

  Function OnartFoldersCreate
    ; Rule b.
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ReadRegStr $onartFoldersTemp HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $onartFoldersTemp == ""
      ReadRegStr $onartFoldersTemp HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${EndIf}
    ${If} $onartFoldersTemp != ""
      ; the stock install-mode page before this one sets the folder again, from /D= when given: the registered install stays put
      StrCpy $INSTDIR $onartFoldersTemp
      Abort
    ${EndIf}
    ; Rule a, the first time the page shows; a return to it keeps what the user gave.
    ${If} $onartOnart == ""
      StrCpy $onartOnart "$PROFILE\${PRODUCT_NAME}"
      StrCpy $onartHeavy "$onartOnart\${ONART_HEAVY_FOLDER}"
      StrCpy $onartFollowed $onartHeavy
    ${EndIf}
    IntOp $onartFoldersTemp ${APP_64_UNPACKED_SIZE} / 1024
    Push $onartFoldersTemp
    Call OnartSizeText
    Pop $onartNeeded
    !insertmacro MUI_HEADER_TEXT "$(onartFoldersTitle)" "$(onartFoldersSubtitle)"
    nsDialogs::Create 1018
    Pop $onartFoldersTemp
    ${If} $onartFoldersTemp == "error"
      Abort
    ${EndIf}
    ${NSD_CreateGroupBox} 0 0 100% 46u "$(onartFoldersOnart)"
    Pop $onartFoldersTemp
    ${NSD_CreateText} 3% 13u 72% 12u "$onartOnart"
    Pop $onartOnartField
    ${NSD_CreateButton} 77% 12u 20% 14u "$(^BrowseBtn)"
    Pop $onartFoldersTemp
    ${NSD_OnClick} $onartFoldersTemp OnartOnartBrowse
    ${NSD_CreateLabel} 3% 30u 94% 10u ""
    Pop $onartOnartLine
    ${NSD_CreateGroupBox} 0 52u 100% 46u "$(onartFoldersHeavy)"
    Pop $onartFoldersTemp
    ${NSD_CreateText} 3% 65u 72% 12u "$onartHeavy"
    Pop $onartHeavyField
    ${NSD_CreateButton} 77% 64u 20% 14u "$(^BrowseBtn)"
    Pop $onartFoldersTemp
    ${NSD_OnClick} $onartFoldersTemp OnartHeavyBrowse
    ${NSD_CreateLabel} 3% 82u 94% 10u ""
    Pop $onartHeavyLine
    ${NSD_CreateLabel} 0 106u 100% 20u "$(onartFoldersLater)"
    Pop $onartFoldersTemp
    ; The fields' handlers come after both fields exist: the first one's sets the second.
    ${NSD_OnChange} $onartOnartField OnartOnartChanged
    ${NSD_OnChange} $onartHeavyField OnartHeavyChanged
    Call OnartFoldersCheck
    nsDialogs::Show
  FunctionEnd

  ; Rule d: a refused field keeps the page; otherwise the folders are taken.
  Function OnartFoldersLeave
    Call OnartFoldersCheck
    ${If} $onartOnartReason != ""
    ${OrIf} $onartHeavyReason != ""
      Abort
    ${EndIf}
    Call OnartTakeFolders
  FunctionEnd
!macroend
