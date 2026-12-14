# Despliegue de Logbook en el servidor de Ocloudev

Logbook se monta igual que Alfil y el POS: **detrás del nginx del sistema**. No levanta nginx propio ni usa los puertos 80/443.

```
internet ──► Cloudflare (HTTPS) ──► nginx del sistema (80/443)
                                      ├─► *.ocloudev.lat            catálogo (comodín)
                                      ├─► admin / jhscristoenmi     POS   (127.0.0.1:8081)
                                      ├─► alfil.ocloudev.lat        Alfil (127.0.0.1:8082)
                                      └─► logbook.ocloudev.lat      Logbook (127.0.0.1:8083 o el siguiente libre)  ← bloque propio
```

## Primera vez (un solo comando)

```bash
git clone https://github.com/sebastianpitre/logbook.git ~/logbook && cd ~/logbook && sudo ./logbook.sh instalar
```

Al terminar muestra la dirección y el usuario y la clave inicial del **Superadministrador** (también quedan en `~/logbook/.env`). Al entrar, el sistema pide una clave fuerte y configurar la verificación en dos pasos con una app autenticadora (Google Authenticator, Microsoft Authenticator o Authy). Desde esa cuenta se crean los demás usuarios.

`instalar` hace todo esto:

1. Crea `.env` con claves aleatorias (base de datos, clave inicial de gerencia) y las **claves VAPID** de los avisos push (con `openssl`). Si `.env` ya existe, no lo toca.
2. Instala el comando **`puertos`** (control de puertos de todo el servidor) y elige el puerto: el **8083** o, si otro proyecto lo tiene (escuchando, en un bloque de nginx o reservado), el siguiente libre. Lo guarda en `.env` y levanta los contenedores (`docker compose up -d --build`). La app escucha solo en `127.0.0.1`.
3. Crea `/etc/nginx/sites-available/logbook` con `server_name logbook.ocloudev.lat` (explícito, **sin** `default_server`), lo enlaza en `sites-enabled`, corre `nginx -t` y **solo si dice «syntax is ok»** hace `systemctl reload nginx`. Si falla, deja todo como estaba y no recarga.
4. El bloque de nginx lleva `proxy_set_header Host $host`, la IP real con `map $http_cf_connecting_ip`, `X-Forwarded-For` sobrescrito, `proxy_buffering off` (eventos en vivo) y `client_max_body_size 10m` (fotos).
5. Si el POS o Alfil ya atienden HTTPS en el origen (tienen `ssl_certificate` en `ocloud-pos.conf` o `alfil.conf`), Logbook reutiliza ese certificado; si no, escucha en 80 y Cloudflare pone el HTTPS.
6. Reserva su puerto en `/etc/ocloudev/puertos` y, la primera vez, también los de los proyectos ya montados (Alfil, POS, catálogo…), para que ningún instalador los tome aunque estén apagados. Al final muestra el mapa de puertos.
7. Programa el **respaldo diario** a las 3:17 a. m. (`/etc/cron.d/logbook`), que conserva los últimos 14.

Un solo nivel de subdominio: `logbook.ocloudev.lat` sí, `algo.logbook.ocloudev.lat` no (el certificado de Cloudflare no lo cubre; el script lo rechaza).

## Actualizar (cada vez que haya cambios en GitHub)

```bash
cd ~/logbook && sudo ./logbook.sh actualizar
```

Hace `git pull` (con su usuario, no como root, para usar sus credenciales de GitHub), un respaldo, reconstruye y espera a que responda. Las tablas y columnas nuevas se crean solas al arrancar (migraciones idempotentes en `server/src/db.js`): **no se pierden datos**.

Si Alfil también cambió, actualícelo primero (así Logbook toma su token de integración):

```bash
cd ~/alfil && sudo ./alfil.sh actualizar && cd ~/logbook && sudo ./logbook.sh actualizar
```

## Integraciones opcionales (en `~/logbook/.env`)

| Variable | Para qué |
|---|---|
| `ALFIL_URL` | Dirección de Alfil (por defecto `https://alfil.ocloudev.lat`) |
| `ALFIL_TOKEN` | Lo pone solo `logbook.sh actualizar` copiando `INTEGRACION_TOKEN` de `~/alfil/.env` |
| `WHATSAPP_TOKEN` | Token permanente de la app de Meta (WhatsApp Cloud API) |
| `WHATSAPP_TELEFONO_ID` | Identificador del número de WhatsApp Business en Meta |
| `WHATSAPP_PLANTILLA` | Nombre de la plantilla aprobada (por defecto `aviso_logbook`) |
| `WHATSAPP_IDIOMA` | Idioma de la plantilla (por defecto `es`) |

