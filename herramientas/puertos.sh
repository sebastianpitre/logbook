#!/usr/bin/env bash
# puertos: control de los puertos del servidor de Ocloudev (para todos los proyectos, no solo Logbook).
#
#   puertos                          mapa: qué escucha en cada puerto, de qué proyecto es, qué dominio de nginx llega ahí y alertas
#   puertos quien <puerto>           detalle de un puerto: proceso, carpeta, contenedor, dominios y reserva
#   puertos libre [desde] [hasta]    primer puerto libre (nadie escucha, nginx no lo usa y no está reservado)
#   puertos reservar <puerto> <proyecto> [nota]   anota el puerto a nombre de un proyecto
#   puertos liberar <puerto>         quita la reserva
#   puertos anotar                   reserva de una vez lo que ya está montado (contenedores y nginx)
#   puertos reservas                 lista de reservas (/etc/ocloudev/puertos)
#
# Las reservas sirven para que un proyecto apagado no pierda su puerto: los instaladores las respetan.
set -uo pipefail

REGISTRO="${PUERTOS_REGISTRO:-/etc/ocloudev/puertos}"
NGINX_DIRS=(/etc/nginx/sites-enabled /etc/nginx/conf.d)
PUBLICOS=" 22 80 443 "   # los únicos que deben estar abiertos a internet

if [[ -t 1 ]]; then V=$'\033[32m'; A=$'\033[33m'; R=$'\033[31m'; G=$'\033[2m'; N=$'\033[1m'; F=$'\033[0m'; else V=''; A=''; R=''; G=''; N=''; F=''; fi
falla() { printf '%s✘ %s%s\n' "$R" "$*" "$F" >&2; exit 1; }
es_root() { [[ $EUID -eq 0 ]]; }
num() { [[ "${1:-}" =~ ^[0-9]{1,5}$ ]] && (( $1 >= 1 && $1 <= 65535 )); }

# ---------- Recolección (líneas separadas por tabulador)

