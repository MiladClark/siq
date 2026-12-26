; The 1.0.0 updater launches setup with /S alone. Only relaunch on its
; staged update path, leaving normal silent installs and /R to Tauri.
!macro NSIS_HOOK_POSTINSTALL
  ${If} ${Silent}
  ${AndIf} $EXEDIR == "$LOCALAPPDATA\${BUNDLEID}\updates"
  ${AndIf} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\pending-update-install.json"
    ClearErrors
    ${GetOptions} $CMDLINE "/R" $R0
    ${If} ${Errors}
      ClearErrors
      Call RunMainBinary
    ${EndIf}
  ${EndIf}
!macroend
