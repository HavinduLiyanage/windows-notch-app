; Before the files are removed (and after you say yes), Notch takes its status line out of Claude Code and stops starting with Windows.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\Notch.exe" --clean-up'
  ${endIf}
!macroend
