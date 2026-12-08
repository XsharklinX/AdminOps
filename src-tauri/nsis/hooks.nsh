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

; ---------- AdminOps Barra: la barra de uso rápido arranca con Windows para todas las cuentas ----------
;
; adminops-barra.exe (barra/, compilado por scripts/build-release.ps1 antes que esto) es un programa pequeño que no
; cambia nada del equipo: solo abre la barra (adminops.exe --rocket). Se deja arrancando por tres caminos a la vez, para
; que si el antivirus bloquea uno entre otro: el «Ejecutar» del equipo, un acceso directo en la carpeta Inicio común y
; una tarea al iniciar sesión para el grupo Usuarios. El primero que llega abre la barra; los demás se van.
; Cada cuenta puede quitarla para ella («No arrancar conmigo», que AdminOps guarda en su HKCU y la barra respeta).
; Para todas: el instalador propio pasa /BARRA=0 o /BARRA=1 (su casilla) y queda en HKLM\SOFTWARE\AdminOps; las
; actualizaciones lo respetan.

; Se fija aquí (al leer este archivo): dentro de una macro, __FILEDIR__ sería la carpeta de installer.nsi.
!define ADMINOPS_BARRA_EXE "${__FILEDIR__}\..\target\release\adminops-barra.exe"

!macro AdminOpsBarraOn
  SetShellVarContext all
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "AdminOps Barra" '"$INSTDIR\adminops-barra.exe"'
  CreateShortCut "$SMSTARTUP\AdminOps Barra.lnk" "$INSTDIR\adminops-barra.exe" "" "$INSTDIR\adminops.exe" 0
  ; La tarea, en XML (UTF-16, como lo quiere schtasks): al iniciar sesión cualquier usuario, sin elevar.
  Push $R5
  Push $R6
  GetTempFileName $R6
  FileOpen $R5 $R6 w
  FileWriteWord $R5 0xFEFF
  FileWriteUTF16LE $R5 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
  FileWriteUTF16LE $R5 '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">$\r$\n'
  FileWriteUTF16LE $R5 '<RegistrationInfo><Author>AdminOps</Author><Description>Abre la barra de uso rápido de AdminOps al iniciar sesión. No cambia nada del equipo.</Description></RegistrationInfo>$\r$\n'
  FileWriteUTF16LE $R5 '<Triggers><LogonTrigger><Enabled>true</Enabled><Delay>PT10S</Delay></LogonTrigger></Triggers>$\r$\n'
  FileWriteUTF16LE $R5 '<Principals><Principal id="Usuarios"><GroupId>S-1-5-32-545</GroupId><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>$\r$\n'
  FileWriteUTF16LE $R5 '<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled></Settings>$\r$\n'
  FileWriteUTF16LE $R5 '<Actions Context="Usuarios"><Exec><Command>"$INSTDIR\adminops-barra.exe"</Command></Exec></Actions>$\r$\n'
  FileWriteUTF16LE $R5 '</Task>$\r$\n'
  FileClose $R5
  nsExec::Exec '"$SYSDIR\schtasks.exe" /Create /TN "AdminOps Barra" /XML "$R6" /F'
  Pop $R5
  ${If} $R5 != 0
    DetailPrint "AdminOps: no se pudo crear la tarea de la barra (schtasks: $R5). Quedan el registro y la carpeta Inicio."
  ${EndIf}
  Delete $R6
  Pop $R6
  Pop $R5
!macroend

; Las dos macros fijan la carpeta Inicio COMÚN: al desinstalar con «borrar los datos», la plantilla de Tauri pone
; SetShellVarContext current justo antes de POSTUNINSTALL y $SMSTARTUP sería la del usuario que desinstala.
!macro AdminOpsBarraOff
  SetShellVarContext all
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "AdminOps Barra"
  Delete "$SMSTARTUP\AdminOps Barra.lnk"
  nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /TN "AdminOps Barra" /F'
  Pop $R5
!macroend

; ---------- El enlace del equipo (tarea del sistema \AdminOps\Enlace, la pone AdminOps desde Acceso remoto) ----------
;
; Es un adminops.exe sin ventana que corre como cuenta del sistema: mientras esté abierto, el instalador no puede
; cambiar el archivo. Se para antes de copiar y se vuelve a lanzar al terminar. Si la tarea no existe, schtasks
; devuelve un error que no importa.
!macro NSIS_HOOK_PREINSTALL
  Push $R5
  nsExec::Exec '"$SYSDIR\schtasks.exe" /End /TN "\AdminOps\Enlace"'
  Pop $R5
  Sleep 800
  Pop $R5
!macroend

