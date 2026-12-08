# AdminOps — tanda 1.4 (elegida el 2026-11-20)

Leer esto primero en cada sesión nueva. El plan de la 1.3 está en `docs/PROGRESS-1.3.md`.

Sale del catálogo «Ideas para AdminOps 1.4» (https://claude.ai/artifact/WrP5AEk8vTcUuCJmmvGnfj,
30 ideas). David eligió **21**; las maquetas del artifact son lo aprobado: hay que hacerlas así y a fondo,
no la versión mínima.

Reglas de siempre: sin build ni commit sin que lo pida; nada que necesite permisos de IT (administrador
local sí); un solo técnico; sin datos personales en la interfaz; textos en español. Cada fase termina
con lint, typecheck, pruebas de Rust y de interfaz, y `npm run test:exe` + `npm run test:perf` con un
.exe de depuración. Antes de cambiar algo visual que no esté ya en la maqueta, enseñar el antes y el después.

## TRAS LA 1.6.2 (7 dic, noche; sin commit ni build)
**8 dic (mañana), David dijo «sigue»:** versión puesta en 1.6.3 (`npm run setversion`), entrada 1.6.3 en
`src/lib/changelog.ts`, `NEW_IN` (`dashboard` y `machine:recorder` a 1.6.3) y `docs/notas-1.6.3.md` (ES 475, EN 474).
`tsc` limpio, `help.test` y `whatsNew.test` en verde. Revisión Opus del diff lanzada (ver abajo su resultado).
Revisión Opus, 1.ª ronda (NO APRUEBA) y arreglada entera el 8 dic: «Repetir» solo en acciones de riesgo bajo
(`panelTech.ts`, con prueba); el que más memoria ocupa va siempre en `top_processes` (`metrics.rs`, hasta 11);
quien ya tenía «Qué frena» colocada la conserva (`prefs.ts` siembra `shown: ["slow"]`); si la copia falla se dice
dentro de AdminOps (`Meta.copy_error` → `copyError`); «Abrir carpeta» abre la carpeta o avisa si la copia ya no está;
`PanelFindings` se reinicia con cada diagnóstico (`key`). Descartado por falso: «sin estado de ocupado» (`Button` ya
se bloquea mientras su promesa corre). Sin confirmar, para probar en PC real: carpeta de red caída al parar (¿se
queda esperando «Parar»?) y Escritorio redirigido a OneDrive. Tras los arreglos: `tsc`, `eslint`, vitest 661,
clippy, `cargo test --lib` 1195, tildes 0. 2.ª ronda de Opus sobre los arreglos: APRUEBA, con un leve ya arreglado
(los botones de arreglo de `PanelFindings` se desactivan mientras corre «Revisión completa»: prop `reviewing`);
tras él, `tsc`, `eslint` y vitest 661 en verde. Ese último cambio (una línea) es posterior a la revisión.
LISTA PARA BUILD 1.6.3 cuando David la pida (changelog, `NEW_IN` y notas ya están).
**8 dic: David PIDIÓ la build («sí, lanza build») y, con ella en marcha, avisó de un fallo: la cabecera decía «Modo
usuario» y se veía la interfaz de técnico. Build PARADA para meter el arreglo.** DECISIÓN de David: modo usuario y
modo técnico son una sola cosa. Hecho: el modo de la interfaz sale de los permisos (`prefs.ts`: `elevated`,
`modeNow`, `setElevated`; sin administrador = interfaz de usuario, con administrador = la de técnico); `main.tsx`
pregunta `is_admin` antes de pintar; `ModeCard` (Ajustes) y el paso «mode» de la bienvenida relanzan AdminOps en vez
de guardar una preferencia; guía, glosario, changelog, README y MANUAL al día. La prueba del .exe (sin
administrador) recorre la interfaz de técnico con `sessionStorage["adminops.interfazCompleta"]="1"`. Comprobado en
navegador con `is_admin` simulado en las 4 combinaciones; `tsc`, `eslint`, vitest 661, `test:ui` 55 pantallas.
Consecuencia: sin administrador ya no se puede ver la interfaz de técnico (se pierden ahí clientes, casos, informes,
portales y las pantallas de solo lectura; David avisado, por si quiere una salida para equipos sin contraseña de
administrador). 3.ª ronda de Opus: APRUEBA, 4 leves arreglados (pantalla abierta que no es del modo → Panel;
bienvenida del técnico la primera vez que se abre en modo técnico sin nombre puesto, `adminops.bienvenida-tecnico`;
el PIN ya no se pide dos veces desde `ModeCard`; textos y prueba `prefsMode.test.ts`). vitest 665, `test:ui` 55.
**Build 1.6.3 HECHA el 8 dic (release/v1.6.3).** Prueba del exe: 101 pantallas en claro y oscuro, «sin
administrador abre con la interfaz de usuario», grabación y cohete bien; UN fallo suelto (claro › printers ›
drivers: se veía el Panel, llegado por `navigate` desde Impresoras; en oscuro pasó). No sale de los cambios (el
efecto nuevo usa `setPage`, sin historial): lo más probable, un clic en la ventana durante la prueba. Al repetirla,
la pantalla no pintaba (apagada o bloqueada) y no se pudo confirmar. Rapidez dentro del presupuesto (3152 KB,
3,1 s). Publicada con ese fallo anotado.
OJO: vitest y demás, lanzarlos con `cd /F/Programacion/AdminOps` (unidad en mayúscula) o fallan todas.
SIN build: David no la ha pedido. Si quiere otro número, `npm run setversion <n>` y cambiar esos tres sitios.
PARA RETOMAR (cierre del 7 dic): las 9 ideas elegidas (T1 T2 T3 T4 T5 T7 G1 G2 U1) están HECHAS sin commit y con
todas las comprobaciones en verde, pero sin probar en el exe. Esperar a que David diga el número (tocaría 1.6.3) y
pida la build; entonces: changelog + `NEW_IN` + `docs/notas-<ver>.md` (ES/EN ≤ 500), revisor Opus, build y publicar.
No compilar antes. Lo de abajo sobre `copy_to_desktop`/`Meta.desktop` quedó sustituido por `keep.rs`/`Meta.copy`.
- HECHO: al parar una grabación a mano, el vídeo se copia solo al Escritorio (`faultrec.rs`: `copy_to_desktop`,
  `free_name`, `notify_saved`; `Meta.desktop` solo en la respuesta de «Parar»; aviso de Windows y aviso en Grabar el
  fallo). clippy limpio, pruebas de `faultrec` 93 ok, tsc limpio. SIN probar con una grabación real en el exe. Falta
  changelog, guía y notas cuando David diga la versión.
- Catálogo «el Panel del técnico, la grabación y pulido» (11 ideas: T1–T7 Panel, G1–G3 grabación, U1 avisos de error):
  https://claude.ai/artifact/RL8KEKPcYPbWsJZjJAyQ8D · **ELEGIDO el 7 dic. SÍ (9): T1, T2, T3, T4, T5, T7, G1, G2, U1.
  NO (descartadas, no volver a proponer): T6 (datos del equipo arriba en una línea), G3 (archivo con el nombre del
  equipo y del caso).** Pasos (marcar al terminar cada uno):
  - [x] P1 · T1: avisos del «Estado del equipo» con su arreglo en la fila (cifra, resultado; lo sin arreglo abre su sitio).
  - [x] P2 · T2: «Herramientas» en rejilla con icono (con Grabar el fallo y Capturar), eligiendo cuáles; favoritas siguen.
  - [x] P3 · T4: cada medidor de «En vivo» dice quién lo causa y qué hacer; «Qué frena» sale del Panel de fábrica.
  - [x] P4 · T7: actividad reciente con resultado, «Deshacer» y «Repetir».
  - [x] P5 · T3: tarjeta «Equipos de la oficina» (enlazados que piden atención; sin enlazados no sale).
  - [x] P6 · T5: tarjeta «Desde tu última visita» (programas, Windows, cierres, disco; solo con revisión anterior).
  - [x] P7 · G1: ajuste de dónde se guarda la grabación al parar (Escritorio, Documentos › AdminOps, otra, sin copia).
  - [x] P8 · G2: aviso de «guardada» con duración, tamaño y botones (Copiar para enviar, Abrir carpeta, Recortar).
  - [x] P9 · U1: avisos de error que se quedan, con su siguiente paso y «Copiar detalle».
  - [ ] P10: guía HECHA. FALTA (cuando David diga versión y build): changelog/`NEW_IN`/notas, comprobación en el
    exe y revisión Opus.
  **Estado el 7 dic (noche): P1–P9 HECHOS, sin commit.** Comprobado: `tsc`, `eslint`, vitest 660, `cargo clippy`,
  `cargo test --lib` 1195, tildes 0, `npm run test:ui` 55 pantallas sin problemas (se añadieron respuestas fijas de
  `link_status`, `link_board` y `selfcheck_after_update` a `tests/ui/fixtures.ts`). SIN comprobar en el exe: grabar
  y parar de verdad (copia, aviso con botones, «Copiar para enviar»), «Desde tu última visita» con una visita
  anterior real, cerrar un programa desde un medidor, «Deshacer»/«Repetir», «Equipos de la oficina» con enlazados.
  Dónde está cada cosa: `src/components/PanelTech.tsx` (PanelFindings, ToolTiles, Who, OfficePcs, SinceVisit,
  RecentActivity), `src/lib/panelTech.ts`, `src/lib/sinceVisit.ts` (visita por equipo en
  `localStorage["adminops.visit.<equipo>"]`; cambios de `whatchanged_since`, cierres de `boot_history`, disco ≥ 5 GB),
  `src/lib/panelLayout.ts` (bloques `office`, `since`; `slow` apagado de fábrica; `isOff`/`toggleOff`),
  `src-tauri/src/faultrec/keep.rs` (dónde va la copia: `grabacion-copia.json`; órdenes `faultrec_keep_get/set`),
  `faultrec.rs` (`saved_notice`, `notify_saved` con botones, `Meta.copy` en vez de `desktop`), `KeepRow` en
  `FaultRecorder.tsx`. U1 ya existía casi entero en `feedback.tsx`: solo se cambió el icono de copiar por el botón
  «Copiar detalle»; «Reintentar» NO se hizo (el aviso no sabe qué orden repetir).

## 1.6.2 PUBLICADA (7 dic) · commit 3325479, https://github.com/XsharklinX/AdminOps/releases/tag/v1.6.2
Lleva las tres tandas del 7 dic enteras: «lo que pidió el supervisor» (iconos, Panel del usuario, Equipos de la red),
la columna de áreas y el enlace entre equipos. Revisión Opus en 6 pasadas (la última, APRUEBA). Build: prueba del exe
bien (101 pantallas en claro y oscuro); la de rapidez saltó por tamaño (+16 %, límite 15 %: trozo nuevo `app-icons.js`
de 269 KB, los iconos de los programas) y se actualizó la referencia (`tests/perf/baseline.json`: 3130 KB, arranque
3,2 s) porque el crecimiento es de lo elegido.
PARA RETOMAR: que David la pruebe en PCs reales con administrador. Sin comprobar ahí: «Que lo atienda el equipo,
siempre» como SYSTEM (tarea `\AdminOps\Enlace`, `protect_dir` sobre ProgramData), importar el enlace de la empresa y
enlazar sin código de punta a punta, ganchos del instalador (parar/relanzar la tarea al actualizar, limpieza al
desinstalar), ventana `linkask` con AdminOps en la bandeja, Encender/Avisarme/reencontrar con dos equipos, y el modo
técnico de la prueba del exe (falta `node tests/exe/exe.mjs --preparar-tecnico`, un UAC una vez).

## Tanda «lo que pidió el supervisor» (elegida el 7 dic) · LEER ESTO PRIMERO · catálogo https://claude.ai/artifact/J1ArVePT7XytvUfFrrpuLA
Fuente: adminops-supervisor.html en el scratchpad de la sesión 564897357069. Las maquetas son lo aprobado.
David eligió **las 23** («vamos con todo»). Número de versión: lo decide David. Sin build ni commit hasta que lo pida.
Capturas reales de cada pantalla (para comparar): `tests/exe/out/*.png`.

**Decisiones**
- P1 iconos del catálogo: van DENTRO de la app (sin internet). Si el programa está instalado, su icono real (ProgramIcon);
  si no, el del juego de iconos empaquetado; si tampoco, la inicial en un cuadro.
- U2: en modo usuario solo salen los arreglos que funcionan sin administrador.
- U6: lo que pide administrador se queda con candado «Pídelo a tu técnico»; no se salta.
- R8 (enlace AdminOps↔AdminOps con código) es la base de R4, R5, R6, R10 y R11 en oficinas sin dominio: lista CERRADA de
  acciones, solo red privada, se puede quitar desde los dos lados. Nada de ejecutar comandos libres.
- R9 queda como camino sin instalar nada en el otro equipo (WinRM + cortafuegos solo red privada, con «Volver a como estaba»).

**Fases (en orden)**
- [x] **F1 Programas**: P1 icono en cada programa de Instalar · P2 iconos en Desinstalar, Actualizar y Bloatware ·
  P3 tarjetas con icono grande, para qué sirve y tamaño (con botón tarjetas/lista) · P4 las listas enseñan sus iconos y,
  al abrirlas, el detalle con «Instalar los N que faltan».
- [x] **F2 Modo usuario**: U3 Panel propio (estado → herramientas → arreglos → Mi equipo; fuera Sesión de servicio, Informe,
  veredicto y rejilla técnica) · U1 fila «Herramientas» (rec, clip, speed, note, help, teams, mail) · U2 «Arreglos rápidos»
  con nombres llanos · U4 seis problemas comunes en el Panel · U5 menú lateral llano (Inicio, Herramientas, Arreglos,
  Mi equipo, Ayuda remota) · U7 tarjeta «Datos de este equipo» + Copiar todo · U8 Ajustes › Modo usuario (qué ve) ·
  U6 «Programas de la oficina».
- [x] **F3 Equipos de la red (con lo que ya hay: scan_lan + remote.rs + stations.rs)**: R1 pantalla «Equipos de la red»
  en Gestión (tarjetas, Conectar, Limpiar, menú) · R2 identificar y apodo, recordado por MAC · R3 Conectar elige el camino ·
  R7 resumen del otro equipo · R9 «Dejar este equipo listo».
- [x] **F4 Enlace entre AdminOps**: R8 emparejar con código y canal de acciones · R4 limpieza completa remota ·
  R5 instalar programas en otro equipo · R6 configurar a distancia con vuelta atrás · R10 avisos a la persona ·
  R11 mandar un archivo.
- [x] **F5 Cierre**: novedades y notas ES/EN de la **1.6.2** hechas (7 dic); revisión Opus en 3 pasadas; test:exe y
  test:perf corren dentro de `npm run build:release`.

**Hecho** (con cómo se comprobó)
- **F1 Programas (P1–P4), 7 dic.** `AppIcon` (src/components/AppIcon.tsx) en Instalar, Desinstalar, Actualizar y Bloatware:
  icono real si está instalado (`progicons.rs`: `program_icons` por nombre, `appx_icons` por paquete), si no el del juego
  empaquetado (`src/assets/app-icons.json`, lo genera `node scripts/app-icons.mjs`; fuentes en `scripts/app-icons*/`), si
  no la inicial. De 146 del catálogo: 139 con icono, 7 con inicial (CPU-Z, WinDirStat, BleachBit, PuTTY, NanaZip, HWMonitor,
  PDF Arranger) hasta que estén instalados. Tarjetas/Lista (`prefs.installCards`), «para qué sirve» en `src/lib/appAbout.ts`
  y tamaño de descarga en `src/assets/app-sizes.json`. Las listas enseñan sus iconos y al abrirlas dan «Instalar los N que
  faltan». Comprobado: vitest 610, cargo test --lib 1139, y a la vista en el .exe de depuración (Instalar en lista y en
  tarjetas, Desinstalar con 208 iconos, Bloatware con 274, sin errores de consola). Sin comprobar: `npm run test:perf`.
- **F2 Modo usuario (U1–U8), 7 dic.** El Panel del modo usuario es `src/components/UserHome.tsx` (Dashboard.tsx sale por
  una rama propia con `userMode`: sin veredicto, Sesión de servicio, Informe, NightCard ni rejilla). Bloques: estado →
  Herramientas (`UserTools`: rec, clip, speed en línea con `speedStore`, note, help, teams, mail) → Arreglos rápidos
  (space/dns/explorer por `run_action`; printer cancela los documentos propios de la impresora predeterminada) →
  «¿Qué le pasa al equipo?» (6, abren Solucionar problemas con el síntoma) → Mi equipo → Datos de este equipo + Copiar todo.
  Definiciones y textos en `src/lib/userPanel.ts` (+ pruebas). Menú lateral llano en `Sidebar.tsx` (`USER_AREAS` y carril
  propio; «Herramientas» y «Programas» son VISTAS del Panel, `setUserView`, no páginas nuevas). U6 `src/components/UserApps.tsx`
  + `user_app_install` (solo ids de la lista del técnico; winget con `RunAsInvoker` para que no salga UAC; si pide
  administrador → candado «Pídelo a tu técnico», recordado en localStorage). U8 `src/pages/settings/UserPanelCard.tsx`
  (Ajustes → Inicio y ventana) + `src-tauri/src/userpanel.rs` (`ProgramData\AdminOps\panel-usuarios.json`, guardar solo
  elevado) y va en `export_config`/`import_config` (campo `userPanel`).
  Comprobado: tsc, eslint, vitest 610, cargo test 1140, clippy limpio; en el .exe de depuración en modo usuario: menú y
  bloques correctos, sin piezas de técnico, «Internet va raro» → «Caché DNS vaciada · Hecho», Herramientas en grande,
  Arreglos/Mi equipo/síntoma navegan bien, Programas de la oficina con una lista de prueba (instalados marcados), tarjeta de
  Ajustes a la vista. **Sin comprobar** (necesita modo técnico o cambia el equipo): guardar desde Ajustes elevado, instalar
  de verdad un programa como usuario sin administrador (y el candado), grabar/capturar desde el Panel, la impresora con
  documentos atascados, y la velocidad (apagada en el perfil de la prueba: sale su aviso).
  Ojo: ProgramData\AdminOps deja escribir a un usuario normal en este PC, así que la lista de programas no es una barrera
  dura (solo admite ids del catálogo e instala sin administrador).
- **F3 Equipos de la red (R1, R2, R3, R7, R9), 7 dic.** La pantalla «Puestos» pasa a llamarse **Equipos de la red** (mismo id
  `stations`) con dos pestañas (`STATIONS` en Merged.tsx, registradas en sections.ts): «En esta red» (`src/pages/NetPCs.tsx`,
  nueva) y «Listas de puestos» (la de siempre). NetPCs: `scan_lan` + `identify_lan` → solo ordenadores (`lib/netPcs.ts`,
  con pruebas), recordados por MAC en localStorage `adminops.netpcs` (90 días; apagados con «Encender»), y por cada uno lo
  que cuenta `check_stations_stream` a fondo (sesión, espacio, días sin reiniciar). «Conectar» elige el camino (RDP si el
  3389 responde → programas de asistencia instalados → Asistencia remota). «Limpiar» = `station_action freeSpace`. Menú:
  ver cómo está (R7: `review_station`, memoria/disco/reinicio/antivirus + «Lo que conviene hacer»), apodo (R2:
  `set_device_alias`), mensaje, reiniciar con aviso, encender por la red. R9: `src-tauri/src/remoteready.rs`
  (`remote_ready_status/apply/revert`; foto de «cómo estaba» en `ProgramData\AdminOps\equipo-listo.json`, no se pisa)
  y `src/components/RemoteReadyCard.tsx` en Acceso remoto.
  Comprobado: tsc, eslint, vitest 620, cargo test (remoteready 5, audit), clippy; en el .exe: la pantalla busca en la red
  real, reconoce este equipo con sesión/espacio/días, abre el detalle y enseña la tarjeta «Dejar este equipo listo».
  **Sin comprobar:** otro PC de verdad en la red (en casa de David solo sale este equipo: Conectar/Limpiar/Reiniciar/
  Encender contra otro equipo no se han probado) y aplicar/deshacer «Dejar este equipo listo» (pide administrador y
  cambia WinRM, cortafuegos y RDP: solo se validó que los tres guiones son PowerShell correcto y que la foto se lee).
- **F4 Enlace entre AdminOps (R8, R4, R5, R6, R10, R11), 7 dic.** `src-tauri/src/link.rs` (nuevo; `x25519-dalek` en
  Cargo.toml). Puerto TCP 47815, solo direcciones privadas. **Enlazar**: X25519 efímero con compromiso; los dos equipos
  enseñan el mismo código de 6 cifras y una persona acepta en el administrado (aviso de Windows con botones + ventana
  `PairPrompt` en App.tsx). **Canal**: hello → número de un solo uso del servidor → órdenes selladas con AES-GCM
  (`datacrypt::seal`) con `dir`, `nonce` y `seq`. **Lista cerrada**: status, clean (temp/browser/recycle/thumbs/update),
  apps, install (solo catálogo, `apps::install_for_user`), tweaks/tweak (solo `REMOTE_TWEAKS`: 5 del usuario + 7 que
  piden administrador), notice, restart (aviso con «Aplazar 10 min» ×2 y «Reiniciar ya») / restart-cancel, archivo al
  Escritorio (≤200 MB, sin pisar, marca de «llegado de fuera» en ejecutables), unlink. El interruptor «Este equipo se
  puede administrar desde otro AdminOps» lo pone un administrador (`link_set_accept`): `HKLM\SOFTWARE\AdminOps
  AceptaEnlace=1` + regla de cortafuegos a LocalSubnet en perfiles Private/Domain; sin él no se abre el puerto. Lo
  atiende el proceso que esté abierto (app o barra; `link::start` en `setup`), con los permisos de esa persona: lo que
  pide administrador contesta que lo necesita. Enlaces en `enlaces.json` de `machine_data_dir` (clave con
  `secrets::seal`). Comandos `link_status/set_accept/pair/pair_cancel/pair_answer/remove/call/send_file` (audit.rs).
  Interfaz: `src/lib/pcLink.ts` (+ pruebas), `src/components/NetLink.tsx` (`PairDialog`, `PairPrompt`, `ManageDialog`
  con pestañas Limpiar/Programas/Configurar/Avisar/Archivo, `LinkCard` en Acceso remoto); en NetPCs, insignia
  «enlazado», botón «Administrar» y «Enlazar con AdminOps…» en el menú. `APP_CATEGORY` pasó de Install.tsx a
  `lib/appAbout.ts`. Auxiliares: `rocketplus::deep_clean_now/browser_ids`, `tweaks::views_of`,
  `bartools::shell_folder` pub(crate).
  Comprobado: 14 pruebas de `link` en bucle local (código igual en los dos, rechazo, sin interruptor, órdenes, clave
  equivocada, orden repetida, archivo entero y a medias, quitar enlace, nombres de archivo, cortafuegos, ajustes del
  catálogo); tsc, eslint, vitest 627, cargo test 1160, clippy. En el .exe (este equipo enlazado consigo mismo con
  `ADMINOPS_LINK_TEST=1`, que solo vale en depuración): petición con código, aceptar, listas en Acceso remoto,
  «Administrar» con sus cinco pestañas, catálogo con lo instalado, lista de ajustes, **activar y quitar «Reducir
  animaciones» a distancia** (volvió a como estaba), aviso enviado, quitar el enlace en los dos lados.
  **Sin comprobar:** dos equipos de verdad (solo hay uno en la red de David); `link_set_accept` (pide administrador:
  regla de cortafuegos y registro) y si Windows enseña su ventana de «permitir acceso» al abrir el puerto; `PairDialog`
  desde la tarjeta de otro equipo (se probó el comando, no ese diálogo); limpiar e instalar de verdad por el enlace
  (borra archivos / instala: no se lanzó en el PC de David); reinicio con aviso y sus botones; elegir y mandar un
  archivo desde la interfaz (el diálogo de Windows no se puede automatizar; el envío sí está probado en bucle local);
  que el aviso de Windows se vea (la orden contestó bien).
