package expo.modules.rvalarmas

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

// Pantalla completa de la alarma, sobre el bloqueo: el título y el remedio en letra
// grande y un botón por respuesta. Es nativa (no usa los niveles del tema de la
// app): se dibuja siempre grande, con alto contraste y botones de 80 dp o más.
//
// Con EXTRA_ACCION (un botón de la notificación), ejecuta la respuesta y se cierra.
class AlarmaActivity : Activity() {
    companion object {
        const val EXTRA_ACCION = "accion"
        private const val ESQUEMA = "recordatoriovital"
    }

    private var id: String? = null

    private val cerrar = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(cerrar, IntentFilter(Acciones.CERRAR_PANTALLA), RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(cerrar, IntentFilter(Acciones.CERRAR_PANTALLA))
        }
        atender(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        atender(intent)
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(cerrar) }
        super.onDestroy()
    }

    private fun atender(intent: Intent) {
        val id = intent.getStringExtra(Programador.EXTRA_ID) ?: return finish()
        this.id = id
        val accion = intent.getStringExtra(EXTRA_ACCION)?.let { runCatching { Accion.valueOf(it) }.getOrNull() }
        if (accion != null) return ejecutar(id, accion)
        val alarma = AlmacenAlarmas(this).leer(id) ?: return finish() // ya respondida
        mostrar(alarma)
    }

    private fun ejecutar(id: String, accion: Accion) {
        val ruta = Acciones.responder(this, id, accion)
        if (accion == Accion.CONFIRMAR) Toast.makeText(this, "Listo, quedó anotada.", Toast.LENGTH_LONG).show()
        if (ruta == null) return finish()
        // Voz o guía: se abre la app (pidiendo desbloquear si hace falta)
        val abrir = Intent(Intent.ACTION_VIEW, Uri.parse("$ESQUEMA://$ruta"))
            .setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val km = getSystemService(KeyguardManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km.isKeyguardLocked) {
            km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() { startActivity(abrir); finish() }
                override fun onDismissCancelled() = finish()
                override fun onDismissError() = finish()
            })
        } else {
            startActivity(abrir)
            finish()
        }
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun mostrar(a: Alarma) {
        val texto = Color.parseColor("#111111")
        val columna = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(48), dp(24), dp(48))
            setBackgroundColor(Color.WHITE)
        }
        fun etiqueta(t: String, sp: Float, negrita: Boolean) = TextView(this).apply {
            text = t
            setTextColor(texto)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
            if (negrita) setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(24))
        }
        columna.addView(etiqueta(TextosAlarma.titulo(a.tipo), 34f, true))
        columna.addView(etiqueta(TextosAlarma.cuerpo(a), 30f, false))
        TextosAlarma.botones(a.tipo).forEachIndexed { i, acc ->
            val principal = i == 0
            columna.addView(
                Button(this).apply {
                    text = TextosAlarma.texto(acc)
                    isAllCaps = false
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
                    minHeight = dp(80)
                    setTextColor(if (principal) Color.WHITE else Color.parseColor("#0B3D91"))
                    setBackgroundColor(if (principal) Color.parseColor("#1B5E20") else Color.parseColor("#E8EEF8"))
                    setOnClickListener { ejecutar(a.id, acc) }
                },
                LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(16) },
            )
        }
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.WHITE); addView(columna) })
    }
}