!macro NSIS_HOOK_POSTINSTALL
  SetOutPath "$INSTDIR"
  ; Al actualizar no pasa por PREUNINSTALL (la plantilla no ejecuta el desinstalador viejo): si el lanzador sigue
  ; esperando a que se abra la barra (el primer minuto tras iniciar sesión), se cierra para poder cambiarlo.
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM adminops-barra.exe'
  Pop $R5
  ; Windows tarda un momento en soltar el archivo del proceso cerrado.
  Sleep 800
  File "/oname=adminops-barra.exe" "${ADMINOPS_BARRA_EXE}"
  Push $R0
  ; La casilla del instalador propio («La barra arranca con Windows para todos»).
  ClearErrors
  ${GetOptions} $CMDLINE "/BARRA=" $R0
  ${IfNot} ${Errors}
    ${If} $R0 == "0"
      WriteRegDWORD HKLM "SOFTWARE\AdminOps" "BarraParaTodos" 0
    ${Else}
      WriteRegDWORD HKLM "SOFTWARE\AdminOps" "BarraParaTodos" 1
    ${EndIf}
  ${EndIf}
  ; Sin elección guardada, o con «sí»: arranca para todos. Apagada desde el instalador: se respeta y se quita.
  ClearErrors
  ReadRegDWORD $R0 HKLM "SOFTWARE\AdminOps" "BarraParaTodos"
  ${If} ${Errors}
  ${OrIf} $R0 <> 0
    !insertmacro AdminOpsBarraOn
  ${Else}
    !insertmacro AdminOpsBarraOff
  ${EndIf}
  ; El enlace del equipo, si un administrador lo dejó puesto: otra vez en marcha, ya con el archivo nuevo.
  ClearErrors
  ReadRegDWORD $R0 HKLM "SOFTWARE\AdminOps" "EnlaceEquipo"
  ${IfNot} ${Errors}
  ${AndIf} $R0 = 1
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Run /TN "\AdminOps\Enlace"'
    Pop $R5
  ${EndIf}
  Pop $R0
!macroend

; Antes de borrar los archivos: el lanzador de la barra no puede estar abierto. En una actualización se borra ya (la
; instalación nueva trae el suyo). Al desinstalar de verdad, el exe y sus arranques se quitan después (POSTUNINSTALL):
; aquí todavía se puede cancelar en el aviso de «cierra AdminOps», y la barra se quedaría sin arranque.
!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM adminops-barra.exe'
  Pop $R5
  ; El enlace del equipo no puede seguir abierto mientras se borran los archivos: aquí solo se para. Lo demás (su
  ; tarea, la confianza, sus datos) se quita después, en POSTUNINSTALL, cuando la desinstalación ya no se puede
  ; cancelar; en una actualización se queda y la relanza la instalación nueva.
  nsExec::Exec '"$SYSDIR\schtasks.exe" /End /TN "\AdminOps\Enlace"'
  Pop $R5
  Sleep 800
  ${If} $UpdateMode = 1
    Delete "$INSTDIR\adminops-barra.exe"
  ${EndIf}
!macroend

; Al desinstalar: el arranque del cohete de quien desinstala (los demás usuarios lo ven fallar en silencio).
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro AdminOpsDelRocketRun HKCU "Software\Microsoft\Windows\CurrentVersion\Run"
  ; Las copias del instalador para volver a la versión anterior (las guarda installer/ en ProgramData), las marcas
  ; de «arrancó bien» y la copia antigua apuntada en HKLM. Solo al desinstalar de verdad: en una actualización hacen falta.
  ; Nota: el instalador clásico con ventanas, si se elige «desinstalar antes», desinstala sin /UPDATE y también las borra.
  ${If} $UpdateMode <> 1
    ; La barra para todos: su lanzador (y la carpeta, que se quedó por él) y sus tres arranques.
    Delete "$INSTDIR\adminops-barra.exe"
    RMDir "$INSTDIR"
    !insertmacro AdminOpsBarraOff
    DeleteRegValue HKLM "SOFTWARE\AdminOps" "BarraParaTodos"
    ; El enlace del equipo: su tarea y todo lo que dejaba entrar por el enlace (el interruptor, la confianza en la
    ; llave del técnico y la regla del cortafuegos). Si se vuelve a instalar, se decide otra vez.
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /TN "\AdminOps\Enlace" /F'
    Pop $R5
    DeleteRegValue HKLM "SOFTWARE\AdminOps" "EnlaceEquipo"
    DeleteRegValue HKLM "SOFTWARE\AdminOps" "AceptaEnlace"
    DeleteRegValue HKLM "SOFTWARE\AdminOps" "TecnicoEnlace"
    DeleteRegValue HKLM "SOFTWARE\AdminOps" "TecnicoNombre"
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="AdminOps (enlace entre equipos)"'
    Pop $R5
    ReadEnvStr $R9 "ProgramData"
    ${If} $R9 != ""
      ; Los enlaces del equipo: sus archivos, uno a uno, y la carpeta si queda vacía (misma regla: nunca /r). Si la
      ; carpeta es un enlace a otro sitio (0x400, punto de reanálisis), no se borra nada de detrás: solo el enlace.
      System::Call 'kernel32::GetFileAttributesW(w "$R9\AdminOps\enlace") i .R5'
      IntOp $R5 $R5 & 0x400
      ${If} $R5 = 0
        Delete "$R9\AdminOps\enlace\enlaces.json"
        Delete "$R9\AdminOps\enlace\enlace-hecho.json"
        Delete "$R9\AdminOps\enlace\vista-*.json"
        Delete "$R9\AdminOps\enlace\*.json.*.tmp"
      ${EndIf}
      RMDir "$R9\AdminOps\enlace"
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
