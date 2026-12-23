; Included by electron-builder (build.nsis.include). Only what the assisted wizard lacks is set here.

; Always a per-user installation: without this the wizard asks "for me or for everyone", with the
; second choice greyed out, since SZPShell never asks for administrator rights.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; The welcome page is what shows the side artwork before anything is installed.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TEXT "$(szpWelcomeText)"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Inserted after the languages are declared, so their ids exist.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString szpWelcomeText ${LANG_ENGLISH} "SZPShell installs for your account only, without administrator rights.$\r$\n$\r$\nLanguage, theme and shell are chosen in the application, the first time it opens.$\r$\n$\r$\nClick Next to continue."
    LangString szpWelcomeText ${LANG_FRENCH} "SZPShell s'installe pour votre compte uniquement, sans droits d'administrateur.$\r$\n$\r$\nLa langue, le thème et le shell se choisissent dans l'application, à sa première ouverture.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
  !endif
!macroend
