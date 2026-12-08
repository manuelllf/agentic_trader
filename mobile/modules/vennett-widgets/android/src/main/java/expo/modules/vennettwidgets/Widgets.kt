package expo.modules.vennettwidgets

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color as AndroidColor
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.action.clickable
import androidx.glance.background
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.appwidget.cornerRadius
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// Colores de la maqueta (Android), con su versión oscura: el sistema elige según el modo del teléfono.
private fun color2(claro: Long, oscuro: Long) = androidx.glance.color.ColorProvider(day = Color(claro), night = Color(oscuro))
private val FONDO = color2(0xFFF3F8F7, 0xFF1A2120)
private val TINTA = color2(0xFF161D1C, 0xFFDDE4E2)
private val SUAVE = color2(0xFF5B6664, 0xFFBCC6C4)
private val VERDE = color2(0xFF12804A, 0xFF1F9D45)
private val ROJO = color2(0xFFC0392B, 0xFFE5372C)
private val BLANCO = color2(0xFFFFFFFF, 0xFFFFFFFF)
private val CHIP_FONDO = color2(0xFFCDE8E4, 0xFF1F4B47)
private val CHIP_TINTA = color2(0xFF00504B, 0xFFA6EFE6)
private val NEUTRO_FONDO = color2(0xFFECEEF1, 0xFF2E3436)
private val NEUTRO_TINTA = color2(0xFF41464C, 0xFFC9CDD1)

data class EscudoWidget(val dibujo: String?, val color1: String, val color2: String?, val iniciales: String?)

/** Una estrategia tal como la deja la app: nombre, escudo, cómo va frente al S&P y su puesto. */
data class EstrategiaWidget(
  val id: String,
  val nombre: String,
  val escudo: EscudoWidget?,
  val vsSp: String?,
  val puesto: Int?,
)

/** La instantánea completa, o null si no hay nada guardado todavía. */
data class InstantaneaWidget(
  val sesion: Boolean,
  val datoDel: String?,
  val spSemana: String?,
  val ventanaAbierta: Boolean,
  val cierraEn: String?,
  val estrategias: List<EstrategiaWidget>,
)

fun leerInstantanea(contexto: Context): InstantaneaWidget? {
  val texto = contexto
    .getSharedPreferences(VennettWidgetsModule.PREFERENCIAS, Context.MODE_PRIVATE)
    .getString(VennettWidgetsModule.CLAVE, null)
    ?: return InstantaneaWidget(false, null, null, false, null, emptyList())
  return try {
    val json = JSONObject(texto)
    val ventana = json.optJSONObject("ventana")
    val lista = json.optJSONArray("estrategias")
    val estrategias = (0 until (lista?.length() ?: 0)).map { i ->
      val e = lista!!.getJSONObject(i)
      val escudo = e.optJSONObject("escudo")?.let {
        EscudoWidget(it.optNullable("dibujo"), it.optString("color1", "#0B6E68"), it.optNullable("color2"), it.optNullable("iniciales"))
      }
      EstrategiaWidget(
        id = e.getString("id"),
        nombre = e.getString("nombre"),
        escudo = escudo,
        vsSp = e.optNullable("vs_sp"),
        puesto = if (e.isNull("puesto")) null else e.getInt("puesto"),
      )
    }
    InstantaneaWidget(
      sesion = json.optBoolean("sesion", true),
      datoDel = json.optNullable("dato_del"),
      spSemana = json.optNullable("sp_semana"),
      ventanaAbierta = ventana?.optBoolean("abierta", false) ?: false,
      cierraEn = ventana?.optNullable("cierra_en"),
      estrategias = estrategias,
    )
  } catch (e: Exception) {
    null
  }
}

private fun JSONObject.optNullable(clave: String): String? = if (isNull(clave)) null else optString(clave, "").ifEmpty { null }

