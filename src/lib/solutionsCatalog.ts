// Soluciones que AdminOps trae de serie: los problemas de soporte que más se
// repiten, con los pasos que de verdad los resuelven, en orden de lo más rápido
// y menos invasivo a lo más pesado.
//
// No se guardan en la biblioteca del técnico: viven aquí y se mezclan con las
// suyas al mostrarlas. Así se pueden mejorar en cada versión sin tocar sus datos.
// Para cambiar una, se duplica y la copia ya es suya.
import type { Solution } from "./api";

export const BUILTIN_PREFIX = "adminops:";

/** ¿Es una solución de las que trae AdminOps (no del técnico)? */
export const isBuiltin = (id: string) => id.startsWith(BUILTIN_PREFIX);

/**
 * Lo que AdminOps puede hacer por ti en un paso concreto de la solución.
 * `step`: el número del paso al que acompaña.
 *  - `fix`: ejecuta un ajuste o reparación del catálogo (el mismo motor que los hallazgos).
 *  - `tool`: abre una herramienta de Windows.
 *  - `page`: lleva a la página de AdminOps donde se hace.
 *  - `trouble`: ejecuta una reparación de «Solucionar problemas» (Outlook, OneDrive, Teams, Office…). Si lleva
 *    `confirm`, pregunta antes con ese texto.
 */
export type SolutionAction = { step: number; label: string } & (
  | { kind: "fix"; id: string }
  | { kind: "tool"; id: string }
  | { kind: "page"; id: string; focus?: string }
  | { kind: "trouble"; id: string; confirm?: string }
);

/** ¿Es un botón que hace algo en el equipo (y no solo abre una herramienta o una página)? */
export const isDoing = (a: SolutionAction) => a.kind === "fix" || a.kind === "trouble";

type Builtin = {
  id: string;
  title: string;
  problem: string;
  solution: string;
  tags: string[];
  /** Cómo lo diría quien tiene el problema («no me sale el internet»): solo para encontrar la solución al buscar. */
  say?: string[];
  actions?: SolutionAction[];
};

// Lo que se pregunta antes de los arreglos que cierran programas o cambian archivos (mismo texto que en «Solucionar problemas»).
const OUTLOOK_SAFE_CONFIRM = "Si Outlook está abierto o colgado, se cerrará a la fuerza antes de abrirlo sin complementos. Guarda antes lo que tengas a medias.";
const OUTLOOK_OST_CONFIRM =
  "Outlook se cerrará y su archivo .ost pasará a llamarse «.ost.viejo»: no se borra nada. Al abrir Outlook, vuelve a bajar todo el correo del servidor y puede tardar desde minutos hasta horas si el buzón es grande. Lo que solo estaba en el .ost y no en el servidor (por ejemplo, correos sin enviar) hay que recuperarlo del archivo «.ost.viejo» antes.";
const TEAMS_CACHE_CONFIRM = "Teams se cerrará, se vaciará su caché y se volverá a abrir. Tardará un poco más en cargar esta vez y puede pedir iniciar sesión. No se pierden chats ni archivos.";
const ONEDRIVE_RESET_CONFIRM =
  "OneDrive se cerrará, se restablecerá y volverá a abrirse. Los archivos no se borran, pero vuelve a sincronizar todo desde cero: tardará más y usará la red mientras compara cada carpeta.";
const OFFICE_QUICK_CONFIRM =
  "Office pedirá cerrar Word, Excel, PowerPoint y Outlook (y Teams, si usa su complemento de Outlook): guarda antes lo que tengas abierto. La reparación rápida tarda unos minutos y no necesita Internet.";
const OFFICE_ONLINE_CONFIRM =
  "Office pedirá cerrar Word, Excel, PowerPoint y Outlook (y Teams, si usa su complemento de Outlook): guarda antes lo que tengas abierto. La reparación en línea reinstala Office entero, necesita Internet y tarda unos 20 minutos. Úsala si la rápida no bastó.";

const SEARCH_REBUILD_CONFIRM =
  "Windows borra el índice de búsqueda y lo vuelve a hacer entero, por detrás. Tarda desde unos minutos hasta más de una hora según los archivos: mientras, la búsqueda encuentra solo parte de ellos. No se borra ningún archivo.";

