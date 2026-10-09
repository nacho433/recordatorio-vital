#!/bin/bash
# Prueba e2e de la Fase 2, todo a través del gateway (localhost:3000).
# Requiere el entorno levantado: docker compose up --build -d
# Uso: bash scripts/e2e-fase2.sh
set -e
cd "$(dirname "$0")/.."
G=localhost:3000
J='Content-Type: application/json'
R=$RANDOM
js() { node -pe "const o=JSON.parse(require('fs').readFileSync(0)); $1"; }
psql() { docker compose exec -T postgres psql -U rv_user -d recordatorio_vital -tAc "$1"; }

echo "== 1. Registro de adulto mayor y cuidador"
A=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Rosa E2E","email":"rosa'$R'@e2e.com","password":"clave-segura-1","rol":"adulto_mayor"}')
C=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Juan E2E","email":"juan'$R'@e2e.com","password":"clave-segura-1","rol":"cuidador"}')
AT=$(echo $A | js o.accessToken); AID=$(echo $A | js o.user.id)
CT=$(echo $C | js o.accessToken); CID=$(echo $C | js o.user.id)
echo "adulto=$AID cuidador=$CID"

echo "== 2. Vínculo: el cuidador invita, el adulto acepta con permiso de lectura"
REL=$(curl -s -X POST $G/relationships -H "$J" -H "Authorization: Bearer $CT" -d '{"adulto_mayor_email":"rosa'$R'@e2e.com"}' | js o.id)
curl -s -X POST $G/relationships/$REL/accept -H "$J" -H "Authorization: Bearer $AT" -d '{"nivel_permiso":"lectura"}' | js o.estado

echo "== 3. El cuidador registra su dispositivo"
curl -s -X POST $G/notifications/device-tokens -H "$J" -H "Authorization: Bearer $CT" -d '{"plataforma":"android","push_token":"token-e2e-'$R'-abcdef"}' | js o.plataforma

echo "== 4. El adulto carga un medicamento (08:00 y 20:00)"
MED=$(curl -s -X POST $G/reminders/users/$AID/medications -H "$J" -H "Authorization: Bearer $AT" -d '{"nombre":"Enalapril","dosis":"10 mg","horarios":[{"hora":"08:00"},{"hora":"20:00"}]}')
echo $MED | js "o.nombre + ' ' + o.horarios.map(h=>h.hora).join(',')"

echo "== 5. Control de acceso: el cuidador lee el feed (200) pero no puede escribir (403)"
FEED=$(curl -s $G/reminders/users/$AID/feed -H "Authorization: Bearer $CT")
echo "feed del cuidador: $(echo $FEED | js 'o.length') instancias"
curl -s -o /dev/null -w "POST del cuidador: %{http_code}\n" -X POST $G/reminders/users/$AID/medications -H "$J" -H "Authorization: Bearer $CT" -d '{"nombre":"X","horarios":[{"hora":"09:00"}]}'

echo "== 6. El adulto confirma la primera toma por voz"
I1=$(echo $FEED | js 'o[0].id'); I2=$(echo $FEED | js 'o[1].id')
curl -s -X POST $G/reminders/users/$AID/instances/$I1/confirm -H "$J" -H "Authorization: Bearer $AT" -d '{"canal":"voz"}' | js "o.estado + ' por ' + o.canal_confirmacion"
docker compose exec -T redis redis-cli XLEN rv:events:reminders.toma_confirmada | sed 's/^/eventos toma_confirmada en el bus: /'

echo "== 7. Se fuerza el vencimiento de la segunda toma (61 min atrás) y se espera al job de omisión"
psql "UPDATE reminders.reminder_instances SET programado_para = now() - interval '61 minutes' WHERE id = '$I2'" >/dev/null
for i in $(seq 1 30); do
  N=$(curl -s "$G/notifications/users/$CID/log" -H "Authorization: Bearer $CT" | js 'o.length')
  [ "$N" -ge 1 ] && break; sleep 3
done
psql "SELECT estado FROM reminders.reminder_instances WHERE id = '$I2'" | sed 's/^/estado de la toma: /'
curl -s "$G/notifications/users/$CID/log" -H "Authorization: Bearer $CT" | js "o.map(e => [e.reminder_instance_id === '$I2' ? 'toma2' : e.reminder_instance_id, e.canal, 'nivel ' + e.nivel_escalamiento, e.estado_entrega].join(' ')).join('\n')"

echo "== 8. Caída sintética publicada en el bus (health llega en Fase 6)"
docker compose exec -T redis redis-cli XADD rv:events:health.caida_detectada '*' data "{\"id\":\"caida-$R\",\"type\":\"health.caida_detectada\",\"occurredAt\":\"$(date -u +%FT%TZ)\",\"source\":\"e2e\",\"payload\":{\"user_id\":\"$AID\"}}" >/dev/null
sleep 3
curl -s "$G/notifications/users/$CID/log" -H "Authorization: Bearer $CT" | js "o.length + ' avisos para el cuidador; el más reciente: instancia=' + o[0].reminder_instance_id + ' ' + o[0].estado_entrega"

echo "== 9. Logs del stub de push"
docker compose logs notifications | grep push-stub | tail -3
