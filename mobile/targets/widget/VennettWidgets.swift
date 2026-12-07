import UIKit
import AppIntents
import SwiftUI
import WidgetKit

// Colores de la maqueta (iPhone), con su versión oscura: iOS elige según el modo del sistema.
private func adaptativo(_ claro: UInt32, _ oscuro: UInt32) -> Color {
  Color(uiColor: UIColor { trait in
    let v = trait.userInterfaceStyle == .dark ? oscuro : claro
    return UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
  })
}
private let fondoTarjeta = adaptativo(0xFFFFFF, 0x1C1C1E)
private let tinta = adaptativo(0x111315, 0xF3F4F4)
private let suave = adaptativo(0x646D76, 0x9AA1A8)
private let verde = adaptativo(0x12804A, 0x1F9D45)
private let rojo = adaptativo(0xC0392B, 0xE5372C)
private let chipFondo = adaptativo(0xE3F1F0, 0x1F4B47)
private let chipTinta = adaptativo(0x0A6A63, 0xA6EFE6)
private let neutroFondo = adaptativo(0xECEEF1, 0x2E3436)
private let neutroTinta = adaptativo(0x41464C, 0xC9CDD1)

/// Color de un escudo a partir de su hex («#0B6E68»).
private func color(hex: String) -> Color {
  var h = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
  if h.count == 3 { h = h.map { "\($0)\($0)" }.joined() }
  let valor = UInt64(h, radix: 16) ?? 0x0B6E68
  return Color(red: Double((valor >> 16) & 0xFF) / 255, green: Double((valor >> 8) & 0xFF) / 255, blue: Double(valor & 0xFF) / 255)
}

private func colorDe(_ valor: Double?) -> Color {
  guard let valor else { return suave }
  return valor >= 0 ? verde : rojo
}

/// Como en la maqueta: gris si está casi igual al S&P, verde si gana, rojo si pierde.
private func pastilla(_ valor: Double?) -> (Color, Color) {
  guard let valor else { return (neutroFondo, neutroTinta) }
  if abs(valor) <= 0.2 { return (neutroFondo, neutroTinta) }
  return valor > 0 ? (verde, .white) : (rojo, .white)
}

/// Estrategia elegida en la configuración del widget, o la primera apuntada.
private func elegida(_ datos: Instantanea, _ id: String?) -> EstrategiaWidget? {
  if let id, let e = datos.estrategias.first(where: { $0.id == id }) { return e }
  return datos.estrategias.first
}

private func rutaFicha(_ e: EstrategiaWidget?) -> URL {
  URL(string: e.map { "vennett://ficha/\($0.id)" } ?? "vennett://mias")!
}

private let formatoCierre: DateFormatter = {
  let f = DateFormatter()
  f.locale = Locale(identifier: "es_ES")
  f.dateFormat = "EEE HH:mm"
  return f
}()

/// Baldosa del escudo de la estrategia: color, diagonal o franja, y las iniciales.
struct EscudoView: View {
  let escudo: EscudoWidget?
  let nombre: String
  let tamano: CGFloat

  var body: some View {
    let c1 = color(hex: escudo?.color1 ?? "#0B6E68")
    let c2 = color(hex: escudo?.color2 ?? "#E7C873")
    let forma = RoundedRectangle(cornerRadius: tamano * 0.22, style: .continuous)
    ZStack {
      forma.fill(c1)
      if escudo?.dibujo == "diagonal" {
        Path { p in
          p.move(to: CGPoint(x: tamano, y: 0))
          p.addLine(to: CGPoint(x: tamano, y: tamano))
          p.addLine(to: CGPoint(x: 0, y: tamano))
          p.closeSubpath()
        }
        .fill(c2)
        .clipShape(forma)
      } else if escudo?.dibujo == "franja" {
        Rectangle().fill(c2).frame(width: tamano * 0.3).clipShape(forma)
      }
      Text((escudo?.iniciales ?? String(nombre.prefix(2))).uppercased())
        .font(.system(size: tamano * 0.42, weight: .heavy))
        .foregroundStyle(.white)
    }
    .frame(width: tamano, height: tamano)
  }
}

/// Logo oficial de Vennett, el de la web.
struct LogoVennett: View {
  let tamano: CGFloat
  var body: some View {
    Image("VennettLogo").resizable().scaledToFit().frame(width: tamano, height: tamano)
  }
}

struct Pastilla: View {
  let valor: Double?
  var body: some View {
    let (fondo, tinta) = pastilla(valor)
    Text(cifra(valor))
      .font(.system(size: 12, weight: .semibold))
      .monospacedDigit()
      .foregroundStyle(tinta)
      .padding(.horizontal, 7)
      .padding(.vertical, 2)
      .background(fondo, in: Capsule())
  }
}

