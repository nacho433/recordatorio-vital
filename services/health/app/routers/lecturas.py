"""Lecturas de salud (regla 7.5): presión cargada a mano desde un tensiómetro
(6R.1, la base), presión del Galaxy Watch con Samsung Health Monitor leída con
el Samsung Health Data SDK (6R.5, el agregado) y pulso medido a demanda en el
reloj propio (6R.2b). Cada lectura se devuelve con su fuente.
Se guardan cifradas y se devuelven como dato, sin interpretación clínica (regla 7.1)."""
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.bus import instante_iso
from app.datos import repos
from app.dependencias import cifrador, conexion
from app.errores import AppError
from app.models.esquemas import LoteLecturas
from app.seguridad.tokens import Usuario, requiere_rol, usuario_actual

router = APIRouter()

MAX_RANGO = timedelta(days=92)
# Neutra respecto de la fuente (cada lectura dice la suya). La app no es un
# dispositivo médico: muestra el dato tal como llegó (reglas 7.1 y 7.5).
LEYENDA = ("Mediciones registradas con su origen (tensiómetro cargado a mano o reloj con "
           "Samsung Health Monitor); no reemplazan la consulta médica.")


@router.post("/salud/lecturas", status_code=201)
def registrar_lecturas(lote: LoteLecturas, usuario: Usuario = Depends(requiere_rol("adulto_mayor")),
                       c=Depends(conexion), cif=Depends(cifrador)):
    # El user_id sale del JWT: nadie registra lecturas de otra persona
    uid = usuario.id

    def cifrar(valor, columna):
        # Un dato ausente queda en NULL SQL real: nunca se cifra un vacío
        return cif.cifrar_numero(valor, columna=columna, user_id=uid) if valor is not None else None

    filas = [{
        "id_origen": str(l.id_origen),
        "fuente": l.fuente,
        "sistolica_enc": cifrar(l.sistolica, "sistolica_enc"),
        "diastolica_enc": cifrar(l.diastolica, "diastolica_enc"),
        "frecuencia_cardiaca_enc": cifrar(l.frecuencia_cardiaca, "frecuencia_cardiaca_enc"),
        "medido_en": l.medido_en,
    } for l in lote.lecturas]
    nuevas = repos.insertar_lecturas(c, uid, filas)
    c.commit()
    return {"recibidas": len(filas), "nuevas": nuevas, "repetidas": len(filas) - nuevas}


@router.get("/salud/users/{user_id}/lecturas")
def listar_lecturas(user_id: UUID, desde: datetime | None = Query(default=None), hasta: datetime | None = Query(default=None),
                    _usuario: Usuario = Depends(usuario_actual), c=Depends(conexion), cif=Depends(cifrador)):
    # El gateway ya verificó que quien pide tenga permiso de lectura sobre user_id
    hasta = hasta or datetime.now(timezone.utc)
    desde = desde or hasta - timedelta(days=30)
    if desde.tzinfo is None or hasta.tzinfo is None:
        raise AppError("VALIDATION_ERROR", "Las fechas deben incluir zona horaria", 400)
    if hasta < desde or hasta - desde > MAX_RANGO:
        raise AppError("VALIDATION_ERROR", "Rango inválido (máximo 92 días)", 400)

    uid = str(user_id)

    def descifrar(valor, columna):
        return int(cif.descifrar_numero(bytes(valor), columna=columna, user_id=uid)) if valor is not None else None

    lecturas = []
    for id_, sis, dia, fc, fuente, medido_en in repos.listar_lecturas(c, uid, desde, hasta):
        lecturas.append({
            "id": str(id_),
            "medido_en": instante_iso(medido_en),
            # en una lectura de solo pulso (reloj) la presión es null
            "sistolica": descifrar(sis, "sistolica_enc"),
            "diastolica": descifrar(dia, "diastolica_enc"),
            "frecuencia_cardiaca": descifrar(fc, "frecuencia_cardiaca_enc"),
            "fuente": fuente,
        })
    return {"leyenda": LEYENDA, "desde": instante_iso(desde), "hasta": instante_iso(hasta), "lecturas": lecturas}
