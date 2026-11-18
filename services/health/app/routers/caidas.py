"""Caídas (botón "Necesito ayuda") y alertas de salud.

Registrar una caída es idempotente por (user_id, detectado_en): el instante del
botón en el teléfono. Un reintento (por ejemplo, desde la cola offline) nunca
genera una segunda caída ni un segundo aviso.

Flujo: se guarda la caída y su alerta (y se confirma), recién después se
publica health.caida_detectada (notifications avisa a los cuidadores con
prioridad máxima). Si el bus falla, la caída queda 'detectado' y se responde
503: la app reintenta y el aviso sale en el reintento.
"""
import json
import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.bus import CAIDA_DETECTADA, instante_iso
from app.datos import repos
from app.dependencias import bus, cifrador, conexion
from app.errores import AppError
from app.models.esquemas import CaidaEntrada
from app.routers.ubicacion import pedir_ubicacion_de_caida
from app.seguridad.tokens import ALCANCE_CAIDAS, Usuario, requiere_rol, usuario_actual

router = APIRouter()
log = logging.getLogger("health")

HISTORIAL = timedelta(days=90)


def _caida_a_json(fila, cif) -> dict:
    id_, user_id, origen, ubicacion_enc, estado, detectado_en, _ingresado = fila
    ubicacion = None
    if ubicacion_enc:
        lat, lon = json.loads(cif.descifrar(bytes(ubicacion_enc), columna="ubicacion_enc", user_id=str(user_id)))
        ubicacion = {"lat": lat, "lon": lon}
    return {
        "id": str(id_),
        "origen": origen,
        "estado": estado,
        "detectado_en": instante_iso(detectado_en),
        "ubicacion": ubicacion,
    }


# Única ruta que acepta el token de caídas (lista blanca, Fase 6R.4a): el
# teléfono avisa una caída del reloj con la app cerrada, sin JavaScript.
# detectado_en llega TAL CUAL lo midió el reloj (instante del golpe), por los dos
# caminos de entrega: así la idempotencia (user_id, detectado_en) no se rompe.
@router.post("/salud/caidas", status_code=201)
def registrar_caida(entrada: CaidaEntrada, response: Response,
                    usuario: Usuario = Depends(requiere_rol("adulto_mayor", alcances=(ALCANCE_CAIDAS,))),
                    c=Depends(conexion), cif=Depends(cifrador), b=Depends(bus)):
    uid = usuario.id
    repos.bloquear_caidas_de(c, uid)
    caida = repos.buscar_caida(c, uid, entrada.detectado_en)
    if caida is None:
        ubicacion_enc = None
        if entrada.ubicacion:
            ubicacion_enc = cif.cifrar(json.dumps([entrada.ubicacion.lat, entrada.ubicacion.lon]), columna="ubicacion_enc", user_id=uid)
        caida = repos.insertar_caida_con_alerta(c, uid, entrada.detectado_en, ubicacion_enc, entrada.origen)
    else:
        response.status_code = 200
    c.commit()  # la caída queda registrada aunque el aviso falle (y libera el lock)

    id_, _uid, origen, ubic, estado, detectado_en, ingresado_en = caida
    if estado == "detectado":
        try:
            # Datos mínimos: la ubicación no viaja por el bus (queda cifrada acá)
            b.publicar(CAIDA_DETECTADA, {
                "user_id": uid,
                "fall_event_id": str(id_),
                "origen": origen,
                "detectado_en": instante_iso(detectado_en),
            })
        except Exception as error:  # noqa: BLE001 - cualquier falla del bus
            log.error("[health] no se pudo publicar caida_detectada: %s", type(error).__name__)
            raise AppError("SERVICE_UNAVAILABLE", "La caída quedó registrada; reintentá para avisar a tus acompañantes", 503)
        repos.marcar_caida_notificada(c, id_, uid, ingresado_en)
        c.commit()
        estado = "notificado"

    # Fase 6U.2: una caída sin ubicación (la del reloj, o el botón sin GPS) pide
    # la del teléfono DESPUÉS de avisar: el aviso nunca la espera
    respuesta = {"id": str(id_), "estado": estado, "detectado_en": instante_iso(detectado_en)}
    if ubic is None:
        pedido_id = pedir_ubicacion_de_caida(c, b, uid, id_)
        # U8: con el id, la app abierta responde en primer plano antes que el push
        if pedido_id:
            respuesta["pedido_ubicacion_id"] = pedido_id
    return respuesta


@router.post("/salud/users/{user_id}/caidas/{caida_id}/resolver")
def resolver_caida(user_id: UUID, caida_id: UUID, _usuario: Usuario = Depends(usuario_actual),
                   c=Depends(conexion), cif=Depends(cifrador)):
    # Escritura: el gateway exige gestion_completa (o que sea la propia persona)
    fila = repos.resolver_caida(c, str(user_id), caida_id)
    if fila is None:
        raise AppError("NOT_FOUND", "Caída no encontrada", 404)
    c.commit()
    return _caida_a_json(fila, cif)


@router.get("/salud/users/{user_id}/caidas")
def listar_caidas(user_id: UUID, _usuario: Usuario = Depends(usuario_actual), c=Depends(conexion), cif=Depends(cifrador)):
    desde = datetime.now(timezone.utc) - HISTORIAL
    return [_caida_a_json(f, cif) for f in repos.listar_caidas(c, str(user_id), desde)]


@router.get("/salud/users/{user_id}/alertas")
def listar_alertas(user_id: UUID, _usuario: Usuario = Depends(usuario_actual), c=Depends(conexion)):
    desde = datetime.now(timezone.utc) - HISTORIAL
    return [{
        "id": str(id_),
        "tipo": tipo,
        "nivel_riesgo": nivel,
        "ventana_inicio": instante_iso(vi) if vi else None,
        "ventana_fin": instante_iso(vf) if vf else None,
        "notificado": notificado,
        "generado_en": instante_iso(generado),
    } for id_, tipo, nivel, vi, vf, notificado, generado in repos.listar_alertas(c, str(user_id), desde)]