// MARK: - Entradas

struct Entrada: TimelineEntry {
  let date: Date
  let datos: Instantanea?
  let estrategiaId: String?
}

// MARK: - Configuración por intención (Mi semana)

struct EstrategiaEntidad: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Estrategia"
  static var defaultQuery = EstrategiaConsulta()
  let id: String
  let nombre: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(nombre)") }
}

struct EstrategiaConsulta: EntityQuery {
  func entities(for identificadores: [String]) async throws -> [EstrategiaEntidad] {
    disponibles().filter { identificadores.contains($0.id) }
  }
  func suggestedEntities() async throws -> [EstrategiaEntidad] { disponibles() }
  func defaultResult() async -> EstrategiaEntidad? { disponibles().first }

  private func disponibles() -> [EstrategiaEntidad] {
    (Instantanea.leer()?.estrategias ?? []).map { EstrategiaEntidad(id: $0.id, nombre: $0.nombre) }
  }
}

struct ElegirEstrategia: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Estrategia"
  static var description = IntentDescription("Qué estrategia muestra el widget.")
  @Parameter(title: "Estrategia") var estrategia: EstrategiaEntidad?
}

struct ProveedorMiSemana: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entrada {
    Entrada(date: Date(), datos: nil, estrategiaId: nil)
  }

  func snapshot(for configuration: ElegirEstrategia, in context: Context) async -> Entrada {
    entrada(configuration)
  }

  func timeline(for configuration: ElegirEstrategia, in context: Context) async -> Timeline<Entrada> {
    Timeline(entries: [entrada(configuration)], policy: .after(Date().addingTimeInterval(30 * 60)))
  }

  private func entrada(_ configuracion: ElegirEstrategia) -> Entrada {
    Entrada(date: Date(), datos: Instantanea.leer(), estrategiaId: configuracion.estrategia?.id)
  }
}

// MARK: - Mi semana (pequeño)

struct MiSemanaVista: View {
  let entrada: Entrada

  var body: some View {
    let datos = entrada.datos
    let e = datos.flatMap { elegida($0, entrada.estrategiaId) }
    VStack(alignment: .leading, spacing: 0) {
      if let datos, datos.sesion, let e {
        HStack(spacing: 7) {
          EscudoView(escudo: e.escudo, nombre: e.nombre, tamano: 22)
          Text(e.nombre).font(.system(size: 13, weight: .semibold)).foregroundStyle(tinta).lineLimit(2)
        }
        if datos.ventanaAbierta {
          Text("Cambios abiertos")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(chipTinta)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(chipFondo, in: Capsule())
            .padding(.top, 8)
        }
        HStack(alignment: .firstTextBaseline, spacing: 2) {
          Text(cifra(e.vsSp)).font(.system(size: 34, weight: .bold)).monospacedDigit()
          Text("pp").font(.system(size: 17, weight: .semibold))
        }
        .foregroundStyle(colorDe(e.vsSp))
        .padding(.top, 8)
        if datos.ventanaAbierta, let cierra = datos.cierraEn {
          Text(cierra, style: .timer).font(.system(size: 22, weight: .bold)).monospacedDigit().foregroundStyle(chipTinta)
        }
        Text("vs S&P esta semana").font(.system(size: 12)).foregroundStyle(suave)
        Spacer(minLength: 0)
        HStack {
          Text(e.puesto.map { "\($0).º" } ?? "–")
          Spacer()
          Text(datos.ventanaAbierta ? (datos.cierraEn.map { "cierran \(formatoCierre.string(from: $0))" } ?? "") : (datos.datoDel.map { "Datos \($0)" } ?? ""))
            .lineLimit(1)
        }
        .font(.system(size: 11)).monospacedDigit().foregroundStyle(suave)
      } else if let datos, datos.sesion {
        Spacer()
        Text("No tienes ninguna estrategia apuntada").font(.system(size: 13, weight: .semibold)).foregroundStyle(tinta)
        Text("Toca para elegir una").font(.system(size: 12)).foregroundStyle(suave)
      } else if datos != nil {
        Spacer()
        Text("Entra en Vennett para ver tu semana").font(.system(size: 13, weight: .semibold)).foregroundStyle(tinta)
        Text("Toca para abrir Vennett").font(.system(size: 12)).foregroundStyle(suave)
      } else {
        Text("–").font(.system(size: 13)).foregroundStyle(suave)
      }
    }
    .widgetURL(rutaFicha(e))
  }
}

struct MiSemanaWidget: Widget {
  let kind = "MiSemana"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: ElegirEstrategia.self, provider: ProveedorMiSemana()) { entrada in
      MiSemanaVista(entrada: entrada)
        .containerBackground(fondoTarjeta, for: .widget)
    }
    .configurationDisplayName("Mi semana")
    .description("Cómo va una de tus estrategias frente al S&P esta semana.")
    .supportedFamilies([.systemSmall])
  }
}

