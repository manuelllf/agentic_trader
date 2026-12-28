const REPOSO_MS = 140;

export type AlturaPaginador = {
  /** Fija qué página manda en la altura; las demás no ocupan sitio, pero se ven al deslizar. */
  colocar: (el: HTMLElement, pagina: number) => void;
  /** Se llama en cada scroll horizontal: al pararse, manda la página que ha quedado a la vista. */
  mover: (el: HTMLElement) => void;
  soltar: () => void;
};

/** Sin esto el paginador mide lo que su página más larga y las cortas dejan un hueco vacío por el que perderse. */
export function crearAlturaPaginador(): AlturaPaginador {
  let nodo: HTMLElement | null = null;
  let asentada = 0;
  let desfase = 0;
  let moviendo = false;
  let espera: ReturnType<typeof setTimeout> | null = null;

  const marcar = (el: HTMLElement) => {
    [...el.children].forEach((hija, i) => hija.toggleAttribute("data-pagina-aparte", i !== asentada));
  };

  // El hueco visible bajo la cabecera, para que una página vecina más alta no salga cortada al deslizar.
  const medirMinimo = (el: HTMLElement) => {
    const marco = el.closest("main");
    const pie = marco ? parseFloat(getComputedStyle(marco).paddingBottom) || 0 : 0;
    const arriba = Math.ceil(el.getBoundingClientRect().top + window.scrollY);
    el.style.minHeight = `calc(100svh - ${arriba + Math.ceil(pie)}px)`;
  };

  const asentar = (el: HTMLElement) => {
    if (el.clientWidth <= 0) return;
    const pagina = Math.round(el.scrollLeft / el.clientWidth);
    if (Math.abs(el.scrollLeft - pagina * el.clientWidth) > 2) return;
    moviendo = false;
    if (pagina === asentada) return;
    // Se calcula antes de encoger: el navegador recorta el scroll en cuanto cambia la altura.
    const destino = window.scrollY - desfase;
    asentada = pagina;
    marcar(el);
    el.scrollTop = 0;
    if (desfase > 0) window.scrollTo({ top: destino, behavior: "instant" });
  };

  const parar = () => {
    if (espera) clearTimeout(espera);
    espera = null;
  };

  return {
    colocar(el, pagina) {
      if (el !== nodo) {
        nodo = el;
        moviendo = false;
        parar();
      }
      if (!moviendo) asentada = pagina;
      medirMinimo(el);
      marcar(el);
    },
    mover(el) {
      if (!moviendo) {
        moviendo = true;
        // Con la página bajada, las vecinas se alinean con la cabecera: se entra por su principio.
        const cabecera = el.closest("main")?.querySelector("header.cab");
        const limite = Math.max(0, cabecera?.getBoundingClientRect().bottom ?? 0);
        desfase = Math.max(0, Math.round(limite - el.getBoundingClientRect().top));
        el.style.setProperty("--pagina-desfase", `${desfase}px`);
      }
      parar();
      espera = setTimeout(() => asentar(el), REPOSO_MS);
    },
    soltar() {
      parar();
      moviendo = false;
      if (!nodo) return;
      nodo.style.minHeight = "";
      nodo.style.removeProperty("--pagina-desfase");
      [...nodo.children].forEach((hija) => hija.removeAttribute("data-pagina-aparte"));
      nodo = null;
    },
  };
}