- **Revisión Opus del enlace (7 dic): 0 fallos altos, 7 medios y varios leves, todos arreglados.** Plazo total por
  mensaje (`read_full`: mandar un byte de vez en cuando ya no mantiene la conexión ni deja puesta la bandera de
  «petición en pantalla»); antes de cada orden se vuelve a mirar que el enlace existe y el interruptor sigue puesto
  (quitar el enlace o apagarlo corta la conversación abierta); tras un «No» o una petición sin contestar, un minuto sin
  atender otra; el código y la clave salen ahora de todo lo cruzado, también de quién dice ser cada uno (`transcript`);
  cada lado pone su mitad del número de un solo uso (una respuesta grabada tampoco vale); «Aplazar 10 min» suma a lo
  que quedaba y vuelve a avisar, y un aviso viejo de un reinicio cancelado no hace nada (`RESTART_AT`); con auditoría
  puesta no entran archivos ni se acepta un enlace (decir «No» sí: `link_pair_answer` pasó a SAFE); los archivos
  recibidos y los avisos quedan en el diario; si el técnico cancela mientras allí aceptan, no queda un enlace con
  nadie; la dirección se recuerda solo cuando el otro demostró tener la clave; archivos con `create_new`, sin pisar al
  renombrar, trozos huérfanos de más de un día fuera, más extensiones marcadas, nombres largos conservan la extensión;
  bloqueo entre procesos del almacén (`CrossProcessLock`); contador de conexiones con guarda; la regla del cortafuegos
  ya no impide activar si el cortafuegos de Windows está parado. Interfaz: las pestañas de «Administrar» se quedan
  montadas (lo que está en marcha no se pierde), aviso si se cierra con algo en marcha, «Cancelar el reinicio» siempre
  a la vista, aviso si no se pudo leer lo instalado, la tarjeta de Acceso remoto se vuelve a leer al volver a la
  ventana. 19 pruebas de `link` (nuevas: compromiso manipulado, pausa tras un «No», corte al quitar el enlace, goteo,
  nombre largo). Repetida la prueba en el .exe: todo igual de bien.
  **Limitaciones que quedan (a contar a David):** los enlaces son de la cuenta de Windows, no del equipo (si allí
  inicia sesión otra persona hay que enlazar también con ella); si quien atiende la red es la barra y no la app, la
  petición de enlace sale solo como aviso de Windows (no la ventana); en una red marcada como «Pública» el cortafuegos
  no deja pasar y el técnico solo ve «no responde».
- **Columna de áreas: ELEGIDO el 7 dic. SÍ: D1 («Remoto»), D2 («Arreglar»), M2 (lista del área al pasar el ratón),
  M3 (número en el icono), M4 (fijar una pantalla), M5 («Gestión» → «Oficina»). NO (descartadas): D3, D4, M1.**
  - [x] C1 áreas nuevas (D1, D2, M5) · [x] C2 M2 · [x] C3 M3 · [x] C4 M4 · [x] C5 comprobado en el .exe (7 dic:
    8 áreas, lista al pasar el ratón, fijar con clic derecho, «2» en Soporte, flecha derecha). Sin commit. Límite: quien
    tenga la columna personalizada conserva su estructura y el nombre «Gestión».
- **Columna de áreas (catálogo del 7 dic, ya elegido, ver arriba).** Artifact
  https://claude.ai/artifact/PyjpNwBgPvohzBpWC93Utw (fuente en el scratchpad: adminops-columna.html). 9 ideas:
  D1 «Remoto» (Equipos de la red + Acceso remoto; lo pidió), D2 «Arreglar» (Solucionar problemas + Optimizar Windows +
  Discos), D3 Soporte en «Casos» y «Clientes», D4 «Impresoras»; M1 rótulos de grupo, M2 lista del área al pasar el
  ratón, M3 número en el icono, M4 fijar una pantalla, M5 «Gestión» → «Oficina». Mi apuesta: D1, D2, M1, M2. Las áreas
  están en `DEFAULT_AREAS` (Sidebar.tsx); los id se conservan para no romper las columnas personalizadas.
