// La guía de AdminOps: qué hace cada pantalla, cómo se usa y qué hay que saber
// antes de tocar. Está escrita para quien no la conoce. Lo que aquí se dice que
// se puede deshacer es lo que el programa deshace de verdad: si una pantalla
// cambia, su apartado se actualiza con ella.
import { WEB_TICKETS } from "./features";
import { GLOSSARY as TECH_GLOSSARY } from "./glossary";
import type { PageId } from "../components/Sidebar";

export interface GuideTopic {
  id: string;
  title: string;
  /** Qué es y para qué sirve. */
  what: string;
  /** Cómo se usa, paso a paso. */
  how?: string[];
  /** Lo que conviene saber: avisos, límites, lo que no se deshace. */
  notes?: string[];
  /** Página (y pestaña) a la que lleva «Abrir esta pantalla». */
  go?: [PageId, string?];
}

export interface GuideChapter {
  id: string;
  title: string;
  intro: string;
  topics: GuideTopic[];
}

export const GUIDE: GuideChapter[] = [
  {
    id: "start",
    title: "Antes de empezar",
    intro: "Lo mínimo para moverse por AdminOps con seguridad.",
    topics: [
      {
        id: "what-is",
        title: "Qué es AdminOps",
        what: "Un programa para dar soporte técnico a equipos con Windows 10 y 11. Junta en una ventana lo que normalmente se reparte entre muchas herramientas: ver cómo está el equipo, encontrar lo que falla, arreglarlo, y dejar por escrito lo que se hizo.",
        notes: [
          "No sustituye a Windows: usa sus propios mecanismos y los explica. Casi todo lo que AdminOps hace se puede comprobar después en Windows.",
          "Trabaja sobre el equipo en el que está abierto. No vigila ni controla otros equipos a distancia.",
        ],
      },
      {
        id: "admin",
        title: "Abrirlo como administrador",
        what: "Sin permisos de administrador AdminOps puede leer casi todo, pero no cambiar el sistema. Cuando falta el permiso, arriba aparece un aviso con el botón «Reiniciar como admin», y los botones que lo necesitan lo dicen al pasar el ratón.",
        how: ["Pulsa «Reiniciar como admin» en el aviso de arriba, o busca «administrador» con Ctrl+K.", "Windows pedirá confirmación (o la contraseña de un administrador). Es el aviso normal de Windows."],
        notes: ["Si entras con la cuenta de administrador de otra persona, los ajustes que son «del usuario» se aplican al usuario que tiene la sesión abierta, no al administrador."],
      },
      {
        id: "modes",
        title: "Modo técnico y modo usuario",
        what: "AdminOps abre en modo usuario, sin administrador: enseña solo el estado del equipo, las herramientas de todos los días, la solución de problemas y el acceso remoto. El modo técnico enseña todo y va con permisos de administrador. La cabecera dice siempre en cuál está.",
        how: ["Pulsa «Modo usuario» en la cabecera para pasar a modo técnico: Windows pide el administrador y AdminOps se reinicia. Desde «Modo técnico» se vuelve igual.", "También en Ajustes → Inicio y ventana → «Para quién es AdminOps en este equipo».", "En tu propio PC, «Abrir en modo técnico en este equipo» lo pide nada más abrir."],
        notes: ["Sin administrador no se ve la interfaz de técnico: lo que dice la cabecera y lo que se ve son siempre lo mismo."],
        go: ["settings", "start"],
      },
      {
        id: "portable",
        title: "Instalado o en un pendrive",
        what: "Instalado, AdminOps guarda sus datos en la carpeta del usuario de Windows. En un pendrive (o con la versión portable) los guarda junto al programa, y viajan contigo: clientes, contactos, agenda, ajustes y contraseñas guardadas.",
        notes: [
          "En el pendrive, lo que es de cada equipo (su diario de cambios, sus diagnósticos) se guarda separado por nombre de equipo.",
          "En el pendrive no queda nada en el equipo del cliente al irte, salvo los cambios que hayas hecho en él.",
          "Pon un PIN si llevas AdminOps en un pendrive: protege la aplicación y también las contraseñas guardadas. Si olvidas el PIN, esas contraseñas no se pueden recuperar.",
        ],
        go: ["settings", "data"],
      },
      {
        id: "portable-exit",
        title: "Salir sin dejar rastro",
        what: "Usando AdminOps desde el pendrive, al salir te enseña lo que queda suyo en ese equipo (el controlador de los sensores, sus temporales, las tareas que programaste) y lo quita. Lo que arreglaste se queda y el diario viaja contigo.",
        notes: ["Si dejaste un trabajo de noche a propósito, te pregunta antes de quitarlo."],
        go: ["dashboard"],
      },
      {
        id: "moving",
        title: "Moverse por la aplicación",
        what: "A la izquierda, la columna de áreas (Inicio, Este equipo, Arreglar, Red, Programas, Remoto, Oficina, Soporte). Al lado, las pantallas del área elegida, y en la cabecera de cada pantalla, en la misma línea que el título, sus secciones como pestañas. Arriba, el equipo en una línea: nombre, dominio, permisos, Internet, disco y avisos; cada dato lleva a donde se mira o se arregla.",
        how: [
          "«Todo» (arriba en la columna de áreas, o Ctrl+K o F1) enseña el programa entero en una pantalla, por áreas. Escribiendo, busca cualquier cosa: una sección («dominio», «AD»), un problema («no imprime»), una herramienta, un ajuste o un contacto.",
          "Encima del título se ve dónde estás: área › pantalla › sección. Cada parte se puede pulsar.",
          "La chincheta, al pasar el ratón por una línea de la barra, la fija arriba (también una sección, como Dominio).",
          "Deja el ratón sobre un área y sale la lista de sus pantallas: vas directo a la que quieres. Con el teclado, la flecha derecha sobre el área.",
          "Clic derecho en una pantalla de la barra → «Fijar en la columna»: queda debajo de las áreas, a un clic desde cualquier sitio. Caben tres.",
          "El número sobre el icono de un área dice cuánto hay que mirar dentro: avisos del diagnóstico, puestos que no respondieron, lo de la agenda para hoy.",
          "Al lado de algunas secciones sale su estado: los avisos del último diagnóstico, si el equipo está en el dominio, el espacio que queda.",
          "Teams y Correo se abren desde sus iconos de la barra de arriba. Herramientas de Windows y Ajustes están abajo en la columna de áreas.",
          "Alt+← y Alt+→ (o los botones laterales del ratón) vuelven a la pantalla anterior y a la siguiente, con sus filtros. La flecha de la cabecera dice de dónde vienes; mantenla pulsada, o clic derecho, para ver las 10 últimas.",
          "Mantén Alt pulsado: cada botón enseña una letra, y pulsarla lo ejecuta. Las letras son siempre las mismas en cada pantalla. Esc cancela.",
          "En una tabla larga, escribe sin hacer clic en ningún campo y se filtra. Esc lo borra; Enter abre la fila si queda una sola.",
          "Columnas a tu gusto: clic derecho en la cabecera para ver u ocultar, arrastra un nombre para cambiar el orden y doble clic en el borde para ajustar el ancho. «Restablecer columnas» lo deja como venía.",
          "Ctrl + y Ctrl − cambian el tamaño de todo (del 80 % al 150 %) y se recuerda por monitor; Ctrl+0 vuelve al normal.",
          "Ctrl+K entiende varias órdenes seguidas, separadas por «y» o comas («liberar espacio y vaciar la cola»): una confirmación para todas y el resultado de cada una. Tab completa; ↑ trae las últimas.",
          "Ctrl+, abre Ajustes. Ctrl+L bloquea AdminOps si hay PIN.",
        ],
        notes: [
          "La barra lateral se puede reorganizar entera en Ajustes → Navegación, y dejar solo la columna de áreas para ganar espacio.",
          "Las listas que se mueven solas (procesos, pantallas) se quedan quietas mientras el ratón está encima: lo dice «Orden en pausa mientras apuntas». Los datos siguen al día.",
        ],
      },
      {
        id: "first-steps",
        title: "Los primeros cinco minutos",
        what: "Lo que conviene dejar puesto la primera vez. El Panel lo recuerda en «Primeros pasos» hasta que esté hecho.",
        how: [
          "Tus datos y los de tu empresa (Ajustes → Informes y cobros): salen en los informes.",
          "Los portales que uses: correo y Teams (Ajustes → Portales y correo).",
          "Un PIN de bloqueo (Ajustes → Seguridad), sobre todo en un pendrive.",
          "La copia automática de tus datos (Ajustes → Datos y copias).",
        ],
        go: ["dashboard"],
      },
    ],
  },
  {
    id: "safety",
    title: "Cómo cuida AdminOps el equipo",
    intro: "Las reglas con las que trabaja el programa. Conocerlas evita sustos.",
    topics: [
      {
        id: "journal",
        title: "El diario y «Deshacer»",
        what: "Cada cambio que AdminOps hace en el equipo se anota en el Historial con el valor que había antes. Por eso un ajuste se puede deshacer días después y queda exactamente como estaba.",
        how: [
          "Estado del equipo → Historial → Diario de cambios.",
          "Busca el cambio (hay buscador y filtros) y pulsa «Deshacer».",
          "El filtro «Se pueden deshacer» enseña solo lo que aún tiene vuelta atrás.",
          "«Exportar» guarda el diario en PDF o para Excel, como constancia de lo hecho. Con un filtro puesto, exporta solo lo filtrado.",
        ],
        notes: ["Las acciones (una limpieza, una reparación, una instalación) se anotan pero no se deshacen: lo borrado no vuelve.", "El diario es de cada equipo. En el pendrive hay uno por cada equipo en el que has trabajado."],
        go: ["history"],
      },
      {
        id: "restore-point",
        title: "Puntos de restauración",
        what: "Antes de aplicar un ajuste de riesgo medio o alto, AdminOps pide a Windows un punto de restauración: una foto del sistema a la que se puede volver si algo sale mal. Como mucho se crea uno cada 30 minutos.",
        how: ["Se crean solos. También puedes crear uno a mano en Historial → Puntos de restauración.", "Para volver a un punto: «Restaurar sistema», en esa misma tarjeta, abre la herramienta de Windows."],
        notes: ["Un punto de restauración recupera la configuración de Windows y los programas, no tus documentos.", "Necesita que «Protección del sistema» esté activada en Windows; AdminOps avisa si no lo está."],
        go: ["history"],
      },
      {
        id: "see-command",
        title: "«Ver el comando» y el antes y el después",
        what: "Al lado de muchas acciones, «Ver el comando» enseña lo que AdminOps hace paso a paso como PowerShell, comentado en español, para aprenderlo, copiarlo o guardarlo como .ps1. Y el resultado de una acción dice lo que se midió antes y después («C: 3,1 GB → 24,8 GB libres»).",
        notes: [
          "Si la acción usa funciones de Windows por dentro, lo que se enseña es lo equivalente en PowerShell, y se avisa.",
          "El antes y el después queda en el Historial, en el caso y en el informe. Lo que solo se nota al arrancar (quitar programas del inicio) se mide en el siguiente reinicio y se añade solo.",
        ],
      },
      {
        id: "audit",
        title: "Modo auditoría (solo mirar)",
        what: "Con el modo auditoría activado, AdminOps no cambia nada en el equipo: cualquier acción que modifique algo se rechaza con un mensaje. Sirve para revisar un equipo ajeno sin riesgo, o para enseñar la aplicación.",
        how: ["Se activa y desactiva desde la barra de arriba.", "Dura mientras AdminOps está abierta: al volver a abrirla empieza desactivado."],
        notes: ["Lo que es de AdminOps (contactos, notas, informes, diagnósticos) sigue funcionando en este modo."],
      },
      {
        id: "irreversible",
        title: "Lo que no se puede deshacer",
        what: "La mayoría de los cambios tienen vuelta atrás, pero no todos. Estos no:",
        notes: [
          "Borrado seguro de archivos y del espacio libre: es justamente para que no se puedan recuperar.",
          "Formatear una unidad.",
          "Eliminar un usuario marcando «borrar también su carpeta de perfil».",
          "Desinstalar un programa (habría que volver a instalarlo) y quitar aplicaciones preinstaladas que no son de la Tienda.",
          "Limpiezas: temporales, cachés, papelera.",
          "Sacar un equipo del dominio sin tener a mano una cuenta local de administrador.",
          "AdminOps avisa antes de cada una y, en las más graves, pide escribir un nombre para confirmar.",
        ],
      },
      {
        id: "data",
        title: "Dónde están tus datos y tus contraseñas",
        what: "Todo lo que guardas se queda en el equipo o en el pendrive. No hay cuentas, ni servidor, ni telemetría. Las contraseñas que decides guardar (routers, portales) se cifran: instalado, con el mecanismo de Windows para tu usuario; en el pendrive, con una clave propia que el PIN protege.",
        how: ["Ajustes → Datos y copias → «Dónde se guardan tus datos» dice qué viaja contigo y qué es de cada equipo.", "Ajustes → Datos y copias → «Seguridad de tus datos» hace una copia cifrada de todo, para restaurarla en otro equipo."],
        notes: ["Las contraseñas de Escritorio remoto no las guarda AdminOps: las guarda Windows, en su Administrador de credenciales."],
        go: ["settings", "data"],
      },
    ],
  },
  {
    id: "home",
    title: "Inicio",
    intro: "Lo primero que se ve y el trabajo de una visita.",
    topics: [
      {
        id: "dashboard",
        title: "Panel",
        what: "El equipo en vivo: procesador, memoria, discos, red y temperaturas, con lo que conviene hacer ahora ordenado por importancia. Arriba, lo de hoy: visitas, seguimientos, avisos de Windows y el caso abierto.",
        how: [
          "«Revisar el equipo» lanza un diagnóstico. Cada aviso trae su arreglo en la misma fila; lo que no se arregla con un botón abre la pantalla donde se hace.",
          "Debajo de cada medidor de «En vivo» sale quién lo causa: un programa tuyo se puede cerrar ahí mismo; lo que es de Windows lleva a Procesos.",
          "«Herramientas» reúne lo de todos los días (limpiar, grabar el fallo, capturar, velocidad, punto de restauración…). Con «Elegir cuáles» dejas solo las que usas; tus favoritas siguen debajo.",
          "«Actividad reciente» dice lo que consiguió cada acción y deja deshacerla o repetirla.",
          "«Desde tu última visita» cuenta lo que ha cambiado en el equipo desde la última vez que abriste el Panel aquí: cierres inesperados, espacio perdido, programas, actualizaciones y drivers. La primera vez, o si no cambió nada, no sale.",
          "Con equipos enlazados, «Equipos de la oficina» enseña los que piden atención.",
          "Si este equipo o esta red tienen notas tuyas, salen aquí al volver.",
        ],
        notes: ["«Personalizar el panel» ordena las tarjetas, cambia su ancho y oculta las que no uses. «Qué frena el equipo ahora» viene oculta: se enciende ahí."],
        go: ["dashboard"],
      },
      {
        id: "troubleshoot",
        title: "Solucionar problemas",
        what: "Eliges el síntoma (no hay Internet, no suena, no imprime, va lento, Wi‑Fi, Bluetooth, pantalla, Windows Update) y AdminOps revisa en orden las causas típicas y ofrece la reparación de cada una.",
        how: ["Elige el síntoma.", "Lee lo que encontró: cada causa dice si está bien o mal.", "Pulsa la reparación que propone. Al terminar vuelve a comprobar."],
        notes: ["Debajo están las reparaciones de Windows: comprobar archivos del sistema (SFC), reparar la imagen (DISM), reiniciar la red, Windows Update, la cola de impresión. Son largas y se pueden cancelar."],
        go: ["troubleshoot"],
      },
      {
        id: "error-lens",
        title: "Lector de errores",
        what: "Pega o suelta la captura o la foto del mensaje de error (también vale el texto): AdminOps lee el código con el OCR de Windows, explica qué significa y ofrece el arreglo que lo resuelve si lo tiene.",
        notes: ["La imagen se lee en el equipo, sin enviarla a ningún sitio."],
        go: ["troubleshoot"],
      },
      {
        id: "test-user",
        title: "¿Es el perfil o el equipo?",
        what: "Crea un usuario local de prueba con una contraseña de un solo uso fácil de dictar. Entra con él y prueba: si funciona, el problema es el perfil de la persona; si no, el equipo.",
        notes: ["Se borra solo con su carpeta a las 24 horas (o al pulsar «Borrar el de prueba»). Nunca es una cuenta del dominio.", "Necesita administrador y no se crea en modo auditoría."],
        go: ["troubleshoot"],
      },
      {
        id: "session",
        title: "Sesión de servicio",
        what: "Una visita registrada de principio a fin. Al empezar se guarda un diagnóstico del equipo tal como llega; al terminar, otro. El informe compara los dos y lleva lo que se hizo, el cobro y la firma.",
        how: [
          "Elige el cliente (o escribe uno nuevo), el tipo de visita y quién pidió el trabajo. «Iniciar sesión».",
          "Motivo: lo que cuenta el cliente.",
          "Trabajo: la lista de comprobación. Los puntos con varita se marcan solos al hacer esa tarea con AdminOps. Trabaja con normalidad en el resto de la aplicación.",
          "Informe: tus observaciones y recomendaciones.",
          "Cobro: presupuesto o recibo, con impuestos y descuento.",
          "Firma y cierre: garantía, próximo mantenimiento y firma del cliente en pantalla. «Finalizar y generar informe».",
        ],
        notes: ["Todo se guarda solo mientras escribes. Puedes cerrar AdminOps y seguir después.", "«Descartar» borra la sesión sin informe; los cambios hechos en el equipo se quedan."],
        go: ["session"],
      },
      {
        id: "report",
        title: "Informe",
        what: "El PDF que se entrega. Hay dos plantillas de fábrica: para el cliente (clara, sin tecnicismos) y técnica (con todo el detalle). Y la tuya: en Ajustes → Informes y cobros eliges qué secciones lleva y en qué orden. Lleva tu marca, el estado del equipo, lo resuelto, lo pendiente y, si quieres, presupuesto o recibo.",
        how: ["Sin sesión: Sesión de servicio → pestaña Informe. «Entrega rápida» pasa al informe lo hecho hoy.", "«Enviar por correo» abre tu programa de correo con el PDF adjunto. No se envía nada sin que tú lo envíes."],
        notes: ["Los informes se guardan en una carpeta por cliente; se abre desde la ficha del cliente o desde Acerca de."],
        go: ["report"],
      },
    ],
  },
  {
    id: "machine",
    title: "Este equipo",
    intro: "Cómo está este equipo y qué se le puede hacer.",
    topics: [
      {
        id: "diagnostics",
        title: "Diagnóstico",
        what: "Un repaso del equipo en menos de un minuto: salud de los discos, pantallazos azules y apagados bruscos, programas que fallan, drivers con error, batería, antivirus, actualizaciones, activación y arranque. Cada hallazgo va ordenado por gravedad y trae el botón que lo resuelve o lo explica.",
        how: [
          "«Analizar» hace el análisis completo. «Rápido» da una primera mirada en segundos (sin actualizaciones, SMART, piezas, temperaturas ni seguridad) y no se guarda. «A fondo» vuelve a leer también el hardware y las actualizaciones.",
          "Lo que encuentra va en tres niveles: «Urgente» (hay que hacerlo), «Conviene» (mejor arreglarlo) y «Sugerencias», plegadas aparte: mejoras posibles, no problemas.",
          "«Ya lo sé», al pasar el ratón por un hallazgo: si ya lo conoces y no vas a arreglarlo ahora (un disco pendiente de cambio), apúntale el motivo. Pasa a «Aceptados» y deja de contar en este equipo, también en el Panel y en la barra de arriba. Se deshace con «Volver a avisar».",
          "Mira «No se pudo comprobar», debajo de los hallazgos: dice qué quedó sin mirar y por qué (sin administrador, falta un driver para las temperaturas, discos que no dan SMART). Que no haya aviso de algo no significa que esté bien si no se pudo leer.",
          "Los análisis se guardan: se puede comparar el de hoy con uno anterior.",
        ],
        notes: [
          "Un diagnóstico es una ayuda, no un dictamen. Un disco «saludable» según sus propios datos puede fallar igualmente.",
          "Los programas con actualización pendiente pueden tardar más de un minuto en buscarse la primera vez: se añaden solos al análisis cuando llegan.",
          "El detalle de pantallazos azules, apagones y arranques está en «Arranques y cuelgues»; el de discos, en Discos; y cada punto de la nota, en Seguridad. Aquí va un resumen con su enlace.",
          "Un hallazgo aceptado sigue saliendo en el informe del cliente: aceptarlo es una nota tuya, no un arreglo.",
          "De los análisis de días anteriores se guarda el último de cada día.",
        ],
        go: ["diagnostics"],
      },
      {
        id: "whatchanged",
        title: "¿Qué cambió?",
        what: "AdminOps guarda cada día una foto pequeña del equipo (programas, drivers, actualizaciones, servicios, lo que arranca y la energía) y te dice qué es distinto desde la fecha que elijas, con el arreglo de cada línea si lo hay.",
        go: ["diagnostics"],
      },
      {
        id: "askpc",
        title: "Pregúntale al equipo",
        what: "Respuestas en una frase, con las pruebas debajo, a lo que siempre te preguntan: por qué se reinició anoche, por qué va lento desde el lunes, quién instaló esto, por qué no imprime, si se apagó o se colgó. Si no hay pruebas, dice «No lo sé» y qué mirar.",
        go: ["diagnostics"],
      },
      {
        id: "hardware",
        title: "Hardware",
        what: "Las piezas del equipo: placa, BIOS, procesador, memoria por ranura, gráfica, monitores y discos, con las temperaturas en vivo. Incluye la ficha del equipo (modelo, número de serie, licencia) para copiarla o pegarla en Excel.",
        notes: ["Las temperaturas necesitan administrador. Las lee LibreHardwareMonitor, un componente de código abierto que viene con AdminOps."],
        go: ["hardware"],
      },
      {
        id: "performance",
        title: "Rendimiento (7 días)",
        what: "Procesador, memoria y disco del sistema minuto a minuto, de las últimas 6 horas, 24 horas o 7 días, y qué programa había detrás de cada pico. Para «va lento desde el martes»: se ve cuándo empezó y qué coincidía.",
        how: ["Elige el tramo arriba a la derecha.", "Pasa el ratón por la gráfica: dice la hora, las cifras y el programa que más gastaba.", "«Qué había detrás de los picos» resume los programas que más aparecen cuando el procesador pasa del 60 %."],
        notes: ["Se mide solo mientras AdminOps está abierta: los huecos de la gráfica son ratos con AdminOps cerrada. Se guarda una semana, en un archivo pequeño de este equipo."],
        go: ["machine", "performance"],
      },
      {
        id: "boots",
        title: "Arranques y cuelgues",
        what: "Lo que dice el registro de Windows de los últimos 60 días: cuántas veces arrancó, cuántas se apagó mal (corte de luz, botón, cuelgue), los pantallazos azules con su código explicado y qué mirar, y cuánto tarda en arrancar.",
        notes: [
          "Cuánto tarda cada arranque solo se puede leer como administrador; lo demás, sin él.",
          "Como administrador, AdminOps lee los volcados de Windows y dice qué driver estaba probablemente detrás de cada pantallazo. Es una pista para empezar, no un veredicto.",
          "El aviso de arranque lento del diagnóstico mira lo habitual de los últimos arranques, no solo el último.",
        ],
        go: ["machine", "boots"],
      },
      {
        id: "peripherals",
        title: "Probar periféricos",
        what: "Pantalla de un color para ver píxeles muertos, teclado que marca cada tecla que responde, pitido por el altavoz izquierdo y el derecho, nivel del micrófono y la imagen de la cámara.",
        notes: ["El micrófono y la cámara se ven en vivo y se apagan al salir de la pestaña; no se graba nada. Si Windows no deja usarlos, se dice dónde permitirlo (Configuración → Privacidad y seguridad)."],
        go: ["machine", "peripherals"],
      },
      {
        id: "connected",
        title: "Conectados",
        what: "Todo lo que Windows tiene enchufado (USB, Bluetooth, impresoras, cámaras) con su estado: funciona, sin driver, con error o deshabilitado. Lo que se acaba de conectar o quitar sale arriba y resaltado, para ver al momento qué hizo Windows con ello.",
        how: ["Conecta el aparato con la pantalla abierta: aparece arriba con «Recién conectado».", "Según su estado: «Buscar driver», «Volver a detectar» o «Habilitar»."],
        go: ["machine", "connected"],
      },
      {
        id: "recorder",
        title: "Grabar el fallo",
        what: "Para el fallo que solo pasa a ratos. Graba la pantalla entera, una ventana o una zona hasta 2 minutos mientras el usuario lo repite y, a la vez, apunta los errores de Windows, los programas que dejan de responder, el procesador, el disco, la memoria y la red de cada segundo. Después se ve como un monitor de rendimiento: el vídeo y, debajo, una pista por cosa.",
        how: [
          "Lo más rápido: el botón de la cámara en la barra de arriba, al lado de Teams y Correo. Graba la pantalla entera y, mientras graba, se enciende con un punto verde y el tiempo; otro clic para. Con clic derecho se abre esta pantalla.",
          "Desde aquí: «Grabar», y elige qué: la pantalla entera, una ventana (solo sale esa, aunque se mueva o tenga otra encima) o una zona que dibujas con el ratón. AdminOps se aparta y queda una píldora «Grabando» que se puede arrastrar y no sale en el vídeo.",
          "«Clics y teclas» (encendido de serie) pinta un círculo en cada clic y enseña los atajos («Ctrl + P», «Intro»). «Voz» (apagada de serie) graba el micrófono para que el usuario cuente lo que hace.",
          "Al parar, cada marca salta a su segundo y «Causa probable» señala el pico que empezó justo antes de un cuelgue o de un error. Un clic en las pistas lleva a ese segundo; arrastrar sobre ellas recorta un trozo.",
          "Al parar, el vídeo queda también en el Escritorio y Windows avisa con «Copiar para enviar» (una versión pequeña para Teams o el correo), «Abrir carpeta» y «Recortar». En «Al parar» eliges otro sitio: Documentos › AdminOps, una carpeta tuya o no dejar copia.",
          "Con el trozo: «Al informe» mete tres fotogramas con sus marcas en el PDF del cliente, «Al caso» lo apunta en las notas del caso y «Exportar MP4» lo guarda donde digas.",
        ],
        notes: [
          "Lo que se escribe nunca se guarda: al escribir sale «•••», también en las contraseñas. Solo se ven los atajos y las teclas como Intro o Esc.",
          "El vídeo no sale del equipo: solo queda la copia de «Al parar» y lo que exportes. La grabación de la lista se borra al cerrar o descartar el caso (si no había caso, al cerrar AdminOps); la copia no se toca. «Borrar grabación» no se puede deshacer.",
          "Las marcas dicen el nombre del programa, nunca el título de sus ventanas, y de los errores de Windows solo el código.",
        ],
        go: ["machine", "recorder"],
      },
      {
        id: "recorder-watch",
        title: "Vigilar: «¡Acaba de pasar!»",
        what: "Para el fallo que nunca sale cuando grabas. Con «Vigilar», AdminOps guarda en memoria el último minuto de la pantalla, sin escribir nada en el disco. Cuando el usuario dice «¡ya pasó!», un clic guarda esos 60 segundos con sus marcas, como la repetición de una consola.",
        how: [
          "Grabar el fallo → «Vigilar». El borde amarillo de Windows avisa al usuario de que se le mira la pantalla, y el botón de la cámara de arriba lleva un punto verde.",
          "Cuando pase: «¡Acaba de pasar!», Ctrl+Alt+G desde cualquier sitio o un clic en el botón de la cámara de arriba.",
          "«Guardar sola cuando algo falla» (apagada de serie): si un programa deja de responder, sale un error de aplicación o el procesador o el disco se quedan al 100 % más de 20 s, guarda los 30 s de antes y los 15 de después y avisa una sola vez.",
        ],
        notes: [
          "Vigilar nunca graba el micrófono. Gasta poco: alrededor del 1 % del procesador y unos 6 MB de memoria.",
          "La automática no molesta: como mucho 2 por programa y hora y 10 al día, un solo aviso cada 10 minutos, y «No volver a grabar por esto» en cada grabación guardada sola.",
        ],
        go: ["machine", "recorder"],
      },
      {
        id: "displays",
        title: "Pantallas",
        what: "Cada monitor con su marca, modelo, resolución nativa, escala, frecuencia (Hz) y cable, y un dibujo de cómo están colocados. Para «se ve borroso», «se ve estirado» o «el segundo monitor no sale».",
        how: [
          "Si un monitor no está en su resolución nativa, su fila ofrece ponérsela.",
          "«Extender» y «Duplicar» para dos pantallas; «Reiniciar el driver gráfico» cuando la imagen se queda negra o congelada.",
          "Tras cada cambio sale «¿Se ve bien?»: «Mantener» lo deja; si no contestas, vuelve como estaba a los 15 segundos.",
        ],
        go: ["machine", "displays"],
      },
      {
        id: "keyboard",
        title: "Teclado e idioma",
        what: "Para «la ñ no sale» o «la arroba está en otro sitio»: los idiomas de teclado instalados, cuál está activo y el atajo que cambia de idioma sin querer. Una caja para probar «ñ @ ´».",
        how: ["«Dejar solo Español y quitar el atajo» quita los demás teclados y el atajo de cambio.", "«Deshacer» lo deja como estaba."],
        notes: ["Si abriste AdminOps como administrador con otra cuenta, mira el teclado del usuario de la sesión, pero no lo cambia."],
        go: ["machine", "keyboard"],
      },
      {
        id: "security",
        title: "Seguridad",
        what: "Una nota de 0 a 100 con cada punto explicado: antivirus, cortafuegos, control de cuentas, cifrado del disco, protocolos antiguos, escritorio remoto, cuentas y programas de riesgo sin actualizar. Cada punto flojo tiene su botón.",
        how: ["Revisa los puntos en rojo y ámbar.", "BitLocker: desde aquí se guardan las claves de recuperación en un pendrive. Hazlo antes de tocar nada del arranque."],
        notes: ["«Elementos sospechosos» señala tareas, servicios y programas de inicio con rasgos típicos de software no deseado. Es una pista para mirar, no una condena."],
        go: ["security"],
      },
      {
        id: "history",
        title: "Historial",
        what: "Todo lo que ha pasado en el equipo: la línea de tiempo (cambios, avisos, diagnósticos, actualizaciones, apagados bruscos), los puntos de restauración, el diario de cambios con su «Deshacer» y el registro técnico de AdminOps.",
        go: ["history"],
      },
      {
        id: "bisect",
        title: "Encontrar el cambio que lo rompió",
        what: "Si algo dejó de funcionar después de varios cambios, AdminOps deshace la mitad y te pregunta «¿Ya funciona?»; según la respuesta sigue con una mitad u otra hasta dar con el culpable, y vuelve a aplicar el resto.",
        notes: ["Solo entran los cambios que se pueden deshacer y volver a aplicar."],
        go: ["history"],
      },
      {
        id: "processes",
        title: "Procesos",
        what: "Qué está usando procesador, memoria y disco ahora mismo. Agrupado por programa: un navegador cuenta como uno, con la suma de todos sus procesos.",
        how: ["Arriba, los dos que más pesan ahora: púlsalos para ir a ellos.", "Pulsa un programa para ver sus datos; la flecha enseña sus procesos.", "«Finalizar el programa» cierra todos sus procesos. «Pausar» congela la lista para elegir con calma."],
        notes: ["Finalizar un programa pierde lo que no esté guardado en él.", "Los procesos de Windows marcados con candado no se pueden finalizar desde aquí: cerrarlos puede colgar el equipo."],
        go: ["processes"],
      },
      {
        id: "why-not-responding",
        title: "¿Por qué no responde?",
        what: "En un programa colgado, «¿Por qué?» dice a qué está esperando (una unidad de red que no contesta, un archivo, otro programa) y qué hacer: reconectar, esperar o cerrarlo sabiendo que se pierde lo no guardado.",
        go: ["processes"],
      },
      {
        id: "space",
        title: "Discos: espacio",
        what: "Qué ocupa el disco, carpeta por carpeta y por tipo de archivo (vídeo, correo guardado, instaladores…), con los archivos más grandes y los grandes que nadie toca hace más de un año. Y lo que se puede liberar sin riesgo.",
        how: [
          "Elige la unidad y «Analizar» (o doble clic en la unidad).",
          "En «Carpetas», el mapa enseña cada carpeta como un rectángulo de su tamaño. Un clic la señala y enseña su ficha: cuánto ocupa, qué parte es de la carpeta y del total, cuántos archivos y cuándo cambió por última vez. Doble clic entra.",
          "La barra de colores dice de qué está llena la carpeta en la que estás. Pulsa un color para ver los archivos más grandes de ese tipo.",
          "«Archivos» tiene cuatro listas: los más grandes, los que nadie toca hace un año, los de la carpeta en la que estás y los del tipo elegido. Se filtran por nombre o extensión.",
          "Marca carpetas y archivos de cualquier lista: abajo sale lo marcado y cuánto suma. «A la papelera» lo manda todo de una vez, y las cifras se ponen al día sin volver a analizar.",
          "«Archivos duplicados» busca el mismo archivo guardado varias veces. De cada grupo, «Marcar las copias» deja la primera y marca las demás; mira antes dónde está cada una.",
          "«Liberar lo verde», en «Qué puedes liberar», vacía de una vez los sitios seguros.",
        ],
        notes: [
          "Con AdminOps abierto como administrador, en discos NTFS se lee de una vez el índice de archivos del disco (como WizTree): un disco con millones de archivos, en segundos. Debajo del resultado lo dice («leyendo el índice del disco»). Sin administrador, en discos que no son NTFS o en una subcarpeta de un disco mecánico, se recorre carpeta a carpeta, como siempre.",
          "Leyendo el índice, un archivo con varios nombres (los enlaces de Windows en WinSxS, por ejemplo) se cuenta una vez, en la carpeta de su primer nombre: por eso System32 o WinSxS pueden pesar distinto que en el Explorador.",
          "Desde aquí no se pueden borrar Windows, un programa instalado entero ni un perfil de usuario: cada cosa se quita desde su sitio (Limpieza, Programas, Usuarios).",
          "Lo que sea demasiado grande para la papelera, Windows lo borra del todo.",
          "Los duplicados de más de 256 MB se comparan por muestras (principio, final y dieciséis trozos), no enteros: lo dice cada grupo.",
        ],
        go: ["space", "space"],
      },
      {
        id: "disk-health",
        title: "Discos: salud y reparación",
        what: "El estado de cada disco dicho en claro (bien, vigilar, cambiar ya), su evolución entre lecturas, si está cifrado, y las reparaciones de Windows: reparar el sistema de archivos y buscar sectores dañados. Para un disco que falla, «Rescatar archivos» copia lo que se pueda leer a otro disco.",
        how: ["Si el veredicto es «cambiar ya»: primero rescata los datos, después repara.", "«Reparar disco» puede pedir reiniciar si es el disco de Windows.", "Las herramientas de pendrive miden su velocidad real y comprueban que la capacidad no es falsa."],
        notes: ["La prueba de capacidad y el formateo borran lo que haya en la unidad.", "Buscar sectores dañados en un disco grande puede tardar horas. Se puede cancelar."],
        go: ["space", "health"],
      },
      {
        id: "tweaks",
        title: "Optimizar Windows",
        what: "Limpieza, rendimiento, privacidad, servicios e inicio de Windows en un solo sitio, con buscador. Cada ajuste dice qué hace, qué riesgo tiene y cómo está ahora en el equipo.",
        how: ["Busca o recorre la categoría.", "Lee la explicación y el nivel de riesgo antes de aplicar.", "«Aplicar» lo cambia; «Deshacer» lo devuelve a como estaba."],
        notes: [
          "Limpieza borra archivos: eso no se deshace.",
          "Inicio de Windows activa o desactiva lo que arranca con el equipo, igual que el Administrador de tareas: no borra nada.",
          "Si no sabes para qué sirve un servicio, no lo desactives.",
        ],
        go: ["tweaks"],
      },
    ],
  },
  {
    id: "support",
    title: "Soporte",
    intro: "El trabajo diario con personas y clientes.",
    topics: [
      ...(WEB_TICKETS ? ([{
        id: "tickets",
        title: "Tickets",
        what: "La web de tickets o la intranet de tu empresa dentro de AdminOps, con la sesión recordada. Funciona como un navegador: la dirección guardada es solo la página de inicio, y desde ella puedes ir a cualquier otra.",
        how: [
          "«Añadir portal»: nombre y dirección. Puedes guardar varios y cambiar de uno a otro.",
          "La barra de direcciones admite cualquier dirección; atrás, adelante, recargar e inicio funcionan como en un navegador.",
          "«Entrar solo» rellena el usuario y la contraseña guardados; en las páginas normales no envía el formulario, lo deja listo.",
        ],
        notes: ["Las páginas de un portal no tienen acceso a AdminOps ni al equipo: están aisladas.", "«Sesión privada» no guarda nada en el equipo y cierra la sesión al salir. Úsala en equipos ajenos."],
        go: ["tickets"],
      }] as GuideTopic[]) : []),
      {
        id: "mail-teams",
        title: "Correo y Teams",
        what: "Outlook y Teams en su versión web, dentro de AdminOps: no hay que instalarlos ni configurarlos en el equipo del cliente. Sirven la cuenta del trabajo y la personal. Se abren desde sus iconos de la barra de arriba, estés donde estés.",
        how: ["La primera vez se pregunta cómo abrirlos: dentro de AdminOps, en el navegador o en la aplicación de Windows (si está instalada).", "Se cambia en Ajustes → Portales y correo → «Cómo se abren Teams y el Correo»."],
        notes: ["Para hablar en una reunión, Windows pide permiso de micrófono y cámara la primera vez.", "Si tardan en abrir, es la web de Microsoft cargando: AdminOps lo dice en una barra y ofrece recargar."],
        go: ["mail"],
      },
      {
        id: "inventory",
        title: "Inventario",
        what: WEB_TICKETS
          ? "Todo el inventario en un sitio. «Mi inventario»: el parque de equipos con la ficha de cada uno y un veredicto (seguir, mejorar, renovar), exportable a Excel. «Inventario web»: la web de inventario de tu empresa dentro de AdminOps, con los datos de este equipo a mano para rellenar el formulario."
          : "El parque de equipos con la ficha de cada uno y un veredicto (seguir, mejorar, renovar), exportable a Excel.",
        notes: WEB_TICKETS ? ["La web de inventario navega con libertad, como Tickets."] : [],
        go: ["inventory"],
      },
      {
        id: "people",
        title: "Personas",
        what: "La ficha de alguien del dominio de la empresa: si su cuenta está bloqueada, desactivada o con la contraseña caducada, en qué equipo está, y los casos que ya tuvo. Desde ahí se desbloquea o se le da una contraseña temporal.",
        how: ["Busca por nombre, usuario, correo o extensión.", "Si la cuenta tiene un problema, sale arriba con el botón que lo arregla.", "Las últimas personas abiertas quedan en «Recientes»."],
        notes: ["Funciona con tus propios permisos en el dominio: puedes ver y cambiar lo mismo que en la consola de Active Directory, ni más ni menos.", "Solo tiene sentido en un equipo unido a un dominio."],
        go: ["people", "people"],
      },
      {
        id: "clients",
        title: "Clientes",
        what: "Las fichas de tus clientes: sus datos, sus equipos, las visitas con sus informes, las garantías vigentes y cuándo les toca mantenimiento.",
        how: ["Las cifras de arriba resumen; «Mantenimiento cerca o vencido» filtra la lista.", "En la ficha: «Empezar sesión» abre una sesión de servicio con ese cliente; «Agendar» apunta una visita."],
        go: ["people", "clients"],
      },
      {
        id: "agenda",
        title: "Agenda",
        what: "Visitas, tareas, llamadas y reuniones, con cliente o sin él. Tres vistas: lista (hoy, mañana, la semana), mes e historial. Windows avisa 30 minutos antes.",
        how: [
          "La línea de arriba apunta algo rápido escribiéndolo.",
          "En la vista de mes, arrastra una cosa a otro día para moverla.",
          "«Atrasado» enseña lo que pasó sin marcarse: márcalo como hecho, pásalo a hoy o cancélalo.",
          "Historial: lo hecho y lo cancelado, por meses, con «Repetir».",
        ],
        go: ["agenda"],
      },
      {
        id: "contacts",
        title: "Contactos",
        what: "A quién llamar y para qué: extensiones, correos, quién sustituye a quién. Viaja contigo en el pendrive.",
        how: ["Busca con prefijos: «ext:», «empresa:», «#etiqueta».", "Importa desde Excel (CSV) o vCard; exporta a los mismos formatos.", "Hay papelera de 30 días y copias automáticas."],
        go: ["contacts"],
      },
      {
        id: "knowledge",
        title: "Soluciones",
        what: "Qué hacer ante cada problema: soluciones paso a paso (las que trae AdminOps y las tuyas), plantillas de texto para responder al cliente, y notas de cada equipo y de cada red.",
        how: ["Al cerrar una sesión de servicio puedes guardar lo que funcionó como solución.", "Las plantillas rellenan solas el nombre del equipo, el usuario, la fecha y tu nombre."],
        go: ["knowledge"],
      },
    ],
  },
  {
    id: "network",
    title: "Red",
    intro: "Todo lo de la red, en una pantalla con cuatro secciones. Tiene su propia área: Red.",
    topics: [
      {
        id: "router",
        title: "Red y router",
        what: "La red en la que está el equipo: dirección, puerta de enlace, DNS e IP pública. El panel del router se abre dentro de AdminOps, con su acceso guardado y cifrado. Comprueba la seguridad del router y de la Wi‑Fi y genera un código QR para conectar un móvil.",
        notes: ["Los routers usan un certificado propio que los navegadores no reconocen. AdminOps lo acepta solo para direcciones de la red local."],
        go: ["router", "router"],
      },
      {
        id: "devices",
        title: "Dispositivos",
        what: "Todo lo que está conectado a la red: IP, MAC, fabricante y, cuando se puede saber, tipo y modelo. Puedes ponerles nombre, apuntar su función y su responsable, y marcar los que importan para que AdminOps avise si dejan de responder.",
        how: ["«Buscar» recorre la red.", "Los nuevos desde la última búsqueda salen marcados.", "Ordena por cualquier columna; las IP se ordenan como números."],
        notes: ["Los móviles modernos usan una MAC distinta en cada red: por eso a veces no se sabe el fabricante.", "Busca solo en la red local en la que estás. No explora otras redes."],
        go: ["router", "devices"],
      },
      {
        id: "speed",
        title: "Velocidad y diagnóstico",
        what: "Prueba de velocidad (bajada, subida y latencia) con su historial, diagnóstico de la conexión, «Reparar la red» con la comprobación antes y después, y el estado de la tarjeta Wi‑Fi.",
        notes: ["«Reparar la red a fondo» reinicia la configuración de red de Windows y puede pedir reiniciar el equipo. Las redes Wi‑Fi guardadas se conservan."],
        go: ["router", "speed"],
      },
      {
        id: "netusage",
        title: "Uso de la red",
        what: "Para «Internet va lento» cuando el culpable está dentro de casa: la subida y la bajada de cada programa en vivo, a dónde se conecta y cuánto lleva hoy.",
        how: ["Ordena por bajada o subida para ver quién se la come.", "Si es OneDrive sincronizando, «Pausar 2 h» lo cierra y lo vuelve a abrir solo a las 2 horas; «Reanudar ahora» lo adelanta."],
        notes: ["«Hoy» es lo que AdminOps midió mientras miraba (esta pantalla o el vigilante en marcha), no todo el día del equipo."],
        go: ["router", "usage"],
      },
      {
        id: "netwatch",
        title: "Vigilante de la conexión",
        what: "Para «se me corta Internet a ratos». Se deja en marcha y cada 5 segundos hace un ping al router y a Internet; apunta cada corte con su hora, cuánto duró y de quién era la culpa: del router (no contestaba ni él) o de Internet (el router sí, fuera no).",
        how: ["«Poner en marcha» y deja AdminOps abierta el tiempo que haga falta (minimizada vale).", "La gráfica enseña la última hora y media, con los cortes en rojo.", "«Copiar resumen» deja un texto con todos los cortes listo para el proveedor de Internet."],
        notes: ["Un ping perdido suelto no cuenta como corte: hacen falta dos comprobaciones fallidas seguidas.", "Los cortes se guardan aunque se cierre AdminOps; «Borrar» los quita."],
        go: ["router", "watch"],
      },
      {
        id: "nettools",
        title: "Herramientas de red",
        what: "Ping y traza de ruta en vivo, puertos abiertos por programa, cambio de DNS con un clic, editor del archivo hosts y calculadora de red (rango, máscara, cuántos equipos caben y si dos IP están en la misma red).",
        notes: ["Un cambio de DNS se puede deshacer desde el diario."],
        go: ["router", "tools"],
      },
    ],
  },
  {
    id: "apps",
    title: "Programas",
    intro: "Los programas del equipo y cómo dejar uno nuevo listo.",
    topics: [
      {
        id: "update",
        title: "Actualizar programas y Windows",
        what: "Programas con versión nueva (usa winget, la herramienta de Windows) para actualizarlos en lote, y Windows Update: qué falta, el historial con cada error explicado, pausar y ocultar una actualización que da problemas.",
        how: [
          "En Windows Update, cada fallo dice su código en una frase y lo que AdminOps comprobó en este equipo (espacio de la partición reservada, servicios, componentes).",
          "«Probar» aplica el arreglo que toca; si no basta, «Siguiente paso» propone el siguiente. Después, vuelve a buscar actualizaciones para comprobarlo.",
        ],
        notes: ["Los arreglos de Windows Update necesitan abrir AdminOps como administrador."],
        go: ["apps", "update"],
      },
      {
        id: "install",
        title: "Instalar en lote",
        what: "Tras formatear: marcas los programas de un catálogo comprobado, o una lista tuya guardada, y se instalan todos solos.",
        how: [
          "«Empresa» enseña solo lo que se usa en una oficina; «Todo» añade juegos y programas de uso personal.",
          "«Personalizar» deja ocultar los programas o las categorías que no usas. Se guarda y viaja con tus datos.",
          "Marca los programas o carga una lista. Las categorías de arriba filtran.",
          "«Instalar». Cada programa tiene su fila: en cola, descargando, instalando, listo. Si uno falla se queda en su fila con «Reintentar» y «Saltar»; si es porque el programa está abierto, «Cerrar y seguir». Al final, un resumen.",
        ],
        notes: ["Necesita Internet y winget, que viene con Windows 11 y con las versiones recientes de Windows 10."],
        go: ["apps", "install"],
      },
      {
        id: "uninstall",
        title: "Desinstalar y quitar preinstaladas",
        what: "Desinstala uno o varios programas, en silencio cuando se puede, y manda a la papelera lo que dejan atrás. «Bloatware» lista las aplicaciones preinstaladas con una recomendación para cada una.",
        notes: ["Desinstalar no se deshace. Las aplicaciones de la Tienda se pueden volver a instalar desde ella."],
        go: ["apps", "uninstall"],
      },
      {
        id: "recipes",
        title: "Preparar equipos",
        what: "Plantillas: todo lo que haces a un equipo nuevo (quitar preinstaladas, instalar programas, aplicar ajustes, crear el usuario, ponerle nombre, unirlo al dominio), de una vez y siempre igual. Perfiles: grupos de ajustes que se aplican juntos (Oficina, Gaming, Equipo viejo, Privacidad máxima, o los tuyos).",
        how: [
          "Si un paso pide reiniciar, «Reiniciar y seguir»: al volver a entrar en Windows, AdminOps se abre solo y sigue por donde iba («Seguido tras reiniciar · paso 3 de 5»). «Parar el plan» lo cancela.",
          "Al cerrar un caso, «Guardar como plantilla» convierte lo que se hizo en una plantilla. Lo de riesgo medio o alto sale desmarcado: eso se elige a propósito.",
        ],
        notes: ["Las contraseñas se piden al ejecutar la plantilla y nunca se guardan.", "Un perfil se puede deshacer entero o ajuste por ajuste.", "Un plan de hace más de 24 horas ya no se retoma solo."],
        go: ["recipes"],
      },
    ],
  },
  {
    id: "admin",
    title: "Oficina y Remoto",
    intro: "Usuarios, cuentas y lo que la oficina comparte (Oficina), y cómo llegar a otros equipos (Remoto).",
    topics: [
      {
        id: "users",
        title: "Usuarios y cuentas: usuarios de este equipo",
        what: "Las cuentas de este equipo: crear, cambiar la contraseña, hacer administrador o estándar, desactivar, renombrar y eliminar. La ficha de cada cuenta avisa de lo que conviene revisar: contraseña caducada, administrador sin contraseña, cuentas integradas activas o cuentas que nadie usa.",
        notes: [
          "AdminOps no deja el equipo sin un administrador activo, ni permite borrar la cuenta que tiene la sesión abierta.",
          "Cambiar la contraseña de otro usuario le hace perder sus archivos cifrados con EFS y las contraseñas que Windows le tenía guardadas.",
          "Al renombrar una cuenta, su carpeta personal conserva el nombre antiguo. Es normal; no la renombres a mano.",
        ],
        go: ["users", "users"],
      },
      {
        id: "accounts",
        title: "Usuarios y cuentas: cuentas y dominio",
        what: "Con qué cuentas entra este equipo (Microsoft, profesionales, de Office) y las credenciales que Windows recuerda. Y el dominio de la empresa: estado, unir, sacar, reparar la relación de confianza y cambiar el nombre del equipo.",
        notes: ["Antes de sacar un equipo del dominio, comprueba que hay una cuenta local de administrador con contraseña conocida: si no, nadie podrá entrar.", "Borrar una credencial guardada arregla el típico «pide la contraseña una y otra vez»."],
        go: ["users", "accounts"],
      },
      {
        id: "printers",
        title: "Impresoras",
        what: "Impresoras instaladas con su marca, modelo y conexión (y, en las de red, serie y páginas), si su driver es el bueno, la cola de impresión, página de prueba, la predeterminada y quitar las que sobran. Las RICOH y EPSON conectadas sin instalar salen arriba con «Instalarla».",
        how: ["Pulsa el estado del driver para abrir su ficha: lo que tiene, lo que hay más nuevo y de dónde sale.", "«Actualizar driver» guarda una copia del actual, pone el nuevo conservando nombre y puerto, imprime una página de prueba y pregunta si salió bien; si no, «Deshacer».", "Con varias de la misma marca, «Actualizar las RICOH» o «las EPSON» las hace en fila y deja un resumen para el ticket."],
        notes: ["Actualizar e instalar necesitan abrir AdminOps como administrador y no se hacen en modo auditoría.", "«Sin comparar» quiere decir que ni Windows Update ni tu biblioteca tienen ese modelo: no significa que esté al día."],
        go: ["printers", "printers"],
      },
      {
        id: "scanners",
        title: "Escáneres",
        what: "Los escáneres RICOH (fi y ScanSnap) y EPSON: su driver, si funciona y si está instalado el programa con el que se escanea (PaperStream, Epson Scan 2, ScanSnap Home).",
        how: [
          "«Probar escaneo» pide una página por Windows y te la enseña: si sale, el escáner funciona y el problema está en el programa.",
          "Si falta el programa y su instalador está en tu biblioteca, «Instalar» lo abre (Windows pedirá permiso).",
          "«Escanear a carpeta», para que la RICOH o la EPSON de red deje los escaneos en este equipo: «Preparar este equipo» crea la carpeta, la comparte, crea un usuario local con una contraseña fácil de dictar y abre el cortafuegos. Después enseña en grande lo que hay que escribir en la impresora.",
          "«Esperar un escaneo de prueba»: si llega, lo dice («Llegó… · 2 páginas»); si no, «¿Por qué no llega?» repasa red, usuario, recurso compartido y la versión de SMB.",
        ],
        notes: [
          "Preparar la carpeta necesita abrir AdminOps como administrador. «Deshacer todo» quita lo que se creó.",
          "La contraseña no se guarda: si se pierde, «Contraseña nueva». Con la red como Pública, el cortafuegos no se abre sin un paso aparte.",
          "SMB1 (el de las impresoras muy antiguas) solo se explica: AdminOps no lo activa, porque es inseguro.",
        ],
        go: ["scanners"],
      },
      {
        id: "drivers",
        title: "Drivers",
        what: "Tu biblioteca de drivers de RICOH y EPSON, en una carpeta o en el pendrive. AdminOps lee cada paquete por dentro (versión y modelos que cubre) y elige solo el que toca.",
        how: ["«Añadir paquete»: una carpeta, un .zip o el instalador del fabricante.", "«Bajar de RICOH / EPSON» abre la página oficial del modelo (el modelo queda copiado para buscarlo); cuando el archivo llega a Descargas, AdminOps lo recoge y ofrece guardarlo e instalarlo."],
        notes: ["Los drivers salen de Windows Update, de tu biblioteca o de la web oficial de la marca: nunca de webs de terceros."],
        go: ["drivers"],
      },
      {
        id: "shares",
        title: "Carpetas compartidas",
        what: "Lo que este equipo comparte en la red: quién puede entrar y con qué permiso, cuánto ocupa cada carpeta y quién tiene archivos abiertos. Y el otro lado: las unidades de red de este equipo y lo que comparten otros.",
        how: [
          "«Quién puede entrar» cambia permisos sin volver a compartir.",
          "«¿Por qué no puede entrar?»: eliges carpeta y persona y dice qué se lo impide.",
          "El icono de mensaje copia las instrucciones para mandárselas a quien tiene que entrar.",
          "«Copia diaria» programa una copia de la carpeta a otro disco.",
        ],
        notes: [
          "El acceso real es lo que permitan la compartición y los permisos del disco a la vez: manda lo más restrictivo.",
          "La copia diaria nunca borra nada en la copia. No sustituye a una copia de seguridad fuera del equipo.",
          "AdminOps no guarda contraseñas de otros equipos: si las piden, las pide y las guarda Windows.",
        ],
        go: ["printers", "shares"],
      },
      {
        id: "remote",
        title: "Acceso remoto",
        what: "Tu agenda de equipos para conectarte: Escritorio remoto con sus opciones, o el identificador de AnyDesk, RustDesk o TeamViewer. Cada ficha dice si el equipo contesta. También enciende equipos por la red. «Dejar este equipo listo» activa de una vez lo que hace falta para administrarlo desde otro equipo de la oficina, y «Este equipo se puede administrar desde otro AdminOps» permite enlazarlo con el AdminOps de tu técnico. Con «Que lo atienda el equipo, siempre», Windows atiende el enlace desde que arranca, aunque nadie tenga AdminOps abierto.",
        notes: [
          "Para recibir Escritorio remoto, el equipo necesita Windows Pro; Windows Home solo puede conectarse a otros.",
          "No abras el puerto de Escritorio remoto del router a Internet.",
          "Los interruptores los cambia el técnico, con AdminOps abierto como administrador, y solo abren el cortafuegos a la red local.",
          "«Que lo atienda el equipo, siempre» es una tarea del sistema de Windows (\\AdminOps\\Enlace en el Programador de tareas), no un programa en segundo plano de tu cuenta. Necesita AdminOps instalado, y el enlace pasa a ser del equipo: vale para cualquier persona que lo use.",
          "Como el equipo atiende con permisos completos, ahí no se enlaza comparando un código: solo con el enlace de la empresa. Por eso el interruptor pide haber importado antes la configuración de empresa de tu técnico con su casilla marcada. Los enlaces que ese equipo tuviera de antes, hechos con código en una cuenta, dejan de valer: hay que enlazarlo otra vez desde el equipo del técnico.",
          "Si la red del equipo está marcada como «Pública», Windows no deja entrar el enlace: la tarjeta lo avisa y lo cambia a privada.",
          "El enlace de la empresa: la configuración de empresa que exporta el técnico lleva su llave pública. En el equipo donde se importe con administrador, marcando su casilla, ese técnico enlaza sin comparar código. Se quita con «Dejar de confiar».",
        ],
        go: ["remote"],
      },
      {
        id: "stations",
        title: "Equipos de la red",
        what: "«En esta red» busca los equipos de la oficina y enseña cada uno con su nombre o apodo, quién tiene la sesión, el espacio libre y los días sin reiniciar; desde su tarjeta te conectas por el mejor camino, lo limpias, le mandas un mensaje, lo reinicias con aviso o lo enciendes por la red. Los apagados se recuerdan por su tarjeta de red. «Enlazados» es el tablero de los equipos que administras con AdminOps: cómo está cada uno, cuál pide atención y cuál no responde, con el motivo. «Listas de puestos» son tus listas de siempre, para comprobar muchos de una vez con lo grave arriba.",
        notes: [
          "Un equipo «enlazado» con AdminOps se administra sin entrar en su pantalla: limpieza a fondo, instalar programas del catálogo, ajustes con vuelta atrás, avisos, mandarle un archivo y la revisión completa con sus pruebas. Se enlaza una vez: los dos equipos enseñan un código y alguien lo acepta allí.",
          "Lo que haces por el enlace corre con los permisos de quien lo atienda en ese equipo: AdminOps o su barra (lo que pida administrador te lo dice), o el propio equipo, con permisos completos, si allí está activado «Que lo atienda el equipo, siempre».",
          "Lo que tarda (limpiar, instalar, revisar) se ve avanzar en una franja abajo, aunque cierres la ventana. Cada cosa queda en el «Historial» de ese equipo, y la persona lo ve en su Panel, en «Lo que hizo tu técnico».",
          "Un enlazado que no responde dice por qué (apagado, cambió de dirección, cortafuegos, AdminOps cerrado) y qué hacer: encenderlo por la red, buscarlo o «Avisarme cuando vuelva».",
          "Desde su Panel, la persona puede «Pedir ayuda a mi técnico»: te sale un aviso y el equipo sube arriba en «Enlazados». Con «Visto», ella sabe que ya lo has leído.",
        ],
        go: ["stations"],
      },
      {
        id: "tools",
        title: "Herramientas de Windows",
        what: "Las herramientas de Windows de siempre a un clic (servicios, conexiones de red, visor de eventos, registro, BIOS…), tus propios accesos directos, y los atajos de teclado de Windows y de los programas habituales. Está abajo en la columna de áreas.",
        go: ["tools"],
      },
      {
        id: "file-holders",
        title: "¿Quién tiene ese archivo?",
        what: "Para el «está abierto en otro programa» o el USB que no se deja expulsar: suelta el archivo, la carpeta o la unidad y AdminOps dice qué programa lo tiene o quién lo tiene abierto por la red, y lo cierra si se lo pides.",
        notes: ["Para ver lo abierto por la red hace falta abrir AdminOps como administrador."],
        go: ["tools"],
      },
      {
        id: "mini",
        title: "AdminOps en miniatura",
        what: "Ctrl+Alt+A (o desde el menú «⋯») encoge AdminOps a una barra pequeña, siempre encima, en una esquina: el síntoma, los arreglos que tocan y el reloj del caso, sin tapar la pantalla del usuario ni enseñar tus datos.",
        go: ["tools"],
      },
      {
        id: "tray-fixes",
        title: "Arreglos desde la bandeja",
        what: "El icono junto al reloj ofrece los arreglos de cada día sin abrir AdminOps (vaciar la cola, renovar la IP, reiniciar el Explorador, limpiar temporales). Eliges cuáles en Ajustes → General; al terminar, una notificación dice cómo fue.",
        notes: ["El modo auditoría también los bloquea aquí."],
        go: ["tools"],
      },
    ],
  },
  {
    id: "data",
    title: "Datos del equipo",
    intro: "Los archivos del usuario: moverlos, protegerlos, borrarlos y recuperarlos. Está en el área Este equipo.",
    topics: [
      {
        id: "migrate",
        title: "Copia de datos",
        what: "Copia el Escritorio, Documentos, Imágenes, los marcadores de los navegadores y las redes Wi‑Fi de un usuario a un disco externo, y los restaura en el equipo nuevo sin sobrescribir lo que ya haya.",
        go: ["data", "migrate"],
      },
      {
        id: "vault",
        title: "Caja fuerte",
        what: "Una unidad cifrada con contraseña que se guarda en un solo archivo y se abre con doble clic, aunque AdminOps no esté. En Windows Home, una carpeta cifrada en un archivo comprimido.",
        notes: ["Si se pierde la contraseña, lo de dentro no se puede recuperar. No hay puerta trasera."],
        go: ["data", "vault"],
      },
      {
        id: "wipe",
        title: "Borrado seguro",
        what: "Borra archivos sobrescribiéndolos para que no se puedan recuperar, limpia el espacio libre de un disco, y guía para dejar un equipo listo antes de venderlo o donarlo.",
        notes: ["No tiene vuelta atrás. Comprueba dos veces lo que has elegido.", "En discos SSD el borrado por sobrescritura no garantiza lo mismo que en discos mecánicos; para vender un equipo, lo más seguro es cifrar el disco entero y después restablecer Windows."],
        go: ["data", "wipe"],
      },
      {
        id: "recover",
        title: "Recuperar archivos",
        what: "Intenta recuperar archivos borrados con la herramienta de Microsoft para eso, sin tocar la consola.",
        how: [
          "Elige el disco donde estaban y otro disco distinto donde guardar lo recuperado.",
          "Cuanto antes, mejor: deja de usar el disco en cuanto notes la pérdida.",
          "Para «se cerró Word y no lo guardé», la pestaña «Sin guardar de Office»: las copias de autorrecuperación, los documentos sin guardar y los temporales, con vista previa. «Abrir una copia» nunca toca el original.",
          "Como administrador, busca también en las versiones anteriores que guarda Windows.",
        ],
        notes: ["No siempre se puede. En discos SSD, lo borrado suele desaparecer de verdad en poco tiempo."],
        go: ["data", "recover"],
      },
      {
        id: "family",
        title: "Control parental",
        what: "Filtro de webs para adultos y de malware, sitios bloqueados y horario de uso para una cuenta del equipo.",
        notes: ["El menor debe usar una cuenta estándar, no de administrador: con una de administrador puede quitarlo."],
        go: ["data", "family"],
      },
    ],
  },
  {
    id: "settings",
    title: "Ajustes de AdminOps",
    intro: "Lo que se puede personalizar. Tiene buscador arriba.",
    topics: [
      {
        id: "settings-all",
        title: "Las secciones de Ajustes",
        what: "General (modo, arranque, copias, dónde se guardan los datos), Apariencia (tema, color, tamaño), Navegación (barra lateral y atajos), Portales y correo, Seguridad (bloqueo con PIN), Informes y cobros (tu marca, firma, impuestos, tipos de visita), Rendimiento y Acerca de.",
        how: ["Escribe en el buscador lo que quieres cambiar: «zoom», «firma», «inactividad».", "Los cambios de la sección Informes se guardan con el botón de abajo; los demás, al momento."],
        go: ["settings"],
      },
      {
        id: "lock",
        title: "Bloqueo con PIN",
        what: "Protege AdminOps con un PIN o una contraseña: se pide al abrir y tras un tiempo sin usarla. En el pendrive protege además las contraseñas guardadas.",
        notes: ["Si olvidas el PIN, puedes abrir AdminOps con la contraseña de Windows, pero en el pendrive las contraseñas guardadas no se recuperan: habrá que volver a guardarlas."],
        go: ["settings", "security"],
      },
      {
        id: "backup",
        title: "Copias de tus datos",
        what: "Tres maneras: la copia automática a otra carpeta cada pocos días, la copia cifrada a mano («Seguridad de tus datos») y la «Configuración de empresa», que exporta los datos de la empresa y los portales para que otro técnico empiece con todo listo.",
        notes: ["La configuración de empresa no lleva contraseñas, sesiones, tu nombre ni tu firma."],
        go: ["settings", "data"],
      },
    ],
  },
  {
    id: "responsibility",
    title: "Responsabilidad y buenas prácticas",
    intro: "AdminOps es una herramienta potente. Usarla bien es cosa de quien la maneja.",
    topics: [
      {
        id: "authorization",
        title: "Trabaja solo en equipos autorizados",
        what: "Usa AdminOps en equipos tuyos o en los que tengas permiso expreso de su dueño o de la organización. Ver las contraseñas de las Wi‑Fi guardadas, las cuentas o los archivos de un equipo sin permiso no es soporte técnico.",
        notes: ["En una empresa, sigue sus normas: si exigen pasar por su departamento de sistemas para instalar un programa, pásalo. La guía de instalación para sistemas explica qué permisos pide AdminOps y qué conexiones hace."],
      },
      {
        id: "before",
        title: "Antes de tocar",
        what: "Tres costumbres que evitan casi todos los disgustos.",
        how: [
          "Copia de seguridad de lo que no se pueda perder, antes de reparar discos, cambiar cuentas o formatear.",
          "Un diagnóstico antes y otro después: sabrás qué cambió y podrás demostrarlo.",
          "Las claves de recuperación de BitLocker a un pendrive antes de tocar nada del arranque o de la BIOS.",
        ],
      },
      {
        id: "judgement",
        title: "El criterio es tuyo",
        what: "AdminOps propone y explica; no decide. Un ajuste recomendado para un equipo de oficina puede no convenir a otro. Lee la explicación y el nivel de riesgo, y aplica solo lo que entiendas.",
        notes: ["Ante la duda, usa el modo auditoría para mirar sin tocar, o consulta antes de aplicar.", "El programa se entrega sin garantía. Los términos de uso, en esta misma ventana, lo detallan."],
      },
      {
        id: "antivirus",
        title: "Avisos de Windows y del antivirus",
        what: "AdminOps no está firmado digitalmente, así que Windows muestra «Windows protegió su PC» al instalarlo: «Más información» → «Ejecutar de todas formas». Un antivirus de empresa puede pedir confirmación, porque AdminOps cambia la configuración del sistema.",
        notes: ["Descárgalo solo de su origen oficial.", "AdminOps no intenta esquivar al antivirus. Si bloquea una acción, lo dice; la solución es que el responsable del antivirus lo autorice."],
      },
    ],
  },
  {
    id: "help",
    title: "Si algo falla",
    intro: "Qué hacer cuando AdminOps no hace lo que esperabas.",
    topics: [
      {
        id: "report-problem",
        title: "Reportar un problema",
        what: "Describes lo que pasó y AdminOps prepara un correo para el autor con un archivo de diagnóstico adjunto. El correo se abre en tu programa de correo: lo revisas y lo envías tú.",
        how: ["Esta ventana → «Reportar un problema».", "Cuenta qué hacías, qué esperabas y qué pasó. Si se repite siempre, dilo.", "«Preparar el correo»."],
        notes: ["El archivo lleva el registro de actividad, el último diagnóstico y la versión. Puede contener el nombre del equipo y del usuario: ábrelo antes si quieres ver qué va."],
      },
      {
        id: "log",
        title: "El registro técnico",
        what: "Todo lo que AdminOps ejecuta queda anotado, con sus errores y lo que tardó. Está en Historial → Registro técnico.",
        go: ["history"],
      },
      {
        id: "stuck",
        title: "Una pantalla no carga",
        what: "Si una pantalla no puede leer algo, lo dice en un recuadro rojo con el motivo y un botón «Reintentar». F5 recarga la página que estás viendo.",
        notes: ["Si pasa en todas las pantallas, cierra AdminOps y vuelve a abrirlo. Si sigue, repórtalo."],
      },
    ],
  },
];

