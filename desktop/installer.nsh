!macro HouseMixRemoveLanFirewall
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="House Mix Desktop Station HTTPS v1" dir=in program="$INSTDIR\resources\runtime\node\node.exe"'
  Pop $0
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="House Mix Desktop Station Discovery v1" dir=in program="$INSTDIR\resources\runtime\node\node.exe"'
  Pop $0
!macroend

!macro customInstall
  ; A loopback-only reservation lets the bundled worker run without elevation.
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" http add urlacl url=http://127.0.0.1:8765/ sddl=D:(A;;GX;;;BU)'
  CreateDirectory "$INSTDIR\arquivos_locais"
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR\arquivos_locais" /grant *S-1-5-32-545:(OI)(CI)M'
  !insertmacro HouseMixRemoveLanFirewall
  nsExec::ExecToStack '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="House Mix Desktop Station HTTPS v1" dir=in action=allow enable=yes profile=private,domain protocol=TCP localport=8787 localip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16 remoteip=LocalSubnet edge=no program="$INSTDIR\resources\runtime\node\node.exe"'
  Pop $0
  Pop $1
  ${If} $0 == 0
    nsExec::ExecToStack '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="House Mix Desktop Station Discovery v1" dir=in action=allow enable=yes profile=private,domain protocol=UDP localport=8787 localip=239.255.77.88 remoteip=LocalSubnet edge=no program="$INSTDIR\resources\runtime\node\node.exe"'
    Pop $0
    Pop $1
  ${EndIf}
  ${If} $0 != 0
    !insertmacro HouseMixRemoveLanFirewall
    DetailPrint "House Mix: LAN unavailable because the restricted firewall rules could not be installed."
  ${EndIf}
  ; This version stays kept with the two before it (Downloads, "Voltar para esta").
  InitPluginsDir
  File "/oname=$PLUGINSDIR\installer-keep.ps1" "${PROJECT_DIR}\desktop\installer-keep.ps1"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\installer-keep.ps1" -Installer "$EXEPATH" -Folder "$INSTDIR\versoes-guardadas" -Version "${VERSION}"'
  Pop $0
!macroend

!macro customUnInstall
  !insertmacro HouseMixRemoveLanFirewall
!macroend

; Closes by itself the House Mix left running in the background (tray), with its local database and API,
; so the install goes over it. Data folders are never touched.
!macro customCheckAppRunning
  DetailPrint "House Mix: fechando o House Mix aberto em segundo plano..."
  nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /IM "House Mix Desktop.exe" /T /F'
  Pop $0
  InitPluginsDir
  File "/oname=$PLUGINSDIR\installer-close.ps1" "${PROJECT_DIR}\desktop\installer-close.ps1"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\installer-close.ps1" -Folder "$INSTDIR"'
  Pop $0
  Sleep 1000
  !ifndef BUILD_UNINSTALLER
    ; An entry left by an old installation of this user, pointing to this same folder, would call the old uninstaller
    ; over it. The program is replaced in place, so that entry is not used.
    ReadRegStr $0 HKEY_CURRENT_USER "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $0 == $INSTDIR
      DeleteRegValue HKEY_CURRENT_USER "${UNINSTALL_REGISTRY_KEY}" UninstallString
    ${EndIf}
  !endif
!macroend
