# Logbook: mantenimiento de moteles (Ocloudev)

Aplicación web pensada primero para el celular (se instala como app) para gestionar los **daños, pendientes y reparaciones** de varios moteles. Todo daño queda registrado con ubicación, foto, prioridad y responsable, y nadie lo pierde de vista hasta que se arregla y se comprueba con una foto final.

Sistema hermano de **Alfil** (turnos y nómina): misma arquitectura, mismo estilo y misma forma de desplegar.

## Instalar en el servidor

Todo está en [DESPLIEGUE.md](DESPLIEGUE.md). Primera vez:

```bash
git clone https://github.com/sebastianpitre/logbook.git ~/logbook && cd ~/logbook && sudo ./logbook.sh instalar
```

Después, para actualizar: `cd ~/logbook && sudo ./logbook.sh actualizar`.

`instalar` también deja el comando **`sudo puertos`**: el mapa de puertos de todo el servidor (qué proyecto usa cada uno, qué dominio llega ahí y alertas) y las reservas para que los proyectos no se pisen.

## Qué hace

| Pantalla | Para qué sirve |
|---|---|
| **Tablero** | Pestañas Por atender, Por revisar y Cerrados. Cuatro cajas de urgencia que filtran y la lista agrupada por urgencia (o por motel, a gusto de cada persona), con el tiempo en palabras. Arriba, lo muy urgente sin asignar y, para Recepción y el Administrador, lo que espera que digan si quedó bien. Filtros (sin asignar, vencidos, en espera, esperando repuesto, fuera de servicio, categoría, responsable, lugar, fechas), búsqueda, vista de tabla, Excel y PDF. Se actualiza solo (en vivo). |
| **Reportar daño** | Cinco pasos: motel, lugar, foto, qué se dañó y qué le pasa, y «Revise y envíe» con la urgencia. Nada se abre solo; Anterior no borra; lo que queda a medias se retoma o se descarta con sus fotos; el envío se deshace durante 10 minutos. La foto se reduce a 1600 px y se le quita la ubicación GPS. Avisa si ya hay pendientes abiertos en ese lugar. |
| **Míos** (en el Tablero) | Para el Jefe de mantenimiento y los operarios, que abren la app en el Tablero: botones **Todos**, **Míos** y **Sin tomar**, cada uno con su cantidad. Cada tarjeta trae la foto, el lugar, el motel, el tiempo y el botón que sigue (Tomar, Iniciar, Reanudar o Terminar) o el nombre de quien lo tiene. En Míos van arriba las rutinas de hoy. Terminar funciona sin señal. |
| **Detalle** | Fotos de antes y después lado a lado, datos, tiempos, acciones según el rol, línea de tiempo del historial y comentarios con fotos. |
| **Historial por ubicación** | Todos los daños de una habitación o área y las fallas que se repiten en 90 días. |
| **Fuera de servicio** | Habitaciones bloqueadas en vivo, con el tiempo que llevan así. |
| **Avisos** | Campanita con las mismas notificaciones del push (en iPhone el push solo llega con la app agregada a la pantalla de inicio; la Ayuda lo explica). |
| **Informes** | Abiertos, vencidos, cerrados del mes, tiempo de solución y % de cumplimiento; reportados vs. cerrados por día, semana o mes; tiempos de respuesta, solución y total (promedio y mediana); cumplimiento por prioridad; antigüedad; retrabajo; habitaciones fuera de servicio y horas bloqueadas; top 10 de ubicaciones y categorías; desempeño por operador; costos. Filtros por fechas, unidad, categoría, prioridad y operador. Exporta a **Excel** y **PDF** (página de impresión preparada). |
| **Códigos QR** | Una hoja imprimible con el QR de cada habitación y área. Al escanearlo se abre «Reportar daño» con la ubicación ya elegida (si no hay sesión, pide ingresar y vuelve al formulario). |
| **Cronograma** | Cronograma anual de mantenimientos por unidad. Cada **plan** (aires trimestral, tanques semestral, extintores anual…) define el tipo de activo (todos o una selección), la frecuencia (diaria, semanal, mensual, bimestral, trimestral, semestral, anual, cada N días o fechas a mano), la duración, el responsable (interno o proveedor externo), el formato, las actividades, las mediciones, los materiales y el costo estimado. Al guardarlo se generan todas las fechas del año (y del siguiente desde noviembre). Vistas: anual tipo Gantt (12 meses o 52 semanas), lista por fechas con días que faltan y avance, y calendario mensual; filtros por tipo de activo, responsable, estado y fechas; % de cumplimiento del año. Mover una fecha puntual (queda en Auditoría con el motivo), copiar los planes a otra unidad y generar el año siguiente. Exporta a **Excel** (cuadro anual P/E y detalle de cada tarea) y **PDF horizontal** con encabezado controlado y firmas de quien elabora y aprueba; también consolidado (una hoja o página por motel). |
| **Ejecución activo por activo** | La tarea aparece en el tablero X días antes (con aviso al responsable). El técnico ve la barra de avance (18 de 24), los activos agrupados por habitación, busca o escanea el QR, y en cada uno marca actividades (Sí / No / No aplica), mediciones, resultado (realizado, con observación o no realizado con motivo), fotos de antes y después, materiales y observaciones; desde ahí puede crear un pendiente ya ligado al activo y a la tarea. Se hace en varios días y funciona sin señal. Al terminar, los no realizados pasan solos a una tarea de reprogramación; jefe o gerencia verifican. Si el responsable es externo, se adjunta su informe o certificado. Todo queda en la hoja de vida de cada activo. |
| **Preventivo** | Tareas que se repiten (filtros de aires cada mes, jacuzzis, motobombas, calentadores, extintores): el sistema crea el pendiente en la fecha, asignado si tiene responsable. |
| **Activos** | Equipos, mobiliario e instalaciones de cada motel (aires, TV, motobombas, extintores, colchones, muebles, tanques…). Cada uno con código interno automático (ALD-AA-0012), estado (operativo, en reparación, fuera de servicio, dado de baja), datos técnicos, campos propios de su clase, compra y garantía (con aviso 30 días antes de que venza), documentos (fotos, placa, factura, manual, certificados en foto o PDF), historial automático (daños, mantenimientos, traslados, cambios de estado) e indicadores (fallas, tiempo sin operar, costo frente al valor de compra, próximo mantenimiento). Avisa cuando faltan datos importantes. En el computador se ve en tabla. |
| **QR por activo** | Cada activo tiene su QR (`/activo/ALD-AA-0012`) que abre su hoja de vida según el rol: mantenimiento registra mantenimientos, traslados y documentos; recepción y administración ven los datos básicos y reportan un daño ya ligado al activo; sin sesión pide ingresar. PDF de etiquetas en hoja carta (5 × 3 cm u otro tamaño) por unidad, ubicación o clase. |
| **Carga masiva de activos** | Plantilla de Excel (con las clases y ubicaciones de referencia), vista previa con errores por fila y sin repetir series. |
| **Lista de chequeo** | Revisión de una habitación ítem por ítem (bien, malo, no aplica). Cada ítem malo crea un pendiente con su categoría y prioridad; si ya había uno abierto igual, no lo repite. |
| **Materiales y costos** | Repuestos (cantidad y valor) y contratista externo al terminar o después; suman en el detalle, en la hoja de vida del equipo y en los informes por unidad, habitación y categoría. |
| **Sin señal** | Si no hay internet, el reporte y sus fotos se guardan en el celular y se envían solos al volver la señal. La app abre aunque no haya conexión. |
| **Auditoría** | Ingresos (con IP y dispositivo), intentos fallidos, bloqueos por intentos y cambios de configuración y usuarios. Solo gerencia. |
| **Configuración** | Mi cuenta, unidades, habitaciones y áreas (se agregan por rangos: 101-120), usuarios, proveedores, clases de activo (campos propios y datos importantes de cada clase), categorías, tiempos y ajustes, e importación desde Excel. |
| **Proveedores** | Directorio de técnicos y empresas externas (aires, jacuzzi, cerrajería, tanques, extintores) con contacto, especialidad, certificación y su vencimiento. Se eligen al poner un pendiente en espera. |
| **Repuestos** | Inventario por motel con código, categoría, unidad de medida, referencia, proveedor, foto, ubicación en bodega y mínimo. Entradas por compra (costo promedio), ajustes por conteo con motivo, traslados entre moteles, kardex, reservas para pendientes en espera, lista de compras (Excel y PDF) y consumo por mes, motel, activo y categoría. Se usan desde el pendiente o la tarea con «Agregar repuesto». |
| **Herramientas** | Ficha con código HER-0001, tipo, marca, serie, unidad, estado, valor y foto. Entrega a un técnico (para qué pendiente), devolución con estado, vista de prestadas con días, calibración de equipos de medición, etiquetas QR, importación y exportación a Excel y PDF. |
| **Ayuda** | Manual corto con solo lo que cada persona puede hacer. |

