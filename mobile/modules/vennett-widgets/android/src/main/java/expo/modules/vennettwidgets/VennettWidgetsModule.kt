package expo.modules.vennettwidgets

import android.content.Context
import androidx.glance.appwidget.updateAll
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Puente de la app: guarda lo que leen los widgets y les pide que se repinten. */
class VennettWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VennettWidgets")

    Function("guardar") { json: String? ->
      val contexto: Context = appContext.reactContext ?: return@Function false
      val preferencias = contexto.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE)
      val editor = preferencias.edit()
      if (json == null) editor.remove(CLAVE) else editor.putString(CLAVE, json)
      editor.apply()
      CoroutineScope(Dispatchers.Default).launch {
        MiSemanaWidget().updateAll(contexto)
        MisEstrategiasWidget().updateAll(contexto)
      }
      true
    }
  }

  companion object {
    const val PREFERENCIAS = "vennett.widgets"
    const val CLAVE = "instantanea"
  }
}
