# Logbook: guía para Claude

Mantenimiento de moteles: daños, activos, cronograma e inventario. Fastify 5 + PostgreSQL 16 (`server/`), React 18 + Vite como PWA (`web/`), app Android (`android/`), Docker Compose detrás del nginx del sistema (127.0.0.1:8083 por defecto). Marca: **Ocloudev**. Todo en español de Colombia (interfaz, commits, comentarios).

Este archivo es el mapa: alcanza para empezar sin leer todo el repositorio.

## Cómo trabajar gastando poco

- **No lea el README completo (53 KB)**: es el historial de lo entregado. Busque con `grep -n "tema" README.md` y lea solo ese tramo.
- En archivos de más de 400 líneas, primero `grep -n`, después lea el tramo.
- **Verificar todo**: `herramientas/verificar.sh`. Instala lo que falte, enciende PostgreSQL, corre pruebas (en cuatro grupos a la vez), lint y compilación y muestra solo el resumen y los errores.
- Mientras se trabaja: `herramientas/verificar.sh pruebas <archivo>` (ej. `pruebas activos`). Todo completo, una vez, antes de subir.
- Un pedido grande se convierte primero en lista de tareas, sin saltarse ninguna parte del documento.
- Sebastián quiere los cambios hechos, no propuestas («no me digas qué cambiarías, solo hazlo») y no edita código a mano. Preguntar solo si algo no se puede deshacer.

## Mapa

| Tema | Servidor (`server/src/`) | Web (`web/src/`) |
|---|---|---|
| Pendientes, flujo de estados, costos | `reportes.js`, `logic/flujo.js`, `logic/tiempos.js` | `paginas/Tablero.jsx`, `Reportar.jsx`, `Detalle.jsx`, `ui/tareas.jsx` (la tarjeta: foto y botón), `ui/acciones.jsx`, `ui/costos.jsx` |
| Urgencia: etiqueta, orden, tiempo en palabras | `logic/urgencia.js` | `ui/urgencia.jsx` |
| Terminar y aprobar («¿Quedó bien?») | `revision.js` | `ui/terminar.jsx` |
| Fotos al reportar o terminar, borradores | `fotos.js` | `CampoFotos` en `ui/componentes.jsx`, `ui/fotosGuardadas.js`, `ui/borrador.js` |
| Activos, clases, QR, importación | `activos.js`, `logic/activos.js`, `logic/importar.js` | `paginas/Activos.jsx`, `Activo.jsx`, `ui/activos.jsx` |
| Cronograma y ejecución por activo | `cronograma.js`, `logic/cronograma.js` | `paginas/Cronograma.jsx`, `Tarea.jsx`, `ui/cronograma.jsx` |
| Rutinas (lo que se repite) y lista de chequeo | `rutinas.js`, `logic/rutinas.js`, `extras.js` | `paginas/Preventivo.jsx`, `Rutina.jsx`, `Chequeo.jsx`, `ui/rutinas.jsx` |
| Repuestos, herramientas y Lista de compras | `inventario.js`, `compras.js`, `logic/inventario.js` | `paginas/Herramientas.jsx`, `config/Repuestos.jsx` |
| Buscador general, QR, placa | `buscar.js`, `logic/placa.js`, `logic/frases.js` | `ui/buscador.jsx`, `ui/lectorQR.jsx`, `ui/placa.js`, `paginas/Completar.jsx`, `Escanear.jsx` |
| Piezas comunes (⋯, barra de acción, pestañas, hojas, filas) | | `ui/piezas.jsx`, `Marco.jsx` (`Cabecera`) |
| Unidades, ubicaciones, categorías | `catalogo.js` | `paginas/Configuracion.jsx`, `paginas/config/` |
| Usuarios, roles, permisos | `usuarios.js`, `auth.js`, `logic/permisos.js` | `paginas/config/` |
| Ingreso: enlace, PIN, huella | `auth.js`, `acceso.js` | `paginas/Ingreso.jsx`, `Entrar.jsx`, `ui/ingresoRapido.jsx`, `ui/huella.js` |
| Color y nombre del motel | `logic/unidades.js` | `ui/motel.jsx` |
| Selector de habitación, búsqueda y orden | `logic/busqueda.js`, `logic/orden.js` | `ui/lugares.jsx` |
| Ficha en ventana y «Atrás» | | `ui/ventana.jsx`, `ui/historia.js`, `ui/borrador.js` |
| PDF y formatos de control | `pdf.js`, `formatos.js`, `hojas.js`, `empresa.js` | `ui/documentos.jsx` |
| Informes | `informes.js`, `logic/indicadores.js` | `paginas/Informes.jsx` |
| Avisos: campanita, push, WhatsApp, correo | `notificaciones.js`, `whatsapp.js`, `correo.js`, `tareas.js` (cada minuto) | `pwa.js` |
| Nombres repetidos (clases, marcas, habitaciones) | `ordenar.js`, `logic/nombres.js` | `paginas/config/ClasesActivo.jsx`, `Ubicaciones.jsx` |
| Fotos en tres tamaños | `fotos.js`, `miniaturas.js` (`?m=1` lista, `?m=2` ficha, `?m=3` tarjeta, máximo 20 KB) | `urlFoto` en `api.js` |
| Auditoría | `auditoria.js`, `logic/auditoria.js` (frases) | `paginas/Auditoria.jsx` |
| Errores de la app y respaldos | `erroresApp.js`, `logbook.sh` (`probar-respaldo`) | `ui/fallas.jsx`, `paginas/config/Sistema.jsx` |
| Sin señal y última copia vista | | `ui/cola.js`, `ui/copia.js` |
| Turnos de Alfil | `alfil.js` | |