/** Un porcentaje con signo y una cifra decimal: «+1,3 %». */
fun porcentaje(valor: String?): String {
  val numero = valor?.toDoubleOrNull() ?: return "–"
  return String.format(Locale.forLanguageTag("es-ES"), "%+.1f %%", numero)
}

/** Solo el número con signo, para la cifra grande: «+1,3». */
private fun cifra(valor: String?): String {
  val numero = valor?.toDoubleOrNull() ?: return "–"
  return String.format(Locale.forLanguageTag("es-ES"), "%+.1f", numero)
}

private fun colorDe(valor: String?): ColorProvider {
  val numero = valor?.toDoubleOrNull() ?: return SUAVE
  return if (numero >= 0) VERDE else ROJO
}

/** Como en la maqueta: gris si está casi igual al S&P, verde si gana, rojo si pierde. */
private fun pastilla(valor: String?): Pair<ColorProvider, ColorProvider> {
  val numero = valor?.toDoubleOrNull() ?: return NEUTRO_FONDO to NEUTRO_TINTA
  return when {
    kotlin.math.abs(numero) <= 0.2 -> NEUTRO_FONDO to NEUTRO_TINTA
    numero > 0 -> VERDE to BLANCO
    else -> ROJO to BLANCO
  }
}

private fun fechaCierre(iso: String?): String? {
  if (iso == null) return null
  return try {
    val parseada = java.time.OffsetDateTime.parse(iso)
    val formato = SimpleDateFormat("EEE HH:mm", Locale.forLanguageTag("es-ES"))
    formato.format(Date(parseada.toInstant().toEpochMilli()))
  } catch (e: Exception) {
    null
  }
}

private fun abrir(ruta: String): androidx.glance.action.Action =
  actionStartActivity(Intent(Intent.ACTION_VIEW, Uri.parse(ruta)))

/** Escudo de la estrategia: baldosa con su color, la diagonal o la franja, y las iniciales. */
fun escudoBitmap(escudo: EscudoWidget?, nombre: String, tamano: Int): Bitmap {
  val bitmap = Bitmap.createBitmap(tamano, tamano, Bitmap.Config.ARGB_8888)
  val lienzo = Canvas(bitmap)
  val radio = tamano * 0.22f
  val baldosa = Path().apply { addRoundRect(RectF(0f, 0f, tamano.toFloat(), tamano.toFloat()), radio, radio, Path.Direction.CW) }
  val c1 = colorSeguro(escudo?.color1, "#0B6E68")
  val c2 = colorSeguro(escudo?.color2, "#E7C873")
  val pincel = Paint(Paint.ANTI_ALIAS_FLAG)
  lienzo.save()
  lienzo.clipPath(baldosa)
  pincel.color = c1
  lienzo.drawRect(0f, 0f, tamano.toFloat(), tamano.toFloat(), pincel)
  when (escudo?.dibujo) {
    "diagonal" -> {
      pincel.color = c2
      lienzo.drawPath(Path().apply { moveTo(tamano.toFloat(), 0f); lineTo(tamano.toFloat(), tamano.toFloat()); lineTo(0f, tamano.toFloat()); close() }, pincel)
    }
    "franja" -> {
      pincel.color = c2
      lienzo.drawRect(tamano * 0.35f, 0f, tamano * 0.65f, tamano.toFloat(), pincel)
    }
  }
  lienzo.restore()
  val texto = (escudo?.iniciales ?: nombre.take(2)).uppercase(Locale.forLanguageTag("es-ES"))
  pincel.color = AndroidColor.WHITE
  pincel.textAlign = Paint.Align.CENTER
  pincel.textSize = tamano * 0.42f
  pincel.typeface = android.graphics.Typeface.DEFAULT_BOLD
  val base = tamano / 2f - (pincel.descent() + pincel.ascent()) / 2f
  lienzo.drawText(texto, tamano / 2f, base, pincel)
  return bitmap
}