const CATALOG: Builtin[] = [
  {
    id: "sin-internet",
    say: ["no me sale el internet", "no tengo internet", "internet no funciona", "el wifi está conectado pero no abre nada", "no carga ninguna página"],
    title: "Conectado al Wi-Fi pero sin Internet",
    problem:
      "El icono de red muestra conexión (o el cable está puesto) pero ninguna web carga. Suele pasar tras un corte de luz, al cambiar de router o cuando el equipo se trae de otra oficina.",
    solution: `1. Comprueba si es solo este equipo: mira desde el móvil en la misma red. Si tampoco va, el problema es el router o la línea.
2. Reinicia la pila de red (AdminOps → Red → Velocidad y diagnóstico → Reparar la red). Hace lo mismo que estos comandos como administrador:
   ipconfig /release
   ipconfig /renew
   ipconfig /flushdns
   netsh winsock reset
   netsh int ip reset
3. Reinicia el equipo (los dos últimos comandos solo surten efecto tras reiniciar).
4. Si sigue igual, mira si tiene IP correcta: ipconfig. Una IP 169.254.x.x significa que no llegó respuesta del router (DHCP): reinicia el router o revisa el cable.
5. Prueba a poner DNS fijos (AdminOps → Red → Herramientas de red → DNS): 1.1.1.1 y 8.8.8.8. Si con eso funciona, el DNS del router es el que falla.
6. Si hay antivirus de empresa o VPN, desactívalo un momento: los filtros de red son causa habitual.
7. Comprueba la fecha y la hora (AdminOps → Red → Velocidad y diagnóstico → Hora del equipo): con la hora mal fallan las páginas con candado y el inicio de sesión aunque haya Internet.`,
    tags: ["red", "internet", "wifi", "dns", "hora"],
    actions: [
      {
        step: 2,
        kind: "fix",
        id: "repair.network-reset",
        label: "Reparar la red",
      },
      {
        step: 2,
        kind: "fix",
        id: "cleanup.dns-cache",
        label: "Limpiar la caché DNS",
      },
      { step: 5, kind: "page", id: "network", label: "Cambiar los DNS" },
      { step: 7, kind: "page", id: "network", focus: "speed", label: "Comprobar la hora del equipo" },
    ],
  },
  {
    id: "impresora-no-imprime",
    say: ["no imprime", "la impresora no responde", "sale error al imprimir", "el documento se queda atascado en la cola", "el papel no sale de la impresora"],
    title: "La impresora no imprime y los trabajos se quedan en la cola",
    problem:
      "Se manda a imprimir, el documento entra en la cola y ahí se queda. A veces pone «Error» o «Eliminando» y no se puede quitar.",
    solution: `1. Vacía la cola desde AdminOps → Impresoras y carpetas → Impresoras → Vaciar cola. Si no se deja:
2. Como administrador, para el servicio, borra los trabajos y vuelve a arrancarlo:
   net stop spooler
   del /Q /F /S "%systemroot%\\System32\\spool\\PRINTERS\\*.*"
   net start spooler
3. Comprueba que la impresora esté en línea y no «en pausa» ni «usar impresora sin conexión» (clic derecho sobre ella en Dispositivos e impresoras).
4. Si es de red, haz ping a su IP. Si no responde, es problema de red o está apagada; si responde pero no imprime, reinicia la impresora.
5. Si imprime desde otro equipo, el problema es el driver: quítala y vuelve a añadirla con el driver del fabricante (no el genérico).
6. Revisa que esté puesta como predeterminada y que Windows no la cambie solo (Configuración → Bluetooth y dispositivos → Impresoras → desactivar «Permitir que Windows administre mi impresora predeterminada»).`,
    tags: ["impresora", "cola", "spooler"],
    actions: [
      {
        step: 1,
        kind: "fix",
        id: "repair.print-queue",
        label: "Vaciar la cola de impresión",
      },
      { step: 3, kind: "page", id: "printers", label: "Ver impresoras" },
      {
        step: 6,
        kind: "tool",
        id: "set-printers",
        label: "Impresoras de Windows",
      },
    ],
  },
  {
    id: "impresora-predeterminada-cambia",
    say: ["la impresora predeterminada cambia sola", "imprime en otra impresora", "se cambia la impresora que uso", "sale en otra impresora cada vez", "no me deja dejar fija la impresora"],
    title: "La impresora predeterminada cambia sola",
    problem:
      "Se fija una impresora como predeterminada y al rato otra programa el trabajo: Windows 10 y 11 ponen como predeterminada la última que se usó, y los documentos salen en la impresora de otra planta.",
    solution: `1. Pon como predeterminada la impresora buena (AdminOps → Impresoras y carpetas → Impresoras → la estrella). Si Windows la tiene en modo automático, AdminOps lo apaga con ella.
2. Apaga el cambio automático con el ajuste «Que la impresora predeterminada no cambie sola» (AdminOps → Impresoras y carpetas → Impresoras: sale el botón «Que no cambie sola» si sigue activo). Cambia solo este valor del usuario con la sesión abierta:
   HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows → LegacyDefaultPrinterMode = 1
3. Por Windows: Configuración → Bluetooth y dispositivos → Impresoras y escáneres → desactiva «Permitir que Windows administre mi impresora predeterminada».
4. Si lo vuelve a cambiar, mira si hay una directiva o un programa que lo fije en cada inicio de sesión (el Historial dice cuándo se aplicó el ajuste y si Windows lo deshizo).
5. Para volver a como estaba, deshaz el ajuste desde el Historial.`,
    tags: ["impresora", "predeterminada", "cambia sola"],
    actions: [
      { step: 1, kind: "page", id: "printers", label: "Ver impresoras" },
      { step: 2, kind: "fix", id: "repair.default-printer-fixed", label: "Que no cambie sola" },
      { step: 3, kind: "tool", id: "set-printers", label: "Impresoras de Windows" },
    ],
  },
  {
    id: "windows-update-falla",
    say: ["no se actualiza windows", "falla la actualización", "se queda actualizando y no termina", "las actualizaciones dan error", "no me deja actualizar el equipo", "windows update está atascado"],
    title: "Windows Update da error y no instala nada",
    problem:
      "Las actualizaciones fallan una y otra vez con un código de error, se quedan al 0 % o vuelven a aparecer tras instalarse.",
    solution: `1. Reinicia el equipo y prueba otra vez: muchas veces solo falta terminar una instalación pendiente.
2. AdminOps → Solucionar problemas → Reiniciar Windows Update entero (tarda unos 2 minutos). Hace lo siguiente como administrador y no borra nada que Windows no regenere:
   net stop wuauserv & net stop bits & net stop cryptsvc & net stop msiserver
   ren %systemroot%\\SoftwareDistribution SoftwareDistribution.old (borra antes un .old anterior)
   ren %systemroot%\\System32\\catroot2 catroot2.old
   net start cryptsvc & net start bits & net start wuauserv & net start msiserver
   UsoClient StartScan
3. Espera unos minutos a que termine la búsqueda. Si sigue atascado, reinicia el equipo (es opcional) y vuelve a buscar actualizaciones.
4. Si sigue fallando, repara los archivos del sistema (AdminOps → Solucionar problemas → Reparaciones):
   DISM /Online /Cleanup-Image /RestoreHealth
   sfc /scannow
5. Comprueba que quede espacio libre en C: (hacen falta varios GB) y que la fecha y hora sean correctas (AdminOps → Red → Velocidad y diagnóstico → Hora del equipo).
6. Si es una actualización concreta la que falla siempre, descárgala del Catálogo de Microsoft Update por su número KB e instálala a mano.`,
    tags: ["windows update", "actualizaciones", "error"],
    actions: [
      {
        step: 2,
        kind: "fix",
        id: "repair.windows-update",
        label: "Reiniciar Windows Update entero",
      },
      {
        step: 4,
        kind: "fix",
        id: "repair.dism",
        label: "Reparar la imagen (DISM)",
      },
      {
        step: 4,
        kind: "fix",
        id: "repair.sfc",
        label: "Comprobar archivos (SFC)",
      },
      { step: 5, kind: "page", id: "space", label: "Ver el espacio libre" },
      { step: 5, kind: "page", id: "network", focus: "speed", label: "Comprobar la hora del equipo" },
    ],
  },
  {
    id: "equipo-lento",
    say: ["va lentísimo", "el equipo está muy lento", "tarda mucho en abrir los programas", "se queda pensando", "va muy despacio"],
    title: "El equipo va muy lento desde hace días",
    problem:
      "Tarda en arrancar, las ventanas se abren despacio y todo se queda «pensando». No hay un error concreto.",
    solution: `1. Lo primero, mira el disco: AdminOps → Estado del equipo → Diagnóstico. Si el SMART avisa o el disco es mecánico (HDD), esa es la causa casi siempre. Cambiar a SSD lo arregla de verdad; lo demás son parches.
2. Mira qué consume ahora mismo (AdminOps → Procesos): ordena por disco y por memoria. Antivirus duplicados, OneDrive sincronizando o un proceso al 100 % explican el problema.
3. Quita lo que arranca solo y no hace falta (AdminOps → Optimizar Windows → Inicio de Windows).
4. Comprueba la memoria: si está al 90 % en reposo con 4 GB, el equipo pide más RAM.
5. Libera espacio si a C: le queda menos del 15 % (AdminOps → Optimizar Windows → Limpieza).
6. Descarta temperatura: si el ventilador va a tope y la CPU pasa de 90 °C, hay que limpiar y cambiar la pasta térmica (AdminOps → Estado del equipo → Hardware → Temperaturas en vivo).
7. Solo después de lo anterior, aplica los ajustes de rendimiento.`,
    tags: ["lento", "rendimiento", "disco"],
    actions: [
      {
        step: 1,
        kind: "page",
        id: "machine",
        focus: "diagnostics",
        label: "Diagnosticar el equipo",
      },
      { step: 2, kind: "page", id: "processes", label: "Ver qué consume" },
      {
        step: 3,
        kind: "page",
        id: "tweaks",
        focus: "startup",
        label: "Programas de inicio",
      },
      { step: 5, kind: "page", id: "space", label: "Liberar espacio" },
      {
        step: 6,
        kind: "page",
        id: "machine",
        focus: "sensors",
        label: "Ver temperaturas",
      },
    ],
  },
  {
    id: "pantallazo-azul",
    say: ["sale la pantalla azul", "se reinicia solo con un error", "pantalla azul con una carita triste", "windows se cierra con un error azul"],
    title: "Pantallazos azules que se repiten",
    problem:
      "El equipo se reinicia solo con una pantalla azul, a veces con un código (VIDEO_TDR_FAILURE, MEMORY_MANAGEMENT, IRQL_NOT_LESS_OR_EQUAL…).",
    solution: `1. Apunta el código: AdminOps → Estado del equipo → Diagnóstico → Estabilidad lo muestra con su explicación. El código dice por dónde empezar.
2. Si los pantallazos empezaron tras instalar algo (driver, actualización, programa), desinstálalo o usa un punto de restauración anterior.
3. Driver gráfico (VIDEO_TDR_FAILURE, nvlddmkm, atikmdag): desinstálalo por completo y pon el del fabricante, no el de Windows Update.
4. Memoria (MEMORY_MANAGEMENT, PAGE_FAULT): prueba la RAM (AdminOps → Estado del equipo → Hardware → Prueba de memoria) y, si hay dos módulos, prueba con uno cada vez.
5. Disco (CRITICAL_PROCESS_DIED, INACCESSIBLE_BOOT_DEVICE): revisa el SMART y pasa chkdsk C: /f /r.
6. Si no hay patrón claro, repara el sistema: DISM /Online /Cleanup-Image /RestoreHealth y después sfc /scannow.
7. Temperatura y fuente de alimentación: si se reinicia bajo carga (juegos, render), sospecha de calor o de la fuente.`,
    tags: ["bsod", "pantallazo", "estabilidad", "driver"],
    actions: [
      {
        step: 1,
        kind: "page",
        id: "machine",
        focus: "stability",
        label: "Ver la estabilidad",
      },
      {
        step: 4,
        kind: "fix",
        id: "repair.memory-test",
        label: "Probar la memoria",
      },
      {
        step: 6,
        kind: "fix",
        id: "repair.dism",
        label: "Reparar la imagen (DISM)",
      },
      {
        step: 6,
        kind: "fix",
        id: "repair.sfc",
        label: "Comprobar archivos (SFC)",
      },
    ],
  },
  {
    id: "perfil-temporal",
    say: ["mis archivos han desaparecido", "el escritorio está vacío", "dice perfil temporal", "al entrar está todo como nuevo", "no aparece mi escritorio de siempre"],
    title: "«Iniciaste sesión con un perfil temporal»",
    problem:
      "Al entrar, el escritorio aparece vacío, sin los documentos ni los programas del usuario, y Windows avisa de que la sesión es temporal. Al reiniciar vuelve a pasar.",
    solution: `1. No trabajes en esa sesión: lo que se guarde ahí se pierde al cerrarla.
2. Cierra sesión y vuelve a entrar. A veces basta, porque el perfil estaba en uso.
3. Si sigue, entra con otra cuenta administradora y abre el registro (regedit):
   HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList
4. Busca la clave del SID del usuario. Si ves dos, una acabada en .bak:
   - A la que NO tiene .bak, cámbiale el nombre añadiéndole .old
   - A la que tiene .bak, quítale el .bak
5. En esa clave (ya sin .bak) comprueba: RefCount = 0 y State = 0 (ambos en decimal).
6. Reinicia y entra con el usuario: debería recuperar su perfil.
7. Si la carpeta C:\\Users\\<usuario> ya no existe o está dañada, crea un usuario nuevo y copia los datos de la carpeta antigua (AdminOps → Datos del equipo → Copia de datos).`,
    tags: ["perfil", "temporal", "usuario", "registro"],
    actions: [
      {
        step: 3,
        kind: "page",
        id: "troubleshoot",
        focus: "profile",
        label: "Comprobarlo y arreglarlo con AdminOps (con copia del registro)",
      },
      {
        step: 3,
        kind: "fix",
        id: "repair.temp-profile",
        label: "Reparar el perfil temporal",
      },
      { step: 3, kind: "tool", id: "regedit", label: "Abrir el registro" },
      {
        step: 7,
        kind: "page",
        id: "data",
        focus: "migrate",
        label: "Copiar los datos del usuario",
      },
    ],
  },
  {
    id: "outlook-pide-contrasena",
    say: ["outlook me pide la clave", "el correo pide la contraseña todo el rato", "no para de pedir la contraseña del correo", "outlook no deja de pedir la clave"],
    title: "Outlook pide la contraseña una y otra vez",
    problem:
      "Outlook abre la ventana de la contraseña sin parar aunque se escriba bien, o dice que no puede conectar con el servidor.",
    solution: `1. Comprueba que la cuenta funciona en el correo web con la misma contraseña. Si ahí tampoco entra, la contraseña caducó o la cuenta está bloqueada.
2. Borra las credenciales guardadas: AdminOps → Usuarios y cuentas → Cuentas → Credenciales guardadas, y quita las que empiecen por MicrosoftOffice o MS.Outlook. También en Panel de control → Administrador de credenciales → Credenciales de Windows.
3. Cierra Outlook del todo (comprueba en el Administrador de tareas que no quede OUTLOOK.EXE) y vuelve a abrirlo: pedirá la contraseña una vez y la guardará bien.
4. Si la cuenta tiene verificación en dos pasos, hay que confirmarla en el móvil al entrar.
5. Si persiste, cierra la sesión de Office en todos los programas (AdminOps → Usuarios y cuentas → Cuentas → Cerrar sesión de Office) y vuelve a entrar.
6. Como último paso, crea un perfil de Outlook nuevo (Panel de control → Correo → Mostrar perfiles → Agregar).`,
    tags: ["outlook", "correo", "contraseña", "office"],
    actions: [
      {
        step: 2,
        kind: "page",
        id: "accounts",
        label: "Credenciales guardadas",
      },
      {
        step: 2,
        kind: "tool",
        id: "credentials",
        label: "Administrador de credenciales",
      },
    ],
  },
  {
    id: "outlook-no-abre",
    say: ["outlook no abre", "outlook se queda en procesando", "el correo no abre", "outlook se queda cargando", "outlook no responde", "outlook se cierra al abrirlo"],
    title: "Outlook no abre o se queda en «Procesando»",
    problem:
      "Outlook no llega a abrirse, se queda con el mensaje «Procesando» o «Cargando perfil», o se cuelga a los pocos segundos. Suele ser un complemento que falla o un archivo de datos (.ost) dañado.",
    solution: `1. Abre Outlook sin complementos (es lo mismo que ejecutar outlook.exe /safe). Si abre bien, el problema es un complemento: ve al paso 2. Si tampoco abre así, ve al paso 3.
2. Desactiva los complementos de uno en uno: AdminOps → Solucionar problemas, elige «Outlook y Office» y pulsa «Desactivar» en el complemento. Tras cada uno, abre Outlook. No se desinstala nada y se puede volver a activar desde el mismo sitio. Empieza por los que no son de Microsoft (firmas, CRM, antivirus).
3. Rehaz el archivo .ost. Outlook se cierra y su archivo .ost pasa a llamarse .ost.viejo (no se borra). Al abrirlo, vuelve a bajar todo el correo del servidor: puede tardar desde minutos hasta horas con un buzón grande. Los archivos .pst no se tocan.
4. Crea un perfil nuevo sin borrar el antiguo. En «Perfiles de correo» pulsa «Agregar», añade la cuenta y marca «Solicitar un perfil que se usará». Si no mejora, el perfil antiguo sigue ahí para volver a él.`,
    tags: ["outlook", "correo", "procesando", "complementos", "ost", "perfil"],
    actions: [
      { step: 1, kind: "trouble", id: "ol.safe:outlook", label: "Abrir Outlook sin complementos", confirm: OUTLOOK_SAFE_CONFIRM },
      { step: 2, kind: "page", id: "troubleshoot", focus: "outlook", label: "Ver los complementos y desactivarlos" },
      { step: 3, kind: "trouble", id: "ol.ost", label: "Rehacer el archivo .ost", confirm: OUTLOOK_OST_CONFIRM },
      { step: 4, kind: "trouble", id: "ol.profiles", label: "Abrir los perfiles de correo" },
    ],
  },
  {
    id: "teams-en-blanco",
    say: ["teams se queda en blanco", "teams no abre", "teams se queda cargando", "la ventana de teams sale en blanco", "teams no carga"],
    title: "Teams se queda en blanco o no abre",
    problem:
      "Teams abre una ventana vacía o blanca, se queda cargando sin fin, no muestra los mensajes nuevos o se cierra al abrirlo. Casi siempre es su caché dañada.",
    solution: `1. Reinicia Teams vaciando su caché. AdminOps cierra Teams (el nuevo o el clásico), borra solo su caché (no toca chats ni archivos: están en la nube) y lo vuelve a abrir. La primera carga tarda un poco y puede pedir iniciar sesión.
2. Si sigue igual, comprueba que haya Internet y que la hora del equipo sea correcta: con la hora mal, el inicio de sesión de Teams falla sin avisar.
3. Repara la aplicación desde Windows: Configuración → Aplicaciones → Aplicaciones instaladas → Microsoft Teams → Opciones avanzadas → «Reparar». Si no basta, «Restablecer».
4. Como último recurso, desinstala Teams (AdminOps → Programas) y vuelve a instalarlo desde Microsoft Store.`,
    tags: ["teams", "en blanco", "caché", "no abre"],
    actions: [
      { step: 1, kind: "trouble", id: "teams.cache", label: "Reiniciar Teams vaciando su caché", confirm: TEAMS_CACHE_CONFIRM },
      { step: 4, kind: "page", id: "uninstall", label: "Ir a Programas" },
    ],
  },
  {
    id: "onedrive-no-sincroniza",
    say: ["onedrive no sincroniza", "onedrive no sube los archivos", "los archivos no suben a la nube", "onedrive se queda sincronizando", "onedrive dice que hay errores"],
    title: "OneDrive no sincroniza",
    problem:
      "El icono de OneDrive muestra una cruz roja, «Procesando cambios» sin fin o «Sincronización pausada», o hay archivos que no llegan a la nube. Lo habitual: nombres con caracteres no permitidos, rutas demasiado largas o archivos demasiado grandes.",
    solution: `1. Mira qué archivos no puede subir OneDrive: AdminOps → Solucionar problemas, elige «OneDrive o Teams no sincronizan». Revisa la carpeta de OneDrive (sin seguir enlaces y con un tope de tiempo) y lista lo que se ve a simple vista: caracteres no permitidos, nombres reservados, rutas de más de 400 caracteres y archivos de más de 250 GB, cada uno con su motivo. Los archivos abiertos en Office se suben al cerrarlos.
2. Renombra los que tengan el nombre mal. AdminOps propone el nombre corregido, pide confirmación y lo anota en el Historial para poder deshacerlo.
3. Las rutas demasiado largas se acortan a mano: pon un nombre más corto a alguna de las carpetas que la forman o sube el archivo a una carpeta de menos nivel. Un archivo de más de 250 GB no se puede subir: hay que dividirlo o guardarlo fuera de OneDrive.
4. Reinicia OneDrive: se cierra y se abre de nuevo. Espera un minuto y mira el icono de la nube junto al reloj.
5. Si sigue sin sincronizar, restablece OneDrive. No borra archivos, pero vuelve a sincronizar todo desde cero: tarda más y usa la red.`,
    tags: ["onedrive", "sincronizar", "nube", "ruta larga", "nombres"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "onedrive", label: "Ver qué archivos no se suben" },
      { step: 2, kind: "page", id: "troubleshoot", focus: "onedrive", label: "Renombrar los archivos con problema" },
      { step: 4, kind: "trouble", id: "od.restart", label: "Reiniciar OneDrive" },
      { step: 5, kind: "trouble", id: "od.reset", label: "Restablecer OneDrive", confirm: ONEDRIVE_RESET_CONFIRM },
    ],
  },
  {
    id: "word-excel-se-cierra",
    say: ["word se cierra solo", "excel se cierra solo", "word deja de funcionar", "excel se cierra al abrir un archivo", "office se cierra solo", "word no responde y se cierra"],
    title: "Word o Excel se cierra solo",
    problem:
      "Word o Excel se cierran sin avisar, dicen «ha dejado de funcionar» o no llegan a abrir. Suele ser un complemento que falla o una instalación de Microsoft 365 dañada.",
    solution: `1. Abre el programa en modo seguro (sin complementos ni personalizaciones). Si ya no se cierra, el culpable es un complemento: desactívalos de uno en uno desde Archivo → Opciones → Complementos → «Ir…».
2. Reparación rápida de Office: tarda unos minutos y no necesita Internet. Office pedirá cerrar Word, Excel, PowerPoint y Outlook (y Teams, si usa su complemento de Outlook). Guarda antes lo que tengas abierto.
3. Reparación en línea: reinstala Office entero, necesita Internet y tarda unos 20 minutos. Cierra lo mismo que la rápida. Úsala solo si la rápida no bastó.
4. Si Office se instaló con Windows Installer (MSI) y no con «Hacer clic y ejecutar», no tiene estas reparaciones: ve a Programas, elige Microsoft Office y pulsa «Reparar».`,
    tags: ["word", "excel", "office", "microsoft 365", "se cierra solo"],
    actions: [
      { step: 1, kind: "trouble", id: "ol.safe:word", label: "Abrir Word en modo seguro" },
      { step: 1, kind: "trouble", id: "ol.safe:excel", label: "Abrir Excel en modo seguro" },
      { step: 2, kind: "trouble", id: "ol.repair:quick", label: "Reparación rápida de Office", confirm: OFFICE_QUICK_CONFIRM },
      { step: 3, kind: "trouble", id: "ol.repair:online", label: "Reparación en línea de Office", confirm: OFFICE_ONLINE_CONFIRM },
      { step: 4, kind: "page", id: "uninstall", label: "Ir a Programas" },
    ],
  },
  {
    id: "disco-100",
    say: ["el equipo se congela", "el disco está al cien por cien", "se queda colgado", "todo se queda trabado", "el administrador de tareas marca disco 100"],
    title: "El disco está al 100 % y el equipo se congela",
    problem:
      "En el Administrador de tareas el disco marca 100 % constantemente, aunque no se esté haciendo nada, y el equipo responde a trompicones.",
    solution: `1. Mira qué proceso lo usa (AdminOps → Procesos, ordenado por disco). Lo más común:
   - Antimalware Service Executable: análisis del antivirus. Espera a que acabe o programa el análisis fuera del horario.
   - SearchIndexer: indexación. Si el equipo es antiguo, desactiva el indexado (AdminOps → Optimizar Windows → Servicios).
   - SysMain / Superfetch: en discos mecánicos suele empeorar; se puede desactivar.
   - OneDrive / copias de seguridad: sincronización inicial, déjala terminar.
2. Si ningún proceso destaca pero el disco sigue al 100 %, sospecha del disco: revisa el SMART (AdminOps → Estado del equipo → Diagnóstico → Discos). Un disco con sectores pendientes da exactamente este síntoma.
3. Comprueba el espacio libre: por debajo del 10 % Windows trabaja mucho peor.
4. En discos mecánicos, comprueba que no esté en modo PIO ni con el driver genérico (Administrador de dispositivos → Controladoras IDE ATA/ATAPI).`,
    tags: ["disco", "100%", "lento", "smart"],
    actions: [
      { step: 1, kind: "page", id: "processes", label: "Ver qué usa el disco" },
      {
        step: 1,
        kind: "fix",
        id: "services.search-indexer",
        label: "Desactivar la indexación",
      },
      {
        step: 1,
        kind: "fix",
        id: "services.sysmain",
        label: "Desactivar SysMain",
      },
      {
        step: 2,
        kind: "page",
        id: "machine",
        focus: "diagnostics",
        label: "Ver la salud del disco",
      },
    ],
  },
  {
    id: "sin-sonido",
    say: ["no se oye nada", "no tengo sonido", "no suena el equipo", "los altavoces no suenan", "no me oyen en la reunión", "el volumen está bien pero no se escucha"],
    title: "No hay sonido",
    problem:
      "No se oye nada por los altavoces ni por los auriculares, o el icono de volumen tiene una cruz roja.",
    solution: `1. Comprueba lo obvio: volumen, silencio y que el cable esté en el conector correcto (verde para altavoces).
2. Elige la salida correcta: clic en el icono de volumen → flecha, y prueba cada dispositivo de la lista. Con HDMI o DisplayPort conectados, Windows manda el sonido al monitor.
3. Mezclador de volumen (clic derecho en el icono): comprueba que el programa concreto no esté silenciado.
4. Reinicia el servicio de audio como administrador:
   net stop audiosrv & net start audiosrv
5. Administrador de dispositivos → Controladoras de sonido: si hay un aviso amarillo, desinstala el dispositivo marcando «Eliminar el software de controlador» y reinicia, Windows lo reinstala.
6. Si el equipo es de marca (HP, Lenovo, Dell), instala el driver de audio de su web: el genérico de Windows a veces no saca sonido por los altavoces internos.
7. Prueba unos auriculares: si por ellos se oye y por los altavoces no, el altavoz o su conector están rotos.`,
    tags: ["sonido", "audio", "driver"],
    actions: [
      { step: 2, kind: "tool", id: "set-sound", label: "Sonido de Windows" },
      { step: 4, kind: "fix", id: "repair.audio", label: "Reiniciar el audio" },
      {
        step: 5,
        kind: "tool",
        id: "devmgmt",
        label: "Administrador de dispositivos",
      },
    ],
  },
  {
    id: "pantalla-negra-sesion",
    say: ["la pantalla se ve negra", "solo veo el fondo negro", "pantalla negra con el puntero del ratón", "al entrar solo sale negro", "no aparece el escritorio"],
    title: "Pantalla negra después de iniciar sesión",
    problem:
      "Se escribe la contraseña, y en vez del escritorio aparece una pantalla negra con o sin cursor del ratón.",
    solution: `1. Pulsa Ctrl+Alt+Supr → Administrador de tareas → Archivo → Ejecutar nueva tarea → escribe explorer.exe y acepta. Si aparece el escritorio, el problema es el Explorador.
2. Para que no vuelva a pasar, comprueba en el registro que la carga del Explorador esté bien:
   HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon
   El valor Shell debe ser exactamente: explorer.exe
3. Repara el sistema: DISM /Online /Cleanup-Image /RestoreHealth y luego sfc /scannow.
4. Si empezó tras una actualización o un driver gráfico, arranca en modo seguro (mantén Mayús al pulsar Reiniciar) y desinstálalo.
5. Descarta el monitor: si hay dos pantallas, pulsa Win+P y prueba las opciones; a veces el escritorio se fue al monitor apagado.
6. Si nada de lo anterior, usa un punto de restauración anterior al problema (AdminOps → Estado del equipo → Historial del equipo → Puntos de restauración).`,
    tags: ["pantalla negra", "explorer", "inicio de sesion"],
    actions: [
      {
        step: 1,
        kind: "fix",
        id: "repair.explorer",
        label: "Reiniciar el Explorador",
      },
      {
        step: 3,
        kind: "fix",
        id: "repair.dism",
        label: "Reparar la imagen (DISM)",
      },
      {
        step: 3,
        kind: "fix",
        id: "repair.sfc",
        label: "Comprobar archivos (SFC)",
      },
      { step: 6, kind: "tool", id: "rstrui", label: "Restaurar el sistema" },
    ],
  },
  {
    id: "relacion-confianza-dominio",
    say: ["no puedo entrar con mi usuario", "dice que no hay relación de confianza", "no me deja iniciar sesión en el dominio", "no reconoce mi contraseña de la empresa"],
    title:
      "«Error de relación de confianza entre esta estación de trabajo y el dominio»",
    problem:
      "Al iniciar sesión con la cuenta del dominio aparece ese mensaje y no deja entrar. Suele ocurrir tras restaurar el equipo de una imagen o después de mucho tiempo apagado.",
    solution: `1. Entra con una cuenta de administrador local del equipo.
2. Comprueba que el equipo ve al controlador de dominio (ping al nombre del dominio) y que la fecha y hora coinciden: una diferencia de más de 5 minutos rompe la confianza.
3. Repara la relación sin sacar el equipo del dominio (AdminOps → Usuarios y cuentas → Dominio → Reparar). Equivale a este comando en PowerShell como administrador:
   Test-ComputerSecureChannel -Repair -Credential (Get-Credential)
   Pide un usuario con permiso para unir equipos al dominio.
4. Reinicia e inicia sesión con la cuenta del dominio.
5. Si no se repara, saca el equipo a un grupo de trabajo, reinicia, borra su cuenta en Usuarios y equipos de Active Directory y vuelve a unirlo.
6. Antes de sacarlo, asegúrate de tener la contraseña del administrador local: si no, te quedas fuera del equipo.`,
    tags: ["dominio", "confianza", "active directory"],
    actions: [
      {
        step: 3,
        kind: "page",
        id: "accounts",
        focus: "domain",
        label: "Reparar el dominio",
      },
    ],
  },
  {
    id: "disco-c-lleno",
    say: ["no queda espacio", "el disco está lleno", "dice que no hay espacio en C", "no me deja guardar por falta de espacio", "se acabó el espacio en el equipo"],
    title: "El disco C: se llenó y Windows avisa",
    problem:
      "La barra de C: está en rojo, Windows avisa de poco espacio y ya no deja actualizar ni guardar archivos.",
    solution: `1. Mira qué ocupa de verdad (AdminOps → Discos → Espacio): ordena por tamaño antes de borrar nada.
2. Limpieza segura (AdminOps → Optimizar Windows → Limpieza): temporales, caché de Windows Update y papelera. Suele liberar varios GB.
3. Windows.old: si hay una actualización de versión reciente, ocupa entre 10 y 25 GB y se puede borrar desde la Limpieza de disco (o esperar a que Windows lo haga a los 10 días).
4. Hibernación: si es un equipo de sobremesa que no hiberna, como administrador:
   powercfg /h off
   Libera tantos GB como RAM tenga.
5. Restauración del sistema: reduce el espacio reservado si pasa del 10 % (Propiedades del sistema → Protección del sistema → Configurar).
6. Carpetas del usuario: Descargas, Escritorio y OneDrive suelen ser lo más grande. Mueve lo que no se use a otro disco.
7. Si el disco es de 128 GB o menos, tras todo esto seguirá justo: plantea cambiarlo.`,
    tags: ["espacio", "disco lleno", "limpieza"],
    actions: [
      { step: 1, kind: "page", id: "space", label: "Ver qué ocupa el disco" },
      {
        step: 2,
        kind: "page",
        id: "tweaks",
        focus: "cleanup",
        label: "Limpieza",
      },
      {
        step: 3,
        kind: "fix",
        id: "cleanup.disk-cleanup",
        label: "Liberador de espacio",
      },
      {
        step: 3,
        kind: "fix",
        id: "cleanup.component-store",
        label: "Limpiar el almacén de componentes",
      },
      {
        step: 4,
        kind: "fix",
        id: "performance.hibernation",
        label: "Quitar la hibernación",
      },
    ],
  },
  {
    id: "usb-no-reconocido",
    say: ["no reconoce el pendrive", "conecto el USB y no pasa nada", "el disco externo no aparece", "no sale mi memoria USB"],
    title: "Windows no reconoce el USB (o el disco externo)",
    problem:
      "Se conecta un pendrive o disco externo y no aparece en el Explorador, o sale «Dispositivo USB no reconocido».",
    solution: `1. Prueba otro puerto (mejor uno trasero en sobremesa) y otro cable. Los discos externos que piden mucha corriente fallan en puertos frontales o con cables largos.
2. Administración de discos (Win+X → Administración de discos): si el disco aparece sin letra de unidad, asígnale una con el clic derecho. Si aparece «No inicializado» o «Sin asignar», tiene la tabla de particiones dañada: no lo inicialices si hay datos que recuperar.
3. Administrador de dispositivos → Controladoras USB: desinstala los dispositivos con aviso amarillo y reinicia.
4. Desactiva la suspensión selectiva de USB: Opciones de energía → Cambiar la configuración avanzada → Configuración de USB.
5. Prueba el mismo USB en otro equipo: si tampoco va, el que falla es el USB.
6. Si el disco suena (clics) o se desconecta solo, deja de usarlo y haz copia de lo que se pueda: está fallando.`,
    tags: ["usb", "disco externo", "hardware"],
    actions: [
      {
        step: 2,
        kind: "tool",
        id: "diskmgmt",
        label: "Administración de discos",
      },
      {
        step: 3,
        kind: "tool",
        id: "devmgmt",
        label: "Administrador de dispositivos",
      },
      { step: 4, kind: "tool", id: "powercfg", label: "Opciones de energía" },
    ],
  },
  {
    id: "activacion-windows",
    say: ["windows no está activado", "sale la marca de agua de activar windows", "me pide activar windows", "pone activar windows en la esquina"],
    title: "Windows no está activado",
    problem:
      "Aparece la marca de agua «Activar Windows» y algunas opciones de personalización están bloqueadas.",
    solution: `1. Mira el estado real como administrador:
   slmgr /xpr
2. Si el equipo es de marca y venía con Windows, la licencia está en la BIOS: AdminOps → Estado del equipo → Hardware muestra la clave OEM. Normalmente basta con:
   Configuración → Sistema → Activación → Solucionar problemas
3. Si se cambió la placa base, la licencia digital se pierde: hay que reactivarla con la cuenta de Microsoft vinculada (Solucionar problemas → «He cambiado el hardware de este dispositivo recientemente»).
4. Con licencia por volumen (empresa), comprueba que llega al servidor KMS:
   slmgr /skms <servidor>
   slmgr /ato
5. Si el error es 0xC004F074, casi siempre es la hora del equipo o que no ve el servidor KMS.
6. Nunca uses activadores de Internet: son la vía más común de entrada de malware en equipos de empresa.`,
    tags: ["activacion", "licencia", "windows"],
    actions: [
      {
        step: 1,
        kind: "tool",
        id: "license-status",
        label: "Ver el estado de la licencia",
      },
      {
        step: 2,
        kind: "tool",
        id: "set-activation",
        label: "Activación de Windows",
      },
      {
        step: 2,
        kind: "page",
        id: "machine",
        focus: "hardware",
        label: "Ver la clave OEM",
      },
    ],
  },
  {
    id: "hora-incorrecta",
    say: ["la hora está mal", "el reloj se atrasa", "la fecha no es la correcta", "las páginas dan error de certificado por la hora", "la hora del equipo está mal", "la hora cambia sola"],
    title: "La fecha y la hora se descuadran y fallan las webs",
    problem:
      "El reloj se va solo, y los navegadores dan errores de certificado («la conexión no es privada») en webs que funcionan bien en otros equipos.",
    solution: `1. Mira qué le pasa al reloj (AdminOps → Red → Velocidad y diagnóstico → Hora del equipo): lo compara con un servidor de hora, dice la zona horaria y si el servicio de hora funciona.
2. Pon la zona horaria correcta y activa la hora automática (Configuración → Hora e idioma).
3. Fuerza la sincronización como administrador (es lo que hace el botón «Sincronizar la hora»):
   w32tm /resync /force
   Si da error, arranca el servicio: net start w32time. Si sigue sin sincronizar y el equipo no es de un dominio, apunta al servidor de Windows:
   w32tm /config /manualpeerlist:time.windows.com /syncfromflags:manual /reliable:yes /update
4. Si se descuadra cada vez que se apaga el equipo, la pila de la placa (CR2032) está gastada: cámbiala. Es la causa más habitual en equipos de más de 5 años.
5. En un equipo de dominio, la hora la debe dar el controlador de dominio: no pongas servidores de Internet a mano.
6. Tras corregir la hora, los errores de certificado y de inicio de sesión desaparecen solos.`,
    tags: ["hora", "fecha", "certificado", "pila", "w32time"],
    actions: [
      { step: 1, kind: "page", id: "network", focus: "speed", label: "Comprobar la hora del equipo" },
      { step: 2, kind: "tool", id: "timedate", label: "Fecha y hora" },
      {
        step: 3,
        kind: "fix",
        id: "repair.time-sync",
        label: "Sincronizar la hora",
      },
    ],
  },
  {
    id: "navegador-secuestrado",
    say: ["el navegador abre páginas raras", "me salen anuncios por todas partes", "cambió mi página de inicio", "se abren ventanas de publicidad", "tengo un virus en el navegador"],
    title: "El navegador abre webs raras y tiene barras que no se quitan",
    problem:
      "Se cambió la página de inicio y el buscador, salen anuncios en sitios donde no los había y aparecen extensiones que nadie instaló.",
    solution: `1. Revisa las extensiones, el buscador y la página de inicio (AdminOps → Estado del equipo → Seguridad → Navegador secuestrado): lista las de Chrome, Edge y Brave con su origen y sus permisos, marca las sospechosas y deja quitarlas. Las que impone una directiva de empresa no se tocan.
2. Comprueba los accesos directos del navegador: clic derecho → Propiedades → Destino. Si después de chrome.exe o msedge.exe hay una dirección web, bórrala.
3. Mira lo que arranca solo (AdminOps → Estado del equipo → Seguridad → Elementos que arrancan solos) y las tareas programadas sospechosas.
4. Desinstala programas raros instalados por esas fechas (AdminOps → Aplicaciones → Desinstalar, ordenado por fecha).
5. Pasa un análisis completo con Microsoft Defender y, además, Malwarebytes en su versión gratuita: detecta adware que el antivirus normal ignora.
6. Restablece el navegador (Configuración → Restablecer; el botón «Restablecer buscador e inicio» de esa tarjeta abre esa misma página en Chrome o Edge) y comprueba que no haya un proxy puesto: Configuración de Windows → Red → Proxy.
7. Si es un equipo de empresa, avisa: si entró por un correo, probablemente llegó a más usuarios.`,
    tags: ["adware", "navegador", "malware", "extensiones"],
    actions: [
      {
        step: 1,
        kind: "page",
        id: "machine",
        focus: "security",
        label: "Ver navegador, extensiones y arranque",
      },
      {
        step: 4,
        kind: "page",
        id: "apps",
        focus: "uninstall",
        label: "Desinstalar programas",
      },
      {
        step: 5,
        kind: "fix",
        id: "repair.defender-scan",
        label: "Analizar con Defender",
      },
      { step: 6, kind: "tool", id: "proxy", label: "Comprobar el proxy" },
    ],
  },
  {
    id: "escritorio-remoto-no-conecta",
    say: ["no puedo conectarme al escritorio remoto", "el escritorio remoto no entra", "no conecta por RDP", "no puedo entrar al equipo desde casa"],
    title: "El Escritorio remoto no conecta",
    problem:
      "Al conectar por Escritorio remoto da error de que no se puede contactar con el equipo, o pide credenciales y las rechaza.",
    solution: `1. Comprueba que el equipo de destino esté encendido y responda: ping a su nombre o IP.
2. Comprueba que el puerto 3389 esté abierto (AdminOps → Equipos de la red → Listas de puestos muestra los puertos abiertos de cada equipo).
3. En el equipo de destino, activa el Escritorio remoto (AdminOps → Acceso remoto) y comprueba que el usuario esté en el grupo «Usuarios de escritorio remoto».
4. Windows Home no permite recibir conexiones de Escritorio remoto: solo salir. Usa AnyDesk o RustDesk en esos equipos.
5. Si pide credenciales y las rechaza, escribe el usuario con el dominio delante: DOMINIO\\usuario, o EQUIPO\\usuario si es una cuenta local.
6. Si conecta y se queda en negro, prueba bajando la resolución y desactivando la composición del escritorio en las opciones de la conexión.
7. Tras una actualización grande de Windows, revisa que el firewall no haya vuelto a bloquear la regla de Escritorio remoto.`,
    tags: ["escritorio remoto", "rdp", "red"],
    actions: [
      {
        step: 2,
        kind: "page",
        id: "stations",
        label: "Comprobar puertos del equipo",
      },
      { step: 3, kind: "page", id: "remote", label: "Acceso remoto" },
      {
        step: 3,
        kind: "tool",
        id: "set-remotedesktop",
        label: "Escritorio remoto de Windows",
      },
      { step: 7, kind: "tool", id: "wf", label: "Firewall avanzado" },
    ],
  },
  {
    id: "carpeta-compartida-no-abre",
    say: ["no puedo entrar a la carpeta compartida", "no abre la carpeta del servidor", "no me deja entrar a la carpeta de red", "sale el error 0x80070035", "no se encuentra la ruta de red", "la carpeta compartida pide usuario y contraseña y no entra"],
    title: "No se puede entrar a la carpeta compartida del servidor",
    problem:
      "Al abrir \\\\servidor\\carpeta sale «No se encuentra la ruta de acceso de la red» (0x80070035), «Error no especificado» (0x80004005) o «Acceso denegado», o pide usuario y contraseña una y otra vez.",
    solution: `1. Escribe la ruta en AdminOps → Red → Velocidad y diagnóstico → Carpeta compartida. Comprueba en orden: que el nombre resuelve, que el equipo responde, que el puerto 445 está abierto, el tipo de red, las claves guardadas, las conexiones abiertas y si la carpeta se abre.
2. Si el nombre no resuelve o el puerto 445 está cerrado: prueba con la IP en vez del nombre, comprueba que el servidor está encendido y que su cortafuegos deja pasar el puerto 445.
3. Si la red está marcada como pública, márcala como privada: Windows no deja compartir archivos en redes públicas.
4. Si pide la contraseña una y otra vez o da «Acceso denegado» (error 5), suele haber una clave guardada vieja. Olvídala y entra de nuevo con la buena:
   cmdkey /list
   cmdkey /delete:servidor
5. Error 1219 («varias conexiones al mismo servidor»): Windows no admite dos usuarios a la vez contra el mismo servidor. Cierra las conexiones y vuelve a entrar:
   net use \\\\servidor /delete
6. Errores 53 y 67: el nombre del equipo o el del recurso están mal escritos, o ese equipo no comparte esa carpeta.
7. Si el servidor es muy antiguo y solo habla SMB1, lo recomendable es actualizarlo. No actives SMB1 en este equipo salvo que no haya otra forma: es un protocolo inseguro.`,
    tags: ["carpeta compartida", "servidor", "smb", "credenciales", "0x80070035"],
    actions: [
      { step: 1, kind: "page", id: "network", focus: "speed", label: "Comprobar la carpeta compartida" },
      { step: 4, kind: "tool", id: "credentials", label: "Administrador de credenciales" },
    ],
  },
  {
    id: "unidad-red-no-conecta",
    say: ["no aparece la carpeta de red", "la unidad compartida no conecta", "no veo la unidad de red al encender", "la carpeta del servidor no abre"],
    title: "La unidad de red no se conecta al arrancar",
    problem:
      "La unidad mapeada (Z:, S:…) aparece con una cruz roja y hay que abrirla a mano cada mañana para que funcione.",
    solution: `1. Casi siempre es que Windows intenta conectarla antes de que la red esté lista. No es que la unidad esté mal.
2. Comprueba que se conecta bien al hacer doble clic: si al abrirla funciona, es el problema de arranque.
3. Solución fiable: crear una tarea programada al iniciar sesión, con retraso de 30 segundos, que ejecute:
   net use Z: \\\\servidor\\carpeta /persistent:yes
4. Comprueba que las credenciales estén guardadas (Administrador de credenciales → Credenciales de Windows) para que no pida usuario cada vez.
5. En redes con Wi-Fi, activa «Iniciar sesión siempre en esta red» para que la conexión suba antes de la sesión del usuario.
6. Si la unidad falla de forma intermitente durante el día, el problema es la red o el servidor, no el mapeo.`,
    tags: ["unidad de red", "mapeo", "servidor"],
    actions: [
      { step: 3, kind: "tool", id: "taskschd", label: "Tareas programadas" },
      {
        step: 4,
        kind: "tool",
        id: "credentials",
        label: "Administrador de credenciales",
      },
    ],
  },
  {
    id: "teclado-caracteres-raros",
    say: ["el teclado escribe otras letras", "la arroba no sale", "salen símbolos raros al escribir", "las teclas escriben cosas distintas"],
    title: "El teclado escribe caracteres equivocados",
    problem:
      "Al escribir salen símbolos que no corresponden: las comillas, la arroba o la eñe no están donde deberían.",
    solution: `1. Es la distribución del teclado, no el teclado. Mira el indicador de idioma junto al reloj (ESP, ENG…).
2. Cambia con Alt+Mayús (o Win+Espacio) y comprueba si vuelve a la normalidad.
3. Para arreglarlo de forma permanente: Configuración → Hora e idioma → Idioma y región → Español → Opciones → Teclado. Deja solo la distribución correcta (España o Latinoamérica según el teclado físico).
4. Fíjate en el teclado físico: si tiene la tecla Ñ, es un teclado en español; si no, es internacional y la distribución debe coincidir.
5. Quita los idiomas que no se usen para que el atajo no lo cambie por accidente.
6. Si solo falla alguna tecla suelta y la distribución es correcta, el teclado está sucio o roto: pruébalo con uno USB.`,
    tags: ["teclado", "idioma", "distribucion"],
    actions: [{ step: 3, kind: "tool", id: "intl", label: "Idioma y teclado" }],
  },
  {
    id: "bluetooth-no-encuentra",
    say: ["no encuentra los auriculares bluetooth", "no conecta el bluetooth", "no aparece mi dispositivo bluetooth", "el bluetooth no funciona"],
    title: "Bluetooth no encuentra dispositivos",
    problem:
      "El equipo tiene Bluetooth activado pero no aparece el ratón, los auriculares o el móvil al buscarlos.",
    solution: `1. Comprueba que el dispositivo esté en modo emparejamiento (suele ser mantener el botón hasta que parpadee), no solo encendido.
2. Si ya estuvo emparejado antes, quítalo de la lista y vuelve a añadirlo: los dispositivos recordados a medias no aparecen.
3. Administrador de dispositivos → Bluetooth: si no aparece el adaptador, actívalo en la BIOS o instala el driver del fabricante.
4. Reinicia el servicio como administrador:
   net stop bthserv & net start bthserv
5. En portátiles, comprueba que el modo avión esté desactivado y que la tecla de función del Wi-Fi no haya apagado también el Bluetooth.
6. Los auriculares emparejados con el móvil no aparecen en el equipo: desconéctalos del móvil primero.`,
    tags: ["bluetooth", "dispositivos", "driver"],
    actions: [
      {
        step: 1,
        kind: "tool",
        id: "set-bluetooth",
        label: "Bluetooth de Windows",
      },
      {
        step: 3,
        kind: "tool",
        id: "devmgmt",
        label: "Administrador de dispositivos",
      },
    ],
  },
  {
    id: "bateria-dura-poco",
    say: ["la batería dura muy poco", "el portátil se apaga enseguida sin el cargador", "no aguanta la carga", "se descarga muy rápido"],
    title: "La batería del portátil dura muy poco",
    problem:
      "El portátil aguanta mucho menos que antes o se apaga de golpe aunque marque carga.",
    solution: `1. Mira el desgaste real (AdminOps → Estado del equipo → Diagnóstico → Batería): compara la capacidad actual con la de fábrica. Por debajo del 60 % la batería está para cambiar y no hay ajuste que lo arregle.
2. Genera el informe detallado de Windows como administrador:
   powercfg /batteryreport
   Lo guarda en un HTML con el histórico de ciclos y capacidad.
3. Mira qué gasta: Configuración → Sistema → Energía y batería → Uso de la batería por aplicación.
4. Ajusta el plan de energía y el brillo, que es lo que más consume en un portátil.
5. Si el fabricante trae utilidad propia (Lenovo Vantage, HP, Dell Power Manager), comprueba el límite de carga: muchos equipos de empresa cargan solo hasta el 80 % a propósito.
6. Si se apaga de golpe marcando 40 %, la batería está midiendo mal: cámbiala.`,
    tags: ["bateria", "portatil", "energia"],
    actions: [
      {
        step: 1,
        kind: "page",
        id: "machine",
        focus: "battery",
        label: "Ver el desgaste",
      },
      {
        step: 2,
        kind: "tool",
        id: "battery-report",
        label: "Informe de batería",
      },
      { step: 4, kind: "tool", id: "powercfg", label: "Opciones de energía" },
    ],
  },
  {
    id: "acceso-denegado-instalar",
    say: ["dice acceso denegado", "no me deja instalar", "no tengo permisos para abrir la carpeta", "me pide permiso de administrador"],
    title: "«Acceso denegado» al instalar o al abrir una carpeta",
    problem:
      "Al instalar un programa o abrir una carpeta aparece acceso denegado (a veces con el código 0x80070005) aunque la cuenta sea administradora.",
    solution: `1. Prueba a ejecutar el instalador con clic derecho → Ejecutar como administrador. Ser administrador no basta: hace falta elevar.
2. Si es una carpeta, revisa el propietario: clic derecho → Propiedades → Seguridad → Opciones avanzadas → Propietario. Es habitual tras copiar datos de otro equipo o de un disco antiguo.
3. Para recuperar el control de una carpeta, como administrador:
   takeown /F "C:\\ruta" /R /D S
   icacls "C:\\ruta" /grant %USERNAME%:F /T
4. Si el bloqueo es del antivirus, mira su registro: el acceso controlado a carpetas de Defender bloquea escrituras en Documentos y Escritorio.
5. Si es un equipo de empresa, puede ser una directiva de grupo la que lo impide: compruébalo con gpresult /h informe.html.
6. Si el archivo viene de Internet y da error al abrirlo, desbloquéalo: Propiedades → Desbloquear.`,
    tags: ["permisos", "acceso denegado", "instalacion"],
    actions: [
      { step: 5, kind: "tool", id: "gpedit", label: "Directivas de grupo" },
    ],
  },
  {
    id: "no-arranca-windows",
    say: ["el equipo no arranca", "no enciende windows", "se queda en la pantalla de inicio", "queda en reparación de inicio", "no carga windows"],
    title: "Windows no arranca (reparación de inicio)",
    problem:
      "El equipo no llega al escritorio: se queda en el logotipo, da vueltas, reinicia en bucle o muestra un error de arranque.",
    solution: `1. Antes de nada: si hay datos importantes y no hay copia, sácalos primero con un USB de arranque. Reparar puede empeorar el disco.
2. Entra en el entorno de recuperación: apaga el equipo con el botón durante el logotipo tres veces seguidas y Windows entra solo.
3. Opciones avanzadas → Reparación de inicio. Déjala terminar aunque tarde.
4. Si no arregla nada, abre el Símbolo del sistema desde ahí y repara el arranque:
   bootrec /fixmbr
   bootrec /fixboot
   bootrec /scanos
   bootrec /rebuildbcd
5. Comprueba el disco: chkdsk C: /f /r (puede tardar horas en discos grandes).
6. Prueba un punto de restauración anterior desde Opciones avanzadas.
7. Si el disco no aparece en el entorno de recuperación, el problema es el disco o su conexión, no Windows.`,
    tags: ["no arranca", "arranque", "recuperacion"],
    actions: [
      {
        step: 2,
        kind: "tool",
        id: "boot-advanced",
        label: "Reiniciar en opciones avanzadas",
      },
      { step: 6, kind: "tool", id: "rstrui", label: "Restaurar el sistema" },
    ],
  },
  {
    id: "archivos-abren-programa-equivocado",
    say: ["los PDF se abren con otro programa", "se abre con el programa que no es", "no abre mis archivos con el programa de siempre"],
    title: "Los archivos se abren con el programa equivocado",
    problem:
      "Los PDF se abren con el navegador, los documentos con la aplicación que no es, o al hacer doble clic no pasa nada.",
    solution: `1. Cambia el programa de una vez: clic derecho sobre el archivo → Abrir con → Elegir otra aplicación → marca «Usar siempre esta aplicación».
2. Para todos a la vez: Configuración → Aplicaciones → Aplicaciones predeterminadas, busca el programa y asígnale sus tipos de archivo.
3. Si al hacer doble clic no pasa nada, la asociación está rota. Restáurala desde la misma pantalla con «Restablecer» en los valores predeterminados de Microsoft y vuelve a asignarla.
4. Tras cada actualización grande, Windows vuelve a poner Edge para los PDF: es normal, hay que reasignarlo.
5. En equipos de empresa esto se puede fijar por directiva para que no cambie; consúltalo con TI si pasa a menudo.`,
    tags: ["asociacion", "archivos", "predeterminado"],
    actions: [
      {
        step: 2,
        kind: "tool",
        id: "set-defaultapps",
        label: "Aplicaciones predeterminadas",
      },
    ],
  },
  {
    id: "menu-inicio",
    say: ["no funciona el botón de inicio", "la barra de tareas se queda congelada", "el menú inicio no abre", "no responde la barra de abajo"],
    title: "El menú Inicio o la barra de tareas no responden",
    problem: "Clic en Inicio y no se abre, la búsqueda no escribe o la barra de tareas no reacciona. Lo demás funciona.",
    solution: `1. Reinicia el menú Inicio y la barra de tareas desde AdminOps (unos 15 s; se cierran las carpetas abiertas, no los programas).
2. Si sigue igual, cierra sesión y vuelve a entrar.
3. Si vuelve a pasar a menudo, repara los archivos del sistema (SFC) desde Reparaciones.`,
    tags: ["menu inicio", "barra de tareas", "no responde", "busqueda", "explorador"],
    actions: [
      { step: 1, kind: "fix", id: "repair.start-menu", label: "Reiniciar el menú Inicio y la barra de tareas" },
      { step: 3, kind: "fix", id: "repair.sfc", label: "Comprobar los archivos del sistema" },
    ],
  },
  {
    id: "iconos-miniaturas",
    title: "Iconos en blanco o miniaturas que no salen",
    problem: "En el Escritorio o en las carpetas los iconos salen en blanco o con el dibujo equivocado, o las fotos y vídeos no enseñan su miniatura.",
    solution: `1. Reconstruye la caché de iconos y miniaturas (unos 10 s; reinicia el Explorador, sin reiniciar el equipo).
2. Abre otra vez la carpeta: las miniaturas se vuelven a crear al verlas.`,
    tags: ["iconos", "blanco", "miniaturas", "fotos", "escritorio"],
    actions: [{ step: 1, kind: "fix", id: "repair.icon-cache", label: "Reconstruir iconos y miniaturas" }],
  },
  {
    id: "copiar-pegar",
    say: ["no puedo copiar y pegar", "Ctrl+C no funciona", "pegar no hace nada"],
    title: "Copiar y pegar dejó de funcionar",
    problem: "Ctrl+C y Ctrl+V no pegan nada o pegan lo de antes, sobre todo entre este equipo y un Escritorio remoto.",
    solution: `1. Reinicia el portapapeles desde AdminOps (unos 5 s).
2. Copia otra vez y prueba a pegar.
3. En Escritorio remoto: comprueba en la conexión (Opciones → Recursos locales) que «Portapapeles» está marcado.`,
    tags: ["copiar", "pegar", "portapapeles", "escritorio remoto", "rdp"],
    actions: [{ step: 1, kind: "fix", id: "repair.clipboard", label: "Reiniciar el portapapeles" }],
  },
  {
    id: "imprimir-pdf",
    title: "Falta «Microsoft Print to PDF»",
    problem: "Al imprimir no aparece la impresora de PDF de Windows y no se puede guardar una factura o un documento en PDF.",
    solution: `1. Vuelve a ponerla desde AdminOps (unos 30 s; necesita modo técnico).
2. Si dice que aparecerá al reiniciar, reinicia el equipo.`,
    tags: ["pdf", "imprimir", "print to pdf", "impresora", "guardar pdf"],
    actions: [{ step: 1, kind: "fix", id: "repair.print-to-pdf", label: "Volver a poner Microsoft Print to PDF" }],
  },
  {
    id: "raton-inalambrico",
    say: ["el ratón se corta", "el teclado inalámbrico va a saltos", "el ratón no responde a veces"],
    title: "El ratón o el teclado inalámbrico se cortan",
    problem: "El ratón se queda congelado un segundo cada poco, o el teclado inalámbrico pierde letras, aunque las pilas están bien.",
    solution: `1. Que Windows no apague para ahorrar energía el ratón, el teclado y su receptor USB.
2. Si el receptor está enchufado detrás del equipo, un alargador USB que lo acerque a la mesa ayuda mucho (la caja metálica tapa la señal).
3. Prueba otro puerto USB, mejor uno que no sea USB 3 (azul): interfieren con los receptores de 2,4 GHz.`,
    tags: ["raton", "teclado", "inalambrico", "receptor", "se congela", "usb"],
    actions: [{ step: 1, kind: "fix", id: "performance.wireless-receiver", label: "Quitar el ahorro de energía del ratón y el teclado" }],
  },
  {
    id: "bloq-num",
    title: "El teclado numérico empieza apagado",
    problem: "Al encender el equipo, el Bloq Num está apagado y la contraseña con números sale mal sin que el usuario se dé cuenta.",
    solution: `1. Deja el Bloq Num encendido al iniciar, también en la pantalla de inicio de sesión (al momento; se nota al reiniciar).
2. Si el portátil no tiene teclado numérico, no lo actives: en algunos, Bloq Num convierte parte de las letras en números.
3. Si aun así arranca apagado, mira en la BIOS la opción «NumLock» o «Boot Up NumLock State».`,
    tags: ["bloq num", "numlock", "teclado numerico", "contraseña", "numeros"],
    actions: [{ step: 1, kind: "fix", id: "performance.numlock", label: "Bloq Num encendido al iniciar" }],
  },
  {
    id: "dll-falta",
    say: ["falta una dll", "no abre el programa por una dll", "sale un error de msvcp140"],
    title: "«Falta MSVCP140.dll» (u otra DLL) y el programa no abre",
    problem: "Al abrir un programa sale «No se puede iniciar el programa porque falta xxx.dll en el equipo» o «no se encontró VCRUNTIME140.dll».",
    solution: `1. No descargues la DLL de una web de «descargar DLL»: son de las fuentes de malware más habituales y una DLL suelta casi nunca arregla nada.
2. Escribe el nombre de la DLL en Ctrl+K (por ejemplo «msvcp140»): AdminOps dice de qué paquete oficial es y lo instala (32 y 64 bits).
   - msvcp140, vcruntime140, api-ms-win-crt-*: Visual C++ 2015–2022.
   - msvcr120 / msvcp120: Visual C++ 2013; msvcr110: 2012; msvcr100: 2010; msvcr90: 2008.
   - d3dx9_43, xinput1_3, xaudio2_7: DirectX.
3. Vuelve a abrir el programa.
4. Si la DLL no es de ninguno de estos (lleva el nombre del programa), es del propio programa: repáralo o reinstálalo.`,
    tags: ["dll", "falta", "msvcp140", "vcruntime140", "visual c++", "directx", "no abre"],
    actions: [{ step: 2, kind: "page", id: "apps", focus: "install", label: "Abrir Instalar (Visual C++ y DirectX)" }],
  },
  {
    id: "sin-internet-falso",
    say: ["dice sin internet pero sí tengo", "el icono dice sin conexión y las páginas cargan"],
    title: "Windows dice «Sin Internet» pero las webs cargan",
    problem: "El icono de red sale con el aviso amarillo o «Sin Internet» aunque se navega bien. Outlook y Teams se ponen «sin conexión».",
    solution: `1. Comprueba que de verdad hay Internet: abre una web cualquiera.
2. Si carga, la prueba de Windows no llega a su servidor (proxy o DNS de la empresa). Arregla el aviso desde AdminOps (necesita modo técnico).
3. Desconecta y vuelve a conectar la red (o reinicia) para que Windows vuelva a mirar.`,
    tags: ["sin internet", "aviso amarillo", "ncsi", "proxy", "teams sin conexion", "outlook desconectado"],
    actions: [{ step: 2, kind: "fix", id: "repair.ncsi-false", label: "Arreglar el aviso de «sin Internet»" }],
  },
  {
    id: "rdp-corta",
    say: ["el escritorio remoto se corta", "se queda en negro el escritorio remoto", "se desconecta la conexión remota"],
    title: "El Escritorio remoto se corta o se queda en negro",
    problem: "La conexión a un servidor o a otro equipo se corta cada poco, se congela o se queda la pantalla en negro.",
    solution: `1. Quita el UDP de las conexiones de Escritorio remoto de este equipo (necesita modo técnico).
2. Vacía la caché de imágenes del Escritorio remoto y vuelve a conectar.
3. Si sigue, prueba con cable en lugar de Wi-Fi y revisa la velocidad (Red → Velocidad y diagnóstico).`,
    tags: ["escritorio remoto", "rdp", "se corta", "pantalla negra", "mstsc", "desconecta"],
    actions: [
      { step: 1, kind: "fix", id: "repair.rdp-drops", label: "Arreglar cortes y pantalla negra" },
      { step: 2, kind: "fix", id: "repair.rdp-cache", label: "Vaciar la caché de imágenes" },
    ],
  },
  {
    id: "teclado-no-escribe",
    say: ["el teclado no escribe", "hay que mantener las teclas", "el teclado no funciona", "se quedó pegada la mayúscula", "el teclado numérico no escribe números", "el clic se queda pegado"],
    title: "El teclado no escribe o hay que mantener las teclas",
    problem:
      "El teclado parece roto: no escribe, hay que dejar pulsada cada tecla, Mayús o Ctrl se quedan pegadas, el teclado numérico mueve el puntero o el clic se queda pegado. Casi siempre es una opción de accesibilidad que se encendió sin querer (mantener Mayús 8 segundos, pulsarla cinco veces…).",
    solution: `1. Mira las opciones de accesibilidad del usuario: AdminOps → Solucionar problemas → «El teclado no escribe». Dice si están encendidas las teclas filtro, las teclas especiales, las teclas del ratón o el ClickLock, y desde cuándo.
2. Apágalas y quita los atajos que las encienden, para que no vuelva a pasar. Si alguien las necesita, se vuelven a encender en Configuración → Accesibilidad → Teclado.
3. Si siguen apagadas y el teclado no escribe, pruébalo en otro equipo o en otro puerto USB: entonces es el teclado, su receptor o el puerto.`,
    tags: ["teclado", "teclas filtro", "teclas especiales", "accesibilidad"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "keyboard", label: "Mirar el teclado" },
      { step: 2, kind: "trouble", id: "acc.off", label: "Apagarlas y quitar los atajos" },
    ],
  },
  {
    id: "explorador-se-congela",
    say: ["el explorador se congela", "el explorador no responde", "tarda mucho en abrir las carpetas", "se queda pensando al abrir el explorador", "explorador de archivos no responde"],
    title: "El Explorador se congela al abrirlo",
    problem:
      "Al abrir el Explorador o una carpeta se queda «No responde» unos 30 segundos. Suele ser una carpeta de red que ya no existe (se cambió o se apagó el servidor), anclada en Acceso rápido o en Recientes, o una unidad de red desconectada: el Explorador la espera cada vez.",
    solution: `1. Revisa las rutas de red del Explorador: AdminOps → Solucionar problemas → «El Explorador se congela». Prueba cada carpeta de red de Acceso rápido y de Recientes, y las unidades de red, con un tope de tiempo.
2. Quita las que no responden. Las ancladas quedan apuntadas para volver a anclarlas cuando el servidor vuelva.
3. Cierra todas las ventanas del Explorador y vuelve a abrirlo.
4. Si sigue igual, mira la unidad de red que no responde (AdminOps → Red → Carpeta compartida) o desconéctala si ya no se usa.`,
    tags: ["explorador", "congelado", "acceso rápido", "red"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "explorer", label: "Revisar el Explorador" },
      { step: 2, kind: "trouble", id: "exp.clean", label: "Quitar las rutas que no responden" },
      { step: 4, kind: "page", id: "network", label: "Ir a Red" },
    ],
  },
  {
    id: "no-salen-avisos",
    say: ["no me salen los avisos", "teams no me avisa", "no me llegan las notificaciones", "outlook no avisa de los correos", "no suenan las reuniones", "no me avisa de las reuniones"],
    title: "No salen los avisos de Teams ni de Outlook",
    problem:
      "El usuario pierde reuniones o mensajes porque no le sale ningún aviso. Suele ser No molestar puesto (o un horario automático que lo enciende cada día), las notificaciones de Windows apagadas o las de Teams u Outlook apagadas en Configuración.",
    solution: `1. Comprueba los avisos: AdminOps → Solucionar problemas → «No me salen los avisos». Dice si No molestar está activado, si las notificaciones de Windows están encendidas y cómo están las de Teams y Outlook.
2. Activa los avisos de Teams y Outlook (y el interruptor general, si estaba apagado).
3. Si No molestar está activado, apágalo en su página. Si vuelve cada día, quita el horario: «Activar No molestar automáticamente».
4. Si Windows está bien y Teams sigue sin avisar, revisa sus propios avisos: Teams → Configuración → Notificaciones.`,
    tags: ["avisos", "notificaciones", "no molestar", "teams", "outlook"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "alerts", label: "Comprobar los avisos" },
      { step: 2, kind: "trouble", id: "ntf.on", label: "Activar los avisos de Teams y Outlook" },
    ],
  },
  {
    id: "busqueda-no-encuentra",
    say: ["la búsqueda no encuentra nada", "no encuentro el archivo pero está", "el buscador de windows no funciona", "buscar en inicio no encuentra", "el explorador no encuentra los archivos"],
    title: "La búsqueda de Windows no encuentra los archivos",
    problem:
      "El archivo está en Documentos o en otro disco, pero el menú Inicio o el Explorador no lo encuentran. O el servicio de búsqueda está parado, o el índice está vacío o dañado, o la carpeta no está incluida.",
    solution: `1. Revisa el índice: AdminOps → Solucionar problemas → «La búsqueda no encuentra nada». Dice si el servicio funciona, cuántos elementos tiene el índice y qué carpetas incluye.
2. Si la carpeta no está incluida, inclúyela (pide pasar a modo técnico).
3. Si el índice está vacío o dañado, reconstrúyelo (pide pasar a modo técnico). Se rehace por detrás, sin cortar el trabajo; mientras, la búsqueda encuentra solo parte de los archivos.
4. Si el servicio de búsqueda está apagado, enciéndelo: hay «optimizadores» que lo deshabilitan.`,
    tags: ["búsqueda", "índice", "indización", "windows search"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "search", label: "Revisar el índice" },
      { step: 3, kind: "trouble", id: "idx.rebuild", label: "Reconstruir el índice", confirm: SEARCH_REBUILD_CONFIRM },
    ],
  },
  {
    id: "apps-windows-no-abren",
    say: ["la calculadora no abre", "fotos no abre", "recortes no funciona", "la app se cierra sola", "no aparece la calculadora", "paint no abre"],
    title: "Calculadora, Fotos o Recortes no abren",
    problem:
      "Las apps que vienen con Windows se abren y se cierran solas, o ni aparecen en el menú Inicio. Suele ser su registro para el usuario, que se estropea tras una actualización a medias o un perfil copiado.",
    solution: `1. Revisa las apps de Windows: AdminOps → Solucionar problemas → «Calculadora, Fotos o Recortes no abren». Dice cuáles tienen el registro dañado, cuáles se han cerrado solas esta semana y cuáles faltan.
2. Vuelve a registrarlas: no se pierde nada. Las que faltan se reinstalan desde la Microsoft Store.
3. Si una sigue sin abrir, en Configuración → Aplicaciones → la app → Opciones avanzadas → «Restablecer» (borra sus datos guardados, como el historial de la Calculadora).`,
    tags: ["apps", "calculadora", "fotos", "recortes", "store"],
    actions: [
      { step: 1, kind: "page", id: "troubleshoot", focus: "winapps", label: "Revisar las apps" },
      { step: 2, kind: "trouble", id: "apx.all", label: "Arreglar las que fallan" },
    ],
  },
  {
    id: "accesos-directos-rotos",
    say: ["los accesos directos no abren", "cambiaron el servidor y no abre nada", "el acceso directo del escritorio no funciona", "cambió la letra de la unidad", "dice que el elemento no está disponible"],
    title: "Accesos directos rotos tras cambiar de servidor o de letra",
    problem:
      "Cambia el servidor o la letra de una unidad y los accesos directos del Escritorio, del menú Inicio o de la barra de tareas dejan de abrir («El elemento al que hace referencia este acceso directo no está disponible»).",
    solution: `1. Busca los rotos: AdminOps → Solucionar problemas → «Accesos directos que no abren». Salen agrupados por el sitio que falta (\\\\servidor-viejo\\carpeta o la letra), con el sitio nuevo propuesto.
2. Mira la vista previa: dice cuáles abrirán con el sitio nuevo. Si no es el bueno, escribe el correcto.
3. Arréglalos todos de una vez. Antes se guarda una copia de cada uno en los datos de AdminOps.`,
    tags: ["accesos directos", "servidor", "letra de unidad", "escritorio"],
    actions: [{ step: 1, kind: "page", id: "troubleshoot", focus: "shortcuts", label: "Buscar los accesos rotos" }],
  },
  {
    id: "impresion-cortada-doble-cara",
    say: ["las hojas salen cortadas", "imprime a doble cara sin querer", "imprime en color y no quiero", "sale en a4 y el papel es carta", "se gasta el tóner de color", "imprime en oficio"],
    title: "Las hojas salen cortadas, a doble cara o en color sin querer",
    problem:
      "Una impresora instalada en A4 corta los documentos en papel Carta (o al revés), otra imprime a doble cara o en color por defecto y se gasta el tóner caro. Son sus preferencias de impresión: las del usuario o las de la impresora.",
    solution: `1. Abre las preferencias: AdminOps → Oficina → Impresoras y carpetas → «Preferencias de impresión». Sale, por impresora, el papel, las caras y el color que usa el usuario y los de la impresora para todos.
2. Elige Carta, Oficio o A4, una o dos caras y color o blanco y negro.
3. Déjalas fijas solo para este usuario o, en modo técnico, para todos (las impresoras de este equipo; las conectadas desde un servidor se cambian en el servidor).
4. Quien ya había cambiado sus preferencias en su sesión conserva las suyas: cámbialas también con «Solo este usuario» en su sesión.`,
    tags: ["impresora", "papel", "carta", "a4", "doble cara", "color"],
    actions: [{ step: 1, kind: "page", id: "printers", label: "Ir a Impresoras" }],
  },
];

