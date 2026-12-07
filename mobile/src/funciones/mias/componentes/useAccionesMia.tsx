import { Alert } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import {
  useApuntar,
  useBorrarEstrategia,
  useCadaDia1,
  useDesapuntar,
} from "@/compartido/liga/estrategias";
import { useToast } from "@/compartido/toast/ProveedorToast";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import { useBorrarBorradorNueva } from "../consultas/borradorNueva";
import type { ElementoMias } from "../modelo/tipos";

const ICONOS = {
  ventana: ["M7 7h11l-3-3", "M17 17H6l3 3"],
  apuntar: ["M12 8v8M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"],
  quitar: ["M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"],
  editar: ["M4 20h4L19 9l-4-4L4 16v4Z", "m13.5 6.5 4 4"],
  ciclo: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"],
  borrar: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
} as const;

function icono(trazos: readonly string[]) {
  return function IconoMenu(tinta: string) {
    return (
      <Svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke={tinta}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {trazos.map((d) => (
          <Path key={d} d={d} />
        ))}
      </Svg>
    );
  };
}

/** Construye las acciones del menú de tres puntos y los avisos con deshacer de cada estrategia. */
export function useAccionesMia(
  elemento: ElementoMias,
  conVentana: boolean,
  alApuntarExito?: (id: string) => void,
) {
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const apuntar = useApuntar();
  const desapuntar = useDesapuntar();
  const cadaDia1 = useCadaDia1();
  const borrar = useBorrarEstrategia();
  const borrarNueva = useBorrarBorradorNueva();

  const fallo = () => aviso.mostrar({ texto: t("system_operation_failed") });
  const otroCiclo = elemento.cadaDia1 === "revisar" ? "mantener" : "revisar";

  const ejecutarApuntar = () => {
    if (elemento.esNueva) return;
    apuntar.mutate(elemento.id, {
      onSuccess: () => {
        alApuntarExito?.(elemento.id);
        aviso.mostrar({
          texto: t("mias_toast_entra", { nombre: elemento.nombre }),
          deshacer: () => {
            desapuntar.mutate(elemento.id, { onError: fallo });
          },
        });
      },
      onError: fallo,
    });
  };

  const ejecutarQuitar = () => {
    if (elemento.esNueva) return;
    desapuntar.mutate(elemento.id, {
      onSuccess: () => {
        aviso.mostrar({
          texto: t("mias_toast_sale", { nombre: elemento.nombre }),
          deshacer: () => {
            apuntar.mutate(elemento.id, { onError: fallo });
          },
        });
      },
      onError: fallo,
    });
  };

  const confirmarBorrar = () => {
    Alert.alert(
      t("mias_borrar_t", { nombre: elemento.nombre }),
      t("mias_borrar_d"),
      [
        { text: t("app_mias_menu_cancelar"), style: "cancel" },
        {
          text: t("mias_menu_borrar"),
          style: "destructive",
          onPress: () => {
            if (elemento.esNueva) {
              borrarNueva.mutate(elemento.revisionBorrador ?? 0, {
                onSuccess: () => aviso.mostrar({ texto: t("mias_toast_borrada") }),
                onError: fallo,
              });
              return;
            }
            borrar.mutate(elemento.id, {
              onSuccess: () => aviso.mostrar({ texto: t("mias_toast_borrada") }),
              onError: fallo,
            });
          },
        },
      ],
    );
  };

  const irEditar = () => {
    if (elemento.esNueva) {
      router.push("/(pestanas)/crear");
    } else {
      router.push(`/editar/${elemento.id}`);
    }
  };

  const acciones: AccionHoja[] = [
    ...(elemento.estado === "lista"
      ? [{ texto: t("mias_menu_apuntar"), icono: icono(ICONOS.apuntar), onPress: ejecutarApuntar }]
      : []),
    ...(elemento.estado === "prox"
      ? [{ texto: t("mias_menu_quitar"), icono: icono(ICONOS.quitar), onPress: ejecutarQuitar }]
      : []),
    ...(conVentana && !elemento.esNueva
      ? [{ texto: t("mias_menu_ventana"), icono: icono(ICONOS.ventana), onPress: () => router.push(`/ventana/${elemento.id}`) }]
      : []),
    {
      texto: t(elemento.estado === "borr" ? "mias_menu_seguir" : "mias_menu_editar"),
      icono: icono(ICONOS.editar),
      onPress: irEditar,
    },
    ...(!elemento.esNueva
      ? [
          {
            texto: t(otroCiclo === "mantener" ? "mias_menu_mantener" : "mias_menu_revisar"),
            icono: icono(ICONOS.ciclo),
            onPress: () =>
              cadaDia1.mutate(
                { id: elemento.id, opcion: otroCiclo },
                {
                  onSuccess: () =>
                    aviso.mostrar({
                      texto: t(otroCiclo === "revisar" ? "mias_toast_revisar" : "mias_toast_mantener"),
                    }),
                  onError: fallo,
                },
              ),
          },
        ]
      : []),
    {
      texto: t("mias_menu_borrar"),
      destructiva: true,
      icono: icono(ICONOS.borrar),
      onPress: confirmarBorrar,
    },
  ];

  return { acciones, ejecutarApuntar, irEditar };
}