### Roles

| Rol | Alcance | Qué puede hacer |
|---|---|---|
| Gerencia | Todas las unidades | Todo: unidades, usuarios de cualquier rol, catálogos, tiempos objetivo, anular |
| Jefe de mantenimiento | Todas o las asignadas | Asignar, cambiar prioridad, poner en espera, terminar, verificar, reabrir, anular, proveedores. Usuarios (operadores, administradores y recepción) solo si gerencia lo habilita |
| Operador de mantenimiento | Sus unidades | Tablero (Todos, Míos y Sin tomar), tomar, iniciar, avances, terminar con foto |
| Administrador de motel | Su motel | Verificar, reabrir, anular |
| Recepción | Su unidad | Reportar, ver pendientes, comentar, verificar terminados |

**Usuarios.** Cada cuenta entra con un **usuario libre** (recepcion.aladdin, mtto.hollywood, jefe.mantenimiento); la cédula es un dato opcional del perfil, solo para cuentas personales. Hay cuentas **personales** y **compartidas**: en una compartida, al entrar se pregunta «¿Quién está usando la cuenta?» (con botones de nombres frecuentes) y ese nombre queda en todo lo que haga: «Laura (Recepción Aladdin)». No hay auto-registro. La pantalla de ingreso no muestra una lista de usuarios: con «Recordar usuario en este dispositivo» solo aparecen las cuentas que ya entraron en ese celular. La clave inicial se muestra una sola vez y se cambia en el primer ingreso. **5 intentos fallidos bloquean el usuario 15 minutos** (queda en Auditoría); restablecer la clave lo desbloquea. Los permisos se validan en el servidor en cada petición (rol + unidades).

### Flujo de estados

**Reportado → Asignado → En proceso → (En espera) → Terminado → Verificado**, más **Reabierto** y **Anulado**.
Las transiciones válidas están en `server/src/logic/flujo.js` (con pruebas) y el servidor rechaza cualquier otra. Cada cambio queda en el historial: quién, cuándo, de qué estado a cuál y con qué comentario. Nadie verifica su propio trabajo. Si un terminado no se revisa en 48 h (configurable), se cierra solo como «Cierre automático».

### Notificaciones

Push de la PWA (Web Push, claves VAPID que crea `logbook.sh instalar`) y la misma notificación en la campanita:

- Nuevo **muy urgente** → jefe y operadores de esa unidad.
- **Asignado** → el operador.
- **Terminado** → quien reportó; si en 4 horas no responde, también Recepción de turno y el Administrador del motel, con recordatorio a las 12 y a las 24 horas (nunca a quien hizo el arreglo).
- **Devuelto a disponibles** → el Jefe de mantenimiento, con el motivo.
- **Vencido** → jefe y gerencia (un solo aviso por pendiente).
- **Fecha de compromiso vencida** de un pendiente en espera → jefe, gerencia y el responsable.

### Urgencia y tiempos objetivo

Muy urgente 4 h · Urgente 24 h · Normal 72 h · Puede esperar 15 días (configurables por gerencia). El tiempo se calcula en horas corridas desde el reporte **sin contar el tiempo en espera**: mientras un pendiente está En espera, su reloj se pausa (el detalle muestra aparte el tiempo propio y el tiempo en espera), y el cumplimiento de los informes usa el tiempo propio. Poner en espera pide de quién se espera (un proveedor del directorio o una persona) y la fecha de compromiso; si pasa, el sistema avisa.

Una habitación **fuera de servicio** es «Muy urgente»: al marcarla, la prioridad sube sola; para dejar otra hay que escribir por qué (queda en el historial). Bajar después la prioridad de una habitación que sigue bloqueada también pide el motivo. El tiempo de bloqueo se muestra solo en el pendiente que bloqueó la habitación; los demás de esa habitación dicen «Habitación bloqueada por ALD-0002».

## Decisiones tomadas (donde el pedido no lo decía)

1. **Habitaciones y áreas en una sola tabla** (`ubicaciones`, con `clase` = habitación o área). Simplifica el historial por ubicación, los QR y los equipos.
2. **Reabierto** es un estado que trabaja como «en proceso» con el mismo responsable: desde ahí se puede terminar o poner en espera directamente, y se ve que fue reabierto.
3. **Recepción puede reabrir** solo lo terminado (cuando al verificar ve que no quedó bien); lo ya verificado lo reabren administración, jefe o gerencia.
4. El operador puede **Iniciar** un pendiente sin asignar: queda como responsable (un toque en vez de dos).
5. Se puede **Terminar** desde «Asignado»; la hora de inicio queda igual a la de cierre.
6. «**Abiertos**» = todo lo que no está verificado ni anulado. «Pendientes» = lo que aún requiere trabajo (sin los terminados por verificar). «**Cerrados**» = verificados.
7. El **tiempo objetivo se guarda en cada pendiente** al reportarlo: cambiar los tiempos después no altera el cumplimiento de lo ya reportado. Cambiar la prioridad sí actualiza el tiempo de ese pendiente.
8. El semáforo **no se detiene en espera** (horas corridas, como pide el documento); el tiempo en espera se muestra aparte.
9. Reabrir algo verificado que estaba **fuera de servicio** vuelve a bloquear la habitación.
10. El usuario inicial de la instalación es `gerencia` (no una cédula); desde ahí se crean los demás con su cédula.
11. La sesión dura 30 días (en el celular no se pide la clave a cada rato). Límite: 8 intentos de ingreso cada 5 minutos por IP y usuario (en un motel varias personas entran desde el mismo wifi).
12. Las **fotos** se suben una a una apenas se toman; las que nunca se adjuntan se borran a las 24 h. El servidor también quita el EXIF por si algún celular lo dejara.
13. Excel: no se usa SheetJS (la versión de npm tiene vulnerabilidades sin parche). Logbook trae su propio lector y escritor de `.xlsx` con `fflate` (8 KB).
14. Avisos extra que no estaban en la lista: al responsable le llega cuando le reabren o le comentan un pendiente.
15. Recepción compartida: el nombre de quien reporta se recuerda en ese celular para no escribirlo cada vez.
16. Gráficas propias en SVG/HTML (sin librerías). Los dos colores de las series (azul y naranja) están validados para daltonismo en tema claro y oscuro; toda gráfica tiene leyenda y la de líneas tiene vista de tabla.
17. Informes: «cerrados» son los verificados; el cumplimiento cuenta lo terminado dentro del tiempo objetivo de su prioridad; el retrabajo es el % de pendientes terminados que se reabrieron al menos una vez. El administrador solo ve su motel.
18. **Preventivo**: las tareas se revisan cada minuto; si el servidor estuvo apagado varios periodos, se crea un solo pendiente y la próxima fecha salta a la siguiente futura. «Crear ahora» no cambia la programación.
19. **Lista de chequeo**: la foto de cada ítem malo es opcional (para que la revisión sea rápida). Un ítem que ya tiene un pendiente abierto de una revisión anterior no crea otro: la nueva foto o nota se agrega como comentario.
20. **Sin señal**: la fecha del reporte es la de llegada al servidor (así lo pide el documento); la hora en que se tomó queda aparte como «Capturado sin señal». El envío automático funciona con la app abierta (al abrirla, al volver la señal y cada 30 s); iPhone no permite sincronizar en segundo plano.
21. **Equipos**: los puede ver el operador y el administrador; los crean y editan el jefe y gerencia. Dar de baja un equipo conserva su hoja de vida.
22. **Puerto**: el documento pedía 127.0.0.1:8083, pero en el servidor ese puerto ya lo tenía otro proyecto. `instalar` usa el 8083 si está libre y, si no, el siguiente libre (respetando lo que escucha, lo que nginx usa y lo reservado), y lo deja anotado. El nginx de Logbook apunta siempre al puerto elegido.

### Mejoras pedidas por gerencia (06/12/2026)

El documento «Logbook – Requerimientos de mejora para el programador» se entrega en cuatro fases:

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Usuarios sin cédula y cuentas compartidas, correcciones de lógica (secciones 1 y 6) | Hecha |
| 2 | Activos con hoja de vida ampliada, carga masiva por Excel y etiquetas QR (sección 5) | Hecha |
| 3 | Cronograma anual, ejecución activo por activo, exportación a Excel y PDF (secciones 2 y 3) | Hecha |
| 4 | Formatos PDF para entes de control y mejoras adicionales (secciones 4 y 7) | Hecha |
| 5 | Superadministrador, roles y permisos; sesiones por equipo; segunda revisión (secciones 9 y 10) | Hecha |
| 6 | App para Android (APK) (sección 11) | Lista para compilar en el servidor (`sudo ./logbook.sh apk`); falta la verificación de desarrollador de Google, que hace el titular |
| 7 | Marca, diseño, hojas de vida, estándar PDF/Excel, herramientas, repuestos y avisos (sección 12 y paso 1 de la 11) | Hecha |
| 8 | Tercera revisión: íconos de la app, tabla de roles, barra inferior y vista de celular (sección 13) | Hecha |