// MARK: - Mis estrategias (mediano)

struct ProveedorEstatico: TimelineProvider {
  func placeholder(in context: Context) -> Entrada { Entrada(date: Date(), datos: nil, estrategiaId: nil) }
  func getSnapshot(in context: Context, completion: @escaping (Entrada) -> Void) {
    completion(Entrada(date: Date(), datos: Instantanea.leer(), estrategiaId: nil))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entrada>) -> Void) {
    let entrada = Entrada(date: Date(), datos: Instantanea.leer(), estrategiaId: nil)
    completion(Timeline(entries: [entrada], policy: .after(Date().addingTimeInterval(30 * 60))))
  }
}

struct MisEstrategiasVista: View {
  let entrada: Entrada

  var body: some View {
    let datos = entrada.datos
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 6) {
        LogoVennett(tamano: 18)
        Text("Mis estrategias").font(.system(size: 13, weight: .semibold)).foregroundStyle(tinta)
        Spacer()
        if let datos, datos.sesion, !datos.estrategias.isEmpty {
          Text(datos.ventanaAbierta ? "Cambios abiertos" : "Cartera fijada")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(datos.ventanaAbierta ? chipTinta : suave)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(datos.ventanaAbierta ? chipFondo : neutroFondo, in: Capsule())
        }
      }
      if let datos, datos.sesion, !datos.estrategias.isEmpty {
        VStack(spacing: 4) {
          ForEach(datos.estrategias.prefix(3)) { e in
            Link(destination: rutaFicha(e)) {
              HStack(spacing: 8) {
                EscudoView(escudo: e.escudo, nombre: e.nombre, tamano: 22)
                Text(e.nombre).font(.system(size: 13, weight: .medium)).foregroundStyle(tinta).lineLimit(1)
                Spacer(minLength: 6)
                if let puesto = e.puesto {
                  Text("\(puesto).º").font(.system(size: 11)).foregroundStyle(suave)
                }
                Pastilla(valor: e.vsSp)
              }
            }
          }
        }
        .padding(.top, 8)
        Spacer(minLength: 0)
        HStack {
          Text("S&P esta semana \(cifra(datos.spSemana))%")
          Spacer()
          Text(datos.datoDel.map { "Datos \($0)" } ?? "")
        }
        .font(.system(size: 11)).foregroundStyle(suave)
      } else if let datos, datos.sesion {
        Spacer()
        Text("Aún no tienes estrategias apuntadas").font(.system(size: 13)).foregroundStyle(suave)
      } else {
        Spacer()
        Text(datos == nil ? "–" : "Entra en Vennett para ver tus estrategias").font(.system(size: 13)).foregroundStyle(suave)
      }
    }
  }
}

struct MisEstrategiasWidget: Widget {
  let kind = "MisEstrategias"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: ProveedorEstatico()) { entrada in
      MisEstrategiasVista(entrada: entrada)
        .containerBackground(fondoTarjeta, for: .widget)
    }
    .configurationDisplayName("Mis estrategias")
    .description("Hasta tres estrategias apuntadas, con su resultado frente al S&P.")
    .supportedFamilies([.systemMedium])
  }
}

// MARK: - Bloqueo (línea, rectangular y redondo)

struct BloqueoVista: View {
  @Environment(\.widgetFamily) private var familia
  let entrada: Entrada

  var body: some View {
    let e = entrada.datos.flatMap { elegida($0, nil) }
    switch familia {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Text(e?.puesto.map { "\($0)" } ?? "–").font(.system(size: 20, weight: .bold))
      }
      .widgetURL(rutaFicha(e))
    case .accessoryRectangular:
      VStack(alignment: .leading) {
        if let e {
          Text(e.nombre).font(.headline).lineLimit(1)
          Text("\(cifra(e.vsSp))pp vs S&P").font(.caption)
        } else {
          Text("Vennett").font(.headline)
          Text("Sin estrategias apuntadas").font(.caption)
        }
      }
      .widgetURL(rutaFicha(e))
    default:
      if let e {
        Text("\(e.nombre) \(cifra(e.vsSp))pp")
      } else {
        Text("Vennett")
      }
    }
  }
}

struct BloqueoWidget: Widget {
  let kind = "Bloqueo"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: ProveedorEstatico()) { entrada in
      BloqueoVista(entrada: entrada)
    }
    .configurationDisplayName("Bloqueo")
    .description("Tu estrategia en la pantalla de bloqueo.")
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct VennettWidgetsBundle: WidgetBundle {
  var body: some Widget {
    MiSemanaWidget()
    MisEstrategiasWidget()
    BloqueoWidget()
  }
}
