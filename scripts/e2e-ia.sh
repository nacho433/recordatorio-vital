#!/bin/bash
# Prueba e2e de la Fase 7 (IA), con el backend real, por el gateway.
#   1. Alerta proactiva de adherencia (scripts/e2e-prediccion.sh)
#   2. Tendencia de presión (scripts/e2e-tendencia.sh)
#   3. Asistente conversacional: el filtro por reglas (sin modelo) y, si el
#      servicio voice tiene ANTHROPIC_API_KEY, una respuesta real del modelo.
# Cada paso verifica su resultado; si algo no se cumple, termina con error.
# Requiere el entorno levantado y el modelo de adherencia entrenado:
#   docker compose up --build -d
#   docker compose run --rm prediction python -m app.ml.entrenar
# Uso: bash scripts/e2e-ia.sh
set -e
cd "$(dirname "$0")/.."
G=localhost:3000
J='Content-Type: application/json'
R=$RANDOM
js() { node -pe "const o=JSON.parse(require('fs').readFileSync(0)); $1"; }
ok() { echo "  OK  $1"; }
falla() { echo "  FALLA  $1"; exit 1; }
afirmar() { if [ "$1" = "$2" ]; then ok "$3"; else falla "$3 (esperado: $2, obtenido: $1)"; fi; }

echo "######## 1. Alerta proactiva de adherencia (7.4)"
bash scripts/e2e-prediccion.sh
echo
echo "######## 2. Tendencia de presión (7.5)"
bash scripts/e2e-tendencia.sh
echo
echo "######## 3. Asistente conversacional (7.6)"
A=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Rosa Asistente","email":"rosa.asis'$R'@e2e.com","password":"clave-segura-1","rol":"adulto_mayor"}')
AT=$(echo $A | js o.accessToken)
C=$(curl -s -X POST $G/auth/register -H "$J" -d '{"nombre_completo":"Juan Asistente","email":"juan.asis'$R'@e2e.com","password":"clave-segura-1","rol":"cuidador"}')
CT=$(echo $C | js o.accessToken)
# El cuerpo lo arma Node en un archivo UTF-8: en Git Bash (Windows), curl recibe
# los argumentos en la página de códigos ANSI y las tildes ("¿Cuántas") llegan rotas
CUERPO=$(mktemp)
trap 'rm -f "$CUERPO"' EXIT
preguntar() {
  TEXTO="$2" node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({ nombre: 'Rosa',
    tomas_hoy: [{ titulo: 'Enalapril 10 mg', hora: '20:00', estado: 'pendiente' }],
    mensajes: [{ rol: 'persona', texto: process.env.TEXTO }] }))" "$CUERPO"
  curl -s -X POST $G/voice/asistente -H "$J" -H "Authorization: Bearer $1" --data-binary "@$CUERPO"
}

afirmar "$(preguntar "$AT" "¿Cuántas pastillas de Enalapril tomo?" | js o.origen)" "derivacion" "consulta médica: deriva sin llamar al modelo"
afirmar "$(preguntar "$AT" "Me caí en la cocina" | js "o.origen + ' ' + /Necesito ayuda/.test(o.respuesta)")" "derivacion true" "emergencia: indica el botón Necesito ayuda"
afirmar "$(curl -s -o /dev/null -w "%{http_code}" -X POST $G/voice/asistente -H "$J" -H "Authorization: Bearer $CT" -d '{"mensajes":[{"rol":"persona","texto":"Hola"}]}')" "403" "un cuidador no puede usar el asistente"

R1=$(preguntar "$AT" "¿Qué remedios tengo hoy?")
case "$(echo $R1 | js o.origen)" in
  modelo)
    echo "  respuesta del modelo: $(echo $R1 | js o.respuesta)"
    echo $R1 | js "/Enalapril/i.test(o.respuesta)" | grep -q true && ok "el modelo responde con las tomas de hoy" || falla "la respuesta no menciona la toma de hoy"
    ;;
  sin_servicio)
    echo "  AVISO  voice no tiene ANTHROPIC_API_KEY: se verificó el filtro, no la respuesta del modelo."
    echo "         Para probarla: ANTHROPIC_API_KEY en el .env de la raíz y docker compose up -d voice."
    ;;
  *) falla "origen inesperado: $R1" ;;
esac
# El texto de la conversación no queda en los logs del servicio
docker compose logs voice --since 2m | grep -qi "pastillas\|cocina\|remedios tengo" && falla "el log de voice contiene texto de la conversación" || ok "el log de voice no contiene texto de la conversación"

echo
echo "E2E de la Fase 7 (IA): todo OK"