La «Nueva solicitud de mejoras» del 30/12/2026 va por fases (su sección 18): la 1 y la 2 están hechas (ver más abajo); falta la 3 (secciones 11 y 13).

Decisiones de la fase 1:

23. **Migración de usuarios**: el usuario de cada cuenta existente pasa a ser su cédula actual (o el texto que tenía, como «gerencia»); nadie pierde su historial. Lo que no es una cédula de verdad (5 a 12 dígitos) deja de guardarse como cédula. Gerencia puede cambiar el usuario cuando quiera.
24. **El administrador de motel ya no crea usuarios de recepción**: el documento dice que solo gerencia (y el jefe, si se habilita) administra usuarios. El ajuste está en Configuración → Tiempos y ajustes; el jefe nunca crea gerencia ni otros jefes y solo maneja sus unidades.
25. **Persona de la cuenta compartida**: se pregunta al entrar y se guarda en la sesión de ese dispositivo (no en la cuenta), así dos recepcionistas en dos celulares quedan bien registradas. Se puede cambiar en el menú («Cambiar», debajo del nombre). En cada reporte el nombre sigue apareciendo ya lleno y se puede corregir.
26. **Cuentas recordadas**: solo se guarda en el celular el usuario y el nombre de la cuenta (nunca la clave). Se pueden quitar con la ×.
27. **Bloqueo por intentos**: cuenta solo las fallas de usuarios que existen; además sigue el límite por IP y usuario (8 en 5 minutos) para frenar a quien prueba usuarios inventados. Con el usuario bloqueado ni la clave correcta entra hasta que pase el tiempo o gerencia lo desbloquee.
28. **Reloj en espera**: se eligió pausar el reloj (la primera opción del documento). El aviso de vencido tampoco sale mientras está en espera.
29. **Fuera de servicio y prioridad**: sin motivo escrito (mínimo 5 letras) la prioridad sube sola a «Muy urgente»; el motivo queda en el pendiente y en el historial.
30. **Proveedores**: el directorio (que el documento pide en la sección 7.4) se adelantó a la fase 1 porque «En espera» lo necesita. Es uno solo para todas las unidades.
31. **Dispositivo en Auditoría**: se guarda una descripción corta («Android · Chrome») a partir del navegador, para todos los eventos, no solo los ingresos.

Decisiones de la fase 2:

32. **«Equipos» pasa a «Activos» sin migrar tablas**: en la base la tabla se sigue llamando `equipos` (y `reportes.equipo_id`) para no arriesgar los datos instalados. Al actualizar, cada equipo existente recibe su clase (según su tipo) y su código. La dirección vieja `/equipos` lleva a `/activos`.
33. **Código interno**: sigla de la unidad, sigla de la clase y consecutivo propio de esa pareja (ALD-AA-0001, ALD-CO-0001). No cambia al trasladar ni si después se cambia la sigla de la clase: así el QR pegado sigue sirviendo.
34. **Clases editables por gerencia**: 23 clases iniciales (las del documento) con sus campos propios (colchón: medida, tipo, firmeza, último volteo; extintor: agente, recarga, vencimiento, prueba hidrostática; tanque: volumen…). Gerencia agrega campos (texto, número, fecha o lista) y marca cuáles son importantes.
35. **Estado automático**: con un daño abierto ligado al activo, pasa solo a «En reparación» y vuelve a «Operativo» al cerrarse; si alguien lo puso a mano, el sistema no lo toca. «Tiempo sin operar» suma lo que estuvo en reparación o fuera de servicio.
36. **Reemplazo**: si el costo acumulado de mantenimiento llega a la mitad del valor de compra, la hoja de vida sugiere evaluar reemplazarlo.
37. **Quién ve qué**: gerencia, jefe y operadores ven la hoja completa; administración y recepción, los datos básicos (sin valores ni documentos, salvo las fotos). Crean y editan activos gerencia y el jefe; trasladan, cambian el estado, suben documentos y registran mantenimientos también los operadores; dan de baja gerencia y el jefe; reactivar uno dado de baja solo gerencia, con motivo.
38. **Etiquetas en PDF del servidor**: se generan con pdfkit (la misma base servirá para el cronograma y los formatos de la fase 4), en carta, con líneas de corte. Hay que imprimir al 100 %. El QR lleva la dirección pública (`URL_PUBLICA` en el `.env`, o la del navegador si no está).
39. **Series**: no se repiten (sin importar mayúsculas). Al importar, una serie que ya existe se omite con aviso en vez de detener todo.

Decisiones de la fase 3:

40. **Cronograma y Preventivo conviven**: el cronograma es para mantenimientos con muchos activos y formato (aires, tanques, extintores); «Preventivo» sigue sirviendo para tareas sueltas que crean un pendiente normal (limpiar la campana de la cocina). Ninguno borra al otro.
41. **Fechas del año**: se cuentan siempre desde la «primera fecha» del plan (un trimestral del 15 de febrero da 15 de feb, may, ago y nov). Un plan nuevo no crea tareas atrasadas de fechas que ya pasaron. Desde el 1 de noviembre se genera solo el año siguiente; también hay un botón para hacerlo.
42. **Cambiar un plan** vuelve a calcular solo las fechas futuras que nadie ha empezado ni movido; las movidas a mano, las empezadas y las pasadas se respetan. Desactivar un plan cancela sus fechas futuras sin tocar; nada se borra.
43. **Activos de cada tarea**: se fijan cuando la tarea aparece en el tablero o cuando alguien la empieza; los activos que se compren después entran en las tareas siguientes. Los dados de baja no entran.
44. **Vencida**: una tarea sin terminar después de su fecha más la duración (fecha límite). **Cumplimiento** = terminadas a tiempo / tareas cuya fecha límite ya pasó (las terminadas antes de tiempo también cuentan como cumplidas).
45. **Quién**: ven el cronograma gerencia, jefe, operadores y administración (sus unidades); crean planes, mueven fechas, verifican y reabren gerencia y el jefe (el documento nombra a gerencia para mover fechas; se habilitó también al jefe porque es quien programa); marcan activos y terminan los operadores (el responsable o cualquiera si no hay uno asignado).
46. **Reprogramación**: al terminar, los activos «No realizado» forman una tarea nueva del mismo plan para el día siguiente (o la fecha que se elija al terminar), con el código propio y el enlace a la original.
47. **Sin señal**: lo que se marca se guarda en el celular (con sus fotos) en la misma cola de los reportes y se envía solo al volver la señal. Para abrir la tarea sin señal hay que haberla abierto antes con señal (queda guardada en el celular).
48. **Escanear QR** dentro de la tarea usa la cámara con el lector del navegador (Chrome en Android); donde no exista, se busca por código o habitación.
49. **Empresa**: razón social, NIT, logo y dirección de cada motel se configuran en Configuración → Empresa y van en el encabezado de los PDF. La versión del cronograma sube sola con cada cambio de planes o fechas.
50. **Formatos para entes de control**: cada tarea del cronograma sale en PDF de dos formas: un registro consolidado (todos los activos en una tabla, una sola firma) o un registro por activo (una página cada uno, con fotos si se pide). También la hoja de vida de cada activo y todos los registros de una unidad en un rango de fechas (desde Cronograma → Exportar). Todos llevan encabezado controlado (código, versión, fecha), firmas en blanco para ejecutó, revisó y aprobó, y un QR de verificación.
51. **QR de verificación**: lleva a `/verificar/…` con una firma HMAC (clave propia guardada en la base). La página es pública y solo muestra lo mínimo para comparar con el papel (empresa, unidad, código, fechas, estado); nunca cédulas ni nombres de técnicos.
52. **Versión del formato**: al iniciar una tarea se guarda el código y la versión del formato con que se ejecuta. Si después gerencia sube la versión en Configuración → Formatos, los registros viejos siguen saliendo con la suya.
53. **WhatsApp (7.1)**: se usa la API oficial de Meta (WhatsApp Cloud API) con una plantilla aprobada; queda apagado mientras el `.env` no tenga `WHATSAPP_TOKEN` y `WHATSAPP_TELEFONO_ID`. Cada persona activa sus avisos y da su celular en «Mi cuenta» (nadie queda inscrito sin su consentimiento); las cuentas compartidas no reciben. Solo se envían los avisos importantes (asignaciones, muy urgentes, vencidos, reaperturas, compromisos, tareas del cronograma, certificaciones, repuestos, chequeo y garantías) porque cada mensaje tiene costo.
54. **Venta perdida (7.2)**: horas fuera de servicio × tarifa por hora. La tarifa es por motel y, si una habitación cuesta distinto (suite, jacuzzi), la suya. Solo gerencia ve tarifas y venta perdida (Configuración → Tarifas; en Informes aparece sola cuando hay tarifas).
55. **Costos (7.3)**: al cerrar un daño se registra también la mano de obra propia. Los informes suman daños + mantenimientos del cronograma, por mes, motel, habitación, categoría y activo. El inventario de repuestos es opcional: si un material coincide con un repuesto se descuenta; al editar los materiales se devuelve la diferencia; entradas y ajustes por conteo quedan en el kárdex; avisa una vez cuando llega al mínimo. Los materiales de las tareas del cronograma no descuentan inventario (se registran como texto con su costo).
56. **Certificaciones de proveedores (7.4)**: 30 días antes de vencer, gerencia y el jefe reciben un aviso, una sola vez por fecha de vencimiento (si se renueva y cambia la fecha, vuelve a avisar).
57. **Chequeo programado (7.5)**: gerencia define «cada N días» en Tiempos y ajustes. La lista de chequeo marca las habitaciones atrasadas y cada mañana el jefe y el administrador de cada motel reciben un solo aviso con las que se pasaron.
58. **Alfil (7.6)**: Logbook consulta a Alfil quién está de turno hoy (con un token compartido que `logbook.sh actualizar` copia solo si Alfil está en `~/alfil`). Al asignar, los operadores de turno salen primero con su horario. Se cruzan por cédula y, si el usuario no tiene cédula, por nombre completo. Si Alfil no responde, todo sigue igual que antes.
59. **Vista en tabla (7.7)**: en escritorio, el tablero tiene Tarjetas / Tabla. Gerencia abre en tabla; jefe y administración pueden elegirla. Se ordena por cualquier columna y la elección queda guardada en el navegador. En el celular siempre son tarjetas.
60. **Comparación entre moteles (7.8)**: en Informes, sin filtrar por unidad, una tabla pone lado a lado reportados, cerrados, abiertos, vencidos, cumplimiento, tiempo de solución, reaperturas, horas fuera de servicio, venta perdida y costo; resalta en verde el mejor y en rojo el que más necesita atención.