private fun colorSeguro(hex: String?, respaldo: String): Int =
  try { AndroidColor.parseColor(hex ?: respaldo) } catch (e: Exception) { AndroidColor.parseColor(respaldo) }

/** Mi semana (2 × 2): la primera estrategia apuntada, con su resultado de esta semana. */
class MiSemanaWidget : GlanceAppWidget() {
  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val datos = leerInstantanea(context)
    val primera = datos?.estrategias?.firstOrNull()
    val escudo = primera?.let { escudoBitmap(it.escudo, it.nombre, 96) }
    provideContent { ContenidoMiSemana(context, datos, escudo) }
  }
}

class MiSemanaWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = MiSemanaWidget()
}

@Composable
private fun ContenidoMiSemana(contexto: Context, datos: InstantaneaWidget?, escudo: Bitmap?) {
  val primera = datos?.estrategias?.firstOrNull()
  val ruta = if (primera != null) "vennett://ficha/${primera.id}" else "vennett://mias"
  Column(
    modifier = GlanceModifier
      .fillMaxSize()
      .background(FONDO)
      .padding(16.dp)
      .clickable(abrir(ruta)),
  ) {
    when {
      datos == null -> Texto("–", 13, SUAVE)
      !datos.sesion -> Texto(contexto.getString(R.string.vennett_widget_sin_sesion), 13, SUAVE)
      primera == null -> Texto(contexto.getString(R.string.vennett_widget_sin_estrategias), 13, SUAVE)
      else -> {
        Row(verticalAlignment = androidx.glance.layout.Alignment.CenterVertically, modifier = GlanceModifier.fillMaxWidth()) {
          if (escudo != null) Image(provider = ImageProvider(escudo), contentDescription = null, modifier = GlanceModifier.size(24.dp))
          Spacer(GlanceModifier.width(8.dp))
          Texto(primera.nombre, 14, TINTA, negrita = true)
        }
        if (datos.ventanaAbierta) {
          Spacer(GlanceModifier.height(10.dp))
          Chip(contexto.getString(R.string.vennett_widget_cambios_abiertos))
        }
        Spacer(GlanceModifier.height(12.dp))
        Row(verticalAlignment = androidx.glance.layout.Alignment.Bottom) {
          Texto(cifra(primera.vsSp), 36, colorDe(primera.vsSp), negrita = true)
          Spacer(GlanceModifier.width(3.dp))
          Texto("pp", 18, colorDe(primera.vsSp), negrita = true)
        }
        Texto(contexto.getString(R.string.vennett_widget_vs_sp), 12, SUAVE)
        Spacer(GlanceModifier.defaultWeight())
        Row(modifier = GlanceModifier.fillMaxWidth()) {
          Texto(primera.puesto?.let { "$it.º" } ?: "–", 12, SUAVE)
          Spacer(GlanceModifier.defaultWeight())
          val pie = if (datos.ventanaAbierta) fechaCierre(datos.cierraEn)?.let { contexto.getString(R.string.vennett_widget_cierran, it) }
            else datos.datoDel?.let { contexto.getString(R.string.vennett_widget_dato, it) }
          Texto(pie ?: "", 12, SUAVE)
        }
      }
    }
  }
}

/** Mis estrategias (4 × 2): hasta tres estrategias apuntadas, cada una con su resultado. */
class MisEstrategiasWidget : GlanceAppWidget() {
  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val datos = leerInstantanea(context)
    val escudos = datos?.estrategias?.take(3)?.map { escudoBitmap(it.escudo, it.nombre, 96) } ?: emptyList()
    provideContent { ContenidoMisEstrategias(context, datos, escudos) }
  }
}

class MisEstrategiasWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = MisEstrategiasWidget()
}

