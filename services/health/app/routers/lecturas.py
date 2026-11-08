"""Lecturas de presión arterial (vía Health Connect, regla 7.5).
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
LEYENDA = "Estimación del reloj; no reemplaza un tensiómetro ni la consulta médica."


@router.post("/salud/lecturas", status_code=201)
def registrar_lecturas(lote: LoteLecturas, usuario: Usuario = Depends(requiere_rol("adulto_mayor")),
                       c=Depends(conexion), cif=Depends(cifrador)):
    # El user_id sale del JWT: nadie registra lecturas de otra persona
    uid = usuario.id
    filas = [{
        # Columna id_origen desde la 6R.0; el campo de la API cambia en la 6R.1
        "id_origen": l.hc_record_id,
        "sistolica_enc": cif.cifrar_numero(l.sistolica, columna="sistolica_enc", user_id=uid),
        "diastolica_enc": cif.cifrar_numero(l.diastolica, columna="diastolica_enc", user_id=uid),
        "frecuencia_cardiaca_enc": (
            cif.cifrar_numero(l.frecuencia_cardiaca, columna="frecuencia_cardiaca_enc", user_id=uid)
            if l.frecuencia_cardiaca is not None else None
        ),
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
    lecturas = []
    for id_, sis, dia, fc, fuente, medido_en in repos.listar_lecturas(c, uid, desde, hasta):
        lecturas.append({
            "id": str(id_),
            "medido_en": instante_iso(medido_en),
            "sistolica": int(cif.descifrar_numero(bytes(sis), columna="sistolica_enc", user_id=uid)),
            "diastolica": int(cif.descifrar_numero(bytes(dia), columna="diastolica_enc", user_id=uid)),
            "frecuencia_cardiaca": (
                int(cif.descifrar_numero(bytes(fc), columna="frecuencia_cardiaca_enc", user_id=uid)) if fc else None
            ),
            "fuente": fuente,
        })
    return {"leyenda": LEYENDA, "desde": instante_iso(desde), "hasta": instante_iso(hasta), "lecturas": lecturas}
