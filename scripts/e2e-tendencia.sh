#!/bin/bash
# Prueba e2e de la tendencia de presión (Fase 7.5) con el backend real.
# Recorre: 35 días de lecturas (estables y la última semana más altas) por el
# gateway -> job de health (descifra en memoria) -> health_alerts tendencia_pa
# -> health.tendencia_pa_riesgo SIN valores -> aviso a la persona y a su
# acompañante -> el panel ve la alerta. Un segundo job no la repite.
# Cada paso verifica su resultado; si algo no se cumple, termina con error.
# Requiere el entorno levantado: docker compose up --build -d
# Uso: bash scripts/e2e-tendencia.sh
set -e
cd "$(dirname "$0")/.."
G=localhost:3000
H=localhost:8002
J='Content-Type: application/json'
TOKEN_INTERNO=${INTERNAL_TOKEN:-cambiar_en_produccion_interno}
R=$RANDOM
js() { node -pe "const o=JSON.parse(require('fs').readFileSync(0)); $1"; }
ok() { echo "  OK  $1"; }
falla() { echo "  FALLA  $1"; exit 1; }
afirmar() { if [ "$1" = "$2" ]; then ok "$3"; else falla "$3 (esperado: $2, obtenido: $1)"; fi; }

echo "== 1. Persona y acompañante con vínculo activo"
A=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Rosa Tendencia","email":"rosa.tend'$R'@e2e.com","password":"clave-segura-1","rol":"adulto_mayor"}')
C=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Juan Tendencia","email":"juan.tend'$R'@e2e.com","password":"clave-segura-1","rol":"cuidador"}')
AT=$(echo $A | js o.accessToken); AID=$(echo $A | js o.user.id)
CT=$(echo $C | js o.accessToken); CID=$(echo $C | js o.user.id)
REL=$(curl -s -X POST $G/relationships -H "$J" -H "Authorization: Bearer $CT" -d '{"adulto_mayor_email":"rosa.tend'$R'@e2e.com"}' | js o.id)
afirmar "$(curl -s -X POST $G/relationships/$REL/accept -H "$J" -H "Authorization: Bearer $AT" -d '{}' | js o.estado)" "activo" "vínculo activo"

echo "== 2. Lecturas de 35 días: estables y la última semana ~20 mmHg más altas"
LOTE=$(node -e "
const ahora = Date.now(), d = 86400000, lecturas = [];
for (let i = 35; i >= 1; i--) {
  const reciente = i <= 6, ruido = (i * 7) % 9 - 4;
  lecturas.push({ id_origen: require('crypto').randomUUID(), fuente: 'carga_manual', sistolica: 124 + ruido + (reciente ? 20 : 0),
    diastolica: 79 + (ruido >> 1) + (reciente ? 8 : 0), medido_en: new Date(ahora - i * d + 3600000).toISOString() });
}
console.log(JSON.stringify({ lecturas }));")
afirmar "$(curl -s -X POST $G/salud/lecturas -H "$J" -H "Authorization: Bearer $AT" -d "$LOTE" | js o.nuevas)" "35" "35 lecturas cifradas por el gateway"

echo "== 3. Job de tendencia (a demanda; en producción corre cada 24 h)"
afirmar "$(curl -s -o /dev/null -w "%{http_code}" -X POST $H/internal/tendencia)" "403" "sin token interno, el job se rechaza"
echo "  resumen: $(curl -s -X POST $H/internal/tendencia -H "X-Internal-Token: $TOKEN_INTERNO")"
ALERTA=$(curl -s "$G/salud/users/$AID/alertas" -H "Authorization: Bearer $CT" | js "o.filter(a => a.tipo === 'tendencia_pa').map(a => a.nivel_riesgo + ' ' + a.notificado + ' ' + (a.ventana_inicio !== null)).join(';')")
afirmar "$ALERTA" "alto true true" "alerta tendencia_pa de nivel alto, avisada y con ventana (vista por el acompañante)"

echo "== 4. El evento no lleva valores"
EVENTO=$(docker compose exec -T redis redis-cli XREVRANGE rv:events:health.tendencia_pa_riesgo + - COUNT 1 | grep '^{')
afirmar "$(echo "$EVENTO" | js o.payload.user_id)" "$AID" "evento health.tendencia_pa_riesgo en el bus"
# Se inspecciona el payload como JSON, campo por campo (no un substring del
# texto, que podía coincidir por azar con dígitos de un UUID): exactamente los
# campos acordados, todos texto, y ninguno con valores de presión o pulso.
afirmar "$(echo "$EVENTO" | js 'Object.keys(o.payload).sort().join(",")')" "nivel_riesgo,user_id,ventana_fin,ventana_inicio" "el payload tiene solo los campos acordados"
afirmar "$(echo "$EVENTO" | js 'Object.values(o.payload).every(v => typeof v === "string")')" "true" "sin valores numéricos en el payload"
afirmar "$(echo "$EVENTO" | js '["sistolica","diastolica","frecuencia_cardiaca","mmHg"].some(k => k in o.payload || k in o)')" "false" "sin campos de presión ni pulso"

echo "== 5. Aviso a la persona y a su acompañante"
for quien in "$AID:$AT" "$CID:$CT"; do
  ID=${quien%%:*}; TK=${quien#*:}; N=0
  for i in $(seq 1 20); do
    N=$(curl -s "$G/notifications/users/$ID/log" -H "Authorization: Bearer $TK" | js 'o.filter(e => e.reminder_instance_id === null).length')
    [ "$N" -ge 1 ] && break; sleep 1
  done
  afirmar "$N" "1" "aviso recibido ($([ "$ID" = "$AID" ] && echo persona || echo acompañante))"
done

echo "== 6. Un segundo job no repite la alerta (7 días)"
curl -s -X POST $H/internal/tendencia -H "X-Internal-Token: $TOKEN_INTERNO" >/dev/null
afirmar "$(curl -s "$G/salud/users/$AID/alertas" -H "Authorization: Bearer $AT" | js "o.filter(a => a.tipo === 'tendencia_pa').length")" "1" "sigue habiendo una sola alerta de tendencia"

echo
echo "E2E de la tendencia de presión: todo OK"