El Tablero es el inicio de Jefe de mantenimiento y operarios: «Míos» (`/?ver=mios`) reemplaza a Mis tareas. `MisTareas.jsx` queda solo para quien no ve el Tablero (contratista).

«Avenida» es el Hotel Avenida, otra unidad de Operaciones 4M.

## Reglas que no se rompen

- Migraciones en `server/src/db.js`: idempotentes y **solo agregan**. Nunca borran datos.
- Permisos por rol y por unidad **validados en el servidor**, no solo escondidos en la pantalla.
- Toda escritura lleva la cabecera `x-logbook: 1` (CSRF). La lógica pura va en `server/src/logic/` y la web la importa como `@logica/…`: no se duplica.
- Nunca subir datos reales del cliente (nombres, cédulas, salarios, Excel). Pruebas y demo, solo con datos ficticios.
- En el servidor, **nunca** `docker compose down -v`, ni otro contenedor en 80/443, ni `default_server` en nginx.
- Borrar datos solo con los comandos de `logbook.sh` que piden confirmación y respaldan antes (`borrar-reportes`, `limpiar-prueba`; lógica en `limpieza.js`), nunca al actualizar.
- El motel siempre con su color **y** su nombre (`PillMotel`, `NombreMotel`). Cada pantalla tiene su propio filtro (`useUnidadPantalla`); no hay unidad global.
- Enlaces a fichas con `<Enlace>`, no `<Link>`: se abren en ventana. Cambios de dirección al cerrar un modal, con `alLiberar`.
- Una sola acción principal por pantalla: `Cabecera principal={…}` o `BarraAccion` (fija abajo en el celular); lo demás en `mas` (⋯). Chips para filtrar, `Pestanas` para cambiar de sección. Seis tamaños de letra: 12, 14, 16, 20, 24 y 28.
- Listas largas: por páginas desde el servidor (`CargarAlBajar`) y cambios de varios con `BarraSeleccion` y una ruta `/lote`. Toda acción nueva de auditoría lleva su frase en `logic/auditoria.js`, sin cédulas.
- La CSP (`app.js`) solo permite recursos propios: nada de CDN ni scripts incrustados.
- La urgencia va siempre con `EtiquetaUrgencia` (barras y nombre), nunca con un punto de color (en los cuatro cuadros del celular el nombre queda solo para el lector de pantalla); en pantalla se dice «urgencia», en el código es `prioridad`. Lo terminado no cuenta como abierto: es «Por revisar».
- Nada abre la cámara ni la galería solo: las fotos se piden con `CampoFotos`.
- Botones: coral (`btn-accion`) solo para reportar; petróleo (`btn-primario`) para la acción principal; rojo solo para dar de baja o anular.
- Fechas dd/mm/aaaa en pantalla; revisar en 1366 px y en 360 px (que `innerWidth` siga en 360: si algo se sale, el celular encoge la página).

## Al terminar

1. `herramientas/verificar.sh` sin fallos.
2. Si algo no estaba claro, tomar la decisión más razonable y anotarla en el README.
3. Si cambió la estructura (módulo nuevo, regla nueva), actualizar este archivo. Mantenerlo corto: aquí no va el historial.
4. Commit en español (qué y por qué) y push a `master`.
5. Entregar un solo comando: `cd ~/logbook && sudo ./logbook.sh actualizar`, y recordar Ctrl+Shift+R.
6. Cerrar con un mensaje muy corto para Roberto (el cliente), para WhatsApp: ✅ Hecho / ⚠️ Te toca / ❌ No se hizo y por qué. Corto, para que no insista en lo que no conviene.