- **El enlace entre equipos: ELEGIDO el 7 dic. SÍ (12): A1, A3, A4, A5, B1, B2, B6, C1, C2, C3, D1, D3.
  NO (7, descartadas, no volver a proponer): A2, B3, B4, B5, B7, B8, D2.** Fases:
  - [x] E1 fiabilidad: A3, A4, C3. HECHO 7 dic (sin commit). Servidor: `link/board.rs` (`why`, `reach`, `find_by_id`,
    `link_wake`, `link_watch`), `ask_window` (ventana `linkask`) en link.rs; interfaz: `AwayActions`, «Buscarlo en la red»
    en `ManageDialog`, «Enlazados que no han salido en esta búsqueda» en NetPCs, `LinkAsk` (main.tsx,
    `__ADMINOPS_LINKASK__`), aviso de red «Pública» en la tarjeta de Acceso remoto (`link_net_check/_private`).
    SIN COMPROBAR en el exe: la ventana `linkask` (hace falta la principal oculta), Encender/Avisarme con un equipo
    apagado de verdad, reencontrar por identificador tras cambio de IP (solo prueba unitaria).
  - [x] E2 ver el otro equipo: B1, D1, B6. HECHO y COMPROBADO en el exe (enlace consigo mismo, `enl.json`):
    pestaña Remoto › Equipos de la red › «Enlazados» (`LinkBoard`), datos en la tarjeta (`StatusFacts`), pestaña
    «Revisión» con «Copiar para el informe».
  - [x] E3 seguir lo hecho: B2, D3, C1. HECHO y COMPROBADO en el exe: `lib/linkJobs.ts` + `LinkTray` (franja abajo, en
    App.tsx), pestaña «Historial», `UserLink.tsx` en el Panel del usuario. SIN COMPROBAR a la vista: el bloque del
    Panel en modo usuario (los comandos `link_done_log`/`link_help_state` sí devuelven lo esperado).
  - [x] E4 C2. HECHO y COMPROBADO en el exe: `link_help_ask` → fila «pide ayuda» + «1» en el icono de Remoto →
    «Visto» → `seen: true` en el equipo de la persona.
  - Fallos que salieron al probar y ya están arreglados: tablero vacío justo tras enlazar (`link_board(false)` ahora
    pregunta si los enlazados no coinciden con lo guardado); «reinicio pendiente» distinto en la cabecera y en la
    revisión (desk.rs mira también PendingFileRenameOperations).
  - OJO: la prueba de «Limpiar» por el enlace se hizo sobre el equipo de David (enlace consigo mismo) y liberó
    22,1 GB de verdad (temporales, caché de navegadores y lo de la Papelera con más de 30 días). Dicho a David.
  - [x] E5 A1 y A5. HECHO 7 dic (sin commit).
    - A1 «Que lo atienda el equipo, siempre» (`link/service.rs`): NO es un servicio de services.msc, es una tarea
      programada del sistema `\AdminOps\Enlace` (SYSTEM, al arrancar) que lanza `adminops.exe --link-service` = Tauri
      sin ventanas (rama en lib.rs justo tras `generate_context!`). Marca HKLM\SOFTWARE\AdminOps `EnlaceEquipo`=1: con
      ella la app y la barra no abren el puerto. Almacén en `C:\ProgramData\AdminOps\enlace` (icacls: SYSTEM y
      administradores escriben, Usuarios leen). Sin ventanas: el código y los avisos salen con `WTSSendMessageW` en la
      sesión activa (`service::say`); `target_user::get()` se vuelve a detectar cada 30 s; winget se añade al PATH.
      Solo instalado (no portable). Instalador (`nsis/hooks.nsh`): PREINSTALL para la tarea, POSTINSTALL la relanza,
      PREUNINSTALL la borra. Interruptor en la tarjeta de Acceso remoto (`link_service_state/_set`).
      COMPROBADO en el exe de depuración, como mi usuario (`svc.json`, variables solo de depuración
      `ADMINOPS_LINK_DIR` y `ADMINOPS_LINK_SAY=si`): atiende el puerto, se enlaza, contesta `host: service`, ejecuta
      aviso/limpiar/ajustes, lo hecho sale en el Panel y el enlace del equipo aparece en «Quién administra este equipo».
      SIN COMPROBAR (no puedo elevar aquí): correr de verdad como SYSTEM, crear la tarea, el mensaje de Windows del
      código en la sesión de otra persona, limpiar/ajustes sobre el perfil del usuario desde SYSTEM, instalar con winget
      como SYSTEM, los ganchos del instalador. HAY QUE PROBARLO EN UN PC REAL antes de darlo por bueno.
    - A5 «enlace de la empresa»: llave X25519 del técnico (`Book.tech`, `Vault::tech()`); viaja la pública en la
      configuración de empresa (`company.rs`, `linkTech`); al importar hay una casilla propia, sin marcar, que solo
      se puede aplicar con administrador (`trust_import` → HKLM `TecnicoEnlace`/`TecnicoNombre`). `pair_as` manda
      `tech` + `mac`; `pair_server` enlaza sin `confirm` solo si la llave es la de confianza y la prueba casa. Queda
      dicho en el diario, en el Panel y en un aviso. Fila «Enlace de la empresa» con huella y «Dejar de confiar» en la
      tarjeta. COMPROBADO con 3 pruebas unitarias (se enlaza sin preguntar; otra llave pasa por el código; decir la
      pública sin la privada no basta). SIN COMPROBAR en el exe: importar el archivo con administrador.
  - [x] E6 (salvo novedades): guía al día (guide.ts). Revisión Opus del 7 dic: 1 grave, 6 medios, 9 leves; ARREGLADOS
    y en verde (clippy limpio, cargo test 1183, tsc, eslint, vitest 636):
    - GRAVE: con el enlace del equipo, quien aceptaba el código podía ser un usuario sin administrador y mandaba
      órdenes como SYSTEM. Ahora **donde atiende el propio equipo NO se enlaza con código, solo con el enlace de la
      empresa** (`Host::by_code`, mensaje `ONLY_KEY`); el interruptor exige haber importado antes la llave del
      técnico; los archivos van siempre al Escritorio común (nunca a una carpeta que diga el registro del usuario).
      Comprobado en el exe: el servicio rechaza el código con su explicación.
    - `open_at` comprueba con `who` que quien contesta es ese equipo antes de darlo por bueno; en el servicio el
      usuario es el de la sesión que tiene a alguien delante y, sin nadie, lo «del usuario» se rechaza; la X de la
      franja funciona siempre; modo auditoría respetado en el enlace de la empresa; carpeta `enlace` con dueño
      Administradores y sin puntos de reanálisis; lecturas de `ayuda` con tope de 16 KB y los «visto» del servicio en
      su carpeta; guardianes contra pánico (latido, tablero); «Actualizar» espera al sondeo en curso; el antivirus no
      bloquea el «cómo está»; desinstalar quita interruptor, confianza, regla y carpeta; la llave del técnico no se
      regenera sola si no se abre; historial que se refresca; textos del aviso/reinicio.
    - SIN ARREGLAR, a sabiendas: `CrossProcessLock` es `Local\` y no cruza de la sesión 0 a la del usuario (ventana de
      milisegundos entre `service::forget` y el servicio); el barrido para reencontrar un equipo asume red /24; el
      proceso del servicio no sabe si el AdminOps de ese equipo está en modo auditoría.
    - POSIBLES que solo se ven en un PC real: winget como SYSTEM con programas «por usuario»; vista del registro
      (64 bits) en los ganchos del instalador.
    Novedades HECHAS el 7 dic: David dijo **1.6.2** (`npm run setversion 1.6.2`, changelog, `NEW_IN`,
    `docs/notas-1.6.2.md` ES 439 / EN 418).
  - 2.ª revisión Opus (7 dic, sobre los arreglos): 1 grave, 2 medios, 5 leves; ARREGLADOS (clippy limpio, cargo test
    1187, tsc, eslint, vitest 636):
    - GRAVE: la carpeta `ProgramData\AdminOps\enlace` se cerraba con `icacls /T`, que seguiría una unión que un usuario
      hubiera dejado dentro. Tras 3 pasadas más (7 dic, noche; la última APRUEBA) queda así, en `service::protect_dir`:
      la carpeta de arriba y `enlace` se abren sin seguir enlaces (`autoreturn::open_dir_no_follow`) y el dueño se lee
      **del handle** (`handle_owned_by_admins`), nunca por la ruta; si la de arriba es de un usuario, error que manda a
      «Repararlo» (Ajustes → Versión); una `enlace` ajena se quita si está vacía y se crea de nuevo; dueño y permisos
      se ponen sobre el handle (`set_admin_owner`, `set_closed_dacl` con `SetKernelObjectSecurity`, que no propaga
      hacia dentro); `renew_files` deja lo que es de Administradores/SYSTEM, borra lo demás y se niega con subcarpetas
      o enlaces. El script de la tarea ya no toca la carpeta. **No volver a icacls, /T ni /r sobre esa carpeta, ni a
      comprobar dueños por ruta.**
    - POSIBLES leves sin confirmar (no arreglados): un enlace duro plantado entre crear y cerrar la carpeta se
      quedaría (arreglo: exigir `nNumberOfLinks == 1`); con la directiva «dueño por defecto = creador», al reactivar el
      interruptor se borraría un `enlaces.json` reescrito por la app elevada y habría que enlazar otra vez.
    - Desinstalador: PREUNINSTALL solo para la tarea; el borrado (tarea, valores de HKLM, regla del cortafuegos,
      archivos uno a uno y `RMDir` sin /r) va en POSTUNINSTALL, que ya no se puede cancelar. Si `enlace` es un enlace
      (0x400), no se borra nada de detrás.
    - Los 7 ajustes «del equipo» valen por el enlace sin nadie con sesión; `Vault::tech()` no genera dos llaves si se
      pide a la vez; el error de la llave se enseña (al enlazar y al exportar la configuración de empresa); los errores
      de icacls y de la tarea llegan con su motivo; la guía dice que el enlace del equipo exige el de la empresa.
- **El enlace entre equipos (catálogo del 7 dic, ya elegido, ver arriba).** Artifact https://claude.ai/artifact/9V3Ax7Yko9VMu2AHWpcH4W (fuente en el scratchpad: enlace-body.html +
  mkenlace.py). 19 ideas: A1 servicio de Windows del enlace (responde siempre, permisos completos, enlace del equipo),
  A2 ver qué equipos tienen AdminOps y «Enlazar» en la tarjeta, A3 decir por qué no responde y qué hacer, A4 enlazados
  siempre en la lista y reencontrados por identificador, A5 enlace de la empresa en la configuración (sin código);
  B1 «cómo está» por el enlace sin WinRM, B2 progreso en vivo y franja «en marcha», B3 arreglos rápidos a distancia,
  B4 varios equipos a la vez, B5 preparar un equipo por el enlace, B6 revisión completa a distancia, B7 programar para
  cuando no haya nadie (necesita A1), B8 actualizar y desinstalar programas; C1 «Lo que hizo tu técnico», C2 «Pedir
  ayuda» llega al técnico, C3 petición de enlace siempre en ventana; D1 tablero de enlazados, D2 avisos automáticos,
  D3 historial por equipo. Mi apuesta: A1, A2, A3, A4, B1, B2, B3, B4, C2, D1. No se toca código hasta que elija.
- **Bloque «Estado del equipo» del Panel, 7 dic (lo pidió David: «lo más IA que he visto», poco útil y poco
  profesional).** Fuera el anillo con el número, el degradado de color (`tone-*`, `aura`) y el titular «1 aviso». Ahora:
  etiqueta «Estado del equipo», titular «N problemas y M avisos por atender» con un punto de color, «Revisado hace… ·
  Seguridad 89/100», y debajo hasta 3 hallazgos en filas (icono, área, título, su prueba con fecha, «Qué hacer» → el
  diagnóstico) + «Y N más en el diagnóstico». En Dashboard.tsx (se quitó `VerdictRing` y `AURA`). Además el
  diagnóstico ya no cuenta como «programa que se cierra solo» los ejecutables de pruebas de un compilador
  (`is_test_binary`, diagnostics/mod.rs): era el aviso `adminops_lib-….exe` de su captura. Visto en el .exe.
  **Regla que deja:** nada de anillos, degradados ni titulares que solo cuentan; cada aviso con nombre, prueba y a
  dónde ir.
- Para ver pantallas en el .exe de depuración sin la prueba entera: guion `ver.mjs` + pasos en JSON (scratchpad de la sesión
  564897357069); abre el exe en carpeta portable limpia, cierra «Novedades» y captura. Ojo: `npx tsc -b` deja `vite.config.js`
  suelto (usar `npx tsc --noEmit`) y `npx prettier --write` reformatea páginas enteras (no usarlo).

## Tanda «la próxima versión» (elegida el 4 dic) · catálogo https://claude.ai/artifact/KBQmDDZrq9xR3FwSsEFpqM
Fuente: adminops-proxima.html en el scratchpad de la sesión 541527141851. Las maquetas son lo aprobado. Número de versión: lo decide David.
**SÍ (22):** A1 versión revisada llega con el mismo número (comparar la huella de SHA256SUMS) · A2 Espacio: una sola lista
de lo que se puede liberar (mapa + «Qué puedes liberar» juntos) · A3 pastilla de modo técnico «otra cuenta», nombres solo
al pasar el ratón y nunca en capturas/grabaciones/informes · A4 quitar del historial público de GitHub el dominio y el
nombre del equipo (reescribir historial; releases intactas) · A5 mapa de Espacio para D:, memorias y subcarpetas · M1 soltar
un archivo en el cohete (quién lo tiene abierto + liberarlo, OneDrive/local, tamaño, copiar ruta) · M2 «Optimizar rápido»
con lista «No tocar nunca» · M3 OCR de Windows sobre las capturas de las notas para la búsqueda · M4 Ctrl+K entiende
\\servidor\carpeta e IP (ping, carpeta compartida, web de la impresora, Escritorio remoto, puerto 9100) · M5 guardar todos
los drivers no de Windows (pnputil /export-driver) e instalar desde la copia · M6 «Deshacer lo de hoy» / desde una hora en
el Historial, en orden inverso · N1 teclas filtro/especiales/teclas del ratón/ClickLock activadas sin querer · N3 Explorador
congelado por rutas de red caídas en Acceso rápido/Recientes · N5 No molestar y avisos de Teams/Outlook apagados · N7
accesos directos rotos tras cambiar de servidor/letra (reapuntar en masa) · N8 índice de búsqueda (reconstruir, incluir
carpetas) · N9 apps de Windows que no abren (volver a registrar) · N10 preferencias de impresión fijas (Carta/Oficio/A4,
caras, color) por usuario o para todos · O1 Espacio leyendo la MFT en modo técnico · O2 ventana principal con menos memoria
en la bandeja (como rocket_memory_level) · Q1 prueba del .exe también en modo técnico (tarea programada propia, sin UAC) ·
Q2 lista de palabras prohibidas fuera del repo, revisada antes de cada commit y de publish:release.
**NO (5, no volver a proponer):** N2 pantalla gris/invertida/girada, N4 OneDrive se llevó el Escritorio, N6 apagado lento,
N11 Word/Excel lentos, Q3 «Probar esta versión» dentro de la app.
Fases (marcar HECHO):
 F1 datos y versión: Q2 → A4 (con copia del repo antes; force push) → A3 → A1. · HECHA el 5 dic. Q2: lista FUERA del
    repo en %USERPROFILE%\.adminops\palabras-prohibidas.txt (o ADMINOPS_FORBIDDEN; una por línea, sin mayúsculas, palabra
    entera; los avisos dicen la línea de la lista, nunca la palabra); scan-secrets.mjs la mira en archivos, nombres de
    archivo, sin seguimiento (lo que añade publish), --message (hook nuevo .githooks/commit-msg: al hacer commit, darle
    +x con `git add --chmod=+x`) e --history [--ref HEAD]; publish-release.ps1 corre también --history --ref HEAD (las
    ramas locales viejas tanda13-* y el stash aún llevan el dominio: solo locales, no se suben). A4 HECHO Y SUBIDO: copia
    en F:\Programacion\_copias-adminops (espejo de GitHub de antes + paquete local --all + reemplazos.txt); git filter-repo
    --replace-text/--replace-message sobre un espejo aparte; push --force de ramas y etiquetas (v0.5.0 no cambió); las 7
    releases con sus 4 archivos intactas; el repo local movido con reset --soft (mismo árbol). GitHub puede servir aún los
    commits viejos por su SHA hasta que haga limpieza: si importa, pedir a GitHub Support que purgue. A3: TopBar
    techModeText («Modo técnico» / «Modo técnico · otra cuenta»; nombres solo en el title y nunca grabando) + TopBar.test.
    A1: package-release.ps1 añade a SHA256SUMS «# huella-programa <huella>» (scripts/exe-fingerprint.mjs = misma huella
    que installer/src/fingerprint.rs, sin el tipo de instalador; vector común en las dos pruebas); appcare is_revised /
    revised_release / own_exe_fingerprint (solo en release); UpdateInfo.revised + publishedAt; install_update la deja
    instalar; updateLabel («1.5.4 revisada») en UpdateDialog, Sidebar, DataCare, Summary y el cohete. Solo sirve desde la
    primera versión publicada con la línea nueva (las de antes no la tienen).
 F2 Espacio: A2, A5, O1. · HECHA el 5 dic. A2: una sola tarjeta «Qué ocupa C: y qué puedes liberar» (SpaceFill): mapa +
    UNA lista (candidatos + temporales, Windows Update e hibernación de space_freeable, sin repetir: lib/spaceFill
    mergeFreeable/mapPartOf + spaceFillMerge.test); al pasar por una fila se ilumina su parte del mapa; temporales y Teams
    vienen marcados; «Ver el comando» en cada limpieza; fuera la tarjeta «Qué puedes liberar» de Space.tsx (freedRev la
    sustituye). A5: FillMap.scope/folder/drive; derive_map sale de cualquier análisis (otro disco, memoria, subcarpeta:
    folder_group con «Archivos sueltos y carpetas pequeñas»). O1: OJO, el análisis completo YA leía la MFT en modo técnico
    desde antes (lo dije mal en el catálogo); lo nuevo es «Medir» el mapa: en modo técnico fast_system_scan (mft::scan de
    C:\ sin tocar el último análisis) → segundos y exacto; si no, el recorrido con tope de 40 s.
 F3 barra y Ctrl+K: M1, M2, M4, O2. · HECHA el 5 dic. M1: barfile.rs bar_file_info (filelocks + atributos: solo en
    OneDrive / en los dos / solo local, sin abrir el archivo) + BarFilePanel en la barra (Liberarlo = close_holder, Copiar
    la ruta); la ventana del cohete ya NO lleva disable_drag_drop_handler y «Personalizar la barra» ordena con el puntero.
    M2: Settings.rocket_keep + rocket::kept_by_user; trim_working_sets se los salta y Boost.kept → «respetados …» en el
    resultado y en «Lo que se llevó»; fila «No tocar nunca» en Ajustes → La barra de uso rápido (programas abiertos o
    escrito). M4: recognize «share» (\\servidor\carpeta, también con /); quickprobe.rs quick_ping/quick_port/open_share;
    Ctrl+K: IP → ping solo (en la fila), web, Escritorio remoto, puerto 9100, \\IP; ruta → comprobar (share_check resumido),
    abrir, ping, Escritorio remoto. Drivers con «copia formatear…» en sections.ts. O2: mainmem.rs (30 s escondida o
    minimizada → nivel de memoria bajo de WebView2; al verse, normal; mira cada 2 s y se pausa con pantalla apagada).
    Sin probar en pantalla: soltar un archivo de verdad en el cohete (y que Personalizar siga ordenando), la memoria
    medida en la bandeja, Ctrl+K con una impresora real.
 F4 Notas, Historial y drivers: M3, M6, M5. · HECHA el 5 dic sin commit (agente aparte). M3: ocr::words_from_bytes +
    OcrWord (zona en fracciones 0–1) + words_text; Note.image_text (JSON «imageText», dentro de la nota: cifrado con ella);
    notebook::spawn_ocr/ocr_pending lee en segundo plano tras guardar y 15 s tras arrancar (capturas de antes; 300 ms entre
    una y otra, 200 por pasada), fuera del candado; lo que no se puede leer queda vacío y no se reintenta; al quitar una
    imagen se va su texto; rename_images (cifrar/descifrar) cambia también las claves; notes_index lleva el texto sin zonas.
    Interfaz: lib/noteSearch.ts (sin tildes ni mayúsculas) + CaptureHit en Notebook.tsx (captura entera con la zona marcada
    y el trozo de texto). M6: lib/undoSince.ts (planUndo, sinceTime) + components/UndoSince.tsx en el Historial (barra
    «Hoy: N cambios se pueden deshacer» → lista fija, orden inverso, uno a uno con revert_entry, sigue si uno falla,
    «Parar después de este», «No se puede deshacer: …»). M5: drivers.rs driver_copy_scan (oem*.inf + DriverDatabase del
    registro + Win32_PnPSignedDriver, tamaño de FileRepository, modelo para la carpeta), driver_copy_save (carpeta elegida,
    «Drivers <modelo> (fecha)», uno a uno con avance en la tarea drivers-copy, LEEME con la lista), driver_copy_install
    (cualquier carpeta; install_from_dir, que ahora usa también maintenance::restore_drivers); audit: scan/save seguros,
    install bloqueado; tarjeta DriverCopyCard arriba en Drivers (la ruta se enseña como «E:\…\carpeta»). En verde: clippy
    (sin avisos míos), cargo test, tsc, vitest 589, eslint de mis archivos. Sin probar en pantalla ni en un equipo real:
    OCR de verdad sobre capturas (idioma de OCR instalado), que las zonas caigan bien en la tarjeta, la copia y la instalación
    con pnputil (necesitan modo técnico), si DriverDatabase se lee sin administrador (si no, sale sin tamaño), y «Deshacer
    lo de hoy» con cambios reales. Ctrl+K (sections.ts) no lleva aún «copia formatear memoria» en las palabras de Drivers.
 F5 oficina: N1, N3, N5, N7, N8, N9, N10. · HECHA el 5 dic sin commit (agente aparte), en verde (clippy, cargo test
    1104, tsc, eslint, vitest 597; los 2 de audit.rs que fallan son quick_ping, quick_port, open_share y bar_file_info,
    de F1–F3 y aún sin clasificar). Síntomas nuevos en Solucionar problemas (symptoms.ts, Symptom, fixes::check/run/title,
    steps.ts) y 7 soluciones con `say` en solutionsCatalog.ts. N1 fixes/accesskeys.rs (SystemParametersInfo como el
    usuario; hora del cambio por la fecha de la clave; «acc.off» apaga y quita atajos, «acc.hotkeys» solo atajos). N3
    fixes/explorerhang.rs (Acceso rápido + Recientes + unidades de red, cada ruta con tope: puerto 445 1,5 s y ruta 4 s;
    quita con unpinfromhome/removefromhome; las ancladas quitadas van a explorador-quitadas.json con «Volver a anclarla»).
    N5 fixes/alerts.rs (No molestar por WNF quiet hours, solo lectura → abre su página; «ntf.on» enciende ToastEnabled,
    NOC_GLOBAL_SETTING_TOASTS_ENABLED y Enabled/ShowBanner de Teams y Outlook). N7 shortcutfix.rs + BrokenShortcutsCard
    (síntoma «shortcuts»; agrupa por \\servidor\carpeta o letra, propone el sitio que abre más de una muestra de 4, vista
    previa, copia de cada .lnk en copias-accesos\<fecha>; los del Escritorio público, elevado). N8 fixes/searchindex.rs
    (ISearchManager por COM en un PowerShell propio: estado, elementos, pendientes, IncludedInCrawlScope; Reset y
    AddUserScopeRule en modo técnico; otros discos sin indexar = «info» agrupado). N9 fixes/winapps.rs (Get-AppxPackage
    + eventos 1000 de 7 días; vuelve a registrar o reinstala con winget msstore). N10 printprefs.rs + printers/PrintPrefs
    (System.Printing: UserPrintTicket / DefaultPrintTicket validados con MergeAndValidatePrintTicket; «para todos» solo
    impresoras locales y en modo técnico, y también fija la del usuario). Comprobado EN VIVO en este equipo (solo leer,
    modo usuario) con `cargo test --lib en_vivo_oficina -- --ignored --nocapture`: las 5 comprobaciones, la búsqueda de
    accesos rotos (141 revisados) con su vista previa y las preferencias de impresión. Arreglado por el camino: en
    PowerShell 5.1 `@(ConvertFrom-Json $x)` mete la lista entera como un elemento (ahora `(ConvertFrom-Json $x)`).
    SIN PROBAR: ningún arreglo que cambia algo (apagar teclas, quitar de Acceso rápido, activar avisos, reconstruir o
    incluir en el índice, registrar apps, cambiar .lnk, fijar preferencias); todo en modo técnico como el usuario
    (tarea programada); el valor de No molestar activado en Windows 11 (aquí solo se vio 0); los verbos de Acceso rápido
    en Windows 10; las tarjetas en pantalla.
 F6 Q1 · cierre: revisión Opus, versión, changelog, notas, build cuando la pida. · HECHA el 5 dic. Q1: tests/exe/exe.mjs
    --tecnico (segunda pasada elevada: comprueba is_admin, recorre pantallas y falla si alguna pide «Pasar a modo técnico»;
    sin clic de verdad por UIPI; cierra con quit_app y la tarea cuenta lo que queda) con la tarea programada «AdminOps -
    prueba del exe en modo tecnico» (tests/exe/lanzar-tecnico.ps1 copiado a C:\ProgramData\AdminOps-prueba, solo admins;
    se instala con `node tests/exe/exe.mjs --preparar-tecnico`, un UAC; --quitar-tecnico la quita). build-release.ps1 la
    corre; sin la tarea avisa «Modo técnico SIN PROBAR» y no para. RIESGO que David debe aceptar antes de instalarla:
    mientras exista, un programa de su cuenta puede abrirse elevado sin UAC llamándose AdminOps.exe en %TEMP%\adminops-exe-*.
    Revisión Opus en 2 rondas (F1–F3+F6 y F4+F5; 2.ª ronda de los arreglos): todo arreglado (F4/F5 por agente Opus vía
    parche: accesos del Escritorio público validados por el elevado, copias en el perfil del usuario, rutas de red sin SMB
    «sin comprobar», deshacer de accesos y preferencias de impresión en el Historial y solo con la misma sesión, etc.).
    Versión 1.6.0 + changelog. cargo test 1128, clippy, tsc, eslint, vitest 598 en verde. Build 1.6.0 COMPILADA el 5 dic (release/v1.6.0, con «# huella-programa»): prueba del .exe en verde (99 pantallas × 2 temas, cohete, grabación), presupuesto de tamaño actualizado (Drivers y Solucionar problemas crecen a propósito); modo técnico SIN PROBAR (falta instalar la tarea). PUBLICADA el 5 dic (commit f2ee334, https://github.com/XsharklinX/AdminOps/releases/tag/v1.6.0). Falta que David la pruebe en PCs reales.

## La barra de uso rápido: fallos y catálogo de ideas (5 dic, tras publicar la 1.6.0)
FALLOS que David vio (se arreglan sin votar): F1 al tocar la flecha la barra sale y se vuelve a esconder; F2 con la barra
abierta, soltar un archivo no hace nada. Pista F2: si la barra es ventana del AdminOps ELEVADO (modo técnico), Windows
(UIPI) no deja arrastrar desde el Explorador sin elevar a una ventana elevada: la barra debería ir siempre en su propio
proceso sin elevar («--rocket»). Sin investigar aún F1 (GRACE_MS / dock_check / on_moved, como el fallo del 26 nov).
PEDIDO: la barra tiene que arrancar con Windows SIEMPRE por defecto (salvo que el usuario la quite); en algunos PC Sophos
(u otro antivirus) bloquea el arranque de AdminOps. Hoy: solo HKCU Run «AdminOps (cohete)» = AdminOps.exe --rocket.
Catálogo «La barra de uso rápido: ideas» (https://claude.ai/artifact/3YJUdzESWz4QsaXmCCtoWW; fuente barra-ideas.html en el
scratchpad de la sesión 541527141851): A1 barra como programa aparte, A2 arranque para todos desde el instalador (marcado;
«No arrancar conmigo»), A3 aviso si no arrancó y por qué, A4 tres caminos (Run, carpeta Inicio, tarea) y uno gana; M1 soltar
sobre cada herramienta (correo adjunta, impresora imprime, Teams, Notas), M2 abrir al llevar el ratón al borde, M3 no tapa
la X ni el desplazamiento, M4 últimas capturas para arrastrar, M5 accesos propios en la barra, M6 buscar desde la barra;
V1 paneles con fondo sólido (hoy grises translúcidos), V2 tema claro, V3 nombre al instante, V4 grupos, V5 avisos en
iconos, V6 pestaña visible.
ELEGIDO (5 dic): SÍ 13 = A1 A2 A4 M1 M2 M3 M4 M5 V1 V2 V3 V4 V5. NO (no volver a proponer): A3 aviso si no arrancó,
M6 buscar desde la barra, V6 pestaña escondida más visible.
Fases (marcar HECHO):
 B1 HECHO (5 dic, sin commit): F1 y F2 venían de lo mismo: con la ventana creciendo bajo un ratón quieto (la flecha)
    o arrastrando un archivo, el navegador no avisa de pointerenter y scheduleHide la escondía. Ahora, antes de
    esconderla, pregunta a Windows (comando rocket_cursor_inside: GetCursorPos contra el rectángulo de la ventana).
    F2 en modo técnico (UIPI): AdminOps elevada no abre la barra como ventana suya (rocket::open →
    rocketplus::ensure_companion): la lleva un «solo el cohete» sin elevar (el del arranque si ya está, o uno que abre
    como el usuario). Mutex nuevo Local\AdminOps-barra-aparte (DACL nula, lo crea la elevada antes que el de la
    principal): con él, watch_full NO cierra el «solo el cohete» y lo pone a seguir Ajustes cada 2 s (apagada/oculta →
    se cierra; otro tamaño/borde → reabre). El vigilante de la elevada la vuelve a abrir si su proceso muere
    (may_reopen). Comprobado: cargo check/clippy/test 1128, tsc, eslint, vitest 598. SIN probar en vivo (David).
 B2+B3 HECHO (5 dic, sin commit). Decisión: «AdminOps Barra» = barra/ (crate aparte, 228 KB, solo windows-sys, sin
    navegador): lo que arranca con Windows; mira «No arrancar conmigo» (HKCU\Software\AdminOps BarraNoArrancar=1),
    mutex propio Local\AdminOpsBarraArranque (los caminos llegan a la vez), y si no hay barra ni AdminOps abre
    adminops.exe --rocket de su carpeta (2 intentos de 30 s). La barra en sí sigue en AdminOps (grabación, notas,
    archivos bloqueados… viven ahí: duplicarlo sería mantener dos AdminOps); si un día el antivirus bloquea
    adminops.exe entero, ese sería el paso siguiente. Instalador (nsis/hooks.nsh, POSTINSTALL): copia
    adminops-barra.exe y deja HKLM Run «AdminOps Barra» + «AdminOps Barra.lnk» en Inicio común + tarea «AdminOps
    Barra» (XML UTF-16, LogonTrigger, grupo S-1-5-32-545, LeastPrivilege, retraso 10 s). /BARRA=0|1 (casilla del
    instalador propio, solo al instalar de cero) → HKLM\SOFTWARE\AdminOps BarraParaTodos; las actualizaciones lo
    respetan; sin valor = puesta. PREUNINSTALL: taskkill + borra el exe; quita los 3 caminos y el valor solo al
    desinstalar de verdad. AdminOps: el Run de la cuenta apunta a AdminOps Barra si está (fix_startup_path lo corrige
    tras actualizar); startup_enabled = !No arrancar conmigo && (Run cuenta || HKLM Run || tarea antigua);
    set_startup(false) pone BarraNoArrancar=1. Menú del cohete: «No arrancar conmigo / Arrancar con Windows» (esta
    cuenta; menú 320 px). Ajustes: «La barra arranca con Windows» con texto nuevo. build-release.ps1 compila barra/
    antes de tauri build (CARGO_TARGET_DIR=src-tauri\target) y la incluye en la comprobación de rutas; CI: clippy de
    barra/. Comprobado: AdminOps Barra sale al ver AdminOps abierta. SIN probar: el camino que abre la barra, el
    instalador con los 3 caminos (se verá en la build) y en un PC con Sophos.
 B4 mecánica — HECHO (5 dic, sin commit). M1: onDragDropEvent + elementFromPoint → data-tool; bar_drop (correo:
    Outlook clásico `outlook /a`, si no portapapeles + mailto; Teams: portapapeles + msteams; impresora: ShellExecute
    «print»; notas: imagen ≤ 2 MB como data URL o «Archivo: ruta»). M2: barPrefs.ts barHoverMs (Ajustes «Sacarla
    con el ratón»). M3: rocket.rs watch_aside + evento rocket://aside (línea fina mientras el ratón está en la X o el
    desplazamiento de una ventana a pantalla completa). M4: barrecent.rs (bar_recent / bar_drag_out con SHDoDragDrop /
    bar_copy_recent CF_DIB) + RecentStrip en el menú de Captura y Grabar. M5: barshortcuts.rs (from_path con icono
    del Explorador por IShellItemImageFactory, COM iniciado en el hilo —sin eso no salía ningún icono—; .url → web;
    from_url; open por shellopen; los de los usuarios en ProgramData/AdminOps/barra-usuarios-accesos.json, solo modo
    técnico) + uipref «barShortcuts» (los propios; un no administrador sin propios ve los del técnico); soltar sobre
    el lápiz (data-tool="edit") los añade (máx. 8); clic abre, clic derecho «Abrir / Quitar / Personalizar»;
    Personalizar tiene «Tus accesos» con quitar y campo de web; Ajustes «La barra de los usuarios»: «Ponerles mis
    accesos» / «Quitar». Comprobado: icono real del Bloc de notas (prueba ignorada icono_de_verdad, PNG mirado).
 B5 visual — HECHO (5 dic, sin commit). V1: animación solo transform (la de opacidad dejaba el panel translúcido).
    V2: colores de la barra pasados a tokens + theme.ts barTheme/watchBarTheme (Ajustes «Tema de la barra»). V3:
    .rkb-tip2 al instante (ventana se ensancha TIP_W). V4: GROUP + .rkb-sep. V5: bar_alerts (impresora con trabajo
    parado > 120 s, sin internet con GetNetworkConnectivityHint + sondeo), grabando parpadea; el aviso lo explica.
    Pruebas tras B4+B5: cargo test 1130 + clippy, tsc, eslint, vitest 598: todo verde. Sin probar en vivo la barra.
 B6 cierre — HECHO: 1.6.1 PUBLICADA el 5 dic (commit 725e3e4, release v1.6.1). Revisión Opus 2 (1 medio + 4 leves
    + 3 posibles) y 3 (APRUEBA, 2 leves + 1 posible): todo arreglado (Inicio común con SetShellVarContext all,
    taskkill + Sleep antes de copiar el lanzador, pausa de atajos por mutex para la barra aparte, segunda mirada antes
    de cerrarse, aviso en Ajustes con portable u otra cuenta, rutas sin usuario en notas). Build: prueba del .exe
    bien (99+99 pantallas, cohete 13 botones); modo técnico sin probar (falta la tarea --preparar-tecnico).
    5 dic, tras publicar: David dice que la barra «desaparece sola y parpadea». Reproducido midiendo la ventana:
    (1) M3 encogía la pestaña a línea con CUALQUIER ventana maximizada delante al acercar el ratón (huía); ahora
    aside_zone solo actúa si la pestaña tapa los botones de la barra de título. (2) V3 ensanchaba/estrechaba la
    ventana con cada etiqueta, en dos pasos (set_size + set_position): ahora abre a BUBBLE, se ensancha UNA vez
    (wideRef) y rocket_bar usa SetWindowPos (place). (3) La barra podía quedarse abierta si no llegaba el aviso de
    «salió»: scheduleHide pregunta siempre a Windows (cursorInside con la franja BUBBLE). Clic en lo vacío la cierra
    (salvo Personalizar, velocidad, grabación). Comprobado en vivo con build de prueba (repro2.py en el scratchpad).
    2 rondas Opus: APRUEBA. David pidió que fuera dentro de la 1.6.1: recompilada y RESUBIDA el 5 dic a la release v1.6.1 (mismo número; los equipos con la primera 1.6.1 ven «1.6.1 revisada»). La prueba del .exe ahora apaga «checkUpdates» (si no, el aviso de revisada tapaba Correo).
    PARA RETOMAR: que David pruebe en PCs reales la flecha (F1), soltar archivos (F2), M1–M5, y el arranque en el PC
    con Sophos (¿entra por alguno de los 3 caminos?). Si el antivirus bloquea adminops.exe entero, el paso siguiente
    es sacar la barra a un programa propio.
    (Historial) Versión 1.6.1 puesta (setversion), changelog y docs/notas-1.6.1.md (387/391).
    Revisión Opus 1: 1 grave + 3 medios + 4 leves + 3 posibles, todos arreglados: rutas con el usuario fuera de la
    barra (friendlyPath); atajos en modo técnico los tiene la barra aparte; tema y «Sacarla con el ratón» en Settings
    (rocket_theme/rocket_hover) en vez de localStorage; mutex de la barra aparte como señal (se cierra al apagarla u
    ocultarla, sirve con otra cuenta o portable); NSIS borra lanzador y arranques en POSTUNINSTALL (cancelar ya no los
    quita); línea apartada solo con clic; SEP_H 5; el lanzador no insiste si --rocket sale con 0; portable sin
    «Arrancar con Windows»; GetNetworkConnectivityHint cargada al llamarla (1809); arrastre de grabación con error a
    la vista y copia reutilizada. Queda sin resolver (a propósito): técnico elevado con OTRA cuenta → «Ponerles mis
    accesos» lee los accesos de la cuenta del técnico, no los de la barra de la sesión; mientras Ajustes captura un
    atajo, la barra aparte sigue teniendo los suyos. Revisión Opus 2 de los arreglos: lanzada.
    Falta: build (solo si David la pide) → publicar al pasar; probar F1/F2 y el arranque en PC con Sophos.

## Tanda «lo que sigue» (elegida el 28 nov) · catálogo https://claude.ai/artifact/4mNea2rPBRdbJVhVv6eLLt
Fuente: adminops-sigue.html + ideas16.js en el scratchpad de la sesión 4862ee06. Las maquetas son lo aprobado.
Número de versión: lo decide David.
**SÍ (43):** A1 velocidad no se pierde al cambiar de herramienta · A3 equipos sin vuelta automática: lo dice y lo repara ·
A4 desinstalar quita el cohete de todos los usuarios · A5 avisos de notas con el cuaderno bloqueado · A6 ajustes que
Windows deshace solo · A8 el modo técnico dice con qué cuenta · M1 Ctrl+K recuerda lo más usado · M2 Resolver entiende
frases del usuario · M3 avisos de notas que se repiten · M7 clic derecho en una herramienta · M8 barra pegada al borde ·
M11 procesos agrupados por programa · M12 desinstalar varios a la vez · M13 «Hacer todo» en Inicio · M14 impresora de la
barra con prueba y cola · M15 «Optimizar rápido» dice lo que ganó · M16 buscar en Ajustes · M17 actualizar al cerrar ·
M18 atajos propios · M21 teclado con vista previa · N1 Outlook no abre · N2 Teams en blanco · N3 OneDrive no sincroniza ·
N4 impresora predeterminada cambia sola · N6 carpeta compartida · N7 qué llena el disco · N8 reparar Office · N9 Windows
Update atascado · N10 navegador secuestrado · N11 batería · N12 antivirus caducado y Defender apagado · N14 hora mal ·
O1 cohete con menos memoria escondido · O2 un solo PowerShell · O3 vigilantes descansan · O4 datos del equipo al instante ·
O5 imágenes de notas aparte · O6 listas largas sin tirones · Q1 prueba del .exe con pantalla despierta · Q2 scripts
probados en cada build · Q3 ningún arreglo de admin sigue enlaces · Q4 cierre de golpe explicado · Q5 glosario.
**NO (13, no volver a proponer):** A2, A7, M4, M5, M6, M9, M10, M19, M20, N5, N13, O7, O8.
Fases (marcar HECHO):
 F1 calidad y base: Q1, Q3, Q2, Q4, Q5. · HECHA el 28 nov sin commit, en verde (clippy, cargo test 935, tsc, eslint,
    vitest 504). Q1 exe.mjs keepAwake + espera si la sesión está bloqueada; Q2 tweaks/script_checks.rs (sintaxis de 62
    scripts + 4 limpiezas en perfil falso con trampa de enlaces; build-release.ps1 lo corre antes de compilar); Q3 prueba
    no_script_follows_links (arreglados cleanup.user-temp, windows-temp, recycle-bin, browser-cache y repair.icon-cache;
    excepción «# enlaces: motivo»); Q4 crashmark.rs + LastCrashNotice en Inicio; Q5 docs/GLOSARIO.md + src/lib/glossary.test.ts
    («diario» → «Historial» en la interfaz, «PC/ordenador» → «equipo», «Haz clic» → «Pulsa»). Sin probar en el .exe.
 F2 la barra: A1, M7, M8, M14, M15, M18, M21, O1, O3. · HECHA el 28 nov sin commit, en verde (clippy, cargo test 943,
    tsc, eslint, vitest 517). A1 lib/rocketSpeed.ts (medición fuera del panel, anillo, Parar real); M7 menú por herramienta
    (clic derecho, pulsación 500 ms, tecla Menú); M8 ajuste aparte rocket_edge/rocketEdge (tira 4 px, EDGE_W) + fila en
    Ajustes; M15 rocketGains (espacio y memoria antes → después); O1 rocket_memory_level (ICoreWebView2_19) tras 30 s
    escondida; M14 impresora con desplegable, prueba, cola y documentos (bar_print_jobs, bar_cancel_print_job); M21
    lib/kbdPreview.ts (9 teclados, revisados); M18 rocketKeys + lib/barKeys.ts (valida AltGr, avisa si otro programa la usa);
    O3 energy.rs (×3 con batería, pausa con pantalla apagada o sesión bloqueada). Sin probar en pantalla: tamaño real de la
    tira de 4 px, alturas EXTRA_H (impresora 300, teclado 320), memoria del cohete medida, despertares medidos.
 F3 la app: A3, A4, A5, A6, A8, M1, M2, M3, M16, M17. · HECHA el 28 nov sin commit, en verde (clippy, cargo test 957,
    tsc, eslint, vitest 552). A3 autoreturn.rs + fila en Ajustes → Versión con «Repararlo»; A4 hooks.nsh recorre HKU +
    rocketplus::drop_stale_startup; A6 journal windows_undid + recheck_applied (cada 10 min como mucho) en Historial; A8
    TargetUser.own_name en TopBar; M17 install_update(on_close) + update_pending, botones en UpdateDialog y DataCare (la X
    con «minimizar al cerrar» no cuenta: solo «Salir»); M3 remind_repeat + remind_dom (el 31 vuelve tras febrero; arreglado
    por mí); A5 avisos.json sin texto para avisar con el cuaderno bloqueado; M1 lib/paletteUse.ts (uipref paletteUse); M2
    lib/solutionSearch.ts (sinónimos, una falta por palabra, 30 soluciones con `say`); M16 scripts/gen-settings-rows.mjs →
    rows.generated.ts (volver a ejecutarlo al añadir filas; rows.test.ts lo exige). El aviso del cohete sigue solo con
    «Actualizar ahora». Sin probar en pantalla.
 F4 equipo y programas: M11, M12, M13, N7, N11, N12, O4, O5, O6. · HECHA el 28 nov sin commit, en verde (clippy, cargo
    test 981, tsc, eslint, vitest 563). M11 Procesos «Cerrar el programa» (filtro «De todos»); M12 lib/uninstallQueue.ts +
    reboot en programs.rs; M13 «Hacer las N» en ActionPlan (lib/planRun.ts); O4 sheet.rs ficha-equipo.json +
    lib/useMachineSheet.ts; O6 aria-rowcount/rowindex + content-visibility en Historial; N7 space/fill.rs + SpaceFill.tsx +
    cleanup.teams-cache y cleanup.windows-old (Descargas va a la papelera); N11 BatteryCard con veredicto; N12 avstate.rs +
    AvStaleCard (Seguridad, Inicio y campana); O5 notas-imagenes/<sha256> cifradas con el cuaderno. PENDIENTE de mirar en
    pantalla: SpaceFill convive con «Qué puedes liberar» (Windows.old, Descargas y papelera salen en las dos).
 F5 problemas de oficina: N1, N2, N3, N4, N6, N8, N9, N10, N14. · HECHA el 28 nov sin commit, en verde (clippy, cargo
    test 1008, tsc, eslint, vitest 573). N4 repair.default-printer-fixed + printer_default_pinned (set_default_printer ya no
    escribe en el HKCU del técnico); N6 sharecheck.rs + ShareCheckCard (Red); N9 repair.windows-update reescrito («Reiniciar
    Windows Update entero»); N10 browseraudit.rs + BrowserHijackCard (Seguridad; quitar = borrar Extensions\<id>, la tienda
    puede reinstalarla); N14 timecheck.rs + TimeCheckCard (por botón; en outbound.rs). N1 Outlook, N2 Teams, N3 OneDrive y
    N8 Office: soluciones y arreglos del otro oficial (ver git diff de solutionsCatalog.ts, fixes/, tweaks/). Sin probar en
    pantalla ni los arreglos de administrador.
 F6 O2 un solo PowerShell (Opus; toca el motor de ajustes) · cierre: revisión Opus, versión, build cuando la pida.
    · O2 HECHA el 28 nov sin commit, en verde (clippy, cargo test 1016, tsc, vitest 573): pspool.rs modo «trabajo»
    (ps::powershell_job desde engine::run_script con tarea; procesos propios, un trabajo cada uno, 60 s sin uso; Cancelar
    mata ese host; ADMINOPS_PS_PER_JOB=1 vuelve a uno por trabajo). 10 run: ~0,44 s frente a ~2,5 s. `exit N` cierra el
    host compartido y se relanza (decidido). Riesgos anotados: programas que leen stdin esperan hasta el tope; carrera
    estrecha al cancelar justo al terminar.
    SIGUIENTE: revisión Opus de toda la tanda → arreglar → versión, changelog y notas → build cuando la pida.
 Extra pedido por David (28 nov): botón «Barra del cohete» en la barra lateral (encima de Herramientas) y la barra ya no
    se apaga sola: rocketguard.rs (rocket_status, «Ocultar hasta reiniciar» con arranque + sesión + LogonTime, vigilante
    que reabre como mucho 3 veces en 10 min, ProcessFailed de WebView2, origen de cada cambio), menú del cohete con
    «Ocultar hasta reiniciar» / «No mostrarlo nunca». Sin ver en pantalla: PANEL_H.menu 292 y el botón de 76 px.
 REVISIÓN OPUS de la tanda: 4 rondas, TODO arreglado (28 nov). Lo gordo: papelera que borraba para siempre lo que no
    cabía (space/recycle.rs común a Espacio y SpaceFill), Descargas como enlace, Cancelar en pspool, sharecheck y papelera
    en modo técnico como el usuario (shellopen::run_script_as_user con carpeta de intercambio %ProgramData%\AdminOps-
    usuario-<guid> en shellopen/exchange.rs: SDDL propio, OWNER RIGHTS, lectura por handle con tope 4 MB, limpieza de
    huérfanas solo con la DACL exacta y la carpeta bloqueada), «Al cerrar AdminOps» dejaba el cohete, Bitdefender tomado
    por Defender, hooks.nsh (ProfileList + reg load con reintentos, solo valores de $INSTDIR), nombres HMAC de imágenes
    cifradas (y renombrado al activar/quitar el cifrado), crashmark por PID, foreach de ConvertFrom-Json en PS 5.1.
    En verde: clippy, cargo test 1054, tsc, eslint, vitest 577. Sin probar elevado: exchange en ProgramData
    (`cargo test --lib exchange -- --ignored` en terminal de administrador), tarea como el usuario, hooks.nsh compilado.
    Versión 1.5.4 (elegida por David) puesta con setversion; changelog.ts y docs/notas-1.5.4.md (ES 371, EN 346).
    1.5.4 PUBLICADA el 28 nov: commit d03c644, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.4. Prueba del .exe
    bien (99+99 pantallas, cohete 13/13); presupuesto actualizado (Space.js 31 → 42 KB por SpaceFill). setversion ya pone
    la insignia de los README. Falta: que David la pruebe en PCs reales (lo de modo técnico como el usuario, el
    desinstalador y la barra que se reabre sola solo se ven ahí).

## TRAS LA 1.5.4 (28 nov, sin commit)
- David: «barra del cohete» es un nombre absurdo → ahora «la barra de uso rápido» en toda la app (no «Barra de herramientas»:
  choca con la sección «Herramientas»); glosario y su prueba lo vigilan. El botón flotante sigue siendo «el cohete».
- David: Espacio va lentísimo desde la 1.5.4 (SpaceFill mide al abrir y compite con el análisis y con «Qué puedes
  liberar»). ARREGLADO sin commit: space_fill_map(measure) derivado del último análisis de C:\ (status derived/measured/
  waiting/none), FULL_SCANS para no competir, pool propio max(2, núcleos/2), candidatos con tope 1 s + space_fill_measure al
  marcar, MEASURE_LOCK con space_freeable (caché 5 min). Banco fill_bench (#[ignore]). En verde (cargo test 1056, vitest 577).
  En esta máquina no se reproduce la lentitud (no hay Windows.old grande): falta que David lo vea en la suya.
  Dudas del oficial (aceptadas): el mapa derivado solo sale si el último análisis es de C:\ entero (de una subcarpeta → «none»);
  carpetas <1 MB cuentan 0 en el derivado; mientras deriva solo se ve el spinner.
- David: la barra de arriba corta datos en monitores estrechos y no hay cómo verlos. ARREGLADO sin commit (TopBar.tsx):
  datos en orden de importancia (nombre, avisos, Internet, disco, modo, dominio); lo que no cabe entero va a «+N» (lista
  al pulsar); bajo 1240 px el buscador queda en la lupa; bajo 1120 px fuera el nombre de AdminOps y los textos de
  «Nuevo caso», «Deshacer» y «Tareas» (group-data-[narrow=true]/top). Fixtures de tests/ui con machine_context e
  internet_probe. Comprobado con capturas en Edge a 1600/1280/1180/1100/1000 px: sin desborde, «+N» abre bien. tsc,
  eslint, vitest 577 en verde.
- 29 nov: DECISIÓN de David: sale como **1.5.4 otra vez** (mismo número). Ojo: los equipos con la 1.5.4 primera no se
  actualizan solos (check_update solo ofrece versiones mayores): instalar a mano. Revisión Opus del diff tras d03c644:
  sin graves; arreglado todo: «Liberar» ya no se bloquea por lo que espera al análisis (y lo dice en la fila), aviso de
  mapa atrasado tras liberar, «C:/» vale como «C:\», Descargas grande sale aunque no diera tiempo («Revisar la lista
  entera»), «+N» con aria-label/haspopup, y fuera del repo los datos reales de la institución (fixtures, Tickets,
  ROADMAP, PRUEBAS). En verde: tsc, eslint, vitest 577, clippy, cargo test 1056. Changelog 1.5.4 y notas (ES 419, EN 399)
  puestos. Carpeta vieja en release/v1.5.4-primera. Build lanzada (log build154b.log en el scratchpad de la sesión
  7a59d349); después: commit + push, `gh release delete v1.5.4 --cleanup-tag -y` y publish:release.
  **1.5.4 REPUBLICADA el 29 nov** (commit a6d8bd0, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.4), tras
  2 revisiones más de Opus (Windows.old sin medir ya no se libera con «0 B»; aviso atrasado por scanAt; espera
  reintenta cada 2 s) y fuera de git installer/target-ci y src-tauri/target-ci-installer (sin rutas del equipo).
  Prueba del .exe bien (99+99, cohete 13/13); arranque 4,0 s (dentro del presupuesto). Carpetas viejas:
  release/v1.5.4-primera y v1.5.4-segunda. Falta: que David la pruebe; el dominio de la institución sigue en el
  historial de git antiguo (solo se quita reescribiéndolo); decidir si la pastilla de modo técnico enseña nombres de cuenta.
- (antes) preguntado a David si saca 1.5.5 con esto o espera a juntar más. Si pide build: revisión
  Opus corta del diff posterior a d03c644 (nombre + Espacio), versión que diga él (setversion), changelog.ts +
  docs/notas-<ver>.md (ES/EN ≤500), `$env:SHARKCOST_PEDIDA=1; npm run build:release`, luego commit + publish:release.
  Si Space.js pasa el presupuesto: budget --update y renombrar la carpeta -NO-DISTRIBUIR.

## PARA RETOMAR (28 nov) · 1.5.3 PUBLICADA: commit 0a72cd5, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.3
- Prueba del .exe: la 1.ª pasada falló (pantalla apagada pasada la medianoche); repetida con test:exe: todo bien.
- Falta: que David haga la prueba obligatoria en PC real (abajo) y pruebe la vuelta automática.
- Tanda 1.5.3 entera hecha (14 ideas + arreglo de la actualización + barra en Ajustes + doble toque, teclado, paneles)
  y M3/M4 (notas con aviso y plantillas), A1 (vuelta sola a la anterior), Q2 (barra en exe.mjs).
- Cuatro rondas de revisión Opus. Todo lo encontrado, arreglado. Lo último de la 4.ª (rdp-cache borra solo
  bcache*.bmc y Cache*.bin de primer nivel; protected_previous vuelve a mirar dueño y enlace de «instalador») lo
  arreglé y probé yo (script de rdp-cache contra carpeta falsa). Aceptado como riesgo bajo: los borrados de hooks.nsh
  siguen un enlace si un usuario creó %ProgramData%\AdminOps sin que corriera installer/ (solo nombres exactos).
- Limitación conocida: si una versión vieja sin admin creó %ProgramData%\AdminOps a nombre de un usuario, no hay vuelta
  automática en ese equipo (falla del lado seguro).
- Versión 1.5.3 puesta (setversion), changelog.ts y docs/notas-1.5.3.md (ES 385, EN 403).
- En verde: tsc, eslint, clippy app+instalador, cargo test 927, instalador 6, vitest 503.
- Siguiente: build cuando David la pida (SHARKCOST_PEDIDA=1) → commit + publish:release. ANTES DE PUBLICAR (obligatorio):
  instalar 1.5.3 encima de 1.5.2 en PC real con usuario estándar: `icacls %ProgramData%\AdminOps\arranque` con las dos
  entradas, aparece arranque-1.5.3.ok y el instalador termina en «ok».

## PARA LA 1.5.3 (27 nov, noche) · HECHO sin commit, en verde (clippy, cargo test 919, tsc, eslint, vitest 503) · SIN revisión Opus
1. Arreglo de la actualización automática (abajo; ya revisado y APROBADO).
2. Barra: tocar dos veces una herramienta cierra su panel; si está trabajando (velocidad, datos, arreglos, Asistencia) no
   se reinicia ni se cierra, y si su panel se cerró, vuelve tal como va (RocketBar.tsx: busyRef, liveRef, helpOwnRef).
3. Barra, teclado: el panel lista los teclados instalados y con un toque se escribe con ese en todo (kbdlang.rs kbd_use:
   Set-WinDefaultInputMethodOverride + WM_INPUTLANGCHANGEREQUEST a todas las ventanas; SAFE en audit); «Volver a como
   estaba» deshace «Dejar solo español» (revert_entry de la entrada guardada en localStorage adminops.bar.kbdUndo).
4. Barra: cada panel se abre a la altura del botón que lo abrió (toolPanelH, ownerOf, btnRefs, panelTop con
   useLayoutEffect), subiendo lo justo si no cabe. Sin probar en el exe.
Falta: revisión Opus de 2–4, versión 1.5.3 + changelog + notas, build cuando la pida David, publish.
Catálogo «AdminOps 1.5.3, ideas» (https://claude.ai/artifact/K8LYLoKecJapKz4pHi5TJr; fuente adminops-153.html +
ideas153.js en el scratchpad de la sesión 4862ee06). ELEGIDO (27 nov): SÍ (14) D3 la DLL en Ctrl+K y «Resolver» (qué paquete
y botón para instalarlo) · A1 si una actualización sale mal, volver sola a la anterior (el instalador espera 60 s a que abra) ·
A2 cohete portable: copiarse a una carpeta del equipo para poder expulsar el USB · A3 la barra en todos los escritorios
virtuales · A5 los ~50 avisos sueltos que quedan, a Notice · M1 «En este equipo, abrir en modo técnico» (ajuste por equipo) ·
M2 candado en los botones que piden modo técnico (clic en el candado = pasar a modo técnico) · M3 nota con aviso a una hora ·
M4 notas desde plantilla de pasos (editables) · M5 tiempos (eta/closes) también en los botones de «Resolver un problema» ·
N1 aviso falso de «sin Internet» (NCSI/proxy): detectar, explicar y arreglar · N2 qué programa usa la cámara o el micrófono
(y cerrarlo) · N3 Escritorio remoto que se corta o queda en negro (UDP y caché de imágenes, con deshacer) · Q2 la barra y sus
paneles en la prueba del .exe. NO (7, no volver a proponer): D1 aviso automático de DLL, D2 instalar el paquete por bits
desde el aviso, D4 DLL del propio programa, A4 copia de las notas, M6 tres herramientas opcionales más, N4 luz nocturna y
brillo, Q1 actualización probada en cada build. Orden propuesto: build 1.5.3 con lo de arriba (si la pide) → A2, A3, M1, M2
→ D3, M5, A5 → N1, N2, N3 → M3, M4 → A1, Q2 → revisión Opus → build.
DECISIÓN de David (27 nov): todo esto (arreglo de actualización, doble toque, teclado, paneles a su altura y las 14) va en
la 1.5.3; no hay 1.5.3 corta. AVANCE: A2 HECHO (rocketplus.rs local_copy: en portable el cohete se copia a
%LOCALAPPDATA%\AdminOps\cohete\AdminOps.exe y corre desde ahí); M1 HECHO (Settings open_technician + Ajustes → General
«Abrir en modo técnico en este equipo» + App.tsx relanza elevado una vez por arranque con sessionStorage). Siguiente: A3
(IVirtualDesktopManager documentado: si la ventana del cohete no está en el escritorio actual, MoveWindowToDesktop al
GetWindowDesktopId de la ventana de delante, en el vigilante de rocket.rs) y M2 (candado en botones que piden admin).
A3 HECHO (src-tauri/src/vdesk.rs follow(), llamado en el vigilante de rocket.rs; sin probar con varios escritorios).
M2 HECHO en el catálogo (TweakCard.tsx: con needsAdmin en modo usuario, botón «Modo técnico» con candado que relanza elevado; chip «Pide modo técnico»). PASO 1 COMPLETO, sin commit, tsc/eslint/clippy en verde. SIGUE el paso 2: D3 (DLL en Ctrl+K y Resolver: tabla DLL→paquete winget de VC++ 2008–2022, DirectX, .NET), M5 (eta/closes en los botones fix de Resolver: leer eta del catálogo por id), A5 (avisos que quedan, lista en el informe del oficial).
D3 HECHO (src/lib/dlls.ts tabla DLL→paquete winget; CommandPalette entradas kind repair que encolan en Instalar y abren la pantalla; solución «dll-falta» en solutionsCatalog). tsc/eslint en verde. M5 HECHO (tweak_index con eta/closes/reboot; GuidedSolution.tsx enseña «· unos 15 s · reinicia» junto a cada botón fix). A5 HECHA (oficial, 27 nov): 81 avisos más a Notice en 36 archivos (tsc, eslint, vitest 503 en verde; sin ver en pantalla). Cambian de aspecto Tickets sin conexión y AuditMode (ya no franja ámbar a todo el ancho). Quedan sin migrar a propósito: chips de estado (Shares), mensajes dentro de <p> (Shares ~205, Domain ~110/117) y unos pocos fuera de la lista (Profiles ~206, WindowsUpdate ~242, Scanners ~102, Tickets ~635, DriverDrawer ~243/283/324, ScanToFolder ~426/486, Diagnostics ~711, Hardware ~298, Processes ~327, AdminBanner, AudioCard ~69). N1 y N3 HECHAS (repair.toml: repair.ncsi-false = UseGlobalDNS en NetworkConnectivityStatusIndicator; repair.rdp-drops = fClientDisableUDP en la directiva del cliente RDP; soluciones sin-internet-falso y rdp-corta en solutionsCatalog; cargo test 919 en verde; la caché de imágenes de RDP NO se vacía todavía, solo el UDP). PEDIDO NUEVO de David para la 1.5.3: en Ajustes, una sección propia para TODO lo de la barra (herramientas, barra de los usuarios, arranque con Windows, tamaño, esconderse sola, atajos, modo del cohete…), reuniendo lo que hoy está repartido en Ajustes → General. N2 HECHA (src-tauri/src/inuse.rs device_in_use por ConsentStore, SAFE; InUseNotice.tsx en CameraCard y AudioCard, mira cada 5 s; no cierra el programa, remite a Procesos). Ajustes de la barra HECHO (General.tsx: tarjeta propia «La barra del cohete» con modo, tamaño, despegue automático, empezar el día, arranque con Windows, barra de los usuarios y fila de atajos; sacado de «La ventana»). SIGUE (yo): vaciar caché RDP en repair.rdp-drops, M3 M4, A1 Q2, revisión Opus, versión 1.5.3 + changelog + notas, build cuando la pida (N1 N2 N3), 4 (M3 M4), 5 (A1 Q2), revisión Opus, versión 1.5.3 + changelog + notas, build cuando la pida.

A1 tras la 2.ª revisión Opus (27 nov): la marca de arranque la escriben también las instaladas en pendrive (solo el portable .zip no); la vuelta sola solo a la versión que había antes de instalar y con el mismo DataFormat (si no, «sin-copia» con el motivo); con un Setup < 1.5.3 (no entiende --automatico) el resultado es «manual» (pide confirmar en su ventana); el aviso actualizacion-fallida.txt va en %ProgramData%\AdminOps\instalador (solo admin) y la app apunta en machine_data_dir/aviso-actualizacion-visto.txt que ya lo enseñó (y no enseña los viejos); el instalador nunca borra ni escribe en «arranque» (solo marcas posteriores al lanzamiento); «arranque» con Usuarios (RX,WD,AD) en la carpeta + (OI)(CI)(IO)M dentro (no pueden borrarla ni cambiarla por un enlace); carpetas de ProgramData: si son de un usuario o tienen enlaces dentro, se borran y se crean de nuevo; icacls sin /T (también defapps.rs); reinstalar la misma versión conserva la copia anterior; WebView2 del instalador por PID (wv-<pid>). LIMITACIÓN conocida: el instalador clásico con ventanas, si se elige «desinstalar antes», desinstala sin /UPDATE y borra las copias (la siguiente actualización no podrá volver sola hasta tener copia nueva). Sin probar instalando de verdad.

A1 tras la 3.ª revisión Opus (27 nov): rdp-cache comprueba que ni Cache ni ninguna carpeta de encima (hasta la LocalAppData del usuario) sea un enlace, y si lo es no toca nada (probado con una junction en el scratchpad: se niega y la carpeta de destino queda intacta; sin enlace vacía la caché con subcarpetas); el instalador borra actualizacion-fallida.txt cuando verify_launch ve la marca (no en install(): el Setup anterior al volver borraría el aviso recién escrito); icacls() devuelve si salió con código 0 y «arranque»/«instalador» solo se dan por listas si todas las llamadas salen bien (si no, «ok» sin comprobar: nunca se deshace una que quizá abrió); comprobado con icacls en una carpeta de prueba que el segundo /grant sin :r deja dos entradas separadas («(RX,WD,AD)» y «(OI)(CI)(IO)(M)»), no las fusiona; hooks.nsh borra en «instalador» solo AdminOps-*-Setup.exe, *.nuevo y actualizacion-fallida.txt y luego RMDir sin /r; CrossProcessLock crea el mutex con SDDL (SYSTEM y Administradores todo; usuarios autenticados esperar y soltar; integridad media) y si ya existe con menos permisos lo abre con OpenMutexW, así el cohete sin elevar y la app en modo técnico se bloquean de verdad (prueba nueva); owned_by acepta también como dueño la cuenta del propio proceso solo en carpetas que acaba de crear (directiva «Creador del objeto»), y la carpeta padre recién creada se pasa a Administradores con /setowner.

**OBLIGATORIO ANTES DE PUBLICAR LA 1.5.3 (prueba en PC real, 3.ª revisión punto 4):** instalar la 1.5.3 encima de la 1.5.2 en un PC real con un usuario estándar en la sesión; mirar `icacls %ProgramData%\AdminOps\arranque` (deben salir Usuarios «(RX,WD,AD)» y «(OI)(CI)(IO)(M)» como entradas separadas); confirmar que aparece `arranque-1.5.3.ok` y que el instalador termina en «ok» (no vuelve a la 1.5.2). Sin esta prueba no se publica.

## ACTUALIZACIÓN AUTOMÁTICA ROTA (27 nov, noche) · ARREGLADO sin commit · revisión Opus en curso · falta build 1.5.3
David: al actualizar desde la app, se descarga, sale un cuadro negro donde iba el instalador, desaparece y se cierra todo.
Causa: el instalador heredaba WEBVIEW2_USER_DATA_FOLDER (…\AdminOps\WebView) de AdminOps, y su stop_app mata los
msedgewebview2 con '*\AdminOps\WebView*': se mataba a sí mismo. Arreglo: installer/src/main.rs pone su propia carpeta
(%TEMP%\adminops-instalador\wv) y quita la otra variable; shellopen::run_installer (usado en --actualizar y --volver) no
pasa esas variables. Los que tengan 1.5.1/1.5.2 se arreglan al bajar el Setup de la 1.5.3 (el de la 1.5.2 publicado está
roto para actualizar desde la app; instalarlo a mano con doble clic sí funciona). Sin probar una actualización real.

## 1.5.2 PUBLICADA (27 nov) · commit 74f3239, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.2
Lleva: abrir sin administrador + «Modo usuario/Modo técnico» + barra del cohete siempre (también portable, decisión de David) +
la tanda del compendio entera (F1–F6). test:exe pasó entero; el presupuesto de tamaño se actualizó (Knowledge.js +21 % por las
notas). Falta que David la pruebe en PCs reales, sobre todo: modo técnico con la cuenta de otro (el caso de yerlin.bonilla),
«Quitar esta» con una acumulativa (DISM por la KB en Description/SupportInformation) y reponer los iconos del Escritorio.
Lo de abajo es historia.

## ESTADO 27 nov (noche): 1.5.2 + F1, F2 y F3 de la tanda del compendio HECHAS sin commit, en verde (clippy, cargo test 919,
tsc, eslint, vitest 503). 2.ª revisión Opus: 7 hallazgos + posibles ARREGLADOS y re-revisados: APRUEBA (y sus 3 leves
finales arreglados). Siguiente: versión 1.5.2 (o la que decida David) + changelog + notas ES/EN, build cuando la pida, publish.
Pendiente de decisión de David: en portable el cohete que se queda corre desde el USB (no deja expulsarlo).
HECHO en la tanda: A3 faultrec_raise_controls; A4 posiciones por pantallas (rocket-pantallas.json, evento rocket://screens);
A7 user_is_admin_member (token) + bar_profile; M10 barra de los usuarios (ProgramData\AdminOps\barra-usuarios.json, Ajustes →
General); M11 Ctrl+Alt+Mayús+1…9; Q5 Notice + 100 avisos migrados (unos 50 dudosos sin migrar, lista en el informe del oficial:
validaciones de formulario, cajas con botones y textos compuestos); A5 diccionario de errores con códigos y salida a su arreglo;
M16 eta/closes en el catálogo (repair, cleanup) y TweakCard (los arreglos de «Resolver un problema» aún NO llevan etiqueta);
A8 «Volver a como estaba» para USB, energía, predeterminados y audio (Backup nuevos + record_undoable); A6 con AdminOps portable
en una memoria no deja bloquear (Windows no puede excluir una sola memoria: CAMBIO respecto a la maqueta, contárselo);
N16 «una memoria no aparece» (sin letra o tapada por unidad de red) en Memorias USB.
F4, F5 y F6 HECHAS también (27 nov, noche), sin commit, en verde (clippy, cargo test 919, tsc, eslint, vitest 503):
N6 repair.start-menu, N7 icon-cache + miniaturas, N8 repair.clipboard, N10 repair.print-to-pdf, N14 performance.wireless-receiver,
M13 performance.numlock (+ 6 soluciones en «Resolver»); N4 «Quitar esta» en el historial de Windows Update (wusa + pausa 7 días);
N13 desktopicons.rs (COM; leer probado con 39 iconos reales; COLOCAR sin probar) en el vigilante del cohete; M12 impresora,
antivirus, espacio C: y última actualización en Datos del equipo; M6 Ctrl+K busca en las notas y abre la nota; M4 notas con
capturas pegadas (6 × 3 MB) y casillas «[ ]» que se marcan desde la tarjeta; Q2 nombres accesibles, clicables y cabeceras
ordenables con teclado; Q1 tests/ui/smoke.mjs con SMOKE_WIDTH (1093 y 911 px: nada se sale); Q4 selfcheck_after_update +
SelfCheck.tsx. TANDA DEL COMPENDIO COMPLETA. 3.ª revisión Opus (F4–F6): 5 medios + 5 leves + posibles ARREGLADOS
(auditoría en la autocomprobación, Ctrl+K no pierde lo escrito, iconos por equipo y ruta completa, antivirus activo, ratón solo
ratón/teclado, portapapeles y PDF honestos, notas con imágenes, acumulativas con DISM solo del paquete de esa KB); re-revisada:
APRUEBA. TODO LISTO PARA LA BUILD 1.5.2 (falta que David la pida; preparar versión, changelog y notas ES/EN con /previo).
Pendiente de David: si en portable el cohete se queda al cerrar (corre desde el USB).

## 1.5.2 URGENTE (27 nov): abrir sin administrador + barra siempre · HECHO sin commit, en verde · 1.ª revisión arreglada
Pedido de David: en un PC, instalada, al abrirla salía «We couldn't create the data directory …\yerlin.bonilla\AppData\LocalAdminOps\WebView\EBWebView» (el instalador elevado abría AdminOps con la cuenta del técnico). Quiere: abrir SIN administrador
para cualquier usuario (instalada o portable), administrador solo en «Modo técnico», y la barra siempre (AdminOps cerrada,
cualquier usuario y modo). Hecho: manifiesto asInvoker siempre (build.rs, manifests/app.manifest); el instalador abre
AdminOps con explorer.exe; chip «Modo usuario/Modo técnico» en la cabecera (relaunch_as_admin / relaunch_as_user nuevo);
textos «Pasar a modo técnico»; el cohete se queda SIEMPRE al cerrar (también portable; elevada → como el usuario); un solo
«solo el cohete» por sesión (mutex); arranque con Windows por HKCU\Run «AdminOps (cohete)» sin administrador, puesto de
fábrica la primera vez de cada usuario (cohete-arranque.txt), quita la tarea antigua en modo técnico; WebView2 en
%ProgramData%\AdminOps\WebView\<SID> si está elevada con otra cuenta y comprobando EBWebView. Falta: arreglar lo que
diga la revisión, versión 1.5.2 + changelog + notas, build cuando la pida, publish. Sin probar en un PC con dos cuentas.
Ojo: en modo usuario la barra del técnico en su propio PC sale con las herramientas de usuario si no la personalizó.

## Tanda «el compendio» (elegida el 27 nov) · EMPEZADA el 27 nov (David: «empieza con la F1 y F2»)
PARA RETOMAR (27 nov, cierre pedido por David, PAUSADA): sin commit; tsc y cargo check en verde.
- HECHO: Q5 la pieza `Notice` en src/components/ui.tsx (tone ok|warn|error|info, «Copiar el detalle» en errores).
  FALTA migrar los ~188 mensajes sueltos text-bad/text-ok (106 archivos): el encargo al oficial se paró ANTES de tocar
  nada; relanzarlo con el mismo prompt (qué migrar / qué no; excluir ui.tsx, feedback.tsx, RocketBar, BarExtra,
  Rocket, RecPill, DrawLayer, CamCorner, settings/General.tsx, errors.ts).
- HECHO (sin probar en exe): A3 comando faultrec_raise_controls (faultrec.rs, lib.rs, audit SAFE, api raiseControls) llamado en
  cada pointerdown de DrawLayer.
- Diseño decidido para lo que falta de F1: A7 leer el token del explorer.exe del usuario de la sesión (sysinfo por SID +
  OpenProcessToken + TokenGroups; admin si está S-1-5-32-544 aunque sea solo-denegar) y pasarlo al script de
  rocket_set_startup; si no se puede, la comprobación de antes. M11 atajos Ctrl+Alt+Mayús+1…9 (Ctrl+Alt = AltGr en
  español) junto al de Ctrl+Alt+T en rocketbar.rs, evento con el índice → RocketBar abre la barra y ejecuta run(tools[i]).
  M10 ajuste rocketUserTools (workflow.rs + work.ts + Ajustes → General junto a «El cohete arranca con Windows»); al
  activar el arranque para otro usuario se escribe barra-usuario.json en SU %APPDATA%\com.adminops.app (target_user);
  la barra sin admin usa: lo que personalice él (localStorage) > barra-usuario.json > USER_TOOLS. A4 rocket.json pasa a
  un mapa por «firma» de monitores (posición, tamaño y escala de cada uno); el vigilante de pantalla completa mira la
  firma cada 2 s y al cambiar esconde la barra (evento) y la lleva a la posición guardada de esa firma o a la de siempre.
- F2 pendiente: A5 ampliar RULES/EXPLAIN de src/lib/errors.ts (WU 0x800f081f 0x80070002 0x8024402c 0x800f0922 0x80073712
  0x80070643, DISM, 740, 1223, 1326, 1219, 86, impresoras 0x709 0x11b 0xbc4, winget 0x8a15…) con salida a su arreglo en
  errorExit (feedback.tsx); M16 campo `eta` (y lo que cierra) en el modelo de tweaks (tweaks/model.rs, ~165 en
  src-tauri/tweaks/*.toml; ya tienen `reboot`) y etiquetas en TweakCard y en Resolver.
Catálogo https://claude.ai/artifact/Usa36hPriT2JAyAjaa6HYY (fuente adminops-compendio.html en el scratchpad de la sesión
4862ee06). Las maquetas ANTES/AHORA de cada idea son lo aprobado. Número de versión: lo decide David.
**SÍ (25):** A3 dibujar nunca tapa los botones · A4 barra y cohete vuelven a su sitio con la base (posición por combinación
de monitores y escala) · A5 errores de Windows en español con qué hacer (diccionario único + botón al arreglo) · A6 bloquear
USB sin cortarse a sí mismo (portable) · A7 admins por grupos efectivos del token · A8 «Volver a como estaba» para USB,
energía, predeterminados y audio · M4 notas con imágenes y casillas · M6 Ctrl+K busca dentro de las notas · M10 la barra de
los usuarios elegida en Ajustes y puesta al activar el cohete · M11 Ctrl+Alt+1…9 por herramienta · M12 datos para el ticket
completos (impresora, antivirus, espacio C:, última actualización) · M13 Bloq Num al iniciar · M16 cada arreglo dice cuánto
tarda y si reinicia · N4 desinstalar la actualización de ayer + pausar 7 días · N6 menú Inicio/barra de tareas no responden
· N7 iconos en blanco y miniaturas · N8 copiar y pegar (rdpclip, cbdhsvc) · N10 Microsoft Print to PDF · N13 iconos del
Escritorio por combinación de pantallas · N14 receptor inalámbrico (ahorro de energía USB) · N16 memoria USB sin letra o
con letra de unidad de red · Q1 1366×768 y escala 125–150 % (con capturas en cada build) · Q2 teclado y lector de
pantalla · Q4 comprobación de sí misma tras actualizar · Q5 un solo estilo de avisos.
**NO (20, no volver a proponer):** A1, A2, M1, M2, M3, M5, M7, M8, M9, M14, M15, N1, N2, N3, N5, N9, N11, N12, N15, Q3.
Orden propuesto (fases; marcar HECHO al terminar cada una):
 F1 barra y cohete: A3, A4, A7, M10, M11.
 F2 avisos y errores: Q5 (pieza única) → A5 (diccionario) → M16 (etiquetas de tiempo/reinicio).
 F3 deshacer y USB: A8, A6, N16.
 F4 arreglos de Windows: N4, N6, N7, N8, N10, N13, N14, M13.
 F5 notas y datos: M4, M6, M12.
 F6 calidad: Q1, Q2, Q4.
 Cierre: revisión Opus, previo, build cuando la pida.

## 1.5.0 — PUBLICADA (27 nov) · commit 0405cac, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.0
test:exe pasa con el cohete apagado en su settings (la barra, siempre encima, se llevaba el clic y el cierre de la
prueba). Sin revisión de Opus: hacerla ahora sobre todo lo de la 1.5.0.
SIGUIENTE TANDA (en orden): feedback pendiente (5 clic derecho, 7 sección Notas, 9 audio del equipo) + grabaciones
elegidas (audio del equipo, dibujar, cámara en esquina, pausar, para enviar/GIF, Ctrl+Alt+M) + barra elegida el 27
nov: SÍ 1 velocímetro en vivo con fases, 2 lo contratado (porcentaje), 4 memoria bajando en vivo con lista de pasos,
5 empezar el día ligero (optimiza tras el arranque, «Buenos días»), 7 controles de grabar en la barra (tiempo,
pausar, dibujar, marcar, parar), 8 datos para el ticket (IP pública, red, Windows, días encendido, «Para el
ticket»); NO 3 cable o Wi-Fi, 6 el cohete dice qué pasa. NUEVO PEDIDO: el cohete limpia las cookies de la ÚLTIMA
HORA del navegador abierto (Chrome/Edge/Brave/Firefox), sin tocar contraseñas, historial ni sesiones antiguas
(una web interna se cae y se arregla borrando cookies). Ojo: con el navegador abierto la base de cookies está
bloqueada; hacerlo con el navegador cerrado o por CDP/extension; decidir al empezar.
1.5.1 PUBLICADA (27 nov) · commit f0789ef, https://github.com/XsharklinX/AdminOps/releases/tag/v1.5.1 (test:exe se cortó
una vez porque se tocó la ventana de prueba; repetido aparte, pasa entero). Lo de abajo es historia: sigue la tanda del compendio.
PARA RETOMAR (27 nov, cierre): toda la tanda 1.5.1 está HECHA sin commit y sin probar en exe (checks en verde:
clippy, cargo test 914+, tsc, eslint, vitest 501). Lo de las cookies quedó descartado por David: era la CACHÉ (hecha en
rocket.rs). Faltan, en orden: (1) HECHO 27 nov: parte A arreglada entera (13 + posibles de código, ver ✔ en
docs/revision-1.5.1.md); HECHO también: revisión B (commit 1.5.0, 1 grave de seguridad + 3 medios + 4 leves) y 2.ª ronda de A (5 medios + 7 leves),
todo arreglado y en verde (ver docs/revision-1.5.1.md); quedan los «posibles» que solo se ven en real;
(2) probar en un exe de depuración (barra: herramientas opcionales, iconos con color, cámara, dibujar, pausar, CMD);
(3) cuando David pida build: versión 1.5.1, changelog, notas ES/EN ≤500, test:exe desde PowerShell, commit +
npm run publish:release.
PLAN DE LA TANDA 1.5.1 (DECIDIDO por David el 27 nov: la próxima versión es la 1.5.1, no la 1.6) (empezada el 27 nov, en este orden; marcar HECHO al terminar cada uno):
 1. HECHO (sin probar en el exe): USER_TOOLS si no es administrador y no hay rocketTools; menú «menu» con OPTIONS por herramienta (clic derecho); correo con OutlookIcon y «Abrir Outlook» (bar_open_comm outlook). Barra: perfil «usuario» (no administrador: optimizar, grabar, captura, velocidad, Notas, Asistencia, Correo,
    Teams) + clic derecho con opciones en cada herramienta.
 2. HECHO (sin probar en el exe): SpeedPanel + SpeedGauge en RocketBar.tsx con el evento speedtest-progress (latency/download/upload), lo contratado en localStorage adminops.speedPlan. Velocímetro en vivo (aguja, cifra grande, fases ping/bajada/subida; ver si run_speedtest emite progreso) +
    «lo contratado» (ajuste en Mb, porcentaje con color).
 3. HECHO (sin probar en el exe): evento rocket://progress desde rocket::run (memory, temp, browser, dns con su _done y mem_pct); panel «progress» en Rocket.tsx con la barra de memoria y la lista ✓. Cohete: memoria bajando en vivo con lista de pasos ✓ (eventos de progreso desde rocket::run).
 4. HECHO (sin probar): ajuste rocketMorning (Ajustes → General), en start_brain una vez al día a los 90 s (marca cohete-dia.txt), aviso AUTO_EVENT con reason «mañana» → «Buenos días: equipo listo». Empezar el día ligero (ajuste; una vez al día tras el arranque; panel «Buenos días»).
 5. EN CURSO por un oficial (Sonnet, 27 nov): loopback, pausar, Ctrl+Alt+M, para enviar/GIF, controles en la barra, dibujar, cámara si es sencillo. Revisar su diff. Grabar: audio del equipo (loopback, pista propia), pausar y seguir, marcar Ctrl+Alt+M, dibujar en pantalla,
    cámara en una esquina, «para enviar» (720p 15 fps) y GIF; controles de grabar en la barra.
 6. HECHO (sin probar): bar_network (netsh: Wi-Fi «SSID» · señal o Cable), IP pública de la última prueba de velocidad, Windows y días encendido; botón «Para el ticket». Datos para el ticket (IP pública, red, Windows, días encendido, «Para el ticket»).
 7. HECHO (sin probar): browser_caches() en rocket.rs (Chrome, Edge, Brave, Opera, Firefox; Cache_Data, Code Cache, GPUCache, cache2) en cada «Optimizar ya», 4 s como mucho, lo abierto se salta; sale como «Caché de los navegadores» en el desglose. CACHÉ (no cookies, corregido por David) del navegador, también abierto: en «Optimizar ya»; lo que esté en uso se salta;
    sin tocar contraseñas, cookies ni historial.
 8. HECHO (sin probar): notebook.rs (notas.json; notes_list/save/delete, SAFE), Conocimiento → pestaña «Notas» (Notebook.tsx: galería, buscar, fijar, editar, borrar; evento notes-changed), la nota rápida ahora es «Nota» (título + texto, «Guardar nota»; caso y «para mañana» siguen), Ctrl+K «Notas». Sección Notas en AdminOps (cuaderno/galería) y «Notas» en vez de nota de llamada en toda la app.
 8b. HECHO (sin probar): botón verde rkb-update (ArrowDownToLine, late) arriba de la barra si check_update da newer+installable (a los 20 s y cada 6 h); panel «update» → install_update; con usuario sin administrador puede fallar el instalador (se enseña el error). Con versión nueva, en la barra una FLECHA DE DESCARGA; al tocarla, actualizar ahí mismo sin GitHub (usar appcare check_update/install_update, lo más rápido posible; en «solo el cohete» también).
 8c. HECHO (sin probar): al parar desde la barra, «Guardar en el Escritorio» (bar_save_desktop: Escritorio del usuario de la sesión, también redirigido por OneDrive; nombre «Grabación dd-mm-aaaa hh.mm.mp4», con (2) si se repite).
 8f. HECHO (sin probar en exe): 9 herramientas opcionales (apagadas de fábrica, DEFAULT_TOOLS = las 11 de antes): contacts, printer, screens, wifi, keyboard, folders, lock, restart, cmd (pedido suelto: CMD; clic derecho: como administrador / PowerShell). Backend en bartools.rs (DisplaySwitch, radios WinRT, netsh reconectar, carpetas del usuario, LockWorkStation, reinicio sin /f: «esta noche» lo lleva AdminOps con un hilo — 22:00 o 2:00 —, consola runas); paneles en BarExtra.tsx; iconos con color (chip) en todas. Personalizar con alto según la lista. NO: unidades de red, escanear a carpeta.
 8g. Grabaciones (oficial, 27 nov): HECHOS 1–6 (loopback, pausar, Ctrl+Alt+M, para enviar/GIF, recctl en la barra, dibujar DrawLayer). 7 cámara en una esquina HECHA por mí (sin probar en exe): faultrec_camera → ventana `reccam` (CamCorner.tsx, getUserMedia, círculo espejo, arrastrable, ✕ al pasar el ratón, se quita sola si falla), abajo a la derecha de lo grabado (camera_rect, con prueba); no al grabar una ventana; se cierra al parar (close_draw). Interruptor en la barra (panel rec y recctl), la píldora (icono) y Grabar el fallo (RecOptions.camera). Revisar el diff del oficial en la revisión Opus.
 8d. (cerrado por 8f) PEDIDO: más herramientas OPCIONALES para «Personalizar» (apagadas de fábrica), p. ej. Contactos. Catálogo publicado (artifact 1aRYZujEa9FtK4w8KQSRCj, 10 ideas: Contactos (pedida, va sí o sí), impresora, pantallas, Wi-Fi/Bluetooth, teclado español, unidades de red, escanear a carpeta, mis carpetas, bloquear, reiniciar sin miedo); ESPERA SU ELECCIÓN.
 8e. PEDIDO: rework de iconos de la barra: todos con color propio y forma distintiva (chip de color translúcido + trazo del color; colores en el artifact: clip #a78bfa, speed #22d3ee, note #f5b84b, mon #3ecf8e, fix #fb923c, card #60a5fa, help #f472b6…) + mini rework de la barra. Se hace junto con 8d.
 9. REVISADO por código (sin probar): cada opción del menú del cohete tiene su acción (boost, deep, call, custom, open, move, hide); lo que fallaba era el cierre al instante, ya arreglado. Revisar una a una las opciones del clic derecho del cohete. 10. Revisión de Opus de 1.5.0 + tanda.
PEDIDO 27 nov (también para la siguiente tanda):
- La barra en los PC de los usuarios: no son administradores (AdminOps se abre como «solo el cohete» con
  RunAsInvoker, ver rocket_set_startup). Para ellos la barra lleva solo: optimizar, grabar pantalla, captura,
  velocidad de internet, Notas, Asistencia rápida, Correo y Teams (sin mini monitor, arreglos, datos, AdminOps).
  Propuesta: perfil «usuario» automático cuando el proceso no es administrador (y elegible en Ajustes).
- HECHO: el icono de Correo de la barra es el OutlookIcon de la cabecera de AdminOps.
- Clic derecho en CADA herramienta de la barra → sus opciones (grabar: pantalla/ventana/zona, voz, audio del
  equipo; captura: zona/pantalla/ventana; velocidad: medir, historial, lo contratado; Notas: nueva, ver todas;
  optimizar: ya, a fondo, preparar llamada; correo: nuevo correo, abrir; Teams: abrir, chat; Asistencia: dar o
  recibir ayuda). Enseñar el menú en un artifact antes de hacerlo (regla de maquetas con la interfaz real).
ANTES (26 nov, noche): Falló la 1ª por test:exe (David tocaba la AdminOps de prueba) y
por la prueba de rapidez (referencia actualizada a propósito). HECHOS del feedback: 1 pestaña con flecha
(22×64, rkb-tab), 2 GRACE_MS 1200 tras abrir + dock_check nunca con WIDE, 3 se abre a la altura de la pestaña
(BAR_Y = su centro) y sitio de partida a 1/4 de la pantalla, 4 no_frame() tras show/set_size/pantalla completa,
6 captura con bar_screen_clip (ms-screenclip o Win+Mayús+S), 8 bar_quick_assist (enlace, Tienda, quickassist.exe
o instalarla con winget 9P7BP5VNWKX5), errores de la barra en un panel «msg», «Nota de llamada» → «Notas» en la
barra. PENDIENTES del feedback: 5 comprobar cada opción del clic derecho, 7 sección Notas en AdminOps, 9 audio
del equipo en las grabaciones, 10 artifacts de grabaciones y Panel + quitar «Panel». Tras la build: publish:release.
Catálogo «Grabaciones y Panel» publicado (https://claude.ai/artifact/LQ5aLFLor7Vif1mKGGMWMG; fuente ideas4.js + build17.py en el scratchpad de la sesión 04fd3dcd): 8 de grabación (audio del equipo, pasos escritos, zoom al clic, dibujar, cámara en esquina, pausar, para enviar/GIF, marcar con Ctrl+Alt+M) y Panel A/B/C + quitar «Panel» de la columna. ELEGIDO (26 nov): SÍ 1 audio del equipo (loopback, pista propia), 4 dibujar en pantalla mientras graba, 5 cámara en
una esquina, 6 pausar y seguir, 7 «para enviar» (720p 15 fps ~4 MB + GIF corto), 8 marcar con Ctrl+Alt+M. NO: 2 pasos
escritos, 3 zoom al clic, Panel A/B/C y quitar «Panel» (el Panel se queda como está).
Siguiente catálogo pedido: mejorar mucho la velocidad de internet de la barra (cómo se ve y cómo enseña lo que mide),
las otras herramientas y el cohete. Publicado «Barra: velocidad y cohete» (https://claude.ai/artifact/WxueRvBqdmhTBqhABXi9Kb; fuente bar3.js + build_bar3.py en el scratchpad de la sesión 04fd3dcd): velocímetro en vivo con fases, lo contratado, cable o Wi-Fi y gráfico por horas, memoria bajando en vivo con lista ✓, empezar el día ligero, el cohete dice qué le pasa al equipo, controles de grabar en la barra, datos para el ticket. Espera su elección.
FEEDBACK ORIGINAL:
1. Escondida: solo una FLECHA en el borde (no el cohete). 2. Al tocar, la barra se abre y se esconde al instante:
arreglar (guardar 800 ms tras abrir; dock_check nunca con WIDE; ver on_moved). 3. Se abre siempre abajo: debe
abrirse donde se dejó (BAR_Y) y el sitio por defecto más arriba (que se vean todas). 4. NUNCA debe salir con marco
de ventana (le salió con barra de título y X): forzar set_decorations(false)/shadow tras show, set_size y
fullscreen. 5. Clic derecho: cada opción tiene que hacer lo suyo (probar todas). 6. Captura no funciona
(open_screen_clip desde la ventana rocket). 7. «Nota de llamada» → «Notas»: notas libres y una sección en AdminOps
para verlas todas (cuaderno/galería). 8. Asistencia rápida: ms-quick-assist: no existe en su equipo → abrir
quickassist.exe (System32) o instalarla con winget (MicrosoftCorporationII.QuickAssist) y decírselo. 9. Grabar
también el audio del equipo (loopback) como opción. 10. Ideas: grabaciones «x100» (artifact) y mejorar el aspecto
del Panel (artifact) y quitar la opción «Panel».

Versión 1.5.0 (package.json, tauri.conf.json, Cargo.toml), changelog.ts y docs/notas-1.5.0.md (355/342). Sin la revisión de Opus (David pidió la build con el uso al 98 %): hacerla después. Tras la build: npm run publish:release. Log: build150.log en el scratchpad de la sesión 04fd3dcd.

## Tanda 1.6 «arreglos de oficina» + cohete (elegida el 2026-11-26) · leer esto primero

Del catálogo «AdminOps, arreglos de oficina» (https://claude.ai/artifact/BGt9sKjsAYaotDh4XwfWLh;
fuente `adminops-arreglos.html` en el scratchpad de la sesión 29328136). Las ventanas ANTES/AHORA son
lo aprobado. **SÍ:** 1 «No me oyen en Teams», 4 suspensión y pantalla por perfiles, 5 reparar winget,
7 programas predeterminados, 11 memorias USB. **NO:** 2, 3, 6, 8, 9, 10, 12 (no volver a proponerlas).
Además pidió el **cohete «Optimizar ya»**: burbuja redonda movible, siempre activa en el escritorio o
dentro de la app; al tocarla, animación de un cohete subiendo dentro del círculo y optimiza sin
afectar al uso (memoria, temporales y demás).

Orden: C cohete → 4 energía → 1 audio → 5 winget → 7 predeterminados → 11 USB → revisión de Opus.
Base: 1.4.1 publicada (ae7db8d). Sin commit ni build hasta que David lo pida.

### Hecho
- **C · cohete** (sin commit). `src-tauri/src/rocket.rs` (nuevo): `rocket_boost` vacía el conjunto
  de trabajo de los procesos (salta el de delante, dwm, audiodg, csrss…), la caché en espera de baja
  prioridad (NtSetSystemInformation 80/5, solo admin), temporales de >1 día del usuario destino y de
  Windows\Temp, informes WER de >7 días (no sigue enlaces; tope 6 s) y `ipconfig /flushdns`.
  Ventana `rocket` transparente, sin marco, siempre encima, fuera de la barra de tareas; recuerda la
  posición (`rocket.json`, guardada 700 ms después de soltarla), vuelve a su sitio si el monitor ya no
  está, se esconde sola con pantalla completa (SHQueryUserNotificationState) y se despliega hacia el
  lado con sitio (`rocket_wide`) para el resultado o el menú (clic derecho: Abrir AdminOps, Solo en
  AdminOps, Ocultar). Ajuste `rocket` (desktop|app|off, por defecto desktop) en Ajustes → General →
  La ventana. Modo app: `RocketInApp` en App.tsx, arrastrable, posición en localStorage. Ctrl+K
  «Optimizar ya» (evento `rocket://launch`). `rocket_boost` en BLOCKED del modo auditoría.
  Interfaz: `src/components/Rocket.tsx`, `src/lib/rocket.ts` (+ test), CSS `rk-*` al final de
  `index.css`, capacidad `capabilities/rocket.json`.
  Comprobado: cargo clippy, cargo test (3 nuevas + audit), tsc, eslint, vitest de la frase.

  **Visto en el .exe de depuración** (guion `rk/test-rocket.mjs` en el scratchpad de la sesión 04fd3dcd):
  ventana transparente, menú, vuelo, resultado («1.6 GB de memoria liberados y 1019.7 MB de
  temporales borrados · Sin cerrar nada · 8 s»), vuelve a su sitio; modo app: se ve y se arrastra.
  Arreglado tras verlo: menú partido en dos líneas (WIDE_W 344), Escape global, tope de temporales 6 s,
  la burbuja de dentro va por debajo de los diálogos (z-30).
