// Varias hojas pueden apilarse: solo la ultima en cerrar devuelve el overflow original del body.
let activos = 0;
let previo = "";

/** Bloquea el scroll del fondo por capas y restaura el valor original al cerrar la ultima. */
export function bloquearScrollFondo(): () => void {
  if (typeof document === "undefined") return () => {};
  if (activos === 0) {
    previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  activos += 1;
  let soltado = false;
  return () => {
    if (soltado) return;
    soltado = true;
    activos -= 1;
    if (activos === 0) {
      document.body.style.overflow = previo;
      previo = "";
    }
  };
}
