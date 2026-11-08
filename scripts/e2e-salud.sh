#!/bin/bash
# Prueba e2e de la Fase 6 (salud), todo a través del gateway (localhost:3000).
# Recorre: ingesta de lecturas simuladas -> base ilegible sin la clave ->
# aislamiento del rol health -> lectura descifrada por el cuidador -> pedido de
# ayuda -> aviso al cuidador por el bus -> caída resuelta.
# Cada paso verifica su resultado: si algo no se cumple, el script termina con error.
# Requiere el entorno levantado: docker compose up --build -d
# Uso: bash scripts/e2e-salud.sh
set -e
cd "$(dirname "$0")/.."
G=localhost:3000
J='Content-Type: application/json'
R=$RANDOM
js() { node -pe "const o=JSON.parse(require('fs').readFileSync(0)); $1"; }
psql() { docker compose exec -T postgres psql -U rv_user -d recordatorio_vital -tAc "$1"; }
ok() { echo "  OK  $1"; }
falla() { echo "  FALLA  $1"; exit 1; }
afirmar() { if [ "$1" = "$2" ]; then ok "$3"; else falla "$3 (esperado: $2, obtenido: $1)"; fi; }
hace() { date -u -d "-$1 minutes" +%Y-%m-%dT%H:%M:%S.000Z; }

echo "== 1. Registro y vínculo con gestion_completa"
A=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Rosa Salud","email":"rosa.salud'$R'@e2e.com","password":"clave-segura-1","rol":"adulto_mayor"}')
C=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Juan Salud","email":"juan.salud'$R'@e2e.com","password":"clave-segura-1","rol":"cuidador","telefono":"+54 11 5555-0000"}')
AT=$(echo $A | js o.accessToken); AID=$(echo $A | js o.user.id)
CT=$(echo $C | js o.accessToken); CID=$(echo $C | js o.user.id)
REL=$(curl -s -X POST $G/relationships -H "$J" -H "Authorization: Bearer $CT" -d '{"adulto_mayor_email":"rosa.salud'$R'@e2e.com"}' | js o.id)
EST=$(curl -s -X POST $G/relationships/$REL/accept -H "$J" -H "Authorization: Bearer $AT" -d '{"nivel_permiso":"gestion_completa"}' | js o.estado)
afirmar "$EST" "activo" "vínculo activo (adulto=$AID cuidador=$CID)"
TEL=$(curl -s $G/relationships -H "Authorization: Bearer $AT" | js 'o[0].cuidador_telefono')
afirmar "$TEL" "+54 11 5555-0000" "el adulto ve el teléfono de su acompañante (vínculo activo)"

echo "== 2. Ingesta de lecturas cargadas a mano (como las sube la app, con un id_origen por lectura)"
uuid() { node -p "require('crypto').randomUUID()"; }
LOTE='{"lecturas":[
 {"id_origen":"'$(uuid)'","fuente":"carga_manual","sistolica":137,"diastolica":88,"medido_en":"'$(hace 180)'"},
 {"id_origen":"'$(uuid)'","fuente":"carga_manual","sistolica":129,"diastolica":83,"medido_en":"'$(hace 120)'"},
 {"id_origen":"'$(uuid)'","fuente":"carga_manual","sistolica":124,"diastolica":79,"medido_en":"'$(hace 60)'"}]}'
NUEVAS=$(curl -s -X POST $G/salud/lecturas -H "$J" -H "Authorization: Bearer $AT" -d "$LOTE" | js o.nuevas)
afirmar "$NUEVAS" "3" "3 lecturas nuevas"
REP=$(curl -s -X POST $G/salud/lecturas -H "$J" -H "Authorization: Bearer $AT" -d "$LOTE" | js o.repetidas)
afirmar "$REP" "3" "reenviar el mismo lote no duplica (idempotente por id_origen)"
COD=$(curl -s -o /dev/null -w "%{http_code}" -X POST $G/salud/lecturas -H "$J" -H "Authorization: Bearer $CT" -d "$LOTE")
afirmar "$COD" "403" "el cuidador no puede registrar lecturas"

echo "== 3. Base ilegible sin la clave"
psql "SELECT encode(sistolica_enc, 'hex') FROM health.vital_readings WHERE user_id = '$AID' LIMIT 1" | cut -c1-48 | sed 's/^/  sistolica_enc (hex, recortado): /'
# Verificación determinística (buscar "88" como subcadena de bytes aleatorios da
# falsos positivos ~1 de cada 2000 veces): estructura AES-GCM y ningún valor legible.
# Largo = nonce 12 + versión 1 + valor (3 dígitos la sistólica, 2 la diastólica) + tag 16
MAL=$(psql "SELECT count(*) FROM health.vital_readings WHERE user_id = '$AID' AND (
  octet_length(sistolica_enc) <> 32 OR octet_length(diastolica_enc) <> 31
  OR encode(sistolica_enc, 'escape') ~ '^[0-9]+$' OR encode(diastolica_enc, 'escape') ~ '^[0-9]+$')")