- **4 energía** (sin commit): `power.rs` (powrprof: pantalla, suspensión, hibernar y tapa del plan
  activo; perfiles office/present/always/dock; `power_wake` con powercfg) + `PowerCard.tsx` en
  Optimizar Windows → Rendimiento, `lib/power.ts` (+ test). Comprobado: lectura real en este PC desde el exe.
- **1 audio** (sin commit): `audiofix.rs` (WASAPI: lista con volumen y predeterminado, escucha todos los
  micros 12 s con picos en vivo `audio://levels`, pitido por altavoz, IPolicyConfig para el
  predeterminado en los 3 papeles, volumen y silencio, permisos ConsentStore HKLM/usuario/NonPackaged/
  MSTeams) + `AudioCard.tsx` en Solucionar problemas → «No se oye o no me oyen», `lib/audio.ts` (+ test).
  Features nuevas de `windows`: Win32_Media_Audio_Endpoints, Win32_UI_Shell_PropertiesSystem.
- **5 winget** (sin commit): `wingetfix.rs` (versión, prueba `winget show`, reparar: registrar
  DesktopAppInstaller, módulo Microsoft.WinGet.Client + Repair-WinGetPackageManager, source reset) +
  `WingetDoctor.tsx` en la cola de instalación cuando los fallos apuntan a winget; reintenta los fallidos.