# puerto  dirección  proceso  pid
escuchando() {
  ss -ltnpH 2>/dev/null | awk '{
    loc = $4; proc = $6
    n = split(loc, a, ":"); port = a[n]; addr = substr(loc, 1, length(loc) - length(port) - 1)
    gsub(/^\[|\]$/, "", addr); sub(/%.*/, "", addr)
    if (addr == "*" || addr == "::" || addr == "0.0.0.0") addr = "todas"
    name = ""; pid = ""
    if (match(proc, /\(\("[^"]+"/)) name = substr(proc, RSTART + 3, RLENGTH - 4)
    if (match(proc, /pid=[0-9]+/)) pid = substr(proc, RSTART + 4, RLENGTH - 4)
    print port "\t" addr "\t" name "\t" pid
  }'
}

# puerto  dirección  contenedor  proyecto-compose  carpeta
contenedores() {
  command -v docker >/dev/null || return 0
  docker ps --format '{{.Names}}|{{.Ports}}|{{.Label "com.docker.compose.project"}}|{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null |
  while IFS='|' read -r nombre puertos proyecto carpeta; do
    grep -oE '([0-9.]+|\[?::\]?):[0-9]+->' <<<"$puertos" | while read -r m; do
      m="${m%->}"; local_p="${m##*:}"; ip="${m%:*}"; ip="${ip#[}"; ip="${ip%]}"
      [[ "$ip" == "0.0.0.0" || "$ip" == "::" ]] && ip="todas"
      printf '%s\t%s\t%s\t%s\t%s\n' "$local_p" "$ip" "$nombre" "$proyecto" "$carpeta"
    done
  done
}

# puerto  archivo-nginx  dominios
nginx_refs() {
  local f real nombres
  for d in "${NGINX_DIRS[@]}"; do
    for f in "$d"/*; do
      [[ -f "$f" ]] || continue
      real="$(readlink -f "$f")"
      nombres="$(grep -hoE '^[[:space:]]*server_name[[:space:]]+[^;]+' "$f" | sed -E 's/^[[:space:]]*server_name[[:space:]]+//' | tr -s ' \n' ' ' | sed 's/ $//')"
      # proxy_pass (aunque vaya en la misma línea de «location») y «server …» dentro de un upstream; nunca «listen»
      sed 's/#.*//' "$f" | grep -oE '(proxy_pass|fastcgi_pass|uwsgi_pass|grpc_pass)[[:space:]]+[^;]+|(^|[{;])[[:space:]]*server[[:space:]]+[^;{]+' |
        grep -oE '(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0):[0-9]+' | sed 's/.*://' | sort -u |
        while read -r p; do printf '%s\t%s\t%s\n' "$p" "$real" "${nombres:-?}"; done
    done
  done
}

# puerto  proyecto  nota
reservas_tsv() {
  [[ -f "$REGISTRO" ]] || return 0
  grep -vE '^[[:space:]]*(#|$)' "$REGISTRO" | awk '{ p=$1; pr=$2; $1=""; $2=""; sub(/^ +/, ""); print p "\t" pr "\t" $0 }'
}

recolectar() {
  ESC="$(escuchando)"; DOC="$(contenedores)"; NGX="$(nginx_refs)"; RES="$(reservas_tsv)"
}
col() { awk -F'\t' -v p="$1" -v c="$2" '$1 == p { print $c }' <<<"$3" | sort -u | paste -sd, - | sed 's/,/, /g'; }

proyecto_de() { # puerto → nombre de proyecto según reserva, contenedor o nginx
  local p="$1" r
  r="$(col "$p" 2 "$RES")"; [[ -n "$r" ]] && { echo "$r"; return; }
  r="$(col "$p" 4 "$DOC")"; [[ -n "$r" ]] && { echo "$r"; return; }
  r="$(col "$p" 2 "$NGX" | xargs -r -n1 basename 2>/dev/null | sed 's/\.conf$//' | paste -sd, -)"; echo "$r"
}

# ---------- Comandos

mapa() {
  recolectar
  local todos p dir proc cont proy dom res alerta linea2 n=0 alertas=0
  todos="$( { cut -f1 <<<"$ESC"; cut -f1 <<<"$DOC"; cut -f1 <<<"$NGX"; cut -f1 <<<"$RES"; } | grep -E '^[0-9]+$' | sort -nu)"
  printf '%sPuertos del servidor%s %s(%s)%s\n' "$N" "$F" "$G" "$(hostname)" "$F"
  es_root || printf '%s  (sin sudo no se ven todos los procesos: use «sudo puertos»)%s\n' "$A" "$F"
  echo
  for p in $todos; do
    dir="$(col "$p" 2 "$ESC")"; proc="$(col "$p" 3 "$ESC")"; cont="$(col "$p" 3 "$DOC")"
    proy="$(proyecto_de "$p")"; dom="$(col "$p" 3 "$NGX")"; res="$(col "$p" 2 "$RES")"
    alerta=""
    if [[ -z "$dir" ]]; then
      if [[ -n "$dom" ]]; then alerta="${R}✘ nginx manda aquí y no responde nadie${F}"
      else alerta="${G}· reservado, apagado${F}"; fi
    elif [[ "$dir" == *todas* && "$PUBLICOS" != *" $p "* ]]; then alerta="${A}⚠ abierto a internet (debería ser solo 127.0.0.1)${F}"
    fi
    if [[ -n "$res" && -n "$cont" ]]; then
      local cp; cp="$(col "$p" 4 "$DOC")"
      [[ -n "$cp" && ",$res," != *",$cp,"* ]] && alerta="${R}✘ reservado para «$res» pero lo usa «$cp»${F}"
    fi
    [[ -z "$alerta" ]] && alerta="${V}✔${F}"
    [[ "$alerta" == *"✘"* || "$alerta" == *"⚠"* ]] && alertas=$((alertas + 1))
    printf '%s%5s%s  %-18s %s\n' "$N" "$p" "$F" "${proy:-${proc:-?}}" "$alerta"
    linea2=""
    [[ -n "$dir" ]] && linea2+="escucha en ${dir}"
    [[ -n "$cont" ]] && linea2+=" · contenedor ${cont}" || { [[ -n "$proc" ]] && linea2+=" · ${proc}"; }
    [[ -n "$dom" ]] && linea2+=" · ${dom}"
    printf '       %s%s%s\n' "$G" "${linea2# · }" "$F"
    n=$((n + 1))
  done
  echo
  if (( alertas )); then printf '%s%d alerta(s).%s Detalle de un puerto: «sudo puertos quien <puerto>».\n' "$A" "$alertas" "$F"
  else printf '%s✔ Sin choques.%s\n' "$V" "$F"; fi
  [[ -f "$REGISTRO" ]] || printf 'Aún no hay reservas: «sudo puertos anotar» reserva lo que ya está montado.\n'
}

quien() {
  num "${1:-}" || falla "Uso: puertos quien <puerto>"
  local p="$1" pid
  recolectar
  printf '%sPuerto %s%s\n' "$N" "$p" "$F"
  if [[ -z "$(col "$p" 1 "$ESC")" ]]; then echo "  Nadie escucha en este puerto."; fi
  while IFS=$'\t' read -r _ dir proc pid; do
    printf '  Escucha en: %s  (proceso %s, pid %s)\n' "$dir" "${proc:-?}" "${pid:-?}"
    if [[ -n "$pid" && -d "/proc/$pid" ]]; then
      printf '  Comando:    %s\n' "$(tr '\0' ' ' < "/proc/$pid/cmdline" | cut -c1-160)"
      printf '  Carpeta:    %s\n' "$(readlink "/proc/$pid/cwd" 2>/dev/null || echo ?)"
      printf '  Usuario:    %s · corriendo hace %s\n' "$(ps -o user= -p "$pid" | xargs)" "$(ps -o etime= -p "$pid" | xargs)"
      local unidad; unidad="$(ps -o unit= -p "$pid" 2>/dev/null | xargs)"
      [[ -n "$unidad" && "$unidad" != "-" ]] && printf '  Servicio:   %s\n' "$unidad"
    fi
  done < <(awk -F'\t' -v p="$p" '$1 == p' <<<"$ESC")
  while IFS=$'\t' read -r _ ip nombre proy carpeta; do
    printf '  Contenedor: %s (proyecto %s) en %s\n' "$nombre" "${proy:-?}" "$ip"
    [[ -n "$carpeta" ]] && printf '  Carpeta:    %s\n' "$carpeta"
  done < <(awk -F'\t' -v p="$p" '$1 == p' <<<"$DOC")
  while IFS=$'\t' read -r _ archivo nombres; do printf '  nginx:      %s → %s\n' "$archivo" "$nombres"; done < <(awk -F'\t' -v p="$p" '$1 == p' <<<"$NGX")
  while IFS=$'\t' read -r _ proy nota; do printf '  Reservado:  %s %s\n' "$proy" "${nota:+($nota)}"; done < <(awk -F'\t' -v p="$p" '$1 == p' <<<"$RES")
  return 0
}

# ¿Lo tiene otro? Sale 0 (y dice quién) si el puerto está tomado por algo distinto de <proyecto>.
# <nginx-propio>: el bloque de nginx del propio proyecto (no cuenta como ocupado).
ocupado() {
  num "${1:-}" || falla "Uso: puertos ocupado <puerto> [proyecto] [archivo-nginx-propio]"
  local p="$1" propio="${2:-}" ngx_propio="${3:-}" r
  [[ -n "$ngx_propio" ]] && ngx_propio="$(readlink -f "$ngx_propio" 2>/dev/null || echo "$ngx_propio")"
  recolectar
  r="$(awk -F'\t' -v p="$p" -v y="$propio" '$1 == p && $2 != y { print $2 }' <<<"$RES" | head -1)"
  [[ -n "$r" ]] && { echo "reservado para «$r»"; return 0; }
  r="$(awk -F'\t' -v p="$p" -v y="$propio" '$1 == p && $4 != y { print $3 }' <<<"$DOC" | head -1)"
  [[ -n "$r" ]] && { echo "lo usa el contenedor «$r»"; return 0; }
  r="$(awk -F'\t' -v p="$p" -v f="$ngx_propio" '$1 == p && $2 != f { print $3 }' <<<"$NGX" | head -1)"
  [[ -n "$r" ]] && { echo "nginx lo usa para ${r}"; return 0; }
  if [[ -n "$(col "$p" 1 "$ESC")" ]]; then
    # escucha alguien; si es un contenedor del propio proyecto, no cuenta
    if awk -F'\t' -v p="$p" -v y="$propio" '$1 == p && y != "" && $4 == y { e = 1 } END { exit !e }' <<<"$DOC"; then return 1; fi
    echo "lo usa el proceso «$(col "$p" 3 "$ESC")»"; return 0
  fi
  return 1
}

libre() {
  local desde="${1:-8080}" hasta="${2:-8199}" propio="${3:-}" ngx="${4:-}" p
  num "$desde" && num "$hasta" || falla "Uso: puertos libre [desde] [hasta]"
  for ((p = desde; p <= hasta; p++)); do
    if ! ocupado "$p" "$propio" "$ngx" >/dev/null; then echo "$p"; return 0; fi
  done
  return 1
}

asegurar_registro() {
  es_root || falla "Use sudo para cambiar las reservas."
  mkdir -p "$(dirname "$REGISTRO")"
  [[ -f "$REGISTRO" ]] || printf '# Puertos reservados en este servidor (Ocloudev). Formato: PUERTO PROYECTO NOTA\n# Lo mantiene el comando «puertos». Los instaladores (logbook.sh…) lo respetan.\n' > "$REGISTRO"
}

reservar() {
  local reemplazar=0
  [[ "${1:-}" == --reemplazar ]] && { reemplazar=1; shift; }
  num "${1:-}" && [[ -n "${2:-}" ]] || falla "Uso: puertos reservar <puerto> <proyecto> [nota]"
  local p="$1" proy="$2"; shift 2
  [[ "$proy" =~ ^[A-Za-z0-9._-]+$ ]] || falla "El nombre del proyecto solo lleva letras, números, punto, guion o guion bajo."
  asegurar_registro
  local actual; actual="$(awk -v p="$p" '$1 == p && $1 !~ /^#/ { print $2 }' "$REGISTRO" | head -1)"
  [[ -n "$actual" && "$actual" != "$proy" ]] && falla "El puerto $p ya está reservado para «$actual». Quítelo primero: sudo puertos liberar $p"
  local tmp; tmp="$(mktemp)"
  awk -v p="$p" -v y="$proy" -v r="$reemplazar" '!($1 == p) && !(r == 1 && $2 == y && $1 !~ /^#/)' "$REGISTRO" > "$tmp"
  printf '%s %s %s\n' "$p" "$proy" "$*" | sed 's/ *$//' >> "$tmp"
  cat "$tmp" > "$REGISTRO"; rm -f "$tmp"
  printf '%s✔ Puerto %s reservado para %s.%s\n' "$V" "$p" "$proy" "$F"
}

liberar() {
  num "${1:-}" || falla "Uso: puertos liberar <puerto>"
  asegurar_registro
  local tmp; tmp="$(mktemp)"
  awk -v p="$1" '$1 != p' "$REGISTRO" > "$tmp"; cat "$tmp" > "$REGISTRO"; rm -f "$tmp"
  printf '%s✔ Puerto %s sin reserva.%s\n' "$V" "$1" "$F"
}

anotar() {
  asegurar_registro
  recolectar
  local p proy n=0
  for p in $( { cut -f1 <<<"$DOC"; cut -f1 <<<"$NGX"; } | grep -E '^[0-9]+$' | sort -nu); do
    [[ "$PUBLICOS" == *" $p "* ]] && continue
    [[ -n "$(col "$p" 2 "$RES")" ]] && continue
    proy="$(proyecto_de "$p" | cut -d, -f1 | tr -cd 'A-Za-z0-9._-')"
    [[ -z "$proy" ]] && continue
    printf '%s %s %s\n' "$p" "$proy" "$(col "$p" 3 "$NGX" | cut -c1-80)" | sed 's/ *$//' >> "$REGISTRO"
    printf '  %s → %s\n' "$p" "$proy"; n=$((n + 1))
  done
  printf '%s✔ %d puerto(s) anotado(s) en %s.%s\n' "$V" "$n" "$REGISTRO" "$F"
}

case "${1:-mapa}" in
  mapa|ver|"") mapa ;;
  quien) shift; quien "$@" ;;
  libre) shift; libre "$@" ;;
  ocupado) shift; ocupado "$@" ;;
  reservar) shift; reservar "$@" ;;
  liberar) shift; liberar "$@" ;;
  anotar) anotar ;;
  reservas) [[ -f "$REGISTRO" ]] && grep -vE '^[[:space:]]*$' "$REGISTRO" || echo "Sin reservas todavía." ;;
  -h|--help|ayuda) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
