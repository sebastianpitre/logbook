#!/usr/bin/env bash
# Logbook: instalar, actualizar, respaldar y restaurar en el servidor con un solo comando.
# Se monta igual que Alfil y el POS: detrás del nginx del sistema, escuchando solo en 127.0.0.1:8083.
#
#   sudo ./logbook.sh instalar            primera vez: .env con claves, contenedores, nginx (logbook.ocloudev.lat) y respaldo diario
#   sudo ./logbook.sh actualizar          git pull + respaldo + reconstruir (las tablas nuevas se crean solas, sin perder datos)
#   sudo ./logbook.sh respaldo            base de datos + fotos en respaldos/ (se guardan los 14 más recientes)
#   sudo ./logbook.sh probar-respaldo     abre el último respaldo en una base aparte y lo revisa (lo hace solo el día 1 de cada mes)
#   sudo ./logbook.sh restaurar <archivo> vuelve a un respaldo (pide confirmación y respalda antes)
#   sudo ./logbook.sh puertos [...]      control de puertos del servidor (también queda como comando «puertos»)
#   sudo ./logbook.sh limpiar-prueba      elimina los pendientes de prueba ALD-0001 a ALD-0004 (o los códigos que se le den) y reinicia la numeración
#   sudo ./logbook.sh borrar-reportes     borra TODOS los reportes de daños (no usuarios, habitaciones ni activos): los muestra, pide confirmación y respalda antes
#   sudo ./logbook.sh presentacion        crea o deja como nueva la unidad de prueba PRU y su usuario «presentacion» (aislados de la operación real); --borrar la quita
#   sudo ./logbook.sh superadmin          crea o recupera la cuenta oculta del Superadministrador (clave nueva y dos pasos desde cero)
#   sudo ./logbook.sh apk                 compila la app de Android (APK firmada) y la publica en /descargas
#   sudo ./logbook.sh estado | logs | clave <usuario> | consola | demo
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
DOMINIO="${DOMINIO:-ocloudev.lat}"
NOMBRE="${LOGBOOK_DOMINIO:-logbook.$DOMINIO}"
PUERTO_PREFERIDO=8083   # si está ocupado se toma el siguiente libre (ver herramientas/puertos.sh)
PUERTOS="$DIR/herramientas/puertos.sh"
NGINX_CONF="/etc/nginx/sites-available/logbook"
NGINX_ENLACE="/etc/nginx/sites-enabled/logbook"
CRON="/etc/cron.d/logbook"
GUARDAR=14
COMPOSE=(docker compose)

ok()    { printf '\033[32m✔ %s\033[0m\n' "$*"; }
aviso() { printf '\033[33m! %s\033[0m\n' "$*"; }
error() { printf '\033[31m✘ %s\033[0m\n' "$*" >&2; exit 1; }
paso()  { printf '\n\033[1m%s\033[0m\n' "$*"; }

valor_env() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2-; }
puerto()    { local p; p="$(valor_env PUERTO)"; echo "${p:-$PUERTO_PREFERIDO}"; }
puertos_()  { bash "$PUERTOS" "$@"; }
aleatorio() { tr -dc 'A-Za-z0-9' </dev/urandom | head -c "${1:-24}" || true; }
b64url()    { base64 -w0 | tr '+/' '-_' | tr -d '='; }
# git con el usuario dueño de la carpeta (no como root): evita el error «dubious ownership» y usa sus credenciales de GitHub
git_() {
  local duenio; duenio="$(stat -c %U "$DIR")"
  if [[ $EUID -eq 0 && "$duenio" != root ]] && command -v sudo >/dev/null; then sudo -u "$duenio" -H git -C "$DIR" "$@"; else git -C "$DIR" "$@"; fi
}

requiere_root()   { [[ $EUID -eq 0 ]] || error "Ejecute con sudo: sudo ./logbook.sh $*"; }
requiere_docker() {
  command -v docker >/dev/null || error "Docker no está instalado."
  docker compose version >/dev/null 2>&1 || error "Falta el plugin «docker compose»."
}
app_corriendo() { "${COMPOSE[@]}" ps --status running --services 2>/dev/null | grep -qx app; }
db_corriendo()  { "${COMPOSE[@]}" ps --status running --services 2>/dev/null | grep -qx db; }