/** Lo que AdminOps sabe hacer en cada solución, por su id. */
export const SOLUTION_ACTIONS: Record<string, SolutionAction[]> =
  Object.fromEntries(
    CATALOG.filter((s) => s.actions?.length).map((s) => [
      BUILTIN_PREFIX + s.id,
      s.actions!,
    ]),
  );

/** Frases de usuario de cada solución de AdminOps, por su id (para la búsqueda). */
export const SOLUTION_SAY: Record<string, string[]> = Object.fromEntries(
  CATALOG.filter((s) => s.say?.length).map((s) => [BUILTIN_PREFIX + s.id, s.say!]),
);

/** Las soluciones de AdminOps con el formato de la biblioteca del técnico. */
export const BUILTIN_SOLUTIONS: Solution[] = CATALOG.map((s) => ({
  id: BUILTIN_PREFIX + s.id,
  title: s.title,
  problem: s.problem,
  solution: s.solution,
  tags: s.tags,
}));

/** Copia editable de una solución de AdminOps (queda como una más del técnico). */
export function duplicateForEditing(s: Solution): Solution {
  return {
    id: "",
    title: `${s.title} (mi versión)`,
    problem: s.problem,
    solution: s.solution,
    tags: [...s.tags],
  };
}

/**
 * Qué solución de AdminOps explica un hallazgo del diagnóstico. Une las dos
 * mitades de la app: el análisis dice qué pasa y la solución, cómo se arregla.
 *
 * Se empareja por área y por lo que dice el título, no por su texto exacto:
 * los títulos llevan cifras y nombres de equipo que cambian en cada máquina.
 */
