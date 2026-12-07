; Onart installer requirements page. The installer says what Onart needs before it installs anything: one page of fixed
; text (the LangStrings of the generated include, in the installer's language) and the stock "Next" button.
;
; The page asks nothing and never blocks or branches the install: no field, no check, no exec, no registry read and no
; detection (the app checks the PC by itself). A silent install shows no page, and the stock skip function leaves it out
; of an update over an older build (--updated). It is the stock welcome page, so it stands first, before the folder page.
; Messages are ASCII on purpose (this file is read as ANSI); the words are in the generated include.

!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "$(onartRequirementsTitle)"
  !define MUI_WELCOMEPAGE_TEXT "$(onartRequirementsText)"
  !insertmacro MUI_PAGE_WELCOME
!macroend