**WhatsApp, paso a paso** (solo si gerencia lo quiere; tiene costo por mensaje en Meta):
1. En developers.facebook.com cree una app tipo «Empresa», agregue WhatsApp y registre el número del negocio.
2. En el Administrador de WhatsApp cree una plantilla de categoría «Utilidad» llamada `aviso_logbook`, en español, con este cuerpo: `{{1}}` · `{{2}}` · Ver: `{{3}}`.
3. Cree un usuario del sistema con token permanente y permiso `whatsapp_business_messaging`.
4. Agregue `WHATSAPP_TOKEN=…` y `WHATSAPP_TELEFONO_ID=…` al `.env` y corra `sudo ./logbook.sh actualizar`.
5. Cada persona entra a Configuración → Mi cuenta → Avisos por WhatsApp, escribe su celular y lo activa.

## Superadministrador

En una instalación que ya existía, la primera vez que corra `actualizar` se crea la cuenta del Superadministrador y su usuario y clave aparecen **una sola vez** en la pantalla. Guárdelos. Gerencia y los demás roles ya no ven Configuración ni Auditoría.

Para recibir un correo con cada ingreso del Superadministrador, agregue al `.env`: `SMTP_URL=smtps://usuario:clave@servidor:465`, `SMTP_DE=Logbook <no-responder@ocloudev.lat>` y `SUPERADMIN_CORREO=su@correo`. Sin eso, los avisos quedan solo en la app.

Ciudad aproximada en las alertas de ingreso: en Cloudflare, Reglas › Transform Rules › Managed Transforms, active «Add visitor location headers». Es opcional.

## App para Android

```bash
cd ~/logbook && sudo ./logbook.sh apk
```

La primera vez descarga el kit de Android dentro de un contenedor (varios minutos) y crea la **llave de firma** en `android/firma/logbook.keystore` (su clave queda en `.env` como `APK_CLAVE`; copia en `respaldos/`). **Guarde una copia de la llave y de `APK_CLAVE` fuera del servidor**: sin ellas no se pueden instalar actualizaciones encima de la app, y cada persona tendría que desinstalar y volver a instalar.

Cada vez que cambie el ícono hay que volver a compilar el APK: toma los íconos del manifiesto publicado. Para la app instalada desde el navegador, Android puede tardar hasta un día en mostrar el ícono nuevo (si no, desinstalar e instalar otra vez); en iPhone hay que quitarla de la pantalla de inicio y agregarla de nuevo desde Safari.

Publica `logbook.apk`, su ficha (versión y fecha) y `/.well-known/assetlinks.json`, que confirma que el dominio es de la app para que abra sin barra de dirección. En los celulares Android aparece el botón «Descargar app para Android» en la pantalla de ingreso y en Ayuda.

Solo hay que volver a compilar si cambia el ícono, el nombre o el empaquetado: lo que cambie en la web se ve en la app sin reinstalar. Al compilar una versión nueva, la app instalada muestra «Hay una nueva versión, toque para actualizar».

**Verificación de desarrollador de Google (obligatoria desde enero de 2027):**
1. Cree una cuenta en Android Developer Console (la consola para quien distribuye fuera de Google Play) a nombre del titular que acuerde la empresa, y verifique la identidad.
2. Registre el paquete `lat.ocloudev.logbook` y suba el APK firmado (`android/salida/logbook.apk`) para demostrar que tiene la llave.
3. Deje por escrito quién es el titular de la cuenta y de la llave, y cómo se entregan si el ingeniero deja de prestar el servicio.
4. Pruebe la instalación en un celular Android sin modo desarrollador.

## Letra Inter en los computadores de la oficina (para los Excel)

Los PDF y la página ya traen la letra Inter. Los Excel la piden por nombre: si el computador no la tiene, Excel la cambia por otra y todo sigue funcionando, solo se ve distinto. Para verlos igual:

1. Descargue Inter desde https://rsms.me/inter/ (botón «Download») o desde Google Fonts (buscar «Inter»).
2. Abra el ZIP, entre a la carpeta de fuentes y seleccione los archivos `Inter-Regular`, `Inter-Medium`, `Inter-SemiBold` e `Inter-Bold` (y los `InterDisplay-…` si quiere).
3. Windows: clic derecho › «Instalar para todos los usuarios». Mac: doble clic › «Instalar tipo de letra».
4. Cierre y vuelva a abrir Excel.