export interface GlossaryEntry {
  term: string;
  def: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  { term: "Administrador", def: "Cuenta de Windows con permiso para cambiar el sistema. AdminOps se abre sin ella («Modo usuario»); para aplicar cambios del sistema se pasa a «Modo técnico», que la pide." },
  { term: "Ajuste", def: "Un cambio concreto de la configuración de Windows que AdminOps sabe aplicar y deshacer." },
  { term: "Autorrecuperación", def: "Las copias que Word, Excel y PowerPoint guardan solas cada pocos minutos. Sirven para rescatar un documento que se cerró sin guardar." },
  { term: "BitLocker", def: "El cifrado de discos de Windows. Si el disco está cifrado y se pierde la clave de recuperación, los datos no se pueden leer." },
  { term: "Bloatware", def: "Aplicaciones que vienen preinstaladas con el equipo y que casi nadie pidió." },
  { term: "Caso", def: "Una incidencia de una persona, con lo que se hizo para resolverla. Al cerrarlo queda en su ficha." },
  { term: "Checklist", def: "La lista de comprobación de una visita. Algunos puntos se marcan solos al hacer la tarea con AdminOps." },
  { term: "Clave de recuperación", def: "El número largo que abre un disco cifrado con BitLocker cuando Windows no puede abrirlo solo." },
  { term: "Credencial guardada", def: "Un usuario y contraseña que Windows recuerda para una carpeta de red, una impresora o un escritorio remoto." },
  { term: "Diagnóstico", def: "El repaso automático del equipo. Se guarda para comparar el antes y el después." },
  { term: "Diario de cambios", def: "El registro de todo lo que AdminOps ha cambiado en un equipo, con el valor anterior de cada cosa." },
  { term: "DISM", def: "Herramienta de Windows que repara la imagen del sistema. Se usa cuando SFC no basta." },
  { term: "DNS", def: "El servicio que traduce nombres de webs a direcciones. Si falla, «no hay Internet» aunque la conexión esté bien." },
  { term: "Dominio", def: "La red de una empresa en la que las cuentas y los equipos se gestionan desde un servidor central (Active Directory)." },
  { term: "Driver", def: "El programa que permite a Windows usar una pieza del equipo. Un driver defectuoso causa pantallazos azules." },
  { term: "EDID", def: "La ficha que cada monitor da de sí mismo: marca, modelo y resolución nativa." },
  { term: "Escritorio remoto", def: "La forma que trae Windows de manejar un equipo desde otro." },
  { term: "Firma SMB", def: "Un sello que Windows puede exigir en cada conexión a sus carpetas compartidas. Algunas impresoras que escanean a carpeta no lo saben poner y no pueden entrar." },
  { term: "Hallazgo", def: "Cada cosa que encuentra el diagnóstico, con su gravedad." },
  { term: "Hosts", def: "Un archivo de Windows que fuerza a qué dirección va un nombre. Se usa para bloquear sitios, y el malware también lo usa." },
  { term: "Hz", def: "Las veces por segundo que se redibuja la pantalla. Lo normal es 60 o más; por debajo, la imagen parpadea o va a saltos." },
  { term: "IP", def: "La dirección de un equipo en la red. La IP pública es la que se ve desde Internet." },
  { term: "MAC", def: "El identificador de fábrica de una tarjeta de red." },
  { term: "Modo auditoría", def: "Estado en el que AdminOps solo mira: no cambia nada en el equipo." },
  { term: "Modo usuario", def: "AdminOps sin administrador: la interfaz reducida para quien usa el equipo. Es como abre siempre." },
  { term: "NTFS (permisos del disco)", def: "Los permisos de una carpeta en el disco. En una carpeta compartida se combinan con los de la compartición." },
  { term: "Pantallazo azul", def: "El error grave de Windows que detiene el equipo. El diagnóstico señala el driver probable." },
  { term: "Perfil (de ajustes)", def: "Un grupo de ajustes que se aplican juntos." },
  { term: "Perfil (de usuario)", def: "La carpeta personal de una cuenta de Windows: Escritorio, Documentos, configuración de sus programas." },
  { term: "PIN", def: "El código con el que se bloquea AdminOps." },
  { term: "Plantilla", def: "Una secuencia guardada de pasos para preparar un equipo, o un texto con huecos que se rellenan solos." },
  { term: "Portable", def: "La versión que no se instala: se ejecuta desde una carpeta o un pendrive y guarda ahí sus datos." },
  { term: "Portal", def: "Una web (correo, Teams, el panel de un router) abierta dentro de AdminOps." },
  { term: "Punto de restauración", def: "Una foto de la configuración de Windows a la que se puede volver." },
  { term: "Registro (de Windows)", def: "La base de datos donde Windows y los programas guardan su configuración." },
  { term: "Registro técnico", def: "El archivo donde AdminOps anota lo que ejecuta y sus errores." },
  { term: "Sector dañado", def: "Una zona del disco que ya no guarda bien los datos. Si aparecen más con el tiempo, el disco se está muriendo." },
  { term: "Seguimiento", def: "Un recordatorio para volver a mirar algo otro día." },
  { term: "Servicio", def: "Un programa de Windows que trabaja en segundo plano, sin ventana." },
  { term: "Sesión de servicio", def: "Una visita registrada de principio a fin, que termina en un informe." },
  { term: "SFC", def: "Herramienta de Windows que comprueba y repara los archivos del sistema." },
  { term: "SMART", def: "Los datos de salud que un disco da de sí mismo: horas de uso, errores, temperatura." },
  { term: "SmartScreen", def: "El filtro de Windows que avisa al ejecutar programas que no reconoce o que no están firmados." },
  { term: "SMB", def: "El lenguaje con el que Windows comparte carpetas e impresoras por la red. Su versión antigua, SMB1, es insegura." },
  { term: "Unidad de red", def: "Una letra (Z:, por ejemplo) que apunta a una carpeta compartida de otro equipo." },
  { term: "Versiones anteriores", def: "Las copias de archivos y carpetas que Windows guarda con los puntos de restauración, si están activados en ese disco." },
  { term: "Wake-on-LAN", def: "Encender un equipo apagado mandándole una señal por la red. Requiere cable y tenerlo activado en la BIOS." },
  { term: "WebView2", def: "El componente de Microsoft Edge, incluido en Windows, con el que AdminOps dibuja su ventana." },
  { term: "winget", def: "El instalador de programas de Windows. AdminOps lo usa para instalar y actualizar." },
];

