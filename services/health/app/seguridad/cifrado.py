"""Cifrado de datos clínicos en reposo (regla 7.4).

AES-256-GCM en la aplicación: la clave nunca viaja a la base de datos.
Formato de cada valor guardado en BYTEA (definido en docs/fase-6-salud.md):

    nonce (12 bytes) || version_clave (1 byte) || texto_cifrado + tag (16 bytes)

- El nonce es aleatorio en cada cifrado: el mismo valor cifrado dos veces da
  resultados distintos (no se puede deducir que dos lecturas son iguales).
- La versión de clave permite rotar claves: lo viejo se descifra con su versión.
- Contexto autenticado (AAD): se liga cada valor a su columna y a su usuario.
  Copiar el valor cifrado de la presión de una persona a la fila de otra hace
  fallar el descifrado, aunque la clave sea la misma.
- GCM detecta cualquier modificación: un byte alterado hace fallar el descifrado.
"""
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

LARGO_NONCE = 12


class ErrorDeCifrado(Exception):
    """El valor no se pudo descifrar: clave incorrecta, dato alterado o contexto distinto."""


class Cifrador:
    def __init__(self, claves: dict[int, bytes], version_actual: int):
        if not claves:
            raise ValueError("No hay claves de cifrado configuradas (HEALTH_ENCRYPTION_KEY)")
        for version, clave in claves.items():
            if not 0 < version < 256:
                raise ValueError("La versión de clave debe estar entre 1 y 255")
            if len(clave) != 32:
                raise ValueError(f"La clave versión {version} debe tener 32 bytes (AES-256)")
        if version_actual not in claves:
            raise ValueError(f"No existe la clave de la versión actual ({version_actual})")
        self._claves = {v: AESGCM(k) for v, k in claves.items()}
        self._version_actual = version_actual

    @staticmethod
    def _contexto(columna: str, user_id: str) -> bytes:
        return f"{columna}|{user_id}".encode()

    def cifrar(self, valor: str, *, columna: str, user_id: str) -> bytes:
        nonce = os.urandom(LARGO_NONCE)
        cifrado = self._claves[self._version_actual].encrypt(nonce, valor.encode(), self._contexto(columna, user_id))
        return nonce + bytes([self._version_actual]) + cifrado

    def descifrar(self, dato: bytes, *, columna: str, user_id: str) -> str:
        if dato is None or len(dato) < LARGO_NONCE + 1 + 16:
            raise ErrorDeCifrado("Dato cifrado con formato inválido")
        nonce, version, cifrado = dato[:LARGO_NONCE], dato[LARGO_NONCE], dato[LARGO_NONCE + 1:]
        aes = self._claves.get(version)
        if aes is None:
            raise ErrorDeCifrado(f"No hay clave para la versión {version}")
        try:
            return aes.decrypt(nonce, cifrado, self._contexto(columna, user_id)).decode()
        except InvalidTag as error:
            raise ErrorDeCifrado("No se pudo descifrar (clave, contexto o dato incorrectos)") from error

    # Atajos para números (presión, pulso)
    def cifrar_numero(self, valor: int | float, *, columna: str, user_id: str) -> bytes:
        return self.cifrar(repr(valor), columna=columna, user_id=user_id)

    def descifrar_numero(self, dato: bytes, *, columna: str, user_id: str) -> float:
        return float(self.descifrar(dato, columna=columna, user_id=user_id))
