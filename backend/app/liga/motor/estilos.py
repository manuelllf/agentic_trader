"""Recetas de partida y pesos del constructor."""

from dataclasses import dataclass

from app.liga.motor.seleccion import PESOS, Receta

# Pesos de partida del constructor al escribir a mano (no son los estilos: son combinaciones
# rápidas de las cuatro notas, con la quinta a cero al aplicarlas).
PRESETS = {clave: dict(zip(PESOS, (*valores, 0), strict=True))
           for clave, valores in {
               "equilibrado": (25, 25, 25, 25), "negocio": (40, 20, 20, 20),
               "precio": (20, 40, 20, 20), "solidez": (20, 20, 40, 20),
           }.items()}


@dataclass(frozen=True)
class Estilo:
    clave: str
    reglas: tuple[tuple[str, dict], ...]
    # Pesos propios del estilo (negocio, precio, deuda, pronto; la pregunta va a 0): la
    # Opción A aprobada, sin ceros y con tope de 2 por sector para que los estilos no repitan
    # la misma cartera. Una estrategia ya creada guarda su receta y no cambia con esto.
    pesos: tuple[int, int, int, int]

    def receta(self) -> Receta:
        return Receta(reglas=[{"clave": c, "params": dict(p)} for c, p in self.reglas],
                      pesos=dict(zip(PESOS, (*self.pesos, 0), strict=True)), n_empresas=5,
                      reparto="igual", max_por_sector=2)


ESTILOS = {e.clave: e for e in (
    Estilo("calidad", (("rentables", {"roe_pct": 15}), ("margen", {"margen_pct": 15}),
                      ("barata", {"per": 25})), (50, 20, 20, 10)),
    Estilo("maduros", (("tamano", {"desde": 10000, "hasta": 5000000}), ("fcf", {"p": 4}),
                      ("payout", {"p": 80}), ("beta", {"p": 1}),
                      ("margen", {"margen_pct": 15}), ("dividendo", {"dividendo_pct": 1})),
           (30, 30, 30, 10)),
    Estilo("dividendo", (("dividendo", {"dividendo_pct": 3}), ("payout", {"p": 70}),
                        ("deuda", {"anios": 2}),
                        ("tamano", {"desde": 300, "hasta": 5000000})), (15, 25, 50, 10)),
    Estilo("crecimiento", (("crecen", {"crecimiento_pct": 15}),
                          ("margen", {"margen_pct": 10})), (50, 10, 10, 30)),
    Estilo("balance", (("caja_neta", {}), ("rentables", {"roe_pct": 10}),
                      ("liquidez_corriente", {"p": 1.5})), (10, 25, 50, 15)),
    Estilo("castigadas", (("castigadas_pct", {"p": 30}), ("barata", {"per": 15}),
                         ("fcf", {"p": 0})), (10, 50, 25, 15)),
    Estilo("pequenas", (("tamano", {"desde": 300, "hasta": 2000}),
                       ("margen", {"margen_pct": 15}), ("deuda", {"anios": 2})),
             (40, 25, 20, 15)),
    Estilo("defensivas", (("solo_sectores", {"sectores": ["Consumer Defensive", "Healthcare",
                                                         "Utilities"]}),
                         ("beta", {"p": 0.8}), ("dividendo", {"dividendo_pct": 1}),
                         ("rentables", {"roe_pct": 10}), ("deuda", {"anios": 5}),
                         ("tamano", {"desde": 10000, "hasta": 5000000})), (35, 20, 35, 10)),
)}

# Las apps ya instaladas no traen los textos de estos estilos: solo salen si el cliente los pide.
ESTILOS_NUEVOS = frozenset({"defensivas"})