// Los términos técnicos del glosario de bolsillo (el subrayado de puntos) también
// salen aquí, con qué hacer. Los que ya tenían definición propia se quedan con ella.
for (const g of TECH_GLOSSARY)
  if (!GLOSSARY.some((x) => x.term.toLowerCase() === g.term.toLowerCase())) GLOSSARY.push({ term: g.term, def: `${g.what} ${g.worry === "—" ? "" : `${g.worry} `}${g.todo}` });
GLOSSARY.sort((a, b) => a.term.localeCompare(b.term, "es"));

export interface FaqEntry {
  q: string;
  a: string;
}

export const FAQ: FaqEntry[] = [
  { q: "¿AdminOps envía mis datos a algún sitio?", a: "No. No tiene cuentas, ni servidor, ni telemetría. Solo se conecta a Internet para lo que tú le pides: comprobar si hay versión nueva, la prueba de velocidad, instalar programas y las webs que abres dentro." },
  { q: "Apliqué un ajuste y algo va peor. ¿Qué hago?", a: "Estado del equipo → Historial → Diario de cambios, busca el ajuste y pulsa «Deshacer». Si fueron varios, deshaz de uno en uno empezando por el último. Si el equipo no arranca bien, usa «Restaurar sistema» con el punto de restauración que se creó antes." },
  { q: "¿Por qué muchos botones están apagados?", a: "Porque AdminOps no está abierto como administrador, o porque el modo auditoría está activo. Al pasar el ratón por el botón dice el motivo." },
  { q: "¿Puedo usar el mismo pendrive en varios equipos?", a: "Sí, para eso está. Tus datos van en el pendrive; en cada equipo tendrás que entrar una vez en los portales (correo, Teams), porque Windows guarda esas sesiones por equipo." },
  { q: "Windows dice que el programa no es de confianza.", a: "AdminOps no está firmado digitalmente. En el aviso, «Más información» → «Ejecutar de todas formas». Descárgalo siempre de su origen oficial." },
  { q: "El antivirus bloqueó una acción.", a: "AdminOps cambia la configuración del sistema, y algunos antivirus de empresa lo vigilan. AdminOps no intenta saltárselo: quien administra el antivirus tiene que autorizarlo." },
  { q: "¿El modo usuario impide que alguien cambie cosas?", a: "AdminOps en modo usuario va sin administrador y solo enseña lo esencial; el modo técnico lo pide Windows. Lo que impide los cambios es Windows: para eso, la persona debe usar una cuenta estándar, sin la contraseña de un administrador." },
  { q: "Olvidé el PIN.", a: "Puedes abrir AdminOps con la contraseña de tu cuenta de Windows. En el pendrive, las contraseñas guardadas quedan ilegibles sin el PIN: tendrás que guardarlas de nuevo." },
  { q: "¿Una limpieza se puede deshacer?", a: "No. Lo que se limpia son archivos temporales y cachés que Windows y los programas vuelven a crear, pero lo borrado no se recupera." },
  { q: "¿Sirve en Windows Home?", a: "Sí. Algunas cosas dependen de la edición: recibir Escritorio remoto, BitLocker completo y unir el equipo a un dominio necesitan Windows Pro. AdminOps lo indica en cada pantalla." },
  { q: "¿Cómo paso mis datos a otro equipo?", a: "Ajustes → Datos y copias → «Seguridad de tus datos» hace una copia cifrada. En el otro equipo, el mismo sitio, «Restaurar una copia»." },
  { q: "¿Cómo actualizo AdminOps?", a: "Ajustes → Acerca de → Actualizaciones → «Buscar ahora»; si hay una versión nueva publicada, «Descargar e instalar» la baja y abre su instalador, que conserva tus datos. También puedes pasar a mano el instalador de la versión nueva por encima." },
];