61. **Superadministrador**: una sola cuenta (rol `superadmin`, índice único en la base). En una instalación nueva es el primer usuario; en una existente, `logbook.sh actualizar` la crea una vez y muestra usuario y clave en pantalla. Se recupera con `sudo ./logbook.sh superadmin` (clave nueva y dos pasos desde cero). No aparece en listas, avisos, responsables, conteos ni Ayuda; sus acciones se ven como «Administración del sistema». Para quien no lo es, las rutas de administración responden 404 (no se revela que existen).
62. **Permisos**: cada acción de la tabla 9.3 es un permiso con nombre (`pendientes.asignar`, `activos.editar`…). Las casillas «V» (solo ver) se dan como permiso, porque en esos casos el permiso ya es de lectura. El Superadministrador tiene todos. Se agregaron 4 permisos de catálogos delegables (habitaciones y áreas, lista de chequeo, clases de activo, tarifas), que por defecto nadie tiene. Usuarios, roles, permisos, empresa, unidades, categorías, tiempos, importación y auditoría no se delegan.
63. **Cambios inmediatos**: los permisos se leen de la base en cada petición y, al cambiarlos, las pantallas abiertas reciben un aviso en vivo y recargan el usuario. No hay que volver a entrar.
64. **Roles iniciales**: Gerencia (tope 1), Administrador de motel (1 por motel), Jefe de mantenimiento, Técnico de mantenimiento (antes «Operador»; el código interno sigue siendo `operador`), Recepción (una unidad), HSEQ/SST, Contabilidad/Compras, Contratista externo y Consulta. Los usuarios actuales conservan su rol e historial y toman los permisos por defecto. Gerencia pierde Configuración y Auditoría (9.5).
65. **Contratista externo**: se liga a un proveedor del directorio y solo ve las tareas del cronograma cuyo plan es de ese proveedor, mientras estén abiertas. No ve tablero ni pendientes.
66. **Proveedores, Repuestos y Formatos** salieron de Configuración a su propia página del menú, porque los usan roles que no administran el sistema. «Mi cuenta» también tiene su página (`/cuenta`), con las sesiones abiertas.
67. **Bloqueos**: bloquear un rol o un usuario pide motivo, cierra sus sesiones y queda en Auditoría. El bloqueo de usuario puede tener fecha de fin; vencida, el usuario vuelve a entrar solo. Es distinto de desactivar (permanente) y del bloqueo de 15 minutos por intentos fallidos.
68. **Sesiones (9.6)**: un cupo para celular o tableta y otro para computador (el tipo sale del navegador; la app de Android cuenta como celular). No vencen (10 años); se cierran al salir, al entrar con otro equipo del mismo tipo (se cierra la más antigua) o desde la administración. El equipo se reconoce por una cookie propia de larga duración. El equipo que se cerró ve el motivo en la pantalla de ingreso. La administración puede dar más cupos por usuario.
69. **Alerta de ingreso**: cada ingreso desde un equipo nuevo (salvo el primero de la cuenta) avisa al usuario en la app y por WhatsApp si lo tiene activo, con dispositivo, ciudad aproximada y hora. La ciudad sale de las cabeceras de ubicación de Cloudflare (`cf-ipcity`), si se activan en el dominio; si no, se omite. «No fui yo» cierra esa sesión, bloquea la cuenta y avisa a la administración.
70. **Verificación en dos pasos**: con app autenticadora (TOTP, 6 dígitos), configurable por usuario o por rol; solo pide código en equipos nuevos. El código por WhatsApp o correo no se implementó: la app autenticadora no cuesta y no depende de terceros. El Superadministrador la tiene obligatoria en cada ingreso, clave fuerte (14+ caracteres con mayúscula, minúscula, número y símbolo), cierre a los 30 minutos sin uso y aviso por correo de cada ingreso si se configura `SMTP_URL` y `SUPERADMIN_CORREO`.
71. **Sin señal**: los reportes guardados en un equipo cuya sesión se cerró no se pierden; se envían cuando alguien vuelve a entrar en ese equipo.
72. **Preventivo (10.2.1)**: pasó a ser la vista «Repetitivos» del Cronograma (crea pendientes por habitación o área). No se migró a «Planes», porque los planes son por tipo de activo, con formato y firmas, y los preventivos crean pendientes del tablero; son cosas distintas. `/preventivo` redirige a la vista nueva.
73. **Escalamiento (10.2.2)**: un Muy urgente sin responsable después de 1 hora, o cualquier pendiente vencido sin responsable, avisa a gerencia y al jefe de su unidad; se repite una vez al día mientras siga así.
74. **Ayuda (10.2.3)**: se arma con las secciones que los permisos de la persona permiten. Ya no muestra manuales de otros roles.
75. **App de Android (11)**: se empaqueta con `@bubblewrap/core` dentro de Docker en el servidor (no se usa la CLI interactiva). Paquete `lat.ocloudev.logbook`. La app abre `/?apk=<versión>`; así la web sabe qué versión está instalada y muestra «Hay una nueva versión» cuando se publique otra. La llave de firma queda en `android/firma/` (fuera de git), con copia en `respaldos/`. La guía de instalación usa íconos y pasos escritos en lugar de capturas de pantalla reales.