## Otros comandos

| Comando | Qué hace |
|---|---|
| `sudo ./logbook.sh estado` | Contenedores, si responde, dónde está publicado, versión y respaldos |
| `sudo ./logbook.sh logs` | Registros en vivo de la aplicación |
| `sudo ./logbook.sh respaldo` | Base de datos **y fotos** en `~/logbook/respaldos/logbook-AAAAMMDD-HHMMSS.tar.gz` (se guardan los 14 más recientes) |
| `sudo ./logbook.sh restaurar respaldos/logbook-….tar.gz` | Vuelve a un respaldo (pide escribir RESTAURAR y respalda antes) |
| `sudo ./logbook.sh clave 1065000111` | Nueva clave aleatoria para un usuario (deberá cambiarla al entrar) |
| `sudo ./logbook.sh consola` | Consola de PostgreSQL |
| `sudo ./logbook.sh puertos` | Igual que `sudo puertos` (mapa y control de puertos del servidor) |
| `sudo ./logbook.sh presentacion` | Crea o deja como nueva la unidad de prueba «Motel Presentación» (PRU) con 20 habitaciones dotadas e historia de mantenimientos, y el usuario `presentacion` (imprime la clave; `--clave=MiClave2026` para elegirla). Todo queda aislado de la operación real. `--borrar` la quita |
| `sudo ./logbook.sh limpiar-prueba` | Saca un respaldo y borra los pendientes de prueba ALD-0001 a ALD-0004 (o los códigos que se le den), con fotos e historial, y reinicia la numeración. `--activo=ALD-AA-0001` borra además ese activo de ejemplo |
| `sudo ./logbook.sh superadmin` | Crea o recupera la cuenta oculta del Superadministrador: clave nueva y verificación en dos pasos desde cero |
| `sudo ./logbook.sh apk` | Compila la app de Android firmada y la publica en `/descargas/logbook.apk` (ver abajo) |
| `sudo ./logbook.sh demo` | BORRA todo y carga datos ficticios (pide escribir BORRAR y respalda antes) |

## Control de puertos (para todos los proyectos)

`instalar` deja el comando `puertos` en el servidor:

| Comando | Qué hace |
|---|---|
| `sudo puertos` | Mapa: qué escucha en cada puerto, de qué proyecto es, qué dominio de nginx llega ahí y alertas (⚠ abierto a internet, ✘ nginx manda a un puerto donde no responde nadie, ✘ reservado para otro) |
| `sudo puertos quien 8083` | Detalle de un puerto: proceso, comando, carpeta desde donde corre, contenedor, bloque de nginx y reserva |
| `sudo puertos libre` | Primer puerto libre desde el 8080 (nadie escucha, nginx no lo usa, no está reservado) |
| `sudo puertos reservar 8090 miproyecto "nota"` | Anota un puerto a nombre de un proyecto |
| `sudo puertos liberar 8090` | Quita la reserva |
| `sudo puertos anotar` | Reserva de una vez lo que ya está montado |

Las reservas quedan en `/etc/ocloudev/puertos` (un puerto por línea). Para un proyecto nuevo: `sudo puertos libre` → úselo en su `docker-compose.yml` como `127.0.0.1:PUERTO` → `sudo puertos reservar PUERTO nombre`.

## Lo que no se debe hacer

- `docker compose down -v`: **borra la base de datos y las fotos**. Para apagar: `docker compose stop`.
- Levantar contenedores en los puertos 80 o 443.
- Poner `default_server` en el bloque de Logbook o quitar `proxy_set_header Host $host`.
- Recargar nginx sin que `nginx -t` diga «syntax is ok».
- Cambiar `DB_CLAVE` en `.env` después de instalar (la base ya quedó con la clave original).
- Editar `/etc/nginx/sites-available/logbook` a mano: se regenera con `instalar`.

## Dónde quedan los datos

- Base de datos: volumen de Docker `logbook_datos`.
- Fotos: volumen `logbook_fotos` (dentro del contenedor, `/datos/fotos`). Nunca son públicas: la app las entrega solo a quien tiene permiso sobre esa unidad.
- Respaldos: `~/logbook/respaldos/` (cada archivo trae `base.dump` y `fotos.tar`).

## En el PC (Windows con Git Bash, o Linux)

Copie `.env.example` como `.env`, ponga `COOKIE_SEGURA=0` y `DETRAS_DE_PROXY=0`, y luego `docker compose up -d --build`. Abra http://localhost:8083 (o el `PUERTO` que haya puesto).
