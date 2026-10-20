"""Verificación determinística de "cifrado en reposo".

Buscar el valor en claro como subcadena del texto cifrado (por ejemplo, b"88")
es frágil: en ~30 bytes aleatorios, dos bytes dados aparecen por azar
aproximadamente 1 de cada 2000 veces. En lugar de eso se verifica la
ESTRUCTURA de AES-GCM y que lo guardado no sea el valor:
- largo exacto: nonce (12) + versión de clave (1) + texto cifrado (= largo del
  valor) + tag (16);
- lo guardado no es el valor ni un número legible.
Que se recupere solo con la clave lo prueban los tests de descifrado.
"""
from app.seguridad.cifrado import LARGO_NONCE

LARGO_TAG = 16


def es_ilegible(guardado: bytes, valor_en_claro: str) -> bool:
    plano = valor_en_claro.encode()
    estructura_aes_gcm = len(guardado) == LARGO_NONCE + 1 + len(plano) + LARGO_TAG
    return estructura_aes_gcm and guardado != plano and not guardado.strip().isdigit()
