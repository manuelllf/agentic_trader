# Vennett

**Estrategias de inversión en papel contra el mercado.** Convierte una tesis de inversión en reglas explícitas, pruébala cada semana frente al S&P 500 y compite con tus amigos. Sin dinero real y sin recomendaciones de compra o venta.

**Entra en <https://vennett.app>** · Gratis · Web, iOS y Android · Español e inglés

Si quieres usarla, sigue la sección [Empezar](#empezar).

## Empezar

1. **Crea una cuenta.** Con contraseña, con Google, con Apple (iOS) o con un enlace al correo. Confirma el correo para activarla.
2. **Escribe la idea de tu estrategia en una frase, o parte de un estilo.** Vennett la convierte en reglas explícitas y te enseña la estrategia entera en una pantalla: qué empresas cumplen, la frase con sus reglas, cómo se forma la cartera y cómo queda frente al mercado. Toca cualquier regla para ajustarla.
3. **Mira la cartera de hoy.** Ves qué empresas entrarían y cuánto pesaría cada una. Cada semana es una jornada: tu cartera se fija el viernes al cierre y compite desde el lunes. La cartera nueva del mes sale del escaneo del último día de bolsa y entra el lunes siguiente.

Después, invita a tus amigos: crea una liga privada y comparte el código. Veréis la clasificación de todos.

## Qué ofrece

- **Compite cada semana contra el mercado.** Cada jornada compara la rentabilidad con dividendos de tu cartera con la del S&P 500 en la misma ventana.
- **Hasta 10 estrategias activas.** Prueba ideas distintas a la vez.
- **Ligas privadas con tus amigos, hasta 250 personas.** Creas una liga, compartes el código y cada uno entra con una de sus estrategias, que queda fija. Veis quién va por delante en cada jornada y en la temporada, frente al índice.
- **Ficha completa y tarjeta para compartir.** Cartera con el peso y la evolución de cada empresa, metodología con sus reglas, resultados (curva frente al S&P 500, caída máxima, volatilidad, Sharpe, Sortino y cada jornada) y tarjeta visual descargable en PNG (temas petróleo y papel, semana o temporada).
- **Clasificación en directo.** La semana en curso se ve como provisional. Los resultados oficiales se fijan al cerrar cada jornada y no cambian después.
- **App nativa para iOS y Android.** Navegación nativa, widgets en pantalla de inicio y bloqueo, avisos push y el mismo catálogo y reglas que la web.
- **Acertijo diario.** Un críptico de palabras cada mañana en la web, en español e inglés, sin cuenta y con boletín propio.
- **Calculadoras gratuitas.** Interés compuesto, ahorro mensual, FIRE, comisiones de fondos, rentabilidad anualizada y comparador de activos frente al S&P 500, en español e inglés, con fórmulas visibles y tarjeta descargable en PNG.
- **Screener de acciones.** Listas públicas por criterio (sector, PER, rentabilidad, caja o las mejores y peores del S&P 500) sobre la foto mensual del universo, sin cuenta.
- **Guías y Boletín.** Guías cortas en Aprender sobre cómo funciona una empresa y cómo se construye una estrategia, y el Boletín (`/blog`) en español e inglés con suscripción opcional de doble confirmación.
- **Avisos y resumen.** Notificaciones en el móvil cuando empieza la jornada y una hora antes de cerrar cambios, y un resumen por correo cada sábado, con baja en un clic.
- **Tu asistente de IA, conectado por MCP.** Lee tus estrategias y resultados desde Claude, ChatGPT, Mistral Vibe o Perplexity, crea borradores solo si le das permiso y lo desconectas cuando quieras desde Cuenta, en la web y en la app.
- **Seguimiento de tu cartera real.** Apunta tus compras, ventas y dividendos en carteras propias y listas de vigilancia, impórtalos desde un CSV o un Excel y compara tu curva con el S&P 500 y con tu estrategia, por ahora en la web. Privado: no puntúa en ninguna liga ni se publica.

## Cómo se compara

Cada jornada se compara la rentabilidad con dividendos de tu cartera con la del S&P 500 en la misma ventana. La clasificación ordena por rentabilidad acumulada.

Alpha, Omega y Lambda, las tres estrategias de referencia de Vennett, compiten cada jornada contra el mismo índice para ofrecer una referencia en la tabla.

## Por dentro

Un motor de análisis puntúa miles de acciones cotizadas en EE. UU. (ADRs incluidos) en cada escaneo mensual, con cuatro notas cerradas: fundamentales, valoración, riesgo de financiación y catalizador próximo. Un modelo de lenguaje pone esas notas. La selección posterior es aritmética y reproducible: orden, filtros, tope por sector y pesos son código sobre una foto mensual del universo (5.692 empresas en la del 30 de noviembre de 2026), igual para todas las estrategias.

Todo el dinero (tamaños, caja, rentabilidad) lo calcula el código con aritmética decimal exacta. El modelo nunca toca cifras de dinero.

## Seguridad y privacidad

- Las cuentas entran con contraseña, con Google, con Apple (iOS) o con un enlace al correo. La recuperación también llega por correo.
- Las salas de administración solo abren con una cuenta de administrador y verificación en dos pasos (TOTP).
- Cada petición actúa como su usuario en Postgres: las políticas de seguridad a nivel de fila (RLS) se aplican por rol y están probadas con identidades reales.
- Verificación antibots (Cloudflare Turnstile) en el alta, la recuperación y el boletín.
- Los datos de cuentas y de la liga viven en una base de datos de la Unión Europea (Supabase, eu-west-1).
- Al crear la cuenta guardamos su origen una sola vez (plataforma, idioma, primera página y, si vienen, referente y parámetros utm). En la web esa captura va en memoria, sin cookies, y si falta la cuenta entra igual.
- La tabla completa de cookies y de almacenamiento del navegador está en `/legal/cookies`, en la web y en la app.

## Stack

| Área | Tecnología |
|---|---|
| Monorepo | npm workspaces (`frontend/`, `mobile/`, `packages/*`) · Node 26 |
| Paquetes compartidos | `@vennett/textos` (i18n ES/EN) · `@vennett/tokens` · `@vennett/liga-dominio` · `@vennett/liga-contrato` (OpenAPI) |
| Web | Next.js 16.5 · React 19 · TypeScript · next-intl · Tailwind v4 · PWA |
| App nativa | Expo 58 · React Native 0.88 · Expo Router · TanStack Query · WidgetKit (iOS) · Glance (Android) |
| Backend | Python 3.12 · FastAPI · SQLAlchemy 2 · Pydantic v2 · APScheduler |
| Base de datos | Postgres (Supabase) con seguridad a nivel de fila (RLS) |
| Base de datos analítica | DuckDB, copia columnar de solo lectura sincronizada desde Postgres |
| Cuentas | Supabase Auth (JWT verificado por JWKS, TOTP, Google, Apple) |
| Correo | Resend |
| Datos | yfinance · screener público de NASDAQ · Google News RSS · Wikipedia y GDELT |
| Modelos de lenguaje | DeepSeek, Jev (TypeSafe AI) y Qwen, con capa de proveedor intercambiable |
| Despliegue | Railway (backend y servicio del agente) · Vercel (web) · EAS (iOS y Android) |

## Aviso

Proyecto personal. Vennett no es asesoramiento financiero, no gestiona dinero real y sus simulaciones no incluyen todas las comisiones ni impuestos.

## Licencia

Código propietario, todos los derechos reservados (ver [LICENSE](LICENSE)). Ver el repositorio no otorga ningún permiso de uso, copia o distribución.