76. **Datos de prueba (12.10)**: `sudo ./logbook.sh limpiar-prueba` saca un respaldo y borra ALD-0001 a ALD-0004 con sus fotos, comentarios, historial, avisos, materiales, reservas y movimientos de inventario (lo descontado vuelve a la bodega); la numeración de la unidad vuelve al último pendiente que quede (si no queda ninguno, el siguiente es ALD-0001). Acepta otros códigos (`limpiar-prueba ALD-0007`) y el activo de ejemplo solo si se pide: `limpiar-prueba --activo=ALD-AA-0001` (no borra un activo que tenga pendientes o mantenimientos). Queda en Auditoría. No se corre solo al actualizar, porque borra datos.
77. **Avisos (12.9)**: en la lista solo queda lo operativo (pendientes, cronograma, repuestos y herramientas). Los ingresos desde equipos nuevos, «No fui yo», certificaciones de proveedores, garantías, comentarios y chequeos atrasados siguen llegando al celular (push y WhatsApp) pero no a la lista; los ingresos los ve el Superadministrador en Configuración › Usuarios y en Auditoría. Un aviso por pendiente y tipo: si vuelve a pasar se actualiza («Sin responsable hace 3 días»), queda sin leer y muestra «Actualizado». Cuando el motivo pasa (se asignó, se cerró, salió de la espera, se terminó la tarea) queda «Resuelto» y leído. Filtros por grupo y por unidad, «Solo sin leer» y «Leído» en cada aviso.
78. **Superadministrador (12.11.2)**: administra y consulta pero no hace acciones operativas (reportar, tomar, asignar, iniciar, terminar, verificar, reabrir, anular, comentar, ejecutar o mover tareas, registrar mantenimientos, entradas de repuestos ni préstamos de herramientas). Así nunca queda como responsable.
79. **Logo (12.1)**: los cinco SVG entregados están en `web/public/marca/` (sin los metadatos de 8 KB que traían). La barra lateral es oscura en los dos modos, así que usa siempre el logo «fondo oscuro»; en la pantalla de ingreso va el vertical. Los PDF dibujan el logo en vectores (`server/src/logo.js`, mismos trazos del SVG). Íconos generados con `rsvg-convert`: favicon 16 y 32, apple-touch 180 (fondo blanco, porque iOS pone negro lo transparente), 192, 512 y maskable con margen de seguridad. La insignia de las notificaciones de Android es la silueta del ícono monocromo.
80. **Letras (12.2)**: Inter 4.1 (paquete `inter-ui`, licencia OFL) en woff2 servido por Logbook (`web/src/fuentes`), y en TTF para incrustar en los PDF (`server/src/fuentes`; pdfkit no lee bien el woff2 de Inter). Subconjunto latino: tiene tildes, ñ, ¿¡ y signos de puntuación, pero no flechas ni chulos, que en los PDF se cambian por «›» y «Sí». Texto general a 15 px y, en pantallas táctiles, campos a 16 px (si no, el iPhone hace zoom al escribir).
81. **Estándar de documentos (12.6)**: un solo módulo (`pdf.js`) arma encabezado, títulos, tablas, etiquetas de estado, campos («Sin dato» en gris), firmas y pie para todos los PDF; los anteriores (formatos, cronograma, etiquetas) se pasaron a él. El encabezado lleva el logo de Logbook; si la empresa subió el suyo, va al lado del bloque de código. El NIT se muestra con puntos y dígito de verificación (lo calcula con el algoritmo de la DIAN si no viene). El QR del pie verifica cada documento (`/verificar/d/…`); la hoja de vida del activo y los formatos siguen con su verificación propia. Los Excel de reportes (pendientes, informe, cronograma, repuestos, herramientas, hojas por ubicación) salen con el estándar; las plantillas para importar no llevan encabezado, para que se puedan leer de vuelta. Las fechas y los pesos se reconocen por el texto de la celda y el título de la columna.
82. **Hoja de vida en PDF (12.4)**: el error era de permisos: la ruta pedía además «Generar PDF para autoridades», que recepción, técnicos y contabilidad no tienen; además, en la app de iPhone el PDF se abría en Safari sin la sesión. Ahora basta con ver activos (sin «valores» no salen valor ni factura) y todos los PDF se abren con un **enlace firmado** de 10 minutos que solo vale para esa dirección y solo en rutas de documentos. «Descargar» guarda el archivo con nombre legible; «Imprimir» abre el diálogo de impresión en el computador y el visor del teléfono en el celular. Se agregó el campo **Accesorios** al activo.
83. **Hoja de vida por ubicación (12.5)**: el filtro de Activos permite elegir varias habitaciones y áreas (de una o varias unidades); la lista se agrupa por ubicación con su contador. La ficha de la habitación (`/ubicacion/…`) muestra el resumen de 12 meses, sus activos con último y próximo mantenimiento, y los botones de PDF (con índice si son varias) y Excel (Resumen, Activos e Historial). La venta perdida y los costos solo salen a quien ve costos o valores.
84. **Repuestos (12.8)**: la existencia es por unidad de negocio (cada motel es su bodega). El costo es el **promedio ponderado** de las compras; el valor de un repuesto en un trabajo es ese promedio (no el que se escriba), y lo comprado aparte lleva su propio valor. No se puede usar más de lo que hay libre (lo reservado para otro pendiente no cuenta). La salida por uso solo existe desde un pendiente o una tarea del cronograma, siempre ligada al activo; «queda instalado» lo anota así en la hoja de vida. En la hoja de vida, el costo de los repuestos no se suma dos veces (ya está en el costo del pendiente o de la tarea). La lista de compras sugiere llegar al doble del mínimo. Lo que había antes se pasó a la bodega de la primera unidad. «Compatible con» quedó por clases de activo; por activo puntual existe en la base pero no se ofrece en pantalla para no hacer eterno el formulario.
85. **Herramientas (12.7)**: código HER-0001 global (no por motel, porque se mueven entre moteles). Al devolver dañada queda «En reparación» y la ficha ofrece «Reportar el daño» (abre el reporte con el título lleno; se elige la ubicación, por ejemplo el taller). Avisos una vez al día: prestada más de X días (por defecto 7) al jefe y a quien la tiene, y calibración que vence en los próximos 15 días al jefe y a HSEQ (ambos en Configuración › Tiempos). Permisos nuevos: ver (todos menos recepción), crear o editar (administrador, jefe, contabilidad), entregar y recibir (jefe y técnico) y dar de baja (gerencia, administrador y jefe). En instalaciones que ya existían, se agregan una sola vez a los roles iniciales; lo que el Superadministrador cambió no se toca.
86. **Gerencia (12.11.3)**: con la matriz 9.3, gerencia ve Proveedores y Repuestos pero no los edita, y no ve Formatos (las plantillas solo las edita HSEQ). Se comprobó en pantalla.
87. **App instalable (11.1)**: la lista de chequeo ahora también funciona sin señal (los ítems quedan guardados en el celular y la revisión con sus fotos se envía sola). En iPhone, la pantalla de ingreso y Ayuda muestran «Instalar en el iPhone» con los pasos de Safari; en Android, «Descargar app Android» con versión, fecha y la nota de que la advertencia de Android es normal.
88. **Botones y foco (12.11.4)**: en pantallas táctiles todo lo que se toca mide al menos 44 px; el foco del teclado se ve con un borde verde petróleo. El botón «Reportar daño» y las acciones principales con texto blanco usan el coral profundo; el coral del logo solo se usa en la marca.

Decisiones de la fase 8 (sección 13):