afirmar "$MAL" "0" "ningún valor en claro: todos con la estructura de AES-GCM (nonce + versión + cifrado + tag)"

echo "== 4. Aislamiento: el usuario de base 'health' no lee otros esquemas"
# Se exige el mensaje exacto: un error de conexión o de contraseña no cuenta como aislamiento
PROPIO=$(docker compose exec -T postgres psql -U health -d recordatorio_vital -tAc "SELECT count(*) > 0 FROM health.fall_events" 2>&1 || true)
afirmar "$PROPIO" "t" "el rol health entra a la base y lee su propio esquema"
AJENO=$(docker compose exec -T postgres psql -U health -d recordatorio_vital -tAc "SELECT count(*) FROM auth.users" 2>&1 || true)
case "$AJENO" in *"permission denied for schema auth"*) ok "el rol health recibe permission denied en auth" ;; *) falla "el rol health no fue rechazado por permisos: $AJENO" ;; esac

echo "== 5. El cuidador ve las lecturas descifradas, con la leyenda"
L=$(curl -s "$G/salud/users/$AID/lecturas" -H "Authorization: Bearer $CT")
afirmar "$(echo $L | js "o.lecturas.map(l => l.sistolica + '/' + l.diastolica).join(' ')")" "137/88 129/83 124/79" "valores descifrados y en orden"
echo $L | js o.leyenda | sed 's/^/  leyenda: /'
OTRO=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Ajeno","email":"ajeno'$R'@e2e.com","password":"clave-segura-1","rol":"cuidador"}' | js o.accessToken)
COD=$(curl -s -o /dev/null -w "%{http_code}" "$G/salud/users/$AID/lecturas" -H "Authorization: Bearer $OTRO")
afirmar "$COD" "403" "un cuidador sin vínculo no ve las lecturas"

echo "== 6. Pedido de ayuda (botón de la app) con ubicación"
# Avisos de caída previos del cuidador: se cuenta antes y después, sin comparar
# el reloj de la PC con el del contenedor (pueden estar desfasados)
PREVIOS=$(curl -s "$G/notifications/users/$CID/log" -H "Authorization: Bearer $CT" | js "o.filter(e => e.reminder_instance_id === null).length")
DET=$(hace 0)
CAIDA=$(curl -s -X POST $G/salud/caidas -H "$J" -H "Authorization: Bearer $AT" -d '{"detectado_en":"'$DET'","ubicacion":{"lat":-34.6037,"lon":-58.3816}}')
FID=$(echo $CAIDA | js o.id)
afirmar "$(echo $CAIDA | js o.estado)" "notificado" "caída registrada y aviso publicado"
REINT=$(curl -s -w " %{http_code}" -X POST $G/salud/caidas -H "$J" -H "Authorization: Bearer $AT" -d '{"detectado_en":"'$DET'"}')
afirmar "$(echo ${REINT% *} | js o.id) ${REINT##* }" "$FID 200" "un reintento devuelve la misma caída (200), sin un segundo aviso"
UBIC=$(psql "SELECT position('\\x2d33342e36'::bytea IN ubicacion_enc) FROM health.fall_events WHERE id = '$FID'")
afirmar "$UBIC" "0" "la ubicación está cifrada en la base"
EVENTO=$(docker compose exec -T redis redis-cli XREVRANGE rv:events:health.caida_detectada + - COUNT 1)
case "$EVENTO" in *"$FID"*) ok "evento health.caida_detectada en el bus" ;; *) falla "no se encontró el evento de la caída" ;; esac
case "$EVENTO" in *"-34.6"*|*"lat"*) falla "la ubicación viajó por el bus" ;; *) ok "el evento no lleva la ubicación" ;; esac

echo "== 7. Aviso al cuidador (notifications consume el evento)"
AVISO=""
for i in $(seq 1 20); do
  AVISO=$(( $(curl -s "$G/notifications/users/$CID/log" -H "Authorization: Bearer $CT" | js "o.filter(e => e.reminder_instance_id === null).length") - PREVIOS ))
  [ "$AVISO" -ge 1 ] && break; sleep 1
done
afirmar "$AVISO" "1" "el cuidador recibió un único aviso de la caída"

echo "== 8. El cuidador marca la caída como atendida"
afirmar "$(curl -s -X POST $G/salud/users/$AID/caidas/$FID/resolver -H "$J" -H "Authorization: Bearer $CT" -d '{}' | js o.estado)" "resuelto" "caída resuelta"
VISTA=$(curl -s "$G/salud/users/$AID/caidas" -H "Authorization: Bearer $CT")
afirmar "$(echo $VISTA | js "o[0].estado + ' ' + o[0].ubicacion.lat")" "resuelto -34.6037" "el panel la ve resuelta, con la ubicación descifrada"
afirmar "$(curl -s "$G/salud/users/$AID/alertas" -H "Authorization: Bearer $CT" | js "o[0].tipo + ' ' + o[0].nivel_riesgo + ' ' + o[0].notificado")" "caida alto true" "alerta de salud registrada y avisada"

echo
echo "E2E de salud: todo OK"
