#!/bin/bash
# Prueba e2e de la alerta proactiva (Fase 7.4) con el backend real.
# Recorre: historial de olvidos (7 noches) + toma en ~60 min -> ciclo de
# prediction -> risk_predictions -> prediction.riesgo_adherencia -> aviso
# amable a la persona en notification_log (nivel 0, aviso previo).
# Cada paso verifica su resultado; si algo no se cumple, termina con error.
# Requiere el entorno levantado y el modelo entrenado:
#   docker compose up --build -d
#   docker compose run --rm prediction python -m app.ml.entrenar
# Uso: bash scripts/e2e-prediccion.sh
set -e
cd "$(dirname "$0")/.."
G=localhost:3000
P=localhost:8001
J='Content-Type: application/json'
TOKEN_INTERNO=${INTERNAL_TOKEN:-cambiar_en_produccion_interno}
R=$RANDOM
js() { node -pe "const o=JSON.parse(require('fs').readFileSync(0)); $1"; }
psql() { docker compose exec -T postgres psql -U rv_user -d recordatorio_vital -tAc "$1"; }
ok() { echo "  OK  $1"; }
falla() { echo "  FALLA  $1"; exit 1; }
afirmar() { if [ "$1" = "$2" ]; then ok "$3"; else falla "$3 (esperado: $2, obtenido: $1)"; fi; }

echo "== 0. Hay un modelo registrado"
VERSION=$(psql "SELECT version FROM prediction.model_registry WHERE nombre_modelo = 'adherencia_logistica' ORDER BY entrenado_en DESC LIMIT 1")
[ -n "$VERSION" ] || falla "no hay modelo: correr docker compose run --rm prediction python -m app.ml.entrenar"
ok "modelo adherencia_logistica $VERSION"

echo "== 1. Persona con un remedio que le toca en ~60 minutos (hora de Buenos Aires)"
A=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Rosa Predicción","email":"rosa.pred'$R'@e2e.com","password":"clave-segura-1","rol":"adulto_mayor"}')
AT=$(echo $A | js o.accessToken); AID=$(echo $A | js o.user.id)
# Con Intl de Node: `TZ=... date` no reconoce zonas IANA en Git Bash (Windows)
HORA=$(node -e "console.log(new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(Date.now()+60*60000)))")
MED=$(curl -s -X POST $G/reminders/users/$AID/medications -H "$J" -H "Authorization: Bearer $AT" \
  -d '{"nombre":"Enalapril","dosis":"10 mg","horarios":[{"hora":"'$HORA'"}]}' | js o.id)
INST=$(psql "SELECT id FROM reminders.reminder_instances WHERE origen_id = '$MED' AND programado_para > now() + interval '30 minutes' AND programado_para < now() + interval '90 minutes'")
[ -n "$INST" ] || falla "no se generó la toma de las $HORA dentro de la ventana de 30 a 90 min"
ok "toma de las $HORA generada ($INST)"

echo "== 2. Historial: las 7 noches anteriores, a la misma hora, sin confirmar"
psql "INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para, estado)
      SELECT '$AID', 'medicacion', '$MED', p.programado_para - (d || ' days')::interval, 'omitido'
        FROM reminders.reminder_instances p, generate_series(1, 7) d WHERE p.id = '$INST'" >/dev/null
N=$(curl -s "localhost:3002/internal/users/$AID/tomas-resueltas?dias=7" -H "X-Internal-Token: $TOKEN_INTERNO" | js 'o.tomas.length')
afirmar "$N" "7" "reminders entrega el historial por REST interno"

echo "== 3. Un ciclo de prediction (a demanda; en producción corre cada 15 min)"
COD=$(curl -s -o /dev/null -w "%{http_code}" -X POST $P/internal/ciclo)
afirmar "$COD" "403" "sin token interno, el ciclo se rechaza"
echo "  resumen: $(curl -s -X POST $P/internal/ciclo -H "X-Internal-Token: $TOKEN_INTERNO")"
FILA=$(psql "SELECT round(score_riesgo, 3) || ' ' || version_modelo || ' ' || alerta_disparada FROM prediction.risk_predictions WHERE user_id = '$AID'")
echo "  predicción: score, versión, alerta = $FILA"
case "$FILA" in *" $VERSION true") ok "predicción guardada con la versión del registro y alerta disparada" ;; *) falla "se esperaba alerta_disparada = true" ;; esac
F=$(psql "SELECT round(adherencia_7d, 2) || ' ' || franja_horaria FROM prediction.adherence_features WHERE user_id = '$AID' ORDER BY calculado_en DESC LIMIT 1")
echo "  variables usadas: adherencia_7d y franja = $F"

echo "== 4. notifications avisa solo a la persona, con nivel 0 (aviso previo)"
AVISO=""
for i in $(seq 1 20); do
  AVISO=$(curl -s "$G/notifications/users/$AID/log" -H "Authorization: Bearer $AT" | js "o.filter(e => e.reminder_instance_id === '$INST' && e.nivel_escalamiento === 0).length")
  [ "$AVISO" -ge 1 ] && break; sleep 1
done
afirmar "$AVISO" "1" "un único aviso previo para esa toma"
# El texto del aviso ("En un rato te toca tu Enalapril…") lo verifica el test de notifications

echo "== 5. Un segundo ciclo no repite el aviso"
curl -s -X POST $P/internal/ciclo -H "X-Internal-Token: $TOKEN_INTERNO" >/dev/null
sleep 2
AVISO=$(curl -s "$G/notifications/users/$AID/log" -H "Authorization: Bearer $AT" | js "o.filter(e => e.reminder_instance_id === '$INST').length")
afirmar "$AVISO" "1" "sigue habiendo un solo aviso"

echo "== 6. Al confirmar la toma, prediction consume el evento y recalcula las variables"
ANTES=$(psql "SELECT count(*) FROM prediction.adherence_features WHERE user_id = '$AID'")
EST=$(curl -s -X POST $G/reminders/users/$AID/instances/$INST/confirm -H "$J" -H "Authorization: Bearer $AT" -d '{"canal":"toque"}' | js o.estado)
afirmar "$EST" "confirmado" "toma confirmada (reminders publica reminders.toma_confirmada)"
DESPUES=$ANTES
for i in $(seq 1 15); do
  DESPUES=$(psql "SELECT count(*) FROM prediction.adherence_features WHERE user_id = '$AID'")
  [ "$DESPUES" -gt "$ANTES" ] && break; sleep 1
done
[ "$DESPUES" -gt "$ANTES" ] && ok "variables recalculadas desde el bus ($ANTES -> $DESPUES filas)" || falla "prediction no consumió la toma confirmada"

echo
echo "E2E de la alerta proactiva: todo OK"