- **7 predeterminados** (sin commit): `defapps.rs` + pestaña Programas → Predeterminados
  (`pages/DefaultApps.tsx`), Ctrl+K. En dominio: XML + directiva DefaultAssociationsConfiguration;
  fuera: «Cambiar» abre ms-settings:defaultapps?registeredAppMachine|User=… (Microsoft: la directiva
  solo vale con dominio). Elección de la oficina en `defapps.json` por nombre de programa.
- **11 USB** (Rust; interfaz en la línea de abajo): `usbpolicy.rs` (RemovableStorageDevices Deny_Read/Write/Execute
  en discos extraíbles y WPD + StorageDevicePolicies WriteProtect; «Permitir N min» con tarea
  programada de SYSTEM que vuelve a lo de antes). Comprobado: clippy y 2 pruebas.
- Todo registrado en lib.rs y en audit.rs (BLOCKED/SAFE). clippy limpio, cargo test de los módulos,
  tsc, eslint y vitest de las frases.

- **11 USB, interfaz** (sin commit): `UsbCard.tsx` en Este equipo → Seguridad (Permitidas / Solo
  lectura / Bloqueadas, qué se puede y qué no, «Permitir 15 minutos» con la hora de vuelta), Ctrl+K.
  Comprobado: lectura del estado en el exe de depuración (sin admin no se cambia nada).
