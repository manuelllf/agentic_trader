import ExpoModulesCore
import WidgetKit

/// Puente de la app: guarda la instantánea en el App Group y pide a WidgetKit que repinte.
public class VennettWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VennettWidgets")

    Function("guardar") { (json: String?) -> Bool in
      guard let almacen = UserDefaults(suiteName: "group.app.vennett") else { return false }
      if let json {
        almacen.set(json, forKey: "instantanea")
      } else {
        almacen.removeObject(forKey: "instantanea")
      }
      WidgetCenter.shared.reloadAllTimelines()
      return true
    }
  }
}
