; Datos del instalador clásico (NSIS) que la plantilla de Tauri deja vacíos.
; Windows y los antivirus los muestran en Propiedades → Detalles: un instalador
; con editor y descripción completos inspira más confianza que uno anónimo.
VIAddVersionKey "CompanyName" "David Bonilla"
VIAddVersionKey "Comments" "Diagnóstico, optimización y soporte técnico de Windows."
VIAddVersionKey "InternalName" "AdminOps-instalador"

; Borra el arranque del cohete de esa clave Run solo si apunta a ESTA instalación ("$INSTDIR\…" --rocket). El de la copia
; que deja la versión portable (%LOCALAPPDATA%\AdminOps\cohete\AdminOps.exe, que puede apuntarlo al abrirse desde ahí)
; no es de esta instalación y se respeta. La comparación de NSIS no distingue mayúsculas.
!macro AdminOpsDelRocketRun ROOT SUBKEY
  Push $R0
  Push $R1
  Push $R2
  ClearErrors
  ReadRegStr $R0 ${ROOT} "${SUBKEY}" "AdminOps (cohete)"
  ${IfNot} ${Errors}
    StrCpy $R1 '"$INSTDIR\'
    StrLen $R2 $R1
    StrCpy $R0 $R0 $R2
    ${If} $R0 == $R1
      DeleteRegValue ${ROOT} "${SUBKEY}" "AdminOps (cohete)"
    ${EndIf}
  ${EndIf}
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

; Al desinstalar: el arranque del cohete de quien desinstala (los demás usuarios lo ven fallar en silencio).
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro AdminOpsDelRocketRun HKCU "Software\Microsoft\Windows\CurrentVersion\Run"
  ; Las copias del instalador para volver a la versión anterior (las guarda installer/ en ProgramData), las marcas
  ; de «arrancó bien» y la copia antigua apuntada en HKLM. Solo al desinstalar de verdad: en una actualización hacen falta.
  ; Nota: el instalador clásico con ventanas, si se elige «desinstalar antes», desinstala sin /UPDATE y también las borra.
  ${If} $UpdateMode <> 1
    ReadEnvStr $R9 "ProgramData"
    ${If} $R9 != ""
      ; Solo lo nuestro, archivo a archivo y sin /r: si la carpeta la hubiera creado antes un usuario (instalación
      ; solo con el instalador clásico), /r podría entrar en un enlace que pusiera dentro.
      Delete "$R9\AdminOps\instalador\AdminOps-*-Setup.exe"
      Delete "$R9\AdminOps\instalador\*.nuevo"
      Delete "$R9\AdminOps\instalador\actualizacion-fallida.txt"
      RMDir "$R9\AdminOps\instalador"
      ; En «arranque» pueden crear los usuarios: solo las marcas (archivos) y la carpeta si queda vacía. Nunca /r, que
      ; podría seguir un enlace que hubiera puesto alguien.
      Delete "$R9\AdminOps\arranque\arranque-*.ok"
      RMDir "$R9\AdminOps\arranque"
    ${EndIf}
    DeleteRegKey HKLM "SOFTWARE\AdminOps\Instaladores"
    DeleteRegKey HKLM "SOFTWARE\AdminOps\VersionAnterior"
    ; El arranque del cohete de todos los usuarios con el perfil cargado (HKEY_USERS\<SID>\...\Run). Se saltan las
    ; claves «*_Classes», que no tienen Run. Los perfiles que no están cargados se tratan justo después.
    Push $R6
    Push $R7
    Push $R8
    StrCpy $R8 0
    ${Do}
      EnumRegKey $R7 HKU "" $R8
      ${If} $R7 == ""
        ${ExitDo}
      ${EndIf}
      StrCpy $R6 $R7 "" -8
      ${If} $R6 != "_Classes"
        !insertmacro AdminOpsDelRocketRun HKU "$R7\Software\Microsoft\Windows\CurrentVersion\Run"
      ${EndIf}
      IntOp $R8 $R8 + 1
    ${Loop}
    Pop $R8
    Pop $R7
    Pop $R6
    ; Los perfiles sin cargar (usuarios sin sesión abierta): si no, se quedarían con el arranque apuntando a un
    ; AdminOps que ya no está. Por cada cuenta de ProfileList (S-1-5-21-…) que no esté en HKEY_USERS se carga su
    ; NTUSER.DAT un momento, se borra el valor (si es de esta instalación) y se descarga. Los errores se ignoran (perfil
    ; en uso, archivo que falta).
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    Push $R6
    Push $R7
    Push $R8
    ${If} ${RunningX64}
      SetRegView 64
    ${EndIf}
    ; Por si una desinstalación anterior se cortó con la colmena aún cargada.
    nsExec::Exec '"$SYSDIR\reg.exe" unload "HKU\AdminOpsDesinst"'
    Pop $R2
    StrCpy $R8 0
    ${Do}
      EnumRegKey $R7 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList" $R8
      ${If} $R7 == ""
        ${ExitDo}
      ${EndIf}
      IntOp $R8 $R8 + 1
      StrCpy $R6 $R7 9
      ${If} $R6 != "S-1-5-21-"
        ${Continue}
      ${EndIf}
      ; ¿Cargado? Entonces ya se trató arriba.
      ClearErrors
      EnumRegKey $R5 HKU "$R7" 0
      ${IfNot} ${Errors}
      ${AndIf} $R5 != ""
        ${Continue}
      ${EndIf}
      ClearErrors
      ReadRegStr $R4 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$R7" "ProfileImagePath"
      ${If} ${Errors}
      ${OrIf} $R4 == ""
        ${Continue}
      ${EndIf}
      ExpandEnvStrings $R4 $R4
      ${IfNot} ${FileExists} "$R4\NTUSER.DAT"
        ${Continue}
      ${EndIf}
      nsExec::Exec '"$SYSDIR\reg.exe" load "HKU\AdminOpsDesinst" "$R4\NTUSER.DAT"'
      Pop $R3
      ${If} $R3 == 0
        !insertmacro AdminOpsDelRocketRun HKU "AdminOpsDesinst\Software\Microsoft\Windows\CurrentVersion\Run"
        ; Descargar la colmena puede fallar un momento (Windows aún tiene la clave abierta): hasta 5 intentos, medio
        ; segundo entre uno y otro. Si no se puede, se apunta y se sigue (los perfiles siguientes no se cargarán).
        StrCpy $R6 0
        ${Do}
          nsExec::Exec '"$SYSDIR\reg.exe" unload "HKU\AdminOpsDesinst"'
          Pop $R2
          ${If} $R2 == 0
            ${ExitDo}
          ${EndIf}
          IntOp $R6 $R6 + 1
          ${If} $R6 >= 5
            ${ExitDo}
          ${EndIf}
          Sleep 500
        ${Loop}
        ${If} $R2 != 0
          DetailPrint "AdminOps: no se pudo descargar el perfil cargado en HKU\AdminOpsDesinst (reg unload: $R2)."
        ${EndIf}
      ${EndIf}
    ${Loop}
    SetRegView default
    Pop $R8
    Pop $R7
    Pop $R6
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
  ${EndIf}
!macroend