const FINDING_TO_SOLUTION: { area?: string; any: RegExp; solution: string }[] =
  [
    { area: "Almacenamiento", any: /poco espacio/i, solution: "disco-c-lleno" },
    { area: "Estabilidad", any: /pantallazo/i, solution: "pantallazo-azul" },
    {
      area: "Estabilidad",
      any: /arranque tard|tardó/i,
      solution: "equipo-lento",
    },
    {
      area: "Rendimiento",
      any: /arrancan con Windows/i,
      solution: "equipo-lento",
    },
    {
      area: "Discos",
      any: /fallo inminente|vida útil|errores de lectura|errores de transmisión/i,
      solution: "equipo-lento",
    },
    {
      area: "Seguridad",
      any: /antivirus|firmas|tiempo real/i,
      solution: "navegador-secuestrado",
    },
    {
      area: "Sistema",
      any: /no está activado/i,
      solution: "activacion-windows",
    },
    {
      area: "Sistema",
      any: /sin reiniciar|reinicio pendiente/i,
      solution: "windows-update-falla",
    },
    { area: "Drivers", any: /./, solution: "pantallazo-azul" },
    {
      area: "Hardware",
      any: /batería|bateria/i,
      solution: "bateria-dura-poco",
    },
    { area: "Memoria", any: /./, solution: "pantallazo-azul" },
    { any: /actualizaci[oó]n|update/i, solution: "windows-update-falla" },
    { any: /impresora|cola de impresi/i, solution: "impresora-no-imprime" },
    { any: /internet|conexi[oó]n|red/i, solution: "sin-internet" },
  ];

/** Id de la solución que explica este hallazgo, o `null` si no hay ninguna. */
export function solutionForFinding(finding: {
  area: string;
  title: string;
}): string | null {
  const hit = FINDING_TO_SOLUTION.find(
    (r) => (!r.area || r.area === finding.area) && r.any.test(finding.title),
  );
  return hit ? BUILTIN_PREFIX + hit.solution : null;
}