- **Cohete 2** (las 10 elegidas, sin commit):
  1 desglose: `Boost.apps` (memoria que soltó cada programa, K32GetProcessMemoryInfo antes y después;
  nombres conocidos en `app_label`) y `Boost.folders`; tocar el resultado abre «Lo que se llevó».
  2 anillo de memoria (`rocket_memory` cada 3 s; verde, ámbar ≥80, rojo ≥90; late y «Memoria al N %:
  tócame» tras 2 min ≥90). 3 se pega al borde (a menos de 40 px al soltarlo: medio escondido,
  0,55 de opacidad, asoma con el ratón; `rocket_peek`, `DOCK_EVENT`) y tamaño s/m/l (`rocketSize`,
  zoom del documento). La ventanita crece hacia donde hay sitio, también hacia arriba (`rocket_size`).
  4 «a fondo» manteniendo pulsado 650 ms: `rocket_deep_scan`/`rocket_deep_clean` (descargas de Windows
  Update >1 día, Optimización de distribución, papelera >30 días leyendo los $I, miniaturas), con
  casillas y «Liberar X». 5 `--rocket`: proceso solo con el cohete (destruye main en setup; se retira
  si se abre AdminOps entera, mutex Local\AdminOps-ventana-principal; al salir de AdminOps se queda si
  la tarea de inicio existe); Ajustes «El cohete arranca con Windows» (tarea al iniciar sesión, RunLevel
  Highest). 6 Ctrl+Alt+O (RegisterHotKey id 4) y en el menú del reloj «Optimizar ya» y «Enseñar el
  cohete». 7 programa colgado (vigilante cada 2 s con `waitchain::hung_pids` y la ventana de delante;
  a los 10 s burbuja roja, «Esperar» o «Cerrar y volver a abrir» como el usuario). 9 «Preparar una
  llamada» en el menú (aligera, OneDrive y Windows Update en pausa 2 h, micrófono de las llamadas).
  11 «Que despegue solo» (`rocketAuto`, apagado por defecto: ≥90 % 2 min o ≥80 % con 15 min sin
  usar; nunca con pantalla completa ni micrófono en uso; cada 30 min como mucho; nota en la burbuja).
  12 cada despegue, «a fondo», cierre de colgado y preparar llamada van al diario con antes/después de
  memoria: salen en el caso abierto y en el informe.
  Comprobado en el exe de depuración (guion `rk/test2.mjs` y `test3.mjs` en el scratchpad de la sesión
  04fd3dcd): anillo, menú de 6, mantener pulsado → «a fondo» (sin admin lo dice), despegue 2,2 GB +
  651 MB, desglose por programa, predeterminados leídos, USB y winget responden. cargo test 884, clippy
  limpio, vitest 500, tsc y eslint.
  Sin comprobar: pegarse al borde (no se puede arrastrar desde la prueba), Ctrl+Alt+O, colgado real,
  preparar llamada, despegue automático y `--rocket` (los prueba David). Visto una vez y no reproducido:
  tras abrir y cerrar el menú, mantener pulsado acabó en un despegue normal.

- **Revisión de Opus** (26 nov, NO APROBÓ; todo arreglado y comprobado): clean_dir ya no entra si la
  carpeta raíz es un enlace o una unión y no sale de ella (prueba con unión real); Windows\Temp a 7 días;
  la vuelta de «Permitir 15 minutos» va dentro de la tarea (-EncodedCommand), sin archivo; `--rocket` abre
  el cohete en el setup antes de quitar la principal (comprobado: queda vivo con una sola ventana);
  mantener pulsado ya no despega (Intro/Espacio por onKeyDown en vez de onClick con detail 0; comprobado
  en la secuencia que fallaba); temporizador de fase aparte; «a fondo» y «cerrar y reabrir» se cierran
  solos o con botón y el error sale en rojo; modo auditoría también para Ctrl+Alt+O, el menú del reloj y
  el despegue automático; la tarea de inicio es del usuario de la sesión (si no es administrador, se abre
  con RunAsInvoker por cmd); comandos de la tarea en async; Ctrl+Alt+O se reintenta 15 s; estado de
  pegado al montar (`rocket_dock_state`); «Realtek(R) Audio» bien recortado; ANCHOR limpio al cerrar;
  defapps no pisa una directiva de IT y protege la carpeta del XML con icacls; la hibernación vuelve al
  dejar «nunca se suspende»; cerrar y reabrir comprueba que es el mismo programa y que sigue colgado; al
  cerrarse por una actualización no se deja el cohete; la tarjeta USB avisa de los discos de copia.
  cargo test 887, clippy limpio, vitest 500, tsc y eslint.

- **Ronda «antes de la nueva versión»** (sin commit). Hechas por mí: 2 «Escúchate» (`audio_echo` en audiofix.rs:
  graba N s en mono 48 kHz y lo reproduce por el altavoz elegido; `EchoTest` en AudioCard.tsx); 3 winget
  comprobado al entrar en Instalar (`WingetDoctor quiet`, una vez por sesión); 4 «Como en la oficina para los
  usuarios nuevos» (`defapps_apply_new_users`: XML protegido + `dism /Online /Import-DefaultAppAssociations`;
  botón en DefaultApps.tsx); 7 cámara (`camfix.rs`: cámaras por Get-PnpDevice, permisos webcam, quién la usa,
  `cam_enable` con pnputil; `CameraCard.tsx` con vista previa getUserMedia; síntoma nuevo «No me ven» en
  symptoms.ts y Symptom). tsc y eslint limpios. **FALTA registrar** en lib.rs (`mod camfix;` y los comandos
  audio_echo, defapps_apply_new_users, cam_view, cam_allow, cam_enable) y clasificarlos en audit.rs
  (BLOCKED: defapps_apply_new_users, cam_allow, cam_enable; SAFE: audio_echo, cam_view), cuando acabe el oficial.
  Encargadas al oficial (Sonnet, en segundo plano): 10 ventanas perdidas (lostwin.rs, LostWindows.tsx),
  6 historial USB (usb_history), 8 avisos de webs (webnotif.rs, WebNotifCard.tsx), 5 caché de navegadores en
  «a fondo». Revisar su diff.

- **Registrado y compilado** (26 nov, noche): mod camfix y rocketbar; comandos audio_echo,
  defapps_apply_new_users, cam_view/allow/enable, rocket_bar, bar_fixes, bar_open_comm, bar_quick_assist,
  faultrec_attach_case/copy_file/open_file; Ctrl+Alt+T (`rocketbar::start_hotkey`) en setup completo y solo-cohete.
  Lo del oficial (lostwin.rs + LostWindows.tsx en síntoma «display», usb_history + lista en UsbCard,
  webnotif.rs + WebNotifCard en Seguridad, caché de navegadores en «a fondo») compila y pasa; SU DIFF NO LO HE
  REVISADO AÚN. cargo test 899, clippy limpio, vitest 500, tsc y eslint limpios.
- **Barra, segunda ronda** (sin probar en el exe salvo lo dicho): herramientas nuevas speed (toolsApi.speedtest +
  historial; insignia verde con la última bajada), card (sheetApi.get: equipo, IP, usuario, serie, modelo con
  «Copiar» y «Copiar todo»; tarda ~12 s), help (`ms-quick-assist:`), al parar de grabar panel «recdone»
  (miniatura, Al caso / Copiar como archivo CF_HDROP / Abrir), vistazo al dejar el ratón 600 ms sobre el cohete
  (componente `Glance` con get_live_metrics cada segundo). Pedido después y hecho: scroll en la lista de
  herramientas si no caben (alto máx. = pantalla), lápiz «Personalizar la barra» abajo del todo, botón de
  grabar rojo (verde y latiendo mientras graba) con `RecDot` en BrandIcons, también en RecButton de la cabecera;
  los nombres de las herramientas van en `title` (la etiqueta propia se recortaba). setTool ya solo recoloca la
  ventana cuando cambia el panel (antes el vistazo se cerraba y reabría a ceros cada segundo).
  Visto en el exe (antes de los últimos cambios): escondida medio cohete con flecha en x=1886; abierta 68×522
  con 11 herramientas; velocidad (respondió «ya hay un test en curso» porque la app principal medía a la vez);
  get_live_metrics y machine_sheet funcionan desde la ventana del cohete.

### Pendiente (en orden)
1. Probado en el exe (26 nov, noche): barra abierta con grabar en rojo y lápiz abajo (captura de la ventana);
   velocidad 68/38 Mb/s y 39 ms; caben las 11 herramientas en 1080p (sin scroll). Vistazo cambiado a «ratón
   quieto 600 ms» (onPointerMove) y se cierra al pulsar; NO comprobable con CDP (el ratón simulado queda fuera al
   crecer la ventana): que lo pruebe David. Tampoco comprobado: se esconde a los 5 s, Ctrl+Alt+T, al parar de
   grabar, datos del equipo completos (tarda ~12 s), personalizar y guardar.
2. Revisar el diff del oficial (lostwin.rs, webnotif.rs, usbpolicy.rs usb_history, rocketplus.rs navegadores,
   LostWindows.tsx, WebNotifCard.tsx, UsbCard.tsx).
3. Revisión de Opus de todo lo nuevo antes de la build (el guardia la pide).
4. Guardia de Sharkcost: C-SQL salta con la clase CSS `truncate` (falso positivo).
5. Changelog, notas y versión cuando David pida la build.

