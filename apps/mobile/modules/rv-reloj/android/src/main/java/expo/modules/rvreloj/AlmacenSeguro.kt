package expo.modules.rvreloj

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

// Almacenamiento SEGURO del lado nativo (Fase 6R.4b): el token de caídas y los
// teléfonos de los acompañantes, cifrados con AES-GCM DE LA PLATAFORMA
// (javax.crypto, el proveedor criptográfico de Android) con una clave del
// Android Keystore, que no se puede extraer del dispositivo. No hay criptografía
// propia: solo se usan las primitivas del sistema. (No se usa
// androidx.security:security-crypto, discontinuado por Google.)
//
// El token lo deja la app en cada sincronización (también la de segundo plano) y
// lo lee el trabajo que sube la caída. Al cerrar sesión se BORRA todo.
data class Credencial(val token: String, val venceEn: Instant, val apiUrl: String)
data class Acompanante(val nombre: String, val telefono: String)

class AlmacenSeguro(context: Context) {
    private val prefs = context.getSharedPreferences("rv_reloj_seguro", Context.MODE_PRIVATE)

    fun guardarCredencial(credencial: Credencial) {
        val json = JSONObject()
            .put("token", credencial.token)
            .put("vence_en", credencial.venceEn.toString())
            .put("api_url", credencial.apiUrl)
        prefs.edit().putString(CLAVE_CREDENCIAL, cifrar(json.toString())).apply()
    }

    // null si no hay, si no se puede descifrar o si ya venció (el aviso remoto se
    // pausa hasta la próxima sincronización: límite declarado de 7 días)
    fun leerCredencial(ahora: Instant = Instant.now()): Credencial? {
        val json = prefs.getString(CLAVE_CREDENCIAL, null)?.let(::descifrar)?.let(::JSONObject) ?: return null
        val credencial = Credencial(json.getString("token"), Instant.parse(json.getString("vence_en")), json.getString("api_url"))
        return credencial.takeIf { it.venceEn.isAfter(ahora) }
    }

    fun venceEn(): Instant? = leerCredencial(Instant.EPOCH)?.venceEn

    fun guardarAcompanantes(lista: List<Acompanante>) {
        val json = JSONArray(lista.map { JSONObject().put("nombre", it.nombre).put("telefono", it.telefono) })
        prefs.edit().putString(CLAVE_ACOMPANANTES, cifrar(json.toString())).apply()
    }

    fun leerAcompanantes(): List<Acompanante> {
        val json = prefs.getString(CLAVE_ACOMPANANTES, null)?.let(::descifrar)?.let(::JSONArray) ?: return emptyList()
        return (0 until json.length()).map { json.getJSONObject(it) }.map { Acompanante(it.getString("nombre"), it.getString("telefono")) }
    }

    // Al cerrar sesión: no queda ni el token ni los teléfonos
    fun borrarTodo() {
        prefs.edit().clear().apply()
    }

    private fun clave(): SecretKey {
        val almacen = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (almacen.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
        }.generateKey()
    }

    private fun cifrar(texto: String): String {
        val cifrador = Cipher.getInstance(TRANSFORMACION).apply { init(Cipher.ENCRYPT_MODE, clave()) }
        val datos = cifrador.iv + cifrador.doFinal(texto.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(datos, Base64.NO_WRAP)
    }

    private fun descifrar(guardado: String): String? = runCatching {
        val datos = Base64.decode(guardado, Base64.NO_WRAP)
        val cifrador = Cipher.getInstance(TRANSFORMACION).apply {
            init(Cipher.DECRYPT_MODE, clave(), GCMParameterSpec(128, datos, 0, IV_BYTES))
        }
        String(cifrador.doFinal(datos, IV_BYTES, datos.size - IV_BYTES), Charsets.UTF_8)
    }.getOrNull()

    companion object {
        private const val ALIAS = "rv_reloj_token_caidas"
        private const val TRANSFORMACION = "AES/GCM/NoPadding"
        private const val IV_BYTES = 12
        private const val CLAVE_CREDENCIAL = "credencial"
        private const val CLAVE_ACOMPANANTES = "acompanantes"
    }
}
