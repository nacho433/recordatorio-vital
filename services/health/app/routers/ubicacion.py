"""Ubicación del teléfono de la persona para su acompañante (Fase 6U.2,
docs/fase-6u-ubicacion.md).

- Un acompañante con el permiso "Puede ver mi ubicación" pide la ubicación
  (lo exige el gateway en /salud/users/:id/ubicacion..., sin caché). Se registra
  el pedido (auditoría) y se publica health.ubicacion_solicitada; notifications
  despierta al teléfono con un push de datos (6U.3).
- El teléfono responde con su posición; se guarda cifrada como la última
  conocida (una sola por persona) y se publica health.ubicacion_lista.
- La ubicación NUNCA viaja por el bus: solo identificadores.
- Una caída sin ubicación genera un pedido automático (registrar_caida).
"""
import json
import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.bus import UBICACION_LISTA, UBICACION_SOLICITADA, instante_iso
from app.datos import repos
from app.dependencias import bus, cifrador, conexion
from app.errores import AppError
from app.models.esquemas import UbicacionEntrada
from app.seguridad.tokens import Usuario, requiere_rol, usuario_actual

router = APIRouter()
log = logging.getLogger("health")

# Límite de frecuencia: un pedido por acompañante cada 2 minutos. Repetirlo
# dentro de la ventana devuelve el mismo pedido, sin otro aviso a la persona.
VENTANA_PEDIDO = timedelta(minutes=2)
# Lo que espera el panel antes de mostrar la última conocida (U6)
ESPERA_RESPUESTA = timedelta(seconds=60)
HISTORIAL_PEDIDOS = timedelta(days=30)


def _pedido_a_json(fila) -> dict:
    id_, _uid, solicitado_por, fall_event_id, estado, solicitado_en, respondido_en = fila
    return {
        "id": str(id_),
        "motivo": "caida" if fall_event_id else "pedido",
        "solicitado_por": str(solicitado_por) if solicitado_por else None,
        "fall_event_id": str(fall_event_id) if fall_event_id else None,
        "estado": estado,
        "solicitado_en": instante_iso(solicitado_en),
        "respondido_en": instante_iso(respondido_en) if respondido_en else None,
    }


def pedir_ubicacion_de_caida(c, b, user_id: str, fall_event_id) -> str | None:
    """Pedido automático de una caída sin ubicación. Nunca demora ni rompe el
    aviso de la caída: si algo falla, se registra y se sigue.
    Devuelve el id del pedido (nuevo o el que ya existía) para que la app, si
    está abierta, lo responda en primer plano sin esperar al push (U8)."""
    pedido_id = None
    try:
        pedido = repos.insertar_pedido_de_caida(c, user_id, fall_event_id)
        c.commit()
        if pedido is None:  # ya se había pedido (reintento de la caída)
            existente = repos.pedido_de_caida(c, user_id, fall_event_id)
            return str(existente[0]) if existente else None
        pedido_id = str(pedido[0])
        b.publicar(UBICACION_SOLICITADA, {
            "user_id": user_id,
            "pedido_id": str(pedido[0]),
            "motivo": "caida",
            "fall_event_id": str(fall_event_id),
        })
    except Exception as error:  # noqa: BLE001 - la caída ya está avisada
        log.error("[health] no se pudo pedir la ubicación de la caída: %s", type(error).__name__)
    # Aunque el push no haya salido, la app abierta todavía puede responderlo
    return pedido_id


@router.post("/salud/users/{user_id}/ubicacion/pedidos", status_code=201)
def pedir_ubicacion(user_id: UUID, response: Response, usuario: Usuario = Depends(usuario_actual),
                    c=Depends(conexion), b=Depends(bus)):
    uid = str(user_id)
    if usuario.id == uid:
        raise AppError("VALIDATION_ERROR", "La propia persona no pide su ubicación", 400)
    reciente = repos.pedido_reciente(c, uid, usuario.id, datetime.now(timezone.utc) - VENTANA_PEDIDO)
    if reciente is not None:
        response.status_code = 200
        return _pedido_a_json(reciente)

    pedido = repos.insertar_pedido_manual(c, uid, usuario.id)
    c.commit()
    try:
        b.publicar(UBICACION_SOLICITADA, {
            "user_id": uid,
            "pedido_id": str(pedido[0]),
            "motivo": "pedido",
            "solicitado_por": usuario.id,
        })
    except Exception as error:  # noqa: BLE001 - cualquier falla del bus
        log.error("[health] no se pudo publicar ubicacion_solicitada: %s", type(error).__name__)
        # No se avisó: el pedido no cuenta para el límite y el reintento crea otro
        repos.marcar_pedido(c, pedido[0], "sin_respuesta")
        c.commit()
        raise AppError("SERVICE_UNAVAILABLE", "No se pudo pedir la ubicación; probá de nuevo", 503)
    return _pedido_a_json(pedido)