@Composable
private fun ContenidoMisEstrategias(contexto: Context, datos: InstantaneaWidget?, escudos: List<Bitmap>) {
  Column(
    modifier = GlanceModifier
      .fillMaxSize()
      .background(FONDO)
      .padding(16.dp)
      .clickable(abrir("vennett://mias")),
  ) {
    Row(verticalAlignment = androidx.glance.layout.Alignment.CenterVertically, modifier = GlanceModifier.fillMaxWidth()) {
      Image(provider = ImageProvider(R.drawable.vennett_logo), contentDescription = null, modifier = GlanceModifier.size(18.dp))
      Spacer(GlanceModifier.width(8.dp))
      Texto(contexto.getString(R.string.vennett_widget_mis_estrategias), 14, TINTA, negrita = true)
      Spacer(GlanceModifier.defaultWeight())
      if (datos?.ventanaAbierta == true) {
        Chip(contexto.getString(R.string.vennett_widget_cambios_abiertos))
      } else if (datos?.sesion == true && datos.estrategias.isNotEmpty()) {
        Chip(contexto.getString(R.string.vennett_widget_cartera_fijada))
      }
    }
    Spacer(GlanceModifier.height(10.dp))
    when {
      datos == null -> Texto("–", 13, SUAVE)
      !datos.sesion -> Texto(contexto.getString(R.string.vennett_widget_sin_sesion), 13, SUAVE)
      datos.estrategias.isEmpty() -> Texto(contexto.getString(R.string.vennett_widget_sin_estrategias), 13, SUAVE)
      else -> {
        datos.estrategias.take(3).forEachIndexed { indice, e ->
          Row(verticalAlignment = androidx.glance.layout.Alignment.CenterVertically, modifier = GlanceModifier.fillMaxWidth().padding(vertical = 3.dp)) {
            escudos.getOrNull(indice)?.let { Image(provider = ImageProvider(it), contentDescription = null, modifier = GlanceModifier.size(24.dp)) }
            Spacer(GlanceModifier.width(10.dp))
            Texto(e.nombre, 14, TINTA, negrita = true)
            Spacer(GlanceModifier.defaultWeight())
            e.puesto?.let { Texto("$it.º", 12, SUAVE) ; Spacer(GlanceModifier.width(10.dp)) }
            Pastilla(porcentajeCorto(e.vsSp), e.vsSp)
          }
        }
        Spacer(GlanceModifier.defaultWeight())
        Row(modifier = GlanceModifier.fillMaxWidth()) {
          Texto(datos.spSemana?.let { contexto.getString(R.string.vennett_widget_sp) + " " + porcentaje(it) } ?: "", 12, SUAVE)
          Spacer(GlanceModifier.defaultWeight())
          Texto(datos.datoDel?.let { contexto.getString(R.string.vennett_widget_dato, it) } ?: "", 12, SUAVE)
        }
      }
    }
  }
}

private fun porcentajeCorto(valor: String?): String = cifra(valor)

@Composable
private fun Chip(texto: String) {
  Box(
    modifier = GlanceModifier.background(CHIP_FONDO).cornerRadius(8.dp).padding(horizontal = 8.dp, vertical = 3.dp),
  ) {
    Text(text = texto, style = TextStyle(color = CHIP_TINTA, fontSize = 12.sp, fontWeight = FontWeight.Medium))
  }
}

@Composable
private fun Pastilla(texto: String, valor: String?) {
  val (fondo, tinta) = pastilla(valor)
  Box(
    modifier = GlanceModifier.background(fondo).cornerRadius(999.dp).padding(horizontal = 7.dp, vertical = 2.dp),
  ) {
    Text(text = texto, style = TextStyle(color = tinta, fontSize = 12.sp, fontWeight = FontWeight.Bold))
  }
}

@Composable
private fun Texto(
  texto: String,
  tamano: Int,
  color: ColorProvider,
  negrita: Boolean = false,
) {
  Text(
    text = texto,
    style = TextStyle(
      color = color,
      fontSize = tamano.sp,
      fontWeight = if (negrita) FontWeight.Bold else FontWeight.Normal,
    ),
  )
}