89. **Íconos que no se actualizaban (13.1)**: la causa era doble: el servidor guardaba en el navegador por 7 días todo lo de la web (íconos y manifiesto incluidos) y el service worker guardaba los íconos para siempre con el mismo nombre. Ahora solo `/assets/` (archivos con huella en el nombre) se guarda un año; íconos, manifiesto, `sw.js` y logos se revalidan en cada visita. Los íconos llevan versión en el nombre (`icono-192-v2.png`, `maskable-512-v2.png` con 20 % de margen, `apple-180-v2.png`, `favicon-32-v2.png`), hay un `/favicon.ico` real de 16, 32 y 48 px, la caché del service worker pasó a `logbook-v2` (borra la anterior al activarse) y solo guarda íconos con versión. Un archivo que no existe responde 404 en lugar de la página (antes el navegador recibía HTML como ícono). Android puede tardar hasta un día en cambiar el ícono de la app instalada; si no, se desinstala y se vuelve a instalar. En iPhone hay que quitarla de la pantalla de inicio y agregarla otra vez. El APK toma los íconos nuevos del manifiesto al compilarlo.
90. **Tabla de roles (13.2)**: la tabla vive en una caja con su propio desplazamiento, así la fila de roles, los títulos de grupo y la columna del permiso quedan fijos al bajar o ir a la derecha; los roles llevan nombre corto en dos líneas («Adm. motel», «Jefe mtto.», «Contab.») y el completo al pasar el mouse; la clave técnica del permiso solo sale al pasar el mouse. Los 9 roles caben a 1366 px. Se resaltan la fila y la columna bajo el mouse, los grupos se pliegan y hay buscador de permisos. La vista «Por rol» (un rol, lista de interruptores) es la que abre en el celular. Configuración usa menú lateral desde 1500 px de ancho y, por debajo, pestañas que se deslizan con el borde difuminado.
91. **Filas que se deslizan**: toda fila horizontal (pestañas, segmentados, fichas de filtro) difumina el borde donde hay más opciones, se desliza para mostrar la opción tocada y abre mostrando la activa. La opción activa de todos los segmentados (Avisos, Herramientas, Roles, Activo) es una pastilla verde petróleo con texto blanco, igual que las del tablero (antes solo funcionaba en algunos).
92. **Barra inferior (13.3)**: cinco posiciones iguales, ícono de 24 px y texto de 12 px (11 px por debajo de 400 px) en la misma línea; «Reportar» es un círculo coral de 56 px que sobresale y su texto va alineado y del mismo color que los demás; la opción activa va en verde petróleo con una píldora detrás del ícono. Técnico, jefe y contratista: Mis tareas, Cronograma, Reportar, Avisos, Más. Recepción: Mis reportes (pendientes que reportó esa cuenta), Por verificar, Reportar, Avisos, Más. Gerencia, administrador y los demás: Inicio, Bloqueadas, Reportar, Avisos, Más. Sin permiso de reportar, el centro no se dibuja y las otras cuatro se reparten el ancho; si el rol no puede usar una opción, se cambia por la siguiente que sí. «Más» es una hoja desde abajo con el usuario y la unidad activa arriba y las opciones agrupadas en Operación, Inventarios, Informes y Configuración y cuenta.
93. **Contador de avisos (13.4)**: la campana y la lista salen de la misma consulta. `noLeidas` (campana) cuenta todo lo de la lista; `noLeidasVista` (el «N sin leer» de la página) cuenta lo mismo con el tipo y la unidad elegidos. «Solo sin leer» es un interruptor junto a las pestañas y la tarjeta de «Avisos en el celular» quedó en una franja corta que desaparece al activarlos.
94. **Vista de celular (13.5)**: el buscador dice solo «Buscar»; la tarjeta de pendiente lleva estado y tiempo en una línea y prioridad con responsable en la siguiente. En Activos los filtros van en una hoja desde abajo y los puestos se ven como fichas que se quitan con la ×. La hoja del activo va por pestañas (Resumen, Datos, Historial, Documentos), las alertas ocupan todo el ancho, el QR pasó a una sección «Etiqueta» al final del resumen y las acciones quedaron fijas abajo (Reportar daño, Mantenimiento y «⋯» con Trasladar, Estado, Documento y Dar de baja). Cada activo sin foto muestra un ícono según su clase (aire, TV, cama, nevera, agua, extintor, iluminación, eléctrico, puerta, mueble, teléfono, cámara). Herramientas tiene lista en el celular. Deslizar hacia abajo actualiza Tablero, Avisos y Mis tareas; mientras carga se ven bloques grises en lugar de la pantalla en blanco. Los filtros principales quedan pegados bajo la cabecera.
95. **Códigos con Inter**: los códigos usan Inter con cifras tabulares. Inter ensancha también el guion con cifras tabulares («ALD - 0003»), así que el guion se toma de la fuente del sistema (fuente «Guion», solo para ese carácter).
96. **Unidad recordada (13.6)**: reemplazada el 31/12/2026 por el filtro propio de cada pantalla (decisión 104).
97. **Avisos de guardado y deshacer (13.6)**: los avisos cortos duran 3 s; al asignar dice «ALD-0012 asignado a Juan» con «Deshacer» (vuelve al responsable anterior) y al cambiar la prioridad también se puede deshacer.
98. **Formularios largos (13.6)**: mientras se escribe en el celular se oculta la barra inferior y el botón de guardar queda fijo justo encima del teclado (`interactive-widget=resizes-content`); las ventanas ya tenían el pie fijo.
99. **Superadministrador como responsable (13.6)**: una migración le quita al Superadministrador los pendientes abiertos, preventivos y planes donde quedó de responsable (un pendiente solo asignado vuelve a «reportado»). Ya no aparecía en la lista para asignar y el servidor lo rechaza. Los pendientes de prueba ALD-0001 a ALD-0004 se borran con `sudo ./logbook.sh limpiar-prueba`.
100. **Tema oscuro (13.6)**: las pastillas de estado llevan fondo con más color y un borde del mismo tono; todas quedan con contraste de 7:1 o más.
101. **Mis tareas sin ese permiso**: la página ya no se rompe para roles sin «Mis tareas» (el servidor respondía con otra forma).

102. **Usuario de presentación**: `sudo ./logbook.sh presentacion` crea (o deja como nueva) la unidad de prueba «Motel Presentación» (sigla PRU) con 20 habitaciones dotadas (aire, televisor, parlante, minibar, colchón, base de cama, mesa de noche, espejo, cortinas, lámpara, lavamanos, llave del lavamanos, sanitario, ducha, cerradura electrónica y, en las de jacuzzi y suites, jacuzzi y sofá) y las áreas comunes (motobombas, calentador, planta, tanques, lavandería, extintores): 324 activos con marca, modelo, serie, factura, valor y garantía. Trae 95 pendientes con su historia de 90 días ligados a cada equipo, cronograma del año ejecutado, preventivos, chequeos, repuestos y herramientas. Marcas y modelos son productos reales de ejemplo; series, facturas, personas y valores son inventados. El usuario `presentacion` (clave que imprime el comando, o `--clave=…`) tiene todos los permisos operativos y trabaja con dos técnicos y una recepción ficticios que no pueden entrar.
    **Aislamiento en los dos sentidos** (columnas `demostracion` en unidades, usuarios, repuestos y clases de activo): «todas las unidades» ya no incluye las de presentación, así que nadie real ve sus pendientes, activos, informes, avisos, herramientas ni repuestos, ni recibe sus notificaciones; los usuarios de prueba no salen en Usuarios ni cuentan en los topes; las clases que la presentación agrega (Parlante, Lámpara, Lavamanos, Sanitario, Grifería, Ducha, Cerradura) no aparecen en el catálogo real; los repuestos de prueba (PRU-REP-…) y las herramientas (PRU-HER-…) llevan numeración propia y no gastan números reales; las series de prueba no chocan con las reales. Y el usuario de presentación solo ve PRU: nada de los moteles, la gente ni los repuestos reales. Arriba de cada pantalla se ve «Modo presentación: datos de prueba». No cambia catálogos compartidos (proveedores, plantillas, clases, lista de chequeo, tarifas, habitaciones). Volver a correr el comando borra lo que se hizo en la presentación y la carga de nuevo; `--borrar` la quita y deja al usuario sin acceso. Ninguno de los dos toca datos reales.

### Solicitud de mejoras del 30/12/2026

Fase 1 (secciones 2, 4 paso 1, 6, 7, 8, 12 y 16), hecha. Decisiones:

103. **Color de cada motel (2)**: paleta cerrada de 12 colores en Configuración › Unidades; el servidor rechaza cualquier otro, para que no se confundan con prioridad o estado. La migración reparte colores distintos a los moteles que ya existen.
104. **Filtro por pantalla (8)**: el motel elegido va en la dirección de cada pantalla y no pasa a las demás. Tablero y Mis tareas siempre abren en «Todas». Las vistas guardadas por la persona quedan en su dispositivo.
105. **Quién revisa (6)**: quien reportó, Recepción o el Administrador. El Jefe también puede, menos lo que él mismo terminó. Quien reporta puede revisar aunque su rol no tenga el permiso, salvo que se le haya quitado a esa persona. «Sigue dañado» exige foto; el comentario es opcional.
106. **Hora de inicio y repuestos (6)**: con menos de 5 minutos entre Iniciar y Terminar se pide la hora real (queda como «dicho al terminar»). «¿Se usaron repuestos?» es obligatorio; los arreglos anteriores aparecen como «sin registrar».
107. **Rutinas (7)**: todo lo programado en Cronograma › Rutinas crea rutinas (RUT-HOL-0001), no pendientes. La diaria vence el mismo día; las demás se pueden hacer hasta el día antes de la siguiente. Los seis pendientes de piscina que nombra el documento se convierten solos al actualizar; el original queda anulado, con enlace a su rutina. No se borra nada.
108. **Enlace de ingreso (12)**: un solo uso y 48 horas; crear otro anula el anterior. El token va después del `#`, así no queda en registros. PIN y huella: solo en celular, nunca el Superadministrador, y se borran al cambiar la contraseña. Cinco PIN malos lo borran de ese celular.
109. **Mensajes de ingreso (12)**: los intentos que quedan y el bloqueo se muestran igual exista o no el usuario, para no revelar quién tiene cuenta.
110. **Ficha en ventana (16)**: activos, pendientes, habitaciones, herramientas y rutinas se abren sobre la lista; con su enlace o su QR se abren como página. La ejecución de una tarea del cronograma sigue siendo página completa. Los repuestos no tienen ficha propia: su kardex ya se abre en ventana.
111. **Borradores (16.4)**: Reportar y Nuevo activo guardan lo escrito 7 días en ese dispositivo, sin las fotos. Los demás formularios preguntan antes de cerrarse si hay cambios.

Fase 2 (secciones 17, 3, 4, 5, 9 y 10), hecha. Decisiones:

112. **Acción principal**: cada pantalla tiene un solo botón lleno. En el celular va fijo abajo y mientras está se oculta la cámara flotante; lo demás va en «⋯» con su nombre. En la hoja de vida quien hace mantenimiento ve «Mantenimiento» lleno y «Reportar daño» al lado; quien solo reporta lo ve en coral.
113. **Cronograma**: en el celular abre en Lista; en el computador sigue abriendo en Anual y la Lista es la primera pestaña. «Lo que viene» y «Próximos 30 días» van de corrido aunque cambie el año.
114. **Lista de compras**: al poner un pendiente en espera por repuesto se crea el pedido. «Llegó» (o la entrada a la bodega del mismo motel, que además lo aparta) lo devuelve solo a «Para hacer» y avisa al técnico. Si el trabajo sigue sin esperar, el pedido sale de la lista.
115. **Avisos**: uno por pendiente, que se actualiza; al resolverse pasa a Historial y deja de contar. El número del ícono es lo asignado sin iniciar, no los avisos sin leer.
116. **Datos por completar**: se marcan solo en aires, TV, neveras, motobombas, calentadores y jacuzzis. El recorrido y la lectura de la placa son para quien puede editar activos (hoy, Superadministrador y Administrador; se cambia en Roles). La placa se lee en el mismo celular, sin enviarla a otro servicio; la primera vez descarga unos 7 MB. Siempre se revisa antes de guardar.
117. **Informes**: cada número o barra abre su lista en una pantalla propia, para que «Atrás» vuelva al mismo punto. En costos solo salen los pendientes; los del cronograma se ven en la hoja del activo.
118. **Compartir desde WhatsApp**: funciona en Android con la app instalada. El iPhone no deja que una app web reciba fotos compartidas: ahí se usa «Elegir de la galería». El dictado aparece solo si el navegador lo trae.
119. **QR de la habitación**: abre un menú corto (reportar, ver pendientes, lista de chequeo). Los QR ya impresos siguen sirviendo.
120. **Tema**: sigue el del celular, salvo que la persona elija claro u oscuro.
121. **Descargas e importaciones**: quedaron en «⋯». En el celular, la vista Anual del cronograma no se ofrece.

Fase 3 (secciones 11 y 13), hecha. Decisiones:

122. **Activos (11.4)**: el computador muestra 50 y trae más al bajar, con una sola consulta. Varios a la vez cambian de marca, clase o estado; dar de baja sigue siendo uno por uno, porque pide motivo. «Duplicar» copia todo menos serie, placa, fotos y documentos. El código ya pegado no cambia aunque cambie la clase.
123. **Clases repetidas (11.5)**: la actualización une Teléfono fijo con Teléfono, Cama con Base de cama y Archivador-gavetero con Archivador. Los activos pasan con su historia y la clase sobrante queda desactivada, no borrada. Otras se unen en Configuración › Clases de activo.
124. **Nombres iguales (11.6)**: a las habitaciones se les quitan los ceros a la izquierda («05» → «5»). Si en el mismo motel existen las dos, no se unen solas: Configuración › Habitaciones y áreas avisa, porque hay que confirmar a cuál pertenece cada activo. Las marcas parecidas (Confortfresh y ComfortFresh) se proponen y una persona elige cuál queda; las que solo cambian en mayúsculas o espacios se unen solas. Lo que decía «lectura dudosa» dentro de la serie pasa a «Dato por confirmar».
125. **Tablero (11.1)**: «Elegir varios» está en «⋯». Se asigna o se cambia la prioridad de los que la persona puede tocar; los demás se informan y no se cambian.
126. **Informes (11.3)**: abren en «Este mes» (antes, 30 días) y se comparan con el mismo tramo del mes anterior; otro rango, con los días inmediatamente anteriores. Más reportados sale en rojo y más cerrados en verde.
127. **Auditoría (11.7)**: el servidor ya no envía el detalle crudo, solo la frase. Una cuenta cuyo usuario era la cédula sale sin usuario.
128. **Usuarios (11.8)**: «Sin usar hace 30 días» cuenta desde el último uso o, si nunca entró, desde su creación. El aviso de motel sin usuarios no cuenta a quienes ven todos los moteles.
129. **«No tiene acceso a esta unidad» (11.9)**: le salía al Superadministrador al abrir un registro de los moteles de presentación o ya borrado. Ahora dice «No existe o fue eliminado».
130. **Etiquetas QR (11.10)**: 12 por hoja carta, con el color del motel. La hoja se ve blanca también en tema oscuro, porque es lo que se imprime. Las ya pegadas siguen sirviendo.
131. **Fotos en dos tamaños (13)**: 480 px en listas y 1.000 px en la ficha, en WebP; la original se abre al tocarla. Se crean la primera vez que se piden y no entran al respaldo.
132. **Ver de inmediato (13)**: Tablero, Mis tareas y Activos muestran lo último visto en ese dispositivo mientras llega lo nuevo. Se borra al salir o al entrar otra persona.
133. **Seguridad (13)**: HSTS de un año solo por HTTPS y sin subdominios, para no decidir por los demás sistemas de ocloudev.lat. La CSP no deja cargar nada de otros sitios.
134. **Respaldos (13)**: el diario ya existía. El día 1 de cada mes a las 3:47 a. m. se restaura el último en una base aparte (`logbook_prueba`), se compara y se borra esa base. Se puede hacer cuando se quiera con `sudo ./logbook.sh probar-respaldo`. Si algo falla o se atrasa, el Superadministrador recibe un aviso.
135. **Errores de la app (13)**: registro propio en Configuración › Estado del sistema, sin servicios de terceros. No guarda lo que la persona escribió; los repetidos se suman en uno.

### Correcciones al ciclo del reporte (01/01/2027)

Entregas 1, 2 y 3 (secciones 1 a 7), hechas. Decisiones:

136. **Deshacer envío (2)**: el reporte no se borra; queda anulado con su número («Quien lo reportó deshizo el envío») y lo llenado vuelve a Reportar. Al enviarlo otra vez toma un número nuevo.
137. **Borrador con fotos (2)**: uno por persona en cada dispositivo. Descartar borra los datos y las fotos del celular y del servidor; sin señal, las del servidor se borran al volver. Las fotos que nadie envió se borran solas a los 8 días; por eso, un borrador de más de 7 días solo recupera las que siguen en el celular.
138. **Cambiar de lugar (2)**: si la foto ya no es de ese lugar, se quita y se pide otra. Cambiar de motel también borra el equipo elegido.
139. **Urgencia (5.1)**: la palabra «prioridad» pasó a «urgencia» en toda la interfaz. Color, barras y orden están en `logic/urgencia.js`; en el código y en la base de datos el campo sigue llamándose `prioridad`.
140. **Por atender (5.2)**: un terminado ya no cuenta como abierto en el Tablero, en los Informes ni en el Excel: va aparte, como «Por revisar».
141. **Orden (5.2)**: dentro de cada urgencia, primero lo vencido, después lo que vence más pronto y al final lo que está en espera. En Mis tareas, lo devuelto va antes que todo.
142. **Tabla (5.3)**: la vista de tabla está en «⋯» y se recuerda en ese dispositivo. En el celular la tarjeta no muestra el número: está en la ficha y se puede buscar.
143. **Terminar sin señal (3)**: cuenta la hora en que se terminó, no la de envío; las 4, 12, 24 y 48 horas de la revisión corren desde que llega al servidor, para que quien revisa tenga su tiempo completo.
144. **Deshacer (3)**: 10 segundos en la pantalla después de Tomar, Iniciar, Reanudar y Terminar. Después de eso queda «Devolver a disponibles», siempre con motivo.
145. **¿A qué equipo? (3)**: se pregunta solo si el reporte no trae equipo y el lugar tiene activos registrados.
146. **Quién revisa (4)**: con Alfil conectado se avisa a la Recepción que está de turno; sin Alfil, a las cuentas de Recepción de ese motel. «Quedó bien» es un solo toque; una cuenta compartida que no haya dicho quién la usa pide antes el nombre. Cambia la decisión 105: «Sigue dañado» ahora exige foto y motivo.
147. **Informes (7)**: del 1 al 7 de cada mes abren en «Últimos 30 días»; después, en «Este mes» (cambia la decisión 126).
148. **Auditoría (7)**: lo que hace el sistema sale como «Automático» y los cambios seguidos van en una sola línea, que se abre para verlos.
149. **Ventana (7)**: la hoja de vida del activo usa el 90 % de la pantalla. Las demás fichas siguen con un tope de ancho, porque su contenido es una columna.
150. **Datos por completar (7)**: el punto de la habitación mira solo marca, modelo y serie de los equipos importantes; la fecha de compra ya no cuenta.

### El Tablero como inicio de mantenimiento (solicitud del 01/01/2027)

Reemplaza lo dicho antes sobre «Mis tareas» para el Jefe de mantenimiento y los operarios. Recepción, Administrador, Gerencia y Superadministrador siguen abriendo donde abrían.