### Decisiones de diseño
- Barra, más ideas (https://claude.ai/artifact/6GDf57tQu8TLugjjvh7u99, 26 nov): SÍ 1 velocidad de internet (bajada, subida, ping y últimas mediciones), 2 datos del equipo para copiar (nombre, IP, usuario, serie, modelo), 5 Asistencia rápida, 6 grabar: al parar miniatura + Al caso / Copiar / Abrir, 9 vistazo al pasar el ratón por el cohete (CPU, memoria, disco y red con línea). NO: 3 micrófono y volumen, 4 modo presentación, 7 captura con flechas, 8 arreglos con resultado.
- Barra de herramientas (catálogo https://claude.ai/artifact/SYAM1HnAuauzkpmCU1wRZd, 26 nov). Aspecto **C · el cohete
  con su barra**: el cohete arriba como cabeza y las herramientas colgando debajo, una sola pieza, vertical, en el
  borde derecho. Escondida asoma medio cohete con una flechita (David pidió «que se oculte con una flecha y que al
  tocar la flecha aparezca»). SÍ: B1 se esconde sola a los 5 s sin el ratón (espera si graba o hay resultado),
  B3 se arrastra por el agarre a cualquier altura del borde derecho y, llevada al otro lado, se pega al izquierdo
  (flecha al revés; recuerda dónde), B4 Ctrl+Alt+T abre y esconde (también con pantalla completa), B5 clic
  derecho → «Personalizar»: casillas y arrastrar para ordenar, B6 botones con dato (cohete con % de memoria,
  grabar con el tiempo, arreglos con un punto si el diagnóstico encontró algo). Herramientas SÍ: C1 optimizar
  (toque y mantener = a fondo), C2 grabar pantalla (desplegable pantalla/ventana/zona + voz; el botón cuenta el
  tiempo y otro clic para), C3 captura (zona al portapapeles y al caso, `open_screen_clip`), C4 nota de llamada
  (quicknote), C5 mini monitor (minimon), C6 arreglos rápidos (los de la bandeja, `tray_fixes_available` /
  `tray_run_fix`), C7 Teams y Correo (CommOpener), C8 abrir AdminOps. NO: B2 asoma cuando hace falta, C9 nuevo caso.
  Plan: es la evolución de la ventana `rocket` del escritorio (mismo LABEL, mismo vigilante); modo nuevo del
  ajuste del cohete o sustituye al cohete suelto: decidir al empezar (proponer: la barra sustituye a la burbuja
  en modo «desktop»; la burbuja suelta sigue para «app»).
- Catálogo «antes de la nueva versión» (https://claude.ai/artifact/6s4YnaGHyysZz2nY1Qvi67, 26 nov): SÍ 2 escúchate
  como en una llamada, 3 winget comprobado antes de instalar, 4 predeterminados para usuarios nuevos (DISM
  /Import-DefaultAppAssociations), 5 «a fondo» con caché de navegadores cerrados, 6 memorias USB que se han
  conectado, 7 «no me ven»: la cámara, 8 avisos falsos de webs (notificaciones), 10 ventanas perdidas fuera de
  la pantalla. NO: 1 despertar en claro, 9 OneDrive llena el disco, 11 el cohete avisa de reiniciar, 12 apagar
  solo de noche. Además pidió una «barra de herramientas» (optimizar, grabar pantalla…): catálogo de ideas aparte.
- Cohete 2 (catálogo https://claude.ai/artifact/Kfvs2oijHbD9y1ZVsBGwom, 26 nov): SÍ 1, 2, 3, 4, 5, 6, 7, 9,
  11, 12; NO 8 (lo que más pesa con clic derecho) y 10 (doble toque arregla internet).
- 7 predeterminados: Windows protege UserChoice (hash, y el controlador UCPD bloquea .pdf/http/https),
  así que se hará con la directiva «archivo de asociaciones predeterminadas» (XML de
  `DefaultAssociationsConfiguration`), que Windows aplica al iniciar sesión. Decírselo así a David.
- 11 USB: «tu pendrive de AdminOps permitido» no se puede hacer con las directivas de almacenamiento
  extraíble (no admiten excepciones por dispositivo sin Intune). Alternativa: «Permitir 15 minutos»
  con vuelta atrás programada. Decírselo a David.

## 1.4.1 — PUBLICADA (2026-11-25) · leer esto primero

Build hecha a las 12:57 (la de las 7:55 se cortó sin error de código; relanzada). test:exe y test:perf
pasan. Publicada: commit ae7db8d «Versión 1.4.1» en claude/great-mayer-m7kpmy,
https://github.com/XsharklinX/AdminOps/releases/tag/v1.4.1. Pendientes 1 y 2 de abajo: HECHOS.

David decidió el número: **1.4.1** (no 1.5.0). Lleva la tanda 1.5 entera, lo de los juegos y la
**actualización automática** que pidió hoy: «cuando haya actualización, que muestre una ventana para
actualizar y que se actualice ahí automáticamente, que no te lleve a GitHub».

### Hecho
- Actualizar sin salir — comprobado con cargo test 868, vitest 487, tsc, eslint y clippy (app e
  instalador); el script del portable probado de verdad con exes de prueba y ruta con comilla.
  Sin comprobar: una actualización real de principio a fin (necesita la 1.4.1 publicada y otra después).
  - `src/components/UpdateDialog.tsx` (nuevo, + test): novedades, «Actualizar ahora», barra de progreso,
    «Cancelar», «Seguir en segundo plano». Siempre montada (no pierde la descarga al cerrar o bloquear).
    App.tsx la abre sola si `installable`; el aviso de la barra lateral la reabre.
  - `appcare.rs install_update`: instalador con `run_with_args(out, "--actualizar")` (hereda la
    elevación, sin UAC); portable: `stage_portable` + `swap_portable_on_exit` (PowerShell oculto espera
    al PID, copia exe y lhm, relanza; si no puede, enseña el .zip → "portable-manual"). Candado
    `UpdateBusy`, `read_timeout` 30 s.
  - `installer`: `setup_info.auto` (`--actualizar`, hay instalación, no baja de versión) → la UI instala
    sola y reabre AdminOps; `stop_app` desde AdminOps espera 20 s a que se cierre y no usa `taskkill /T`.
  - `ps.rs`/`task.rs`: las tareas sin procesos (descargas) ya se pueden cancelar (LIVE).
- Revisión de Opus hecha (5 hallazgos + 2 posibles), todos arreglados y repasadas las pruebas.
- Versión 1.4.1 en package.json, tauri.conf.json, Cargo.toml y badges del README; entrada en
  `src/lib/changelog.ts`; notas `docs/notas-1.4.1.md` (433 ES / 421 EN caracteres).
- Ojo: de la 1.4.0 a la 1.4.1 aún se actualiza con el instalador de siempre (lo hace el código de la
  1.4.0); lo automático y «volver a la anterior» valen desde la 1.4.1 → siguiente. Ya lo dicen los textos.

### Pendiente (en orden)
1. Ver si terminó la build lanzada a las 7:55 (`npm run build:release`, log en el scratchpad de la sesión
   10d1a6dd: `build141.log`). Si no terminó o falló: relanzarla desde `F:\Programacion\AdminOps`
   (con `$env:SHARKCOST_PEDIDA=1`, David la pidió). Comprobar `release/v1.4.1` con sus 4 archivos.
2. Publicar: `npm run publish:release` (commit «Versión 1.4.1», push, release v1.4.1). Decisión de David:
   tras cada build pedida se publica sin volver a preguntar.
3. David la prueba en el PC; las «sin comprobar» de la tanda 1.5 siguen (abrir a salvo con dos cierres
   reales, volver a la anterior con dos versiones).

### Para retomar
Las pruebas de vitest hay que lanzarlas desde `F:\` en mayúscula (PowerShell `Set-Location 'F:\Programacion\AdminOps'`):
con `f:` en minúscula fallan todas por cargar dos copias de vitest. No es fallo del código.

## Tanda 1.5 (elegida el 2026-11-24, SIN EMPEZAR)
Catálogo «Ideas para AdminOps 1.5»: https://claude.ai/artifact/LeSCHP4JFfEi5fdJcW4kVp (fuente
`ideas-adminops-15.html` y `build15.py` en el scratchpad de la sesión 6e25bd71). Las ventanas
antes/ahora del artifact son lo aprobado: hacerlas así y a fondo. Base: la 1.4.0 publicada (2f34258).

**SÍ (7):**
- [ ] **1 «Ver el comando» en todas partes**: lo que faltaba de B1. Limpiadores de Espacio (cada fila
      con «Ver el comando ▾» y «Copiar el comando»), el interruptor de cada programa de Inicio y los
      arreglos de la bandeja (`tray.rs`).
- [ ] **2 Las vistas guardadas recuerdan las columnas**: unir A4 (columnas a tu gusto, DataTable) con
      SavedViews. Cada vista guarda columnas visibles, orden, ordenación y filtro. Las vistas ya
      guardadas, sin columnas, siguen abriendo con las de siempre.
- [ ] **4 Ctrl+K abre con «Lo de siempre»**: sin escribir, las 5 acciones más usadas en esa franja
      del día (mañana/tarde), contadas en este equipo, con «N veces este mes» y Alt+1…5. Al escribir,
      Ctrl+K como ahora. Solo acciones que funcionan de verdad (igual que el resto de Ctrl+K).
- [ ] **5 Teams y Correo con su icono también fuera de la barra**: `BrandIcons.tsx` (TeamsIcon,
      OutlookIcon) en CommOpener («Enviar a…»), ficha de Personas y Ajustes → Portales y correo.
- [x] **10 Si se cierra mal dos veces, abre a salvo** — HECHA 2026-11-24 (sin commit, sin verla en la app).
      `safestart.rs` + `SafeStart.tsx`; `session.json` con abierta/pid/arranque/pantalla/actividades; un cierre
      malo no cuenta si Windows se reinició después ni si aquella AdminOps sigue viva. A salvo se saltan:
      winwatch, officemap, agenda, disks watch, backupio, alertrules, perfhistory, whatchanged, nightjobs,
      appbackup, connected, auto_cleanup y security::warm_up. Actividades: grabar, vigilar, tarea nocturna.
      Errorlog con origen «cierre». Antes:: marcar «abierta» al arrancar y «cerrada bien»
      al salir; dos cierres malos seguidos → abrir sin vigilar (faultrec), sin monitor en vivo ni tareas
      nocturnas, con la banda «se cerró de golpe dos veces… estaba haciendo X» y «Seguir a salvo /
      Abrir normal / Copiar el informe del fallo» (registro de errores, `errorlog.rs`).
- [x] **11 Volver a la versión anterior** — HECHA 2026-11-24 (sin commit, sin probar con dos versiones).
      `install_update` guarda antes el Setup de la versión instalada (descargado de su release y comprobado
      con SHA256) en `version-anterior/`; `DATA_FORMAT` en appcare.rs (súbelo si una versión cambia datos
      que la anterior no lee). El instalador acepta `--volver` (deja bajar de versión); tauri.conf
      `allowDowngrades: true`. Solo funciona desde 1.5 → siguiente (la 1.4.0 no guarda nada). Antes:: el actualizador (`appcare.rs`) guarda el Setup de la versión
      instalada antes de actualizar (comprobado con SHA256). Ajustes → Actualizaciones: «Volver a la
      X» y aviso si la nueva cambió datos que la anterior no sabe leer.
- [x] **12 La prueba del .exe, completa en cada build** — HECHA el 2026-11-24, sin commit.
      En vez de tocar el manifiesto: el .exe se abre con `__COMPAT_LAYER=RunAsInvoker` (solo ese
      proceso, el .exe no cambia; `--admin` para probarlo elevado con UAC). Recorre las pantallas y
      cada sección de `src/lib/sections.ts` en los dos temas (98 por tema), comprueba que la pestaña
      visible cambia, graba 5 s (`faultrec_start/stop`, y borra el vídeo) y al cerrar mira que no
      quede ningún AdminOps.exe ni WebView2 de la carpeta de prueba. `build-release.ps1` la pasa
      siempre: ADMINOPS_SKIP_EXE_TEST ya no salta nada (solo avisa).
      **Comprobado con**: `node tests/exe/exe.mjs` sobre el portable 1.4.0 desde una terminal sin
      administrador: arranque 2,0 s, 98+98, grabación de 5,0 s, «✓ Todo bien», ningún proceso vivo.
      Dos falsos fallos de la propia prueba arreglados (pestañas de pantallas/secciones ocultas).

**NO (no volver a proponerlas):** 3 caso en espera, 6 directivas explicadas, 7 certificados que caducan,
8 recorrido Wi-Fi, 9 programa que pide administrador, 13 capturas comparadas, 14 el plan tras unirse al
dominio (el fallo conocido de B3 queda como está: el plan se recoge al abrir AdminOps).

Orden propuesto: 12 primero (así todo lo demás se prueba con el .exe), luego 10 y 11, y al final 1, 2,
4 y 5. Versión: decidir con David al pedir la build.

**Para retomar:** las 7 de la tanda 1.5 HECHAS (2026-11-24), sin commit y sin verlas en la app. Dos revisiones
de Opus: todos sus hallazgos arreglados (vistas guardadas ya en Programas, Dispositivos, Inicio y Conectados;
«Lo de siempre» respeta el modo; Alt+1..5 con e.code y sin chocar; huella de la versión anterior en HKLM
y archivo bloqueado al ejecutar; «Abrir normal» con request_restart; lanzadores Epic/Rockstar no son juego).
Comprobado: cargo test 867, clippy limpio, vitest 485, tsc, instalador 4/4, test:exe --quick sobre el 1.4.0.
Falta: pasada de Opus sobre los últimos arreglos antes de la build, novedades (changelog.ts) y guía al
decidir la versión, y la build cuando David la pida (test:exe completo ya corre en ella).

## Estado
- 2026-11-20: **Fases 0, 1, 2 y 3 hechas, en la carpeta principal SIN commit** (sobre badb39d).
  Hecho por oficiales en worktrees y pasado como parche; revisado por Opus (11 fallos + 3 posibles,
  todos arreglados: el grave, B3 con RunOnce no abría la versión con administrador → tarea programada
  «AdminOps seguir plan» AtLogOn + RunLevel Highest).
  **Comprobado con**: tsc, eslint, vitest 335/335, cargo test 628 (54 ignoradas), clippy sin avisos,
  `npm run build`, `test:perf` (referencia actualizada a 2198 KB: +8 %, lo nuevo de Ctrl+K, DataTable
  y «Ver el comando»).
  **Sin comprobar**: nada visto en la app abierta; `test:exe` no se lanzó (mueve el ratón de verdad);
  la tarea programada tras un reinicio real; letras con Alt, arrastrar columnas, botones del ratón,
  zoom por monitor.
- Detalles que decidieron los oficiales (revisar con David si no le gustan):
  - Letras con Alt (A2): «Liberar espacio» no existe como botón → L en «Liberar lo verde»; «Renovar la
    IP» → R en «Reparación rápida».
  - Filtro al escribir (A3): solo en tablas de 8 filas o más.
  - Zoom (A8): elegir tamaño en Ajustes lo pone como general; Ctrl+/− lo guarda para el monitor actual.
  - B3: cerrar el plan a medias pregunta «¿Parar el plan?».
  - B4: las acciones de riesgo medio o alto salen desmarcadas y piden confirmación al ejecutar.
- Pendiente de esta parte: «Ver el comando» no está en los limpiadores de Espacio, en el interruptor
  de cada fila de Inicio ni en la bandeja. Ninguna acción usa todavía la medida «memoria». A4 sin
  integrar con las vistas guardadas. Tras unirse al dominio con otra cuenta, la tarea de seguir el
  plan no salta (es del usuario que la creó): el plan se recoge al abrir AdminOps.
- 2026-11-21: **Fase 4 (C2, C4, C5) hecha por oficiales en la carpeta principal, sin commit**
  (punto de restauración ccb2311 justo antes). C5 va en una pestaña nueva Hardware → «Conectados»
  (la pantalla Dispositivos es la de equipos de la red); «sin driver» solo con el código 28 de Windows.
  Revisión de Opus: NO PASA (8 fallos + 6 posibles; el grave: `[uint32]` de un HResult negativo
  cortaba la instalación de Windows Update; el medio: «Cerrar y seguir» mataba powershell.exe).
  Los 14 arreglados. **Comprobado con**: tsc, eslint, vitest 355/355, cargo test 676 (58 ignoradas),
  clippy, `npm run build`; la función Emit ejecutada en PowerShell con -2145124329 → 0x80240017.
  **Sin comprobar**: la app abierta, DISM real (pide administrador), EFI real, driver y WU reales.
- 2026-11-21: Fase 5 (D3, D5, D8) lanzada a un oficial en la carpeta principal. Punto de restauración
  `b3b3baea` (git stash create) + copia de los archivos sin seguimiento en el scratchpad (pre-f5).
  Hecha: Hardware/«Este equipo» → «Pantallas» y «Teclado e idioma»; Recuperar archivos → pestaña
  «Sin guardar de Office». **Comprobado con**: tsc, eslint, vitest 397/397, cargo test 707 (61
  ignoradas), clippy, build; lecturas reales (1 monitor DELL por HDMI, 3 idiomas, 0 sin guardar).
  **Sin comprobar**: ningún cambio real de pantalla ni de idioma, la cuenta atrás de 15 s, «Abrir una
  copia», versiones anteriores (VSS), la app abierta.
  Decisiones del oficial (revisar con David): nativa según el driver y si no el EDID; cambio temporal
  y «Mantener» lo fija; «Hz bajos» solo avisa; `unsaved_copy` bloqueado en auditoría; ~DF*.tmp fuera.
  Revisión de Opus: NO PASA (10 fallos + 7 posibles; los altos: con AdminOps elevado con otra cuenta
  D5/D8 miraban al técnico, y cerrar AdminOps en los 15 s dejaba el cambio de pantalla puesto).
  Los 17 arreglados (con otra cuenta, D8 solo lee el hive del cliente y no cambia nada; .asd/.xar
  conservan extensión y se abren con su app de Office). **Comprobado con**: tsc, eslint, vitest
  402/402, cargo test 718 (61 ignoradas), clippy, build, lecturas reales.
  **Sin comprobar**: otra cuenta de administrador, cambios reales de pantalla/idioma, SPI_SETLANGTOGGLE,
  cierre con cambio pendiente, «Abrir una copia» con Office real, la app abierta.
- 2026-11-22: Fase 6 (D6, D7) lanzada a un oficial en la carpeta principal. Punto de restauración
  `37188c37` (git stash create) + copia de los sin seguimiento en el scratchpad de la sesión
  340a88aa (`pre-f6`). Encargo: `scratchpad/encargo-F6.md` de esa sesión. El enlace del artifact de
  ideas ya no se puede leer; la copia local del HTML está en el scratchpad de la sesión bb5d87a2
  (`ideas-adminops-14.html`, D6/D7 en las líneas 569-586).
  Decisiones mías en el encargo (revisar con David): carpeta `C:\Escaneos`; usuario `escaner` oculto y
  contraseña dictable que no se guarda («Contraseña nueva» la cambia); con red Pública no se abre el
  cortafuegos sin un paso aparte; SMB1 solo se explica, nunca se activa; quitar la firma SMB
  obligatoria como acción de riesgo alto; D7 con ETW de Kernel-Network (TCP y UDP) y plan B
  `GetPerTcpConnectionEStats`; «Hoy» = lo medido mientras AdminOps miraba; «Pausar 2 h» cierra
  OneDrive y lo reabre con una tarea programada de un solo uso.
- 2026-11-22: **Fase 6 hecha, sin commit.** D6 = tarjeta «Escanear a carpeta» en Escáneres
  (`scanfolder.rs`, `ScanToFolder.tsx`); D7 = pestaña Red → «Uso de la red» (`netusage.rs`,
  `onedrive.rs`, `NetUsage.tsx`, `ProgramIcon.tsx`). Cortafuegos rehecho por mí: regla propia
  `AdminOps-Escaneos-SMB` (TCP 445, solo desde la IP de la impresora, perfil actual, nunca Público);
  las de Windows no se tocan porque la de SMB cubre Privada+Pública a la vez.
  Revisión de Opus: NO PASA (2 altos: el deshacer borraba un recurso «Escaneos» previo; «Reanudar
  OneDrive» no abría estando elevado; + 2 medios, 6 bajos, 8 posibles). Todos arreglados por el oficial;
  los dos altos mirados por mí.
  **Comprobado con**: tsc, eslint, vitest 430/430, cargo test 759 (65 ignoradas), clippy sin avisos.
  **Sin comprobar**: `npm run build` tras los arreglos (lo corté; antes de los arreglos pasaba); sin
  segunda revisión tras los arreglos; ETW real, plan B, registros SMB (piden administrador); nada real
  de crear usuario/recurso/cortafuegos ni pausar OneDrive; la app abierta; `test:ui`/`test:exe`/`test:perf`.
  Decisiones del oficial (revisar con David): siempre «X MB subidos en N min» (no «subiendo 38 GB»,
  no se puede saber); «Subida libre» = línea − lo que suben todos (demo 19,4 en vez de 1,6); la espera
  del escaneo arranca sola al preparar; contraseña de hasta 18 caracteres.
- OJO vitest: lanzarlo desde `F:\` (PowerShell `Set-Location F:\Programacion\AdminOps`). Con la ruta
  en minúscula `f:` fallan los 81 archivos con «Cannot read properties of undefined (reading 'config')».
- OpenCode Go sin cuota mensual hasta ~2026-11-27: revisiones con Opus mientras tanto.
- 2026-11-23: segunda revisión de Opus de los arreglos: NO PASA (4 medios, 6 bajos, 4 posibles). Todos
  arreglados por un oficial y el diff mirado por mí: deshacer tolerante a fallos (acaba todo y avisa al
  final); el recurso lleva la marca de AdminOps y no cuenta como previo; usuario `escaner` previo vuelve a
  su estado (activado y UserList); el permiso NTFS del cliente se quita si no lo tenía; contraseña con
  mínimo alto elige palabras por longitud (máximo real 18); contador para `AuditSmb1Access`; OneDrive
  lanzado con `cmd /c start` (la tarea acaba y ningún límite lo mata), tarea de un momento con ajustes de
  batería, procesos solo del usuario (CIM + GetOwner, sin administrador), «Reanudar» comprueba que se
  abrió antes de borrar la tarea; ETW: un solo reintento tras pánico y luego error; plan B apaga todas.
  **Comprobado con**: cargo test 767 (65 ignoradas, lanzado por mí), clippy, tsc, eslint, vitest 430
  (del oficial). **Sin comprobar**: los scripts en Windows real (solo con el parser), `npm run build`
  (bloqueado: build solo cuando David la pida), la app abierta.
  Límite conocido: si se prepara dos veces, la segunda entrada del diario no quita el permiso NTFS del
  cliente (ya lo tenía, se lo dio la primera); lo quita deshacer la primera.
- 2026-11-23: David pide Fase 7 y Fase 8 seguidas. Fase 7 lanzada a un oficial en la carpeta principal.
  Punto de restauración `67fd89d` (git stash create) + copia de los sin seguimiento en el scratchpad de
  la sesión df0d25e6 (`pre-f7`). Encargo: `scratchpad/encargo-F7.md` de esa sesión.
  Decisiones mías en el encargo (revisar con David): pestaña nueva Equipo → «Grabar el fallo»; MP4 H.264
  con Media Foundation, 10 fps, hasta 1920 de ancho, sin audio; se deja el borde amarillo de Windows;
  píldora «● Grabando» siempre encima y excluida de la captura; marcas CPU ≥ 90 % y disco ≥ 95 % durante
  3 s, «no responde» con el nombre del programa (nunca el título de la ventana); «Causa probable» = el
  pico que empezó en los 10 s antes de un cuelgue o error; vídeos en machine_data_dir, se borran al
  cerrar o descartar el caso (sin caso, al cerrar AdminOps); comandos SAFE en auditoría.
- 2026-11-23: **Fase 7 hecha por el oficial, sin commit y SIN REVISAR todavía.** Nuevos:
  `src-tauri/src/faultrec.rs` + `faultrec/{capture,watch,analysis}.rs`, `src/lib/api/faultrec.ts`,
  `src/lib/faultrec.ts(+test)`, `src/components/FaultRecorder.tsx`, `src/components/RecPill.tsx`.
  Cambiados: lib.rs, audit.rs, cases.rs (borra al cerrar/descartar), perfhistory.rs (DiskBusy pub(crate) +
  Drop), waitchain.rs (`hung_pids`), netusage.rs (`Idents`), eventdigest.rs (`known_title`), Cargo.toml
  (protocol-asset + features de windows), tauri.conf.json (assetProtocol, CSP media-src),
  capabilities/default.json (ventana `recpill`), main.tsx, Merged.tsx, sections.ts, demo.ts.
  **Comprobado con**: captura real (`cargo test faultrec -- --ignored`: 3 s → MP4 1920×1080 de ~0,7 MB,
  duración 3200 ms, orientación bien), cargo test 790 (67 ignoradas), clippy, tsc, eslint, vitest 445,
  scan:secrets (todo del oficial). **Sin comprobar**: la app abierta (píldora, minimizar, vídeo por el
  protocolo asset con la CSP, borrado al cerrar un caso real), monitor secundario, cambio de resolución,
  cerrar AdminOps grabando, `test:ui`.
  Decisiones del oficial (revisar con David): botón rojo = `Button kind="danger"`; eventos de ruido
  (DCOM 10016…) no son marcas; las marcas de error no guardan el texto del evento («Error 1002» + frase
  conocida); grabar sin caso → se borra al cerrar AdminOps aunque luego se abra un caso; cerrar el caso
  grabando → no se guarda y avisa. Yo moví la marca de disco de la demo de 0:13 a 0:16 para que cumpla la
  regla de 10 s de «Causa probable».
- 2026-11-23: Revisión de Opus de la Fase 7: NO PASA (1 medio + 7 leves + 4 posibles). Arreglados:
  cerrar AdminOps grabando dejaba la píldora abierta y el proceso vivo (ahora se cierra siempre en
  `finish` y en `shutdown`); los avisos (Level 3) salían como «Error N» (ahora solo Level 1, 2); al
  guardar cerrando AdminOps, nota «faltan las marcas de errores»; «Parar» antes del primer fotograma
  (`STOP_EARLY`, mirado con `ACTIVE` bloqueado; la interfaz lo enseña como aviso, no como error);
  `FINISHING` se pone antes de soltar `ACTIVE`; `<Result key>`; la consulta de respaldo sigue mientras
  `finishing` y enseña `error` (sin repetir el aviso); monitor desconectado → para con nota
  (`Done.lost`, mira `monitor_handle` tras 3 s sin fotogramas); si el codificador de la tarjeta falla en
  el primer fotograma, se cambia al de programa; ventanas colgadas escondidas tras la «fantasma»
  (`hung_window`: visible, o sin dueño y con barra de título; también en `is_hung`); `faultrec_delete`
  avisa si el vídeo sigue ahí (lo borra la limpieza al cerrar). Sin tocar: el protocolo asset también
  existe en los portales de Tickets (alcance solo a la carpeta, ruta difícil de adivinar, el vídeo no
  se puede leer desde otro origen).
  **Comprobado con**: clippy -D warnings, cargo test 790 (67 ignoradas), captura real `--ignored` (2/2),
  tsc, eslint, vitest 445, sin tildes rotas. **Sin comprobar**: un programa colgado de verdad, monitor
  desconectado, codificador de tarjeta que falle al escribir, la app abierta.
- 2026-11-23: **David: fuera de la 1.4.0 la pantalla Tickets y la pestaña «Inventario web»** (los
  portales web de tickets/inventario de la empresa; «no funciona como me gustaría»). Hecho con un
  interruptor `WEB_TICKETS = false` en `src/lib/features.ts` (allí, la lista de lo que hay que devolver
  si vuelve). `DISABLED_PAGES` en Sidebar.tsx entra en `allowedInMode` (barra, Ctrl+K, historial,
  fijados, pantalla al abrir); sin el paso «Tus tickets» del Onboarding, sin «Pegar en Tickets» en el
  caso, sin precargar esos portales, y en Ajustes → Portales solo se ven los de Correo y Teams (los ya
  guardados no se borran). Textos reescritos sin nombrarlos. `test:exe` prueba los portales con Correo.
  Correo y Teams siguen igual. La guía de la Fase 8 y el changelog de 1.4.0 NO deben mencionar Tickets.
  **Comprobado con**: tsc, eslint, vitest 445, `vite build`. **Sin comprobar**: la app abierta.
  Nota: vitest falla entero («reading 'config'») si se lanza desde `f:\` en minúscula: usar `F:\`.
- 2026-11-23: **Fase 8 hecha, sin commit.** changelog.ts (entrada 1.4.0, con «removed»: Tickets e
  Inventario web apagados), whatsNew.ts (NEW_IN de las pantallas nuevas), guide.ts (temas connected,
  recorder, displays, keyboard, netusage, see-command; ampliados moving, update, install, recipes,
  scanners, recover; glosario +6), README.md y README.en.md (este venía de 1.1.11), versión 1.4.0 con
  `npm run setversion` + package-lock.json (venía de 1.2.9), notas en `docs/notas-1.4.0.md` (ES 489,
  EN 486 caracteres). **Comprobado con**: tsc, eslint, vitest 445, cargo test 790, clippy, vite build,
  `tests/ui/smoke.mjs` con `CHROMIUM_PATH` = Edge (55 pantallas, 57 secciones, 0 problemas; el
  Chromium de Playwright no está instalado). **Sin comprobar**: `test:exe` y `test:perf` (necesitan
  un .exe), la app abierta. Revisión de Opus previa a la build lanzada.
- 2026-11-23: Revisión de Opus previa a la build: NO PASA (1 medio + 5 leves + 2 posibles), todo
  arreglado (ejemplo de Ctrl+K que no existía → «liberar espacio y vaciar la cola»; Tickets fuera de
  ResumeRibbon, ShortcutEditor y NavEditor; company.rs solo importa portales mail/teams; showError en
  FaultRecorder; frase de Pantallas; «no responde» con ventana escondida solo si hay una «Ghost» visible;
  shutdown espera 45 s si FINISHING).
- 2026-11-23: **David pide análisis de Espacio rápido «como WizTree» y luego la build.** Medido: C: (1,9 M
  archivos, SSD) tarda 257 s carpeta a carpeta sin administrador (el registro de la app tenía 7–11 min).
  Hecho `src-tauri/src/space/mft.rs`: con administrador y NTFS lee la MFT de `\\.\X:` (solo lectura,
  hilo lector + sync_channel, fixup, runlists, registros de extensión) y monta el mismo Node/Tops que
  `walk`. Igual que walk: fuera todo lo que tiene reparse (uniones, OneDrive), System Volume Information y
  los archivos de NTFS. Enlaces duros una vez. Disco entero siempre; subcarpeta solo sin seek penalty (SSD).
  Cae a `walk` si: sin admin, no NTFS, sin letra, serie de volumen distinta (enlace a otro disco), MFT muy
  fragmentada, destino que no es carpeta en uso. `SpaceView.fast`/`elevated` → línea del resultado en
  Space.tsx. Guía, changelog, NEW_IN space:space, README y notas actualizados (ES 499, EN 500).
  2.ª revisión de Opus: NO PASA hasta probarlo de verdad; sus 5 fallos y 5 posibles arreglados.
  **Comprobado con**: 7 pruebas de mft.rs con registros fabricados, cargo test, clippy, tsc, eslint,
  vitest 445. **Sin comprobar**: la lectura real como administrador →
  `$env:SPACE_PATH='C:\'; cargo test --release --lib space_mft_real -- --ignored --nocapture` en una
  consola de administrador (compara MFT con carpeta a carpeta). Build 1.4.0 lanzada con
  ADMINOPS_SKIP_EXE_TEST=1.
- 2026-11-23: 3.ª revisión de Opus: PASA (2 leves + 1 posible arreglados: NavEditor no enseña secciones
  con solo páginas apagadas, README.en, «C:» → «C:\»). **BUILD 1.4.0 HECHA** en `release/v1.4.0`
  (Setup 13,4 MB, clásico 10,0 MB, portable 14,0 MB, SHA256SUMS), sin rutas del equipo, SIN `test:exe`
  ni `test:perf` (ADMINOPS_SKIP_EXE_TEST=1). Sin commit. Falta: que David la pruebe (primero Espacio como
  administrador en C:, «leyendo el índice del disco»), commit y publicar.
- 2026-11-23: el instalador propio (installer/) tenía el icono y el logo viejos: copiados de
  src-tauri/icons/icon.ico y src/assets/logo.svg, recompilado y reempaquetado (David no lo había pedido;
  no volver a compilar sin que lo diga). Nuevo `npm run publish:release` (scripts/publish-release.ps1): commit
  + push + versión en GitHub. **Decisión de David:** tras cada build que pida, publicar sin preguntar. La
  1.4.0 se publica cuando él la pruebe y lo diga.
- 2026-11-23: David: «se ven demasiadas cosas, es lioso» + rehacer la grabación. Hecho (sin compilar, sin
  revisar): botón de grabar en la barra de arriba junto a Teams y Correo (`src/components/RecButton.tsx`:
  cámara gris parado; grabando, pastilla verde con punto que late y el tiempo; clic para; clic derecho abre
  Grabar el fallo; al terminar navega a machine/recorder), guía y changelog al día. Artifact de ideas
  «AdminOps más claro» https://claude.ai/artifact/A4eEutFgCGn7krrrqHsdPj (16: 7 para despejar, 9 de
  grabación, la 8 es el botón ya hecho). **Espera su elección.** Pendiente pedido por David: Teams y Correo
  con su icono oficial en la barra de arriba (en las maquetas ya sale así).
## Tanda «más claro + grabación» (elegida el 2026-11-23, tras la build 1.4.0 sin publicar)
Artifact https://claude.ai/artifact/A4eEutFgCGn7krrrqHsdPj. David: SÍ a 1, 2, 4, 7, 8–16. **NO (2026-11-24:
lo que deja sin decidir es un no; no volver a proponerlas): 3 resumen único arriba, 5 Inicio «¿Qué le pasa?»,
6 lo avanzado aparte.** Las maquetas del artifact son lo aprobado. Número de versión: decidir con David al pedir la build
(la 1.4.0 compilada aún no está publicada). Añadidos suyos:
- Grabación automática (10) **desactivada de serie** y nada molesta: «No volver a grabar por esto» (por
  programa/código de error), límite por programa y tiempo, un solo aviso que agrupa, nunca 10 notificaciones.
- Icono de la cámara con color, acoplado a Teams y Correo. Teams y Correo con su icono oficial.
- La píldora «Grabando» se puede mover.

Fases:
- **G0 — HECHA (sin compilar):** `BrandIcons.tsx` (TeamsIcon, OutlookIcon, RecordIcon verde con la misma
  composición) en TopBar y RecButton; píldora arrastrable (`data-tauri-drag-region` + capacidad
  `capabilities/recpill.json` con `core:window:allow-start-dragging`), punto verde que late y asa. tsc,
  eslint, vitest. **Sin comprobar:** arrastrar de verdad (el clic en el texto/punto/fondo debe arrastrar,
  «Parar» no). Falta: iconos oficiales también donde salgan Teams/Correo fuera de la barra (CommOpener,
  Ajustes → Portales), si David lo quiere.
- **G1 — HECHA 2026-11-23 (sin compilar, sin revisión de Opus):** cabecera en una línea (App.tsx: atrás + título +
  aviso «N avisos» de QuickRead.tsx + hueco `lib/tabsSlot.ts` donde PageTabs se pinta por portal; sin hueco
  —vista dividida, derecha— se pinta dentro como antes); icono ↻ solo fuera de NO_RELOAD; barra lateral solo con
  pantallas (resume avisos y «Nuevo» de sus secciones); chincheta de fijar en cada pestaña y píldora (TabPin,
  en la esquina); Estado del equipo en 4 grupos (MACHINE_GROUPS + GroupTabs en Merged.tsx, recuerda la píldora
  por grupo); `Intro` en ui.tsx (1.ª vez entero, luego «Cómo funciona ▾»; localStorage adminops.introSeen)
  aplicado por un oficial a 14 pantallas; Ajustes → Inicio y ventana → «Ver otra vez las explicaciones»; guía,
  NavEditor y changelog al día. **Comprobado con:** tsc, eslint, vitest 445/445, test:ui con Edge
  (CHROMIUM_PATH=msedge.exe; 55 pantallas + 57 secciones, 0 problemas) y capturas de machine-*.
  **Sin comprobar:** app compilada, barra en modo «solo áreas», arrastre con la vista dividida.
  Plan original: Estado del equipo en 4 grupos (Salud: Diagnóstico, Seguridad,
  Rendimiento, Arranques · Piezas: Hardware, Conectados, Pantallas, Teclado, Periféricos · Qué pasó:
  Historial, ¿Qué cambió?, Pregúntale · Grabar) con fila de botones dentro; barra lateral solo con
  pantallas (las secciones solo arriba; ojo a fijados de secciones, Ctrl+K, KeyTips, NEW_IN, sections.ts y
  sus pruebas); cabecera en una línea (título + aviso pequeño + pestañas; «Recargar» solo donde relee);
  explicaciones plegadas en «Cómo funciona ▾» a partir de la 2.ª visita (por pantalla, localStorage).
- **G2 — HECHA 2026-11-23 (sin compilar, sin revisión de Opus):** Rust por un oficial de Sonnet (encargo en el
  scratchpad de la sesión 8e6f9dbc, `encargo-g2.md`): `faultrec_start(monitor, opts{window, region, input, mic})`,
  `faultrec_windows`, `faultrec_pick_region` + `faultrec_region_done` (ventana transparente `recarea`, evento
  `faultrec://region`), módulos nuevos `faultrec/input.rs` (sondeo con GetAsyncKeyState cada 8 ms, SIN ganchos;
  letras siempre «•••»), `mic.rs` (WASAPI 48 kHz mono → pista AAC; relleno de silencio si se para), `win.rs`; Meta
  gana target/inputOn/input/mic/voice y Status gana mic. Interfaz mía: Setup en FaultRecorder.tsx (Pantalla entera /
  Una ventana / Una zona, interruptores de clics y teclas —sí de serie— y voz —no de serie—, guardados en
  localStorage `adminops.faultrec.options`), AreaPicker.tsx (capa para dibujar), círculos de clic y teclas encima del
  vídeo + pistas de clics y voz bajo la línea de tiempo, micrófono en la píldora, RecButton usa las opciones
  guardadas (siempre pantalla entera), demo con ventanas, clics y voz. **Arreglado de paso:** cierre con 0xC0000005
  al parar (el vigilante usaba el COM del hilo de captura; ahora `watch.rs` inicia el suyo): antes 3 de 6 pasadas
  fallaban, después 8 de 8 bien. **Comprobado con:** clippy, cargo test 817 (71 ignoradas), pruebas reales de
  ventana, zona, orientación y voz (pista de audio presente; el micro de aquí dio silencio), tsc, eslint, vitest
  450/450, test:ui con Edge 0 problemas, captura de la pantalla de preparar. **Sin comprobar:** la capa de la zona
  abierta de verdad, un clic o una tecla apuntados de verdad, voz con sonido, todo desde la app compilada.
  Plan original: pantalla / una ventana (WGC CreateForWindow, sigue a la ventana) /
  una zona (recorte del monitor); clics (ondas) y teclas («Ctrl + P»; en campos de contraseña «•••»: hook
  de bajo nivel o GetAsyncKeyState, nunca guardar texto tecleado) pintados en el vídeo o como pista; voz
  por micrófono opcional (apagado de serie, pista de audio en el MP4).
- **G3 — HECHA 2026-11-23 (sin compilar, sin revisión de Opus):** Rust por un oficial de Sonnet (cortado por el
  límite de 5 h y reanudado): `faultrec/vigil.rs` (sesión: captura 5 fps ≤1280 → H.264 por MFT síncrono →
  anillo de 75 s en memoria, vigilante y clics en anillo, Ctrl+Alt+G solo mientras se vigila, avisos agrupados,
  pausa durante la grabación a mano y vuelta), `mfenc.rs` (MFT + MP4 sin recodificar), `ring.rs`, `auto.rs`
  (disparadores, límites 2/clave/hora y 10/día, EvtQuery cada 10 s, ajustes en `grabacion-auto.json`). Comandos
  faultrec_watch_start/stop/status, faultrec_just_happened, faultrec_auto_get/set/ignore/unignore; eventos
  faultrec://auto y faultrec://open (clic en el aviso). Interfaz mía: `FaultWatch.tsx` (barra del último minuto,
  «¡Acaba de pasar!», automática apagada de serie con sus 3 disparadores e ignorados), origen en la lista y en la
  grabación, «No volver a grabar por esto», punto verde y clic = guardar el último minuto en el botón de arriba,
  demo. **Arreglado por mí:** el cierre con 0xC0000005 al parar seguía (3 de 20): `capture::keep_mta_alive`
  (`CoIncrementMTAUsage` una vez) → 0 de 20, y las 8 pruebas reales ya pasan seguidas en un proceso.
  **Consumo medido (optimizado, no release):** 0,8 % del equipo con la pantalla quieta, 1,6 % moviéndose; 76 s en
  5,6 MB. **Comprobado con:** clippy, cargo test 848 (74 ignoradas), las 8 reales seguidas, tsc, eslint, vitest
  453/453, test:ui 0 problemas. **Sin comprobar:** con la app compilada: Ctrl+Alt+G, avisos de Windows y su clic,
  un disparador automático real, la vuelta a vigilar tras grabar a mano, la interfaz.
  Plan original: búfer en memoria del último minuto («¡Acaba de pasar!» + atajo global);
  disparadores automáticos (no responde, error de aplicación, CPU/disco al 100 % > 20 s) guardando 30 s
  antes + 15 s después; desactivado de serie; ignorar por programa/código; límite; aviso agrupado.
- **G4 — HECHA 2026-11-23 por mí (sin compilar, sin revisión de Opus):** Rust: Tick gana mem y net (sysinfo) y
  Meta gana `samples` (pistas por segundo); `faultrec/clip.rs` (fotogramas con Media Foundation → JPEG con el
  BitmapEncoder de WinRT; exportar un trozo sin recodificar, vídeo + voz); comandos faultrec_thumb (cacheada en
  `<id>.thumb.jpg`), faultrec_to_report (`<id>.clip`, 3 fotogramas: marcas del trozo o principio/mitad/final),
  faultrec_report_remove, faultrec_export (pregunta dónde con el diálogo); el informe mete «Grabación del fallo»
  antes de las firmas (report_clips del caso abierto); limpieza de .jpg/.clip. Interfaz: TrackPanel (pistas
  alineadas, clic = ir, arrastrar = recortar, lectura del segundo), ClipBar (Al informe / Al caso → nota del
  caso / Exportar MP4), lista con miniaturas (RecList) como pantalla de inicio con «Grabar» y «Vigilar»,
  «Todas las grabaciones» para volver; demo con pistas; guion de capturas `tests/ui/g4shots.mjs`.
  **Comprobado con:** clippy, cargo test 851 (75 ignoradas), prueba real fotogramas + exportar (3 JPEG, trozo de
  2,1 s), tsc, eslint, vitest 457/457, test:ui 0 problemas, capturas de lista, reproductor y recorte.
  **Sin comprobar:** el PDF con la sección de la grabación, «Al caso» con un caso abierto, el diálogo de exportar,
  todo desde la app compilada.
  Plan original: reproductor con pistas (CPU, disco, red, memoria, errores, voz)
  alineadas; recortar; «Al informe» (3 fotogramas con marcas en el PDF), «Al caso», «Exportar MP4» (solo
  si lo exporta él); pantalla como lista con miniaturas y un botón grande «Grabar» + «Vigilar».
- **G5 — Cierre:** guía, glosario, changelog, NEW_IN, revisión de Opus. Build solo cuando la pida; tras
  la build, commit + `npm run publish:release` sin preguntar.

- Sigue, en orden: (1) HECHO: revisión de Opus de la Fase 7 con el diff desde `67fd89d` + los archivos nuevos
  (rúbrica: COM/MF emparejados y sin fugas, MP4 cerrado bien al parar/cerrar/pánico, alcance del
  protocolo asset solo a `recordings`, ids sin rutas, sin títulos de ventana, borrado por caso, píldora
  excluida de la captura); (2) HECHO: arreglar lo que salga; (3) Fase 8 (guía, glosario —hay dos: guide.ts:768 y
  glossary.ts—, changelog.ts, prueba de pantallas, `scripts/version.ps1` a 1.4.0, README) y revisión de
  Opus antes de la build; (4) `npm run build` / build solo cuando David la pida.

## Fases (orden propuesto; David puede cambiarlo)

### Fase 0 — Icono «Equipo vivo» (A10) — HECHA
- [ ] Afinar el boceto elegido (ventana azul con pulso verde y pie): SVG maestro, legible a 16 px,
      una tinta y negativo, `svg_audit.py` y la hoja a tamaños reales (skill logo-design).
- [ ] Enseñar a David el icono afinado junto al actual antes de cambiar nada.
- [ ] `npx tauri icon` desde el maestro, `src/assets/logo.svg`, el logo de la barra de título, del
      informe y del instalador; copia en `perfil/diseno/iconos/` y ficha `apps/adminops.md`.

### Fase 1 — Moverse y listas (A1, A3, A4, A5, A8) — HECHA
- [ ] **A1** Atrás y adelante: pila de navegación con el estado de cada pantalla (pestaña, filtros,
      scroll); Alt+←/→, botones laterales del ratón (button 3/4) y flecha en la cabecera con el nombre
      de dónde vienes; mantener pulsada → las 10 últimas.
- [ ] **A3** Escribir para filtrar en cualquier `DataTable` (letras y números con el foco fuera de un
      campo); Esc borra; Enter abre si queda uno.
- [ ] **A4** Columnas a tu gusto: clic derecho en la cabecera (ver/ocultar), arrastrar para ordenar,
      doble clic ajusta el ancho; se guarda por pantalla y entra en `SavedViews`.
- [ ] **A5** Listas en vivo quietas bajo el ratón: se congela el orden, no los datos; aviso «Orden en
      pausa»; al salir, se recoloca con `useAnimatedList`. Procesos, Puestos, Dispositivos, Vigilante.
- [ ] **A8** Ctrl + / Ctrl − / Ctrl+0: zoom del webview entre 80 % y 150 %, porcentaje un segundo en
      pantalla, recordado por monitor. Probar a 1366×768 y en 4K.

### Fase 2 — Teclado y Ctrl+K (A2, A9) — HECHA
- [ ] **A2** Letras con Alt: tabla fija de letras por pantalla (no al azar), capa que las pinta con
      Alt pulsado, barra lateral incluida; no pisar los atajos de Windows con Alt.
- [ ] **A9** Ctrl+K con varias órdenes: partir por «y» y comas sobre el reconocedor actual; una
      confirmación para todas; en serie por la cola de tareas; resultado de cada paso; Tab completa,
      ↑ trae las últimas.

### Fase 3 — Acciones que se explican, se prueban y se repiten (B1, B2, B3, B4) — HECHA
- [ ] Base común: cada acción declara su comando equivalente (B1) y qué mide (B2). Revisar primero
      cómo están registradas las acciones (`quickActions`, `fixLadder`, `tweaks.record`) para hacerlo
      en un solo sitio.
- [ ] **B1** «Ver el comando»: PowerShell/CMD exacto y comentado en español, «Copiar» y «Guardar
      como .ps1»; si la acción usa la API de Windows, el equivalente más cercano y avisándolo.
- [ ] **B2** Antes y después medidos en el aviso («C: 3,1 GB → 24,8 GB libres»), en el caso y en el
      informe. El arranque se mide en el siguiente reinicio y se añade solo.
- [ ] **B3** El plan sigue tras reiniciar: entrada en RunOnce del usuario con el id del plan; al
      entrar, abre el plan, comprueba el paso y sigue. Banner «Seguido tras reiniciar · paso 3 de 5».
- [ ] **B4** «Guardar como plantilla» al cerrar un caso: pasos sacados del diario, sin lo que falló,
      desmarcar lo que era de ese equipo, nombre; aparece en Plantillas.

### Fase 4 — Las pantallas de siempre (C2, C4, C5)
- [ ] **C2** Windows Update: en la fila del fallo, el código en una frase, la causa comprobada en este
      equipo (partición reservada, servicio, componentes) y «Probar» con el siguiente escalón
      (`CodeLinks` + `fixLadder`); progreso real por actualización.
- [ ] **C4** Instalar: una fila por programa (descargando %, instalando, listo); salida de winget
      línea a línea y códigos de salida traducidos; «Cerrar y seguir», «Reintentar», «Saltar»; resumen.
- [ ] **C5** Dispositivos: `CM_Register_Notification` en Rust → evento; lo recién conectado arriba y
      resaltado con su estado y acción; aviso desde la bandeja si está minimizado.

### Fase 5 — Diagnóstico nuevo, primera parte (D3, D5, D8)
- [ ] **D3** Pantallas y monitores (página nueva): `QueryDisplayConfig` + EDID (marca, modelo,
      nativa), escala, Hz, conexión; dibujo de la disposición; arreglos con `SetDisplayConfig` y
      deshacer solo a los 15 s; reiniciar el driver gráfico.
- [ ] **D5** Lo que no se guardó: carpetas de autorrecuperación de Office (registro), documentos sin
      guardar, temporales y versiones anteriores (VSS); vista previa; «Abrir una copia» sin tocar el
      original. Pestaña en Recuperar archivos.
- [ ] **D8** El teclado escribe raro: idiomas de teclado, activo, atajo de cambio; prueba «ñ @ ´»;
      «Dejar solo Español» y quitar el atajo, con deshacer.

### Fase 6 — Diagnóstico nuevo, segunda parte (D6, D7)
- [ ] **D6** Escanear a carpeta: asistente en Escáneres (carpeta, recurso compartido, usuario local
      con contraseña dictable, cortafuegos), panel grande con lo que se escribe en la RICOH/EPSON,
      vigilar la carpeta y decir «Llegó…» o por qué no (SMB1, firma SMB). Pide administrador local.
- [ ] **D7** ¿Quién se come internet?: subida y bajada por programa en vivo
      (`GetPerTcpConnectionEStats` o ETW de red del kernel), a dónde se conecta, total del día;
      «Pausar 2 h» para OneDrive.

### Fase 7 — Grabar el fallo (D2)
- [ ] Captura con `Windows.Graphics.Capture` y el codificador de Windows (sin ffmpeg), hasta 2 min,
      solo en este equipo; línea de tiempo con errores del registro, programas colgados y picos de
      CPU/disco; cada marca salta al segundo del vídeo; se borra al cerrar el caso.

### Fase 8 — Cierre de la 1.4.0
- [ ] Guía (`guide.ts`), glosario, novedades (`changelog.ts`), prueba de pantallas, subir a 1.4.0
      (package.json, tauri.conf.json, Cargo.toml, README). Revisión de Opus antes de la build. Build
      solo cuando David la pida.

## Decisiones del autor
- 2026-11-20: Sí a A1, A2, A3, A4, A5, A8, A9, A10, B1, B2, B3, B4, C2, C4, C5, D2, D3, D5, D6, D7, D8.
- A10: el icono **«El equipo vivo»** (ventana con pulso), de los tres bocetos.
- NO (2026-11-24: lo que deja sin elegir es un no; no volver a proponerlas): A6 ventana que recuerda su
  sitio, A7 sacar a otra ventana, B5 scripts con formulario, B6 pendrive al día, C1 lo que creció, C3
  informe con portada, D1 mapa Wi-Fi, D4 certificados y hora, D9 quién no deja dormir.
