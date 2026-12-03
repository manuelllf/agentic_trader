import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode; alFallar: (reintentar: () => void) => ReactNode };
type Estado = { fallo: boolean };

/** Si algo se rompe al pintar, se enseña la pantalla de error en vez de cerrar la app. */
export class LimiteErrores extends Component<Props, Estado> {
  state: Estado = { fallo: false };

  static getDerivedStateFromError(): Estado {
    return { fallo: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Aquí irá el envío a /liga/errores (F10). Por ahora queda en la consola de desarrollo.
    console.error("Error al pintar", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.fallo) return this.props.alFallar(() => this.setState({ fallo: false }));
    return this.props.children;
  }
}
