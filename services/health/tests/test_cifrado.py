import base64

import pytest

from app.config import Config
from app.seguridad.cifrado import LARGO_NONCE, Cifrador, ErrorDeCifrado
from tests.utiles import es_ilegible

K1 = b"k" * 32
K2 = b"z" * 32
USER = "6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a"


def test_ida_y_vuelta():
    c = Cifrador({1: K1}, 1)
    dato = c.cifrar_numero(132, columna="sistolica_enc", user_id=USER)
    assert isinstance(dato, bytes)
    assert c.descifrar_numero(dato, columna="sistolica_enc", user_id=USER) == 132


def test_formato_nonce_version_cifrado():
    c = Cifrador({7: K1}, 7)
    dato = c.cifrar("120", columna="x", user_id=USER)
    assert dato[LARGO_NONCE] == 7  # la versión de clave va después del nonce
    assert len(dato) == LARGO_NONCE + 1 + len("120") + 16  # + tag de GCM


def test_el_mismo_valor_cifra_distinto_cada_vez():
    c = Cifrador({1: K1}, 1)
    a = c.cifrar_numero(80, columna="diastolica_enc", user_id=USER)
    b = c.cifrar_numero(80, columna="diastolica_enc", user_id=USER)
    assert a != b
    assert es_ilegible(a, "80")  # estructura AES-GCM; el valor no se guarda en claro


def test_detecta_manipulacion():
    c = Cifrador({1: K1}, 1)
    dato = bytearray(c.cifrar_numero(132, columna="sistolica_enc", user_id=USER))
    dato[-1] ^= 0x01
    with pytest.raises(ErrorDeCifrado):
        c.descifrar_numero(bytes(dato), columna="sistolica_enc", user_id=USER)


def test_clave_equivocada():
    dato = Cifrador({1: K1}, 1).cifrar_numero(132, columna="sistolica_enc", user_id=USER)
    with pytest.raises(ErrorDeCifrado):
        Cifrador({1: K2}, 1).descifrar_numero(dato, columna="sistolica_enc", user_id=USER)


def test_no_se_puede_mover_el_dato_a_otra_columna_ni_a_otra_persona():
    c = Cifrador({1: K1}, 1)
    dato = c.cifrar_numero(132, columna="sistolica_enc", user_id=USER)
    with pytest.raises(ErrorDeCifrado):
        c.descifrar_numero(dato, columna="diastolica_enc", user_id=USER)
    with pytest.raises(ErrorDeCifrado):
        c.descifrar_numero(dato, columna="sistolica_enc", user_id="otra-persona")


def test_rotacion_de_claves():
    viejo = Cifrador({1: K1}, 1).cifrar_numero(140, columna="sistolica_enc", user_id=USER)
    rotado = Cifrador({1: K1, 2: K2}, 2)
    nuevo = rotado.cifrar_numero(141, columna="sistolica_enc", user_id=USER)
    assert nuevo[LARGO_NONCE] == 2
    assert rotado.descifrar_numero(viejo, columna="sistolica_enc", user_id=USER) == 140
    assert rotado.descifrar_numero(nuevo, columna="sistolica_enc", user_id=USER) == 141


def test_formato_invalido_y_version_desconocida():
    c = Cifrador({1: K1}, 1)
    with pytest.raises(ErrorDeCifrado):
        c.descifrar(b"corto", columna="x", user_id=USER)
    dato = bytearray(c.cifrar("1", columna="x", user_id=USER))
    dato[LARGO_NONCE] = 9
    with pytest.raises(ErrorDeCifrado):
        c.descifrar(bytes(dato), columna="x", user_id=USER)


def test_configuracion_invalida():
    with pytest.raises(ValueError):
        Cifrador({}, 1)
    with pytest.raises(ValueError):
        Cifrador({1: b"corta"}, 1)
    with pytest.raises(ValueError):
        Cifrador({1: K1}, 2)


def test_claves_desde_entorno_con_rotacion():
    cfg = Config.desde_entorno({
        "HEALTH_ENCRYPTION_KEYS": f"1:{base64.b64encode(K1).decode()},2:{base64.b64encode(K2).decode()}",
    })
    assert cfg.claves_cifrado == {1: K1, 2: K2}
    assert cfg.version_clave_actual == 2
