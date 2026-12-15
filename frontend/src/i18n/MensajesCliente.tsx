import { getLocale } from "next-intl/server";
import { normalizeLocale } from "./locale";
import { loadMessages, type MessageScope } from "./messages";
import { AmbitoMensajesCliente } from "./Provider";

/** Añade al cliente los mensajes del ámbito de esta sección sin repetir los del shell raíz. */
export async function MensajesCliente({
  ambito,
  children,
}: {
  ambito: MessageScope;
  children: React.ReactNode;
}) {
  const locale = normalizeLocale(await getLocale()) ?? "es";
  const messages = await loadMessages(locale, ambito);
  return (
    <AmbitoMensajesCliente locale={locale} messages={messages}>
      {children}
    </AmbitoMensajesCliente>
  );
}
