import Foundation

/// Cajón compartido con la app (App Group). Debe coincidir con grupoApp y claveInstantanea del módulo.
let grupoApp = "group.app.vennett"
let claveInstantanea = "instantanea"

struct EscudoWidget {
  let dibujo: String?
  let color1: String
  let color2: String?
  let iniciales: String?
}

struct EstrategiaWidget: Identifiable {
  let id: String
  let nombre: String
  let escudo: EscudoWidget?
  let vsSp: Double?
  let puesto: Int?
}

/// Lo que deja la app: lo mismo que GET /liga/yo/widget más la marca de sesión.
struct Instantanea {
  let sesion: Bool
  let datoDel: String?
  let ventanaAbierta: Bool
  let cierraEn: Date?
  let spSemana: Double?
  let estrategias: [EstrategiaWidget]

  static func leer() -> Instantanea? {
    guard let almacen = UserDefaults(suiteName: grupoApp) else { return nil }
    guard let texto = almacen.string(forKey: claveInstantanea) else {
      return Instantanea(sesion: false, datoDel: nil, ventanaAbierta: false, cierraEn: nil, spSemana: nil, estrategias: [])
    }
    guard let datos = texto.data(using: .utf8),
          let json = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return nil }
    let ventana = json["ventana"] as? [String: Any]
    let lista = (json["estrategias"] as? [[String: Any]]) ?? []
    let estrategias = lista.compactMap { e -> EstrategiaWidget? in
      guard let id = e["id"] as? String, let nombre = e["nombre"] as? String else { return nil }
      var escudo: EscudoWidget?
      if let s = e["escudo"] as? [String: Any], let color1 = s["color1"] as? String {
        escudo = EscudoWidget(dibujo: s["dibujo"] as? String, color1: color1, color2: s["color2"] as? String, iniciales: s["iniciales"] as? String)
      }
      return EstrategiaWidget(
        id: id,
        nombre: nombre,
        escudo: escudo,
        vsSp: numero(e["vs_sp"]),
        puesto: (e["puesto"] as? NSNumber)?.intValue
      )
    }
    return Instantanea(
      sesion: (json["sesion"] as? Bool) ?? true,
      datoDel: json["dato_del"] as? String,
      ventanaAbierta: (ventana?["abierta"] as? Bool) ?? false,
      cierraEn: fecha(ventana?["cierra_en"] as? String),
      spSemana: numero(json["sp_semana"]),
      estrategias: estrategias
    )
  }
}

/// El servidor manda decimales como texto o como número; aceptamos los dos.
private func numero(_ valor: Any?) -> Double? {
  if let texto = valor as? String { return Double(texto) }
  if let n = valor as? NSNumber { return n.doubleValue }
  return nil
}

private func fecha(_ texto: String?) -> Date? {
  guard let texto else { return nil }
  let formato = ISO8601DateFormatter()
  formato.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return formato.date(from: texto) ?? ISO8601DateFormatter().date(from: texto)
}

private let formatoCifra: NumberFormatter = {
  let f = NumberFormatter()
  f.locale = Locale(identifier: "es_ES")
  f.numberStyle = .decimal
  f.minimumFractionDigits = 1
  f.maximumFractionDigits = 1
  f.positivePrefix = "+"
  return f
}()

/// Solo el número con signo para la cifra grande: «+1,3».
func cifra(_ valor: Double?) -> String {
  guard let valor else { return "–" }
  return formatoCifra.string(from: NSNumber(value: valor)) ?? "–"
}

/// Un porcentaje con signo y una cifra decimal: «+1,3 %».
func porcentaje(_ valor: Double?) -> String {
  guard let valor else { return "–" }
  return cifra(valor) + " %"
}
