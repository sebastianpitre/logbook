#!/usr/bin/env bash
# Prepara el entorno de desarrollo y revisa todo antes de subir: pruebas, lint (si existe) y compilación de la web.
# Muestra solo el resumen y, si algo falla, el final de esa salida. Las salidas completas quedan en /tmp/logbook-*.log
#
#   herramientas/verificar.sh                  todo (obligatorio antes de subir)
#   herramientas/verificar.sh pruebas api      solo las pruebas cuyo archivo contiene «api»
#   herramientas/verificar.sh lint | web       solo esa parte
#
# Es para desarrollo, NUNCA para el servidor: las pruebas reinician la base logbook_test local.
set -uo pipefail
export NODE_NO_WARNINGS=1 NO_UPDATE_NOTIFIER=1
cd "$(dirname "$0")/.."
[[ -f .env ]] && { echo "Hay un .env: esto parece una instalación real. Use una copia de desarrollo."; exit 1; }

BD="logbook_test"
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgres://postgres:postgres@localhost:5432/$BD}"
FALLAS=0

paso() { # paso <nombre> <comando…>
  local nombre="$1" reg="/tmp/logbook-$1.log"; shift
  if "$@" >"$reg" 2>&1; then
    echo "✔ $nombre $(sed 's/\x1b\[[0-9;]*m//g' "$reg" | grep -E '^ *Tests ' | tail -1 | xargs)"
  else
    echo "✘ $nombre (completo en $reg)"; sed 's/\x1b\[[0-9;]*m//g' "$reg" | tail -60; FALLAS=1
  fi
}

base_de_datos() {
  psql "$TEST_DATABASE_URL" -qc 'select 1' >/dev/null 2>&1 && return
  # Espacio de Claude (Linux con PostgreSQL instalado, como root): encender y crear la base de prueba
  if [[ $EUID -eq 0 ]] && command -v pg_ctlcluster >/dev/null; then
    pg_isready -q -h localhost || service postgresql start >/dev/null 2>&1
    for _ in 1 2 3 4 5 6 7 8 9 10; do pg_isready -q -h localhost && break; sleep 1; done
    (cd /tmp; su postgres -c "psql -qc \"alter user postgres password 'postgres'\""; su postgres -c "createdb $BD") >/dev/null 2>&1
  fi
  psql "$TEST_DATABASE_URL" -qc 'select 1' >/dev/null 2>&1 || { echo "✘ Sin base de prueba: revise PostgreSQL o TEST_DATABASE_URL"; exit 1; }
}

dependencias() { # instala solo si falta o si cambió el package-lock
  local d
  for d in "$@"; do
    [[ -d $d/node_modules && ! $d/package-lock.json -nt $d/node_modules ]] && continue
    (cd "$d" && npm ci --no-audit --no-fund && touch node_modules) >/tmp/logbook-npm.log 2>&1 || { echo "✘ npm ci en $d"; tail -20 /tmp/logbook-npm.log; exit 1; }
  done
}

# Las pruebas comparten la base, así que dentro de una misma base van una tras otra. Completas, se reparten en partes que
# corren a la vez, cada una con su propia base (logbook_test_1, _2…): corren las mismas pruebas en menos tiempo.
pruebas() {
  dependencias server; base_de_datos
  local n; n=$(nproc 2>/dev/null || echo 1); ((n > 4)) && n=4
  if [[ $# -gt 0 || $n -lt 2 || "$TEST_DATABASE_URL" != */"$BD" ]]; then paso pruebas npm --prefix server test -- --reporter=dot "$@"; return; fi
  local i pids=() url="${TEST_DATABASE_URL%/*}"
  # Reparto parejo: del archivo más grande al más pequeño, cada uno a la parte que lleve menos
  local -a carga grupo; local peso arch menor
  for i in $(seq "$n"); do carga[i]=0; grupo[i]=""; done
  while read -r peso arch; do
    menor=1; for i in $(seq 2 "$n"); do ((carga[i] < carga[menor])) && menor=$i; done
    carga[menor]=$((carga[menor] + peso)); grupo[menor]+=" test/$arch"
  done < <(cd server/test && wc -c ./*.test.js | sed 's|\./||; /total$/d' | sort -rn)
  for i in $(seq "$n"); do
    psql "$url/${BD}_$i" -qc 'select 1' >/dev/null 2>&1 || psql "$TEST_DATABASE_URL" -qc "create database ${BD}_$i" >/dev/null || { echo "✘ No se pudo crear la base ${BD}_$i"; exit 1; }
    TEST_DATABASE_URL="$url/${BD}_$i" npm --prefix server test -- --reporter=dot ${grupo[i]} >"/tmp/logbook-pruebas-$i.log" 2>&1 &
    pids+=($!)
  done
  for i in $(seq "$n"); do
    local reg="/tmp/logbook-pruebas-$i.log"
    if wait "${pids[$((i - 1))]}"; then echo "✔ pruebas $i de $n $(sed 's/\x1b\[[0-9;]*m//g' "$reg" | grep -E '^ *Tests ' | tail -1 | xargs)"
    else echo "✘ pruebas $i de $n (completo en $reg)"; sed 's/\x1b\[[0-9;]*m//g' "$reg" | tail -60; FALLAS=1; fi
  done
}
lint()    { [[ -f eslint.config.js ]] || return 0; dependencias .; paso lint npm run lint; }
web()     { dependencias server web; paso web npm --prefix web run build; }

case "${1:-todo}" in
  todo)    pruebas; lint; web ;;
  pruebas) shift; pruebas "$@" ;;
  lint)    lint ;;
  web)     web ;;
  *)       echo "Uso: herramientas/verificar.sh [todo | pruebas [filtro] | lint | web]"; exit 1 ;;
esac
exit $FALLAS