151. **Inicio (1)**: al abrir la app, al ingresar y al tocar el logo se llega al Tablero, en Por atender y en Todos, sin filtros de motel, urgencia ni responsable. Solo se recuerda cómo agrupa cada persona. Quien abre un enlace sin sesión (un aviso, un QR) sigue llegando a lo que abrió.
152. **Mis tareas**: la dirección, los avisos y el acceso directo del ícono de antes abren el Tablero en Míos. La página queda solo para el contratista externo, que no tiene permiso de ver el Tablero.
153. **Las cantidades (2, 5 y 6)**: los botones, los cuadros de urgencia y los moteles cuentan juntos: cada grupo muestra cuántos habría al tocarlo con lo demás ya elegido. Las pestañas cuentan todo lo del motel, no solo lo mío. Un motel sin pendientes no aparece.
154. **Por revisar**: el segundo botón es «Terminados por mí». La tarjeta dice a quién espera.
155. **Foto (3)**: miniatura cuadrada de 216 px y 20 KB como máximo, que se carga al llegar a ella. Si no hay foto o no se puede hacer la pequeña, va el ícono de la categoría; nunca se baja la original. Sin señal se ven las ya vistas (hasta 400), que se borran al salir.
156. **Un botón (4)**: lo que nadie tiene dice Tomar, también para el Jefe; Asignar, Cambiar urgencia, En espera y Devolver quedan en «⋯». Gerencia, que asigna pero no toma, ve Asignar. El estado de lo ajeno va en letra pequeña debajo del nombre.
157. **Mismo lugar, juntos (8)**: se juntan los daños de una misma habitación dentro de su grupo, en el puesto del más urgente. En las áreas comunes (Recepción, Lavandería) no, como en la muestra: ahí los daños no dependen unos de otros.
158. **Repuesto vencido**: «Repuesto: venció 28 dic» va en rojo y de primero entre lo que espera, pero después de lo que sí se puede atender ya.
159. **Espacio en el celular**: la franja roja de lo muy urgente sin asignar se quita cuando ese daño ya es lo primero de la lista; si no, es un renglón que lleva a él. La invitación a activar los avisos está en Míos. Caben tres daños completos en 360 × 740; en celulares más bajos pueden caber dos si son habitaciones fuera de servicio.
160. **Salir**: al cerrar sesión se vuelve al inicio, para que la siguiente persona no entre a la última página que vio la anterior.
161. **Borrar todos los reportes**: `sudo ./logbook.sh borrar-reportes`, para empezar de cero después de las pruebas. Muestra cuántos hay por motel y cuáles son, pide escribir BORRAR, saca un respaldo que no se reemplaza (`respaldos/antes-de-borrar-reportes-…`) y borra solo los que mostró: con sus fotos, comentarios, historial, avisos, costos, pedidos de compra y bloqueos de habitación. Lo que se había descontado de la bodega vuelve, los activos «En reparación» por esos daños quedan «Operativo» y la numeración vuelve a 0001. No toca usuarios, moteles, habitaciones, activos, cronograma, rutinas, repuestos, configuración ni la unidad de presentación (PRU). Solo se hace desde el servidor: en la app no hay botón.

## Desarrollo

Requisitos: Node 22 y PostgreSQL 16.

```bash
npm install && npm --prefix server install && npm --prefix web install
# base de datos de prueba: createdb logbook_test (o TEST_DATABASE_URL=postgres://…)
npm test          # pruebas de lógica y API (Vitest)
npm run lint      # ESLint
npm run build     # compila la web
npm run demo      # BORRA la base local y carga datos ficticios (DATABASE_URL, FOTOS_DIR)
```

Para trabajar: `npm --prefix server run dev` (API en :3000) y `npm --prefix web run dev` (web en :5173 con proxy a la API).

### Datos de prueba

`npm run demo` (o `sudo ./logbook.sh demo` en el servidor) carga **datos ficticios**: Motel Aladdin (ALD) y Motel Hollywood (HOL), habitaciones y áreas, un usuario por rol, proveedores inventados y pendientes en todos los estados, con fotos dibujadas (nunca fotos reales). Todos los usuarios de la demo tienen la clave `Demo2026`:

| Usuario | Rol |
|---|---|
| sistema.demo | Superadministrador (en local, con `DOS_PASOS_SUPER=0` no pide código) |
| gerente.demo | Gerencia |
| jefe.mantenimiento | Jefe de mantenimiento (todas) |
| oscar.tecnico | Técnico (ALD) |
| pablo.tecnico | Técnico (ALD y HOL) |
| ramiro.tecnico | Técnico (HOL) |
| admin.aladdin | Administrador (ALD) |
| admin.hollywood | Administrador (HOL) |
| recepcion.aladdin | Recepción ALD (cuenta compartida: Laura, Camila, Diana) |
| recepcion.hollywood | Recepción HOL |
| hseq.demo | HSEQ / SST |
| contabilidad.demo | Contabilidad / Compras |
| tanques.demo | Contratista externo (Tanques Limpios Demo) |

### Estructura

```
server/src/
  logic/        lógica pura compartida con la web (@logica): estados, urgencia, tiempos, indicadores, importación
  app.js        arma el servidor (Fastify) y las rutas
  db.js         conexión y migraciones idempotentes
  auth.js       ingreso, sesiones por equipo, dos pasos y permisos
  usuarios.js   usuarios, roles y bloqueos (solo Superadministrador)
  superadmin.js crea o recupera la cuenta del Superadministrador
  totp.js       códigos de la app autenticadora
  correo.js     aviso por correo de ingresos del Superadministrador
  catalogo.js   unidades, ubicaciones, categorías, prioridades, usuarios, importación
  reportes.js   pendientes, flujo de estados, comentarios, costos, historial por ubicación
  revision.js   a quién se le pregunta si quedó bien y cuándo se le recuerda
  fotos.js      subida y entrega de fotos (solo con permiso)
  notificaciones.js  campanita y push (VAPID)
  informes.js   indicadores de gestión (los calcula logic/indicadores.js)
  extras.js     mantenimiento preventivo y lista de chequeo
  activos.js    hoja de vida de activos, clases, documentos, importación y etiquetas
  pdf.js        estándar de documentos PDF (12.6): letras Inter, encabezado, tablas, firmas, pie con QR; etiquetas y cronograma
  logo.js       trazos del logo para dibujarlo en los PDF
  fuentes/      Inter e Inter Display en TTF para incrustar en los PDF
  hojas.js      hoja de vida por habitación o área y lista de pendientes en PDF
  inventario.js repuestos por bodega (movimientos, kardex, reservas, compras, consumo) y herramientas
  limpieza.js   borrar datos de prueba (y limpiar.js, el comando de consola)
  cronograma.js planes, tareas programadas, ejecución por activo, reprogramación y PDF
  empresa.js    datos de la empresa para los encabezados (razón social, NIT, logo)
  auditoria.js  bitácora de ingresos y cambios
  tareas.js     tareas programadas cada minuto
  demo.js       datos de prueba ficticios
web/src/        React 18 + Vite (PWA)
logbook.sh      instalar, actualizar, respaldo, restaurar, estado, logs, puertos
herramientas/puertos.sh  control de puertos del servidor (se instala como «puertos»)
```

103. **Importar activos con fotos**: en Activos → «Importar activos» se elige un Excel o un **.zip con el Excel y las fotos**. Columnas nuevas (opcionales): **Estado** (Operativo, En reparación o Fuera de servicio), **Fotos** y **Fotos de placa** (nombres de archivo separados por punto y coma; se buscan por nombre en cualquier carpeta del .zip, sin importar mayúsculas). La vista previa cuenta las fotos y avisa cuáles no vienen; los activos se crean igual. Al confirmar se crean los activos y después la web sube cada foto (reducida a 1600 px y sin datos EXIF) a su hoja de vida; la primera foto general queda como foto principal. Con «Crear las habitaciones, áreas y clases que no existan» (marcado por defecto) se crean las que falten: un número es habitación, otro nombre es área, y la clase nueva recibe una sigla libre de 2 a 4 letras. Crear requiere los permisos delegables «Administrar habitaciones y áreas» y «Editar clases de activo»; sin ellos esas filas salen con error. Decisión: un activo marcado «En reparación» no abre un pendiente automático (un pendiente exige foto del daño, categoría y prioridad); queda con ese estado y su nota, y el pendiente se reporta normalmente. El límite de subida de documentos de activo pasó a 1.500 cada 10 minutos para que quepa una carga grande. El paquete con los datos del cliente se arma fuera del repositorio y nunca se sube.

104. **Borrar habitaciones y áreas**: en Configuración → Habitaciones y áreas, al editar una aparece «Borrar». Solo borra las que nunca se usaron (sin activos, pendientes, preventivos ni historial); si ya tienen historia, el sistema lo explica y hay que mover sus activos o desactivarla. Usa el mismo permiso «Administrar habitaciones y áreas» y queda en la auditoría.