@router.post("/salud/ubicacion")
def registrar_ubicacion(entrada: UbicacionEntrada, usuario: Usuario = Depends(requiere_rol("adulto_mayor")),
                        c=Depends(conexion), cif=Depends(cifrador), b=Depends(bus)):
    """El teléfono de la persona informa su posición: responde un pedido o, sin
    pedido, actualiza la última conocida al sincronizar (solo mientras algún
    acompañante tenga el permiso; lo controla la app)."""
    uid = usuario.id
    pedido = None
    origen = "sync"
    if entrada.pedido_id is not None:
        pedido = repos.buscar_pedido(c, uid, entrada.pedido_id)
        if pedido is None:
            raise AppError("NOT_FOUND", "Pedido no encontrado", 404)
        origen = "caida" if pedido[3] else "pedido"

    ubicacion_enc = cif.cifrar(json.dumps([entrada.ubicacion.lat, entrada.ubicacion.lon]),
                               columna="ubicacion_enc", user_id=uid)
    guardada = repos.guardar_ultima_ubicacion(c, uid, ubicacion_enc, entrada.obtenida_en, origen)
    recien_respondido = False
    if pedido is not None:
        if pedido[3]:
            repos.completar_ubicacion_de_caida(c, uid, pedido[3], ubicacion_enc)
        if pedido[4] != "respondido":
            pedido = repos.marcar_pedido(c, pedido[0], "respondido")
            recien_respondido = True
    c.commit()

    if recien_respondido:
        try:
            b.publicar(UBICACION_LISTA, {"user_id": uid, "pedido_id": str(pedido[0])})
        except Exception as error:  # noqa: BLE001 - la posición ya quedó guardada
            log.error("[health] no se pudo publicar ubicacion_lista: %s", type(error).__name__)
    return {"guardada": guardada, "pedido": _pedido_a_json(pedido) if pedido else None}


@router.get("/salud/users/{user_id}/ubicacion")
def consultar_ubicacion(user_id: UUID, pedido_id: UUID | None = Query(default=None),
                        _usuario: Usuario = Depends(usuario_actual), c=Depends(conexion), cif=Depends(cifrador)):
    """Última ubicación conocida con su hora y, si se indica, el estado de un pedido."""
    uid = str(user_id)
    repos.vencer_pedidos(c, uid, datetime.now(timezone.utc) - ESPERA_RESPUESTA)
    c.commit()
    pedido = None
    if pedido_id is not None:
        pedido = repos.buscar_pedido(c, uid, pedido_id)
        if pedido is None:
            raise AppError("NOT_FOUND", "Pedido no encontrado", 404)
    fila = repos.leer_ultima_ubicacion(c, uid)
    ubicacion = None
    if fila:
        lat, lon = json.loads(cif.descifrar(bytes(fila[0]), columna="ubicacion_enc", user_id=uid))
        ubicacion = {"lat": lat, "lon": lon, "obtenida_en": instante_iso(fila[1]), "origen": fila[2]}
    return {"ubicacion": ubicacion, "pedido": _pedido_a_json(pedido) if pedido else None}


@router.get("/salud/users/{user_id}/ubicacion/pedidos")
def listar_pedidos(user_id: UUID, _usuario: Usuario = Depends(usuario_actual), c=Depends(conexion)):
    """Auditoría: quién consultó la ubicación y cuándo (sin coordenadas), 30 días."""
    uid = str(user_id)
    ahora = datetime.now(timezone.utc)
    repos.vencer_pedidos(c, uid, ahora - ESPERA_RESPUESTA)
    c.commit()
    return [_pedido_a_json(f) for f in repos.listar_pedidos(c, uid, ahora - HISTORIAL_PEDIDOS)]