# Claves VAPID para los avisos push (curva P-256): privada de 32 bytes y pública sin comprimir de 65 bytes, en base64url
generar_vapid() {
  command -v openssl >/dev/null || return 1
  local pem; pem="$(mktemp)"
  openssl ecparam -name prime256v1 -genkey -noout -out "$pem" 2>/dev/null || { rm -f "$pem"; return 1; }
  VAPID_PRIVADA="$(openssl ec -in "$pem" -outform DER 2>/dev/null | tail -c +8 | head -c 32 | b64url)"
  VAPID_PUBLICA="$(openssl ec -in "$pem" -pubout -outform DER 2>/dev/null | tail -c 65 | b64url)"
  rm -f "$pem"
  [[ ${#VAPID_PRIVADA} -eq 43 && ${#VAPID_PUBLICA} -eq 87 ]]
}

crear_env() {
  [[ -f .env ]] && { ok ".env ya existe: se conserva."; return 0; }
  paso "Creando .env con claves aleatorias"
  local VAPID_PRIVADA="" VAPID_PUBLICA=""
  generar_vapid || { aviso "No se pudieron generar las claves VAPID con openssl: la app las generará al arrancar."; VAPID_PRIVADA=""; VAPID_PUBLICA=""; }
  local p; p="$(puertos_ libre "$PUERTO_PREFERIDO" 8199 logbook "$NGINX_CONF")" || error "No hay puertos libres entre $PUERTO_PREFERIDO y 8199. Revise: sudo puertos"
  umask 077
  cat > .env <<EOF
DB_CLAVE=$(aleatorio 32)
ADMIN_USUARIO=admin.sistema
ADMIN_CLAVE=$(aleatorio 12)
COOKIE_SEGURA=1
DETRAS_DE_PROXY=1
PUERTO=$p
VAPID_PUBLICA=$VAPID_PUBLICA
VAPID_PRIVADA=$VAPID_PRIVADA
VAPID_CONTACTO=https://$NOMBRE
EOF
  ok ".env creado (puerto $p). No lo suba a GitHub (ya está en .gitignore)."
}

# Puerto de Logbook: si el del .env lo tiene otro proyecto (escuchando, en nginx o reservado), se toma el siguiente libre.
elegir_puerto() {
  local p razon nuevo
  p="$(puerto)"
  app_corriendo && return 0   # ya está corriendo en su puerto
  if razon="$(puertos_ ocupado "$p" logbook "$NGINX_CONF")"; then
    nuevo="$(puertos_ libre "$PUERTO_PREFERIDO" 8199 logbook "$NGINX_CONF")" || error "No hay puertos libres entre $PUERTO_PREFERIDO y 8199. Revise: sudo puertos"
    aviso "El puerto $p está ocupado ($razon). Logbook usará el $nuevo."
    sed -i "s/^PUERTO=.*/PUERTO=$nuevo/" .env
  fi
  ok "Logbook escuchará en 127.0.0.1:$(puerto)"
}

instalar_puertos() {
  install -m 755 "$PUERTOS" /usr/local/bin/puertos 2>/dev/null && ok "Comando «puertos» disponible en todo el servidor (sudo puertos)." || aviso "No se pudo instalar el comando «puertos»; use: sudo ./logbook.sh puertos"
}

esperar_salud() {
  local p; p="$(puerto)"
  printf 'Esperando a que la aplicación responda en 127.0.0.1:%s ' "$p"
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$p/api/salud" >/dev/null 2>&1; then echo; ok "Logbook está funcionando."; return 0; fi
    printf '.'; sleep 2
  done
  echo; "${COMPOSE[@]}" logs --tail=60 app || true
  error "La aplicación no respondió. Arriba están los últimos registros."
}

# ----- nginx: bloque propio con server_name explícito, sin default_server
validar_nombre() {
  [[ "$NOMBRE" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || error "Nombre inválido: $NOMBRE"
  if [[ "$NOMBRE" == *".$DOMINIO" ]]; then
    local sub="${NOMBRE%."$DOMINIO"}"
    [[ "$sub" == *.* ]] && error "$NOMBRE tiene dos niveles de subdominio: el certificado de Cloudflare no lo cubre. Use algo como logbook.$DOMINIO"
  fi
  return 0
}

generar_nginx() {
  local p ssl_cert ssl_key
  p="$(puerto)"
  # Si el POS o Alfil ya atienden HTTPS en el origen, se reutiliza el mismo certificado
  ssl_cert="$(grep -hE '^\s*ssl_certificate\s' /etc/nginx/sites-available/ocloud-pos.conf /etc/nginx/sites-available/alfil.conf 2>/dev/null | head -1 || true)"
  ssl_key="$(grep -hE '^\s*ssl_certificate_key\s' /etc/nginx/sites-available/ocloud-pos.conf /etc/nginx/sites-available/alfil.conf 2>/dev/null | head -1 || true)"
  cat <<EOF
# Logbook (mantenimiento). Generado por logbook.sh instalar: no editar a mano.
# Sin default_server: solo atiende el nombre de abajo.
map \$http_cf_connecting_ip \$logbook_ip_cliente {
    ""      \$remote_addr;
    default \$http_cf_connecting_ip;
}

server {
    listen 80;
$( [[ -n "$ssl_cert" && -n "$ssl_key" ]] && printf '    listen 443 ssl;\n%s\n%s\n' "$ssl_cert" "$ssl_key" )
    server_name $NOMBRE;

    # Fotos desde el celular (ya van comprimidas)
    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:$p;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$logbook_ip_cliente;
        proxy_set_header X-Forwarded-For \$logbook_ip_cliente;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Connection "";
        # Eventos en vivo (SSE): el tablero se actualiza solo
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }
}
EOF
}

publicar_nginx() {
  if ! command -v nginx >/dev/null; then aviso "nginx no está instalado: se omite el bloque de nginx."; return 0; fi
  validar_nombre
  paso "Configurando nginx para https://$NOMBRE"
  local copia=""
  if [[ -f "$NGINX_CONF" ]]; then copia="$(mktemp)"; cp "$NGINX_CONF" "$copia"; fi
  local habia_enlace=0; [[ -L "$NGINX_ENLACE" ]] && habia_enlace=1
  generar_nginx > "$NGINX_CONF"
  ln -sf "$NGINX_CONF" "$NGINX_ENLACE"
  local salida
  salida="$(nginx -t 2>&1 || true)"
  if grep -q "syntax is ok" <<<"$salida" && grep -q "test is successful" <<<"$salida"; then
    systemctl reload nginx
    ok "nginx recargado: https://$NOMBRE"
  else
    echo "$salida" >&2
    if [[ -n "$copia" ]]; then cp "$copia" "$NGINX_CONF"; else rm -f "$NGINX_CONF"; fi
    [[ $habia_enlace -eq 1 ]] || rm -f "$NGINX_ENLACE"
    error "nginx -t no dijo «syntax is ok». Se dejó todo como estaba y nginx NO se recargó."
  fi
}

programar_respaldo() {
  [[ -d /etc/cron.d ]] || { aviso "No hay /etc/cron.d: programe el respaldo diario a mano."; return 0; }
  cat > "$CRON" <<EOF
# Logbook: respaldo diario (base de datos + fotos) y prueba mensual. Se conservan los $GUARDAR más recientes en $DIR/respaldos
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
17 3 * * * root cd "$DIR" && ./logbook.sh respaldo >> "$DIR/respaldos/cron.log" 2>&1
47 3 1 * * root cd "$DIR" && ./logbook.sh probar-respaldo >> "$DIR/respaldos/cron.log" 2>&1
EOF
  chmod 644 "$CRON"
  ok "Respaldo diario a las 3:17 a. m. y prueba mensual el día 1 a las 3:47 a. m. ($CRON)."
}

# Los servidores que ya tenían el respaldo diario reciben también la prueba mensual, sin comandos aparte
cron_al_dia() { [[ $EUID -eq 0 && -d /etc/cron.d ]] || return 0; grep -qs 'probar-respaldo' "$CRON" || programar_respaldo; }

# Deja en la base el resultado del respaldo o de la prueba: el Superadministrador lo ve en Configuración y recibe aviso si falla
anotar_respaldo() { # ultimo|prueba  true|false  mensaje  [bytes]
  "${COMPOSE[@]}" exec -T db psql -q -v ON_ERROR_STOP=1 -v que="$1" -v ok="$2" -v msj="$3" -v b="${4:-0}" -U logbook -d logbook >/dev/null 2>&1 <<'SQL' || aviso "No se pudo anotar el resultado en la base (se corrige al actualizar)."
insert into ajustes (clave, valor) values ('respaldos', jsonb_build_object(:'que', jsonb_build_object('en', now(), 'ok', (:'ok')::boolean, 'mensaje', :'msj', 'bytes', (:'b')::bigint)))
on conflict (clave) do update set valor = ajustes.valor || excluded.valor;
SQL
}
respaldo_fallido() { rm -rf "$2"; [[ -n "${3:-}" ]] && rm -f "$3"; anotar_respaldo ultimo false "$1"; error "Respaldo: $1"; }

respaldo() {
  requiere_docker
  mkdir -p respaldos
  if ! db_corriendo; then aviso "La base de datos no está corriendo: no se hizo respaldo."; return 0; fi
  local tmp archivo
  tmp="$(mktemp -d)"
  archivo="respaldos/logbook-$(date +%Y%m%d-%H%M%S).tar.gz"
  "${COMPOSE[@]}" exec -T db pg_dump -U logbook -Fc logbook > "$tmp/base.dump" || respaldo_fallido "no se pudo copiar la base de datos" "$tmp"
  # Las miniaturas se vuelven a crear solas a partir de las fotos: no ocupan espacio en el respaldo
  if app_corriendo; then
    "${COMPOSE[@]}" exec -T app tar -C /datos --exclude fotos/miniaturas -cf - fotos > "$tmp/fotos.tar" || respaldo_fallido "no se pudieron copiar las fotos" "$tmp"
  else
    "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint tar app -C /datos --exclude fotos/miniaturas -cf - fotos > "$tmp/fotos.tar" || respaldo_fallido "no se pudieron copiar las fotos" "$tmp"
  fi
  tar -C "$tmp" -czf "$archivo" base.dump fotos.tar || respaldo_fallido "no se pudo guardar el archivo (¿disco lleno?)" "$tmp" "$archivo"
  rm -rf "$tmp"
  chmod 600 "$archivo"
  anotar_respaldo ultimo true "Base de datos y fotos" "$(stat -c %s "$archivo")"
  ok "Respaldo: $archivo ($(du -h "$archivo" | cut -f1)), base de datos y fotos."
  ls -1t respaldos/logbook-*.tar.gz 2>/dev/null | tail -n +$((GUARDAR + 1)) | xargs -r rm -f
  cron_al_dia
}

# §13 Un respaldo que nunca se ha abierto no es un respaldo: abre el último en una base aparte (logbook_prueba), lo compara
# con la base real y revisa las fotos. No toca la base real ni las fotos; al terminar borra solo la base de prueba.
probar_respaldo() {
  requiere_docker
  db_corriendo || error "La base de datos no está corriendo."
  local archivo tmp reales copia en_tar en_base
  archivo="$(ls -1t respaldos/logbook-*.tar.gz 2>/dev/null | head -1 || true)"
  if [[ -z "$archivo" ]]; then anotar_respaldo prueba false "no hay ningún respaldo para probar"; error "No hay respaldos."; fi
  paso "Probando $archivo"
  tmp="$(mktemp -d)"
  prueba_fallida() {
    rm -rf "$tmp"
    "${COMPOSE[@]}" exec -T db dropdb -U logbook --if-exists logbook_prueba >/dev/null 2>&1 || true
    anotar_respaldo prueba false "$1"
    error "Prueba del respaldo: $1"
  }
  tar -C "$tmp" -xzf "$archivo" || prueba_fallida "el archivo está dañado"
  [[ -s "$tmp/base.dump" && -s "$tmp/fotos.tar" ]] || prueba_fallida "al archivo le falta la base o las fotos"
  "${COMPOSE[@]}" exec -T db dropdb -U logbook --if-exists logbook_prueba >/dev/null 2>&1 || true
  "${COMPOSE[@]}" exec -T db createdb -U logbook logbook_prueba || prueba_fallida "no se pudo crear la base de prueba"
  "${COMPOSE[@]}" exec -T db pg_restore -U logbook -d logbook_prueba --no-owner --exit-on-error < "$tmp/base.dump" || prueba_fallida "la base no se pudo restaurar"
  # La copia tiene usuarios y no más filas que la real (la real sigue creciendo)
  local consulta="select (select count(*) from usuarios) || ' ' || (select count(*) from reportes) || ' ' || (select count(*) from equipos)"
  copia="$("${COMPOSE[@]}" exec -T db psql -U logbook -d logbook_prueba -Atc "$consulta" < /dev/null)" || prueba_fallida "la base restaurada no responde"
  reales="$("${COMPOSE[@]}" exec -T db psql -U logbook -d logbook -Atc "$consulta" < /dev/null)" || prueba_fallida "la base real no responde"
  local cu cr ca rr
  read -r cu cr ca <<<"$copia"; read -r _ rr _ <<<"$reales"
  (( cu > 0 )) || prueba_fallida "la base restaurada no tiene usuarios"
  (( rr == 0 || cr > 0 )) || prueba_fallida "la base restaurada no tiene pendientes"
  en_tar="$(tar -tf "$tmp/fotos.tar" | grep -vc '/$' || true)"
  en_base="$("${COMPOSE[@]}" exec -T db psql -U logbook -d logbook_prueba -Atc "select count(*) from reporte_fotos" < /dev/null)" || prueba_fallida "la base restaurada no responde"
  (( en_tar >= en_base )) || prueba_fallida "faltan fotos en el respaldo ($en_tar de $en_base)"
  rm -rf "$tmp"
  "${COMPOSE[@]}" exec -T db dropdb -U logbook logbook_prueba
  anotar_respaldo prueba true "Se abrió bien: $cu usuarios, $cr pendientes, $ca activos y $en_tar archivos de fotos" "$(stat -c %s "$archivo")"
  ok "El respaldo sirve: $cu usuarios, $cr pendientes, $ca activos y $en_tar archivos de fotos."
}

instalar() {
  requiere_root instalar
  requiere_docker
  validar_nombre
  local primera_reserva=0; [[ -f /etc/ocloudev/puertos ]] || primera_reserva=1
  paso "Puertos"
  instalar_puertos
  crear_env
  elegir_puerto
  paso "Construyendo y levantando (la primera vez tarda unos minutos)"
  "${COMPOSE[@]}" up -d --build
  esperar_salud
  publicar_nginx
  puertos_ reservar --reemplazar "$(puerto)" logbook "https://$NOMBRE" >/dev/null
  # La primera vez se anotan también los puertos de los demás proyectos ya montados (Alfil, POS, catálogo…)
  (( primera_reserva )) && puertos_ anotar >/dev/null && ok "Puertos de los proyectos ya montados reservados en /etc/ocloudev/puertos."
  mkdir -p respaldos
  programar_respaldo
  paso "Mapa de puertos"
  puertos_ || true
  paso "Listo"
  echo "  Dirección:  https://$NOMBRE"
  echo "  Superadministrador (cuenta oculta, solo para usted):"
  echo "  Usuario:    $(valor_env ADMIN_USUARIO)"
  echo "  Clave:      $(valor_env ADMIN_CLAVE)   (al primer ingreso pide una clave fuerte y la verificación en dos pasos)"
  echo
  echo "  Para actualizar en adelante:  cd ~/logbook && sudo ./logbook.sh actualizar"
}

# 7.6 Turnos de Alfil: si Alfil está instalado en la carpeta vecina, copia su token de integración (sin mostrarlo)
enlazar_alfil() {
  local env_alfil
  env_alfil="$(dirname "$PWD")/alfil/.env"
  [[ -f "$env_alfil" ]] || return 0
  local t
  t="$(grep -E '^INTEGRACION_TOKEN=' "$env_alfil" | tail -1 | cut -d= -f2-)"
  [[ -n "$t" ]] || return 0
  if grep -qE '^ALFIL_TOKEN=' .env; then
    [[ "$(grep -E '^ALFIL_TOKEN=' .env | tail -1 | cut -d= -f2-)" == "$t" ]] && return 0
    sed -i "s|^ALFIL_TOKEN=.*|ALFIL_TOKEN=$t|" .env
  else
    echo "ALFIL_TOKEN=$t" >> .env
  fi
  ok "Conectado con Alfil: al asignar salen primero los operadores de turno"
}

actualizar() {
  requiere_root actualizar
  requiere_docker
  [[ -f .env ]] || error "No hay .env. Use primero: sudo ./logbook.sh instalar"
  paso "Trayendo cambios de GitHub"
  git_ pull --ff-only
  enlazar_alfil
  paso "Respaldo antes de actualizar"
  respaldo
  paso "Reconstruyendo (las tablas nuevas se crean solas al arrancar)"
  "${COMPOSE[@]}" up -d --build
  esperar_salud
  # 9.1 Si aún no hay Superadministrador, se crea una sola vez y se muestran sus datos aquí
  "${COMPOSE[@]}" exec -T app node src/superadmin.js --si-falta
  cron_al_dia
  instalar_puertos >/dev/null
  puertos_ reservar --reemplazar "$(puerto)" logbook "https://$NOMBRE" >/dev/null || true
  docker image prune -f >/dev/null 2>&1 || true
  ok "Actualizado a: $(git_ log -1 --format='%h %s')"
}

estado() {
  requiere_docker
  "${COMPOSE[@]}" ps
  local p; p="$(puerto)"
  if curl -fsS "http://127.0.0.1:$p/api/salud" >/dev/null 2>&1; then ok "Responde en 127.0.0.1:$p"; else aviso "No responde en 127.0.0.1:$p"; fi
  echo "Mapa de todos los puertos del servidor: sudo puertos"
  [[ -f "$NGINX_CONF" ]] && echo "Publicado en: https://$(grep -m1 -oP 'server_name\s+\K[^;]+' "$NGINX_CONF")"
  echo "Versión: $(git_ log -1 --format='%h %s (%cr)')"
  echo "Respaldos: $(ls respaldos/logbook-*.tar.gz 2>/dev/null | wc -l) (último: $(ls -1t respaldos/logbook-*.tar.gz 2>/dev/null | head -1 || echo ninguno))"
  [[ -f "$CRON" ]] && echo "Respaldo diario: programado" || aviso "Respaldo diario: no programado (sudo ./logbook.sh instalar)"
}

restaurar() {
  requiere_root restaurar
  requiere_docker
  [[ $# -ge 1 && -f "$1" ]] || error "Uso: sudo ./logbook.sh restaurar respaldos/logbook-AAAAMMDD-HHMMSS.tar.gz"
  local tmp; tmp="$(mktemp -d)"
  tar -C "$tmp" -xzf "$1" || error "No se pudo abrir el respaldo."
  [[ -f "$tmp/base.dump" && -f "$tmp/fotos.tar" ]] || error "El archivo no parece un respaldo de Logbook."
  aviso "Esto reemplaza TODOS los datos y fotos actuales por los del respaldo $1."
  read -r -p "Escriba RESTAURAR para continuar: " r
  [[ "$r" == "RESTAURAR" ]] || error "Cancelado."
  respaldo
  "${COMPOSE[@]}" exec -T db pg_restore -U logbook -d logbook --clean --if-exists --no-owner < "$tmp/base.dump"
  "${COMPOSE[@]}" exec -T app sh -c 'find /datos/fotos -mindepth 1 -delete && tar -C /datos -xf -' < "$tmp/fotos.tar"
  rm -rf "$tmp"
  "${COMPOSE[@]}" restart app
  esperar_salud
}

clave() {
  requiere_docker
  [[ $# -ge 1 ]] || error "Uso: sudo ./logbook.sh clave <usuario o cédula>"
  local nueva; nueva="$(aleatorio 10)"
  "${COMPOSE[@]}" exec -T -e USUARIO="$1" -e CLAVE="$nueva" app node --input-type=module -e "
    import pg from 'pg'; import bcrypt from 'bcryptjs';
    const db = new pg.Client(process.env.DATABASE_URL); await db.connect();
    const t = process.env.USUARIO.trim().toLowerCase();
    const u = /^[0-9.\s,-]+\$/.test(t) ? t.replace(/[.\s,-]/g, '') : t;
    const donde = '(lower(usuario) = \$1 or cedula = \$1)';
    const r = await db.query('update usuarios set clave_hash = \$2, activo = true, debe_cambiar_clave = true, intentos_fallidos = 0, bloqueado_hasta = null where ' + donde, [u, await bcrypt.hash(process.env.CLAVE, 11)]);
    await db.query('delete from sesiones where usuario_id in (select id from usuarios where ' + donde + ')', [u]);
    await db.end(); if (!r.rowCount) { console.error('No existe ese usuario'); process.exit(1); }"
  ok "Nueva clave de $1: $nueva (deberá cambiarla al entrar)"
}

# 9.1 Crear o recuperar la cuenta del Superadministrador (clave nueva y verificación en dos pasos desde cero)
superadmin() {
  requiere_root superadmin
  requiere_docker
  app_corriendo || error "Logbook no está corriendo. Use: sudo ./logbook.sh actualizar"
  "${COMPOSE[@]}" exec -T app node src/superadmin.js "$@"
}

# 12.10 Eliminar los datos de prueba (por defecto ALD-0001 a ALD-0004). Saca un respaldo antes.
limpiar_prueba() {
  requiere_root limpiar-prueba
  requiere_docker
  app_corriendo || error "Logbook no está corriendo. Use: sudo ./logbook.sh actualizar"
  respaldo
  "${COMPOSE[@]}" exec -T app node src/limpiar.js "$@"
}

# Empezar de cero con los reportes de daños. Muestra cuáles son, pide confirmación, respalda y borra solo los que mostró (si entra uno
# nuevo mientras tanto, se queda). Usuarios, habitaciones, activos, cronograma, rutinas, repuestos y configuración no se tocan.
borrar_reportes() {
  requiere_root borrar-reportes
  requiere_docker
  app_corriendo || error "Logbook no está corriendo. Use: sudo ./logbook.sh actualizar"
  paso "Reportes de daños que se van a borrar"
  local hasta r archivo copia
  hasta="$("${COMPOSE[@]}" exec -T app node src/limpiar.js --resumen </dev/null)"
  [[ "$hasta" =~ ^[0-9]+$ ]] || return 0
  echo
  aviso "Se borran todos esos reportes con sus fotos, y la numeración vuelve a 0001."
  aviso "NO se tocan: usuarios, moteles, habitaciones, activos, cronograma, rutinas, repuestos ni configuración."
  read -r -p "Escriba BORRAR para continuar: " r
  [[ "$r" == "BORRAR" ]] || error "Cancelado. No se borró nada."
  paso "Respaldo antes de borrar"
  respaldo
  # Con otro nombre, para que los respaldos de todos los días no lo reemplacen (es el mismo archivo: no ocupa más espacio)
  archivo="$(ls -1t respaldos/logbook-*.tar.gz | head -1)"
  copia="respaldos/antes-de-borrar-reportes-$(date +%Y%m%d-%H%M%S).tar.gz"
  ln "$archivo" "$copia" 2>/dev/null || cp -p "$archivo" "$copia"
  paso "Borrando"
  "${COMPOSE[@]}" exec -T app node src/limpiar.js --todos --hasta="$hasta" </dev/null
  ok "Listo. En cada equipo, recargue con Ctrl+Shift+R."
  echo "  Si hay que devolverlo: sudo ./logbook.sh restaurar $copia"
}

# Presentación: unidad de prueba y usuario aislados (no se ven en la operación real ni la operación real se ve desde ahí)
presentacion() {
  requiere_root presentacion
  requiere_docker
  app_corriendo || error "Logbook no está corriendo. Use: sudo ./logbook.sh actualizar"
  respaldo
  "${COMPOSE[@]}" exec -T app node src/presentacion.js "$@"
}

# 11. App de Android (APK firmada) con Bubblewrap dentro de Docker. La llave de firma queda en android/firma y se copia a respaldos/.
apk() {
  requiere_root apk
  requiere_docker
  app_corriendo || error "Logbook no está corriendo. Use: sudo ./logbook.sh actualizar"
  local clave version url
  clave="$(valor_env APK_CLAVE)"
  if [[ -z "$clave" ]]; then clave="$(aleatorio 24)"; echo "APK_CLAVE=$clave" >> .env; fi
  version=$(( $(valor_env APK_VERSION || echo 0) + 1 ))
  url="$(valor_env URL_PUBLICA)"; url="${url:-https://$NOMBRE}"
  mkdir -p android/firma android/salida respaldos
  chmod 700 android/firma
  paso "Preparando el compilador de Android (la primera vez descarga el kit de Android: tarda varios minutos)"
  docker build -q -t logbook-apk android >/dev/null
  paso "Compilando la app versión 1.$version"
  docker run --rm -e URL_PUBLICA="$url" -e APK_VERSION="$version" -e APK_CLAVE="$clave" \
    -v "$PWD/android/firma:/trabajo/firma" -v "$PWD/android/salida:/trabajo/salida" -v logbook_gradle:/root/.gradle logbook-apk
  [[ -s android/salida/logbook.apk ]] || error "No se generó el APK. Revise los mensajes de arriba."
  if grep -qE '^APK_VERSION=' .env; then sed -i "s|^APK_VERSION=.*|APK_VERSION=$version|" .env; else echo "APK_VERSION=$version" >> .env; fi
  paso "Publicando en $url/descargas"
  "${COMPOSE[@]}" exec -T app mkdir -p /datos/descargas
  for f in logbook.apk app.json assetlinks.json; do "${COMPOSE[@]}" cp "android/salida/$f" "app:/datos/descargas/$f"; done
  cp android/firma/logbook.keystore "respaldos/logbook.keystore"
  ok "App publicada: $url/descargas/logbook.apk (versión 1.$version)"
  aviso "Guarde una copia de android/firma/logbook.keystore y de APK_CLAVE (en .env) FUERA del servidor: sin ellas no se puede actualizar la app instalada."
}

demo() {
  requiere_docker
  aviso "La demo BORRA todos los datos y carga moteles, usuarios y pendientes FICTICIOS. Solo para mostrar o probar."
  read -r -p "Escriba BORRAR para continuar: " r
  [[ "$r" == "BORRAR" ]] || error "Cancelado."
  respaldo
  "${COMPOSE[@]}" exec -T app node src/demo.js --reiniciar
}

case "${1:-}" in
  instalar)   instalar ;;
  actualizar) actualizar ;;
  respaldo)   respaldo ;;
  probar-respaldo) probar_respaldo ;;
  restaurar)  shift; restaurar "$@" ;;
  estado)     estado ;;
  logs)       requiere_docker; "${COMPOSE[@]}" logs -f --tail=200 app ;;
  puertos)    shift; puertos_ "$@" ;;
  clave)      shift; clave "$@" ;;
  superadmin) shift; superadmin "$@" ;;
  apk)        shift; apk "$@" ;;
  limpiar-prueba) shift; limpiar_prueba "$@" ;;
  borrar-reportes) borrar_reportes ;;
  presentacion) shift; presentacion "$@" ;;
  consola)    requiere_docker; "${COMPOSE[@]}" exec db psql -U logbook logbook ;;
  demo)       demo ;;
  *)
    sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 1 ;;
esac
