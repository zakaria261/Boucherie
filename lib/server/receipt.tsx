// Reçu de commande en image (PNG), pensé pour WhatsApp : il s'affiche dans la
// conversation et se lit d'un coup d'œil, au comptoir comme chez le client.
// Généré avec next/og (Satori) : uniquement du flexbox et des styles en ligne.
import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";
import { amountLabel, freeQuantity, orderTotal, weightLabel } from "../requests";
import { formatTime, longDate, money, portionLabel } from "../shop";
import { siteUrl } from "../site";
import { isFree, origins, type Order, type OrderStatus, type Settings } from "../types";

const WIDTH = 1080;

// Chemins écrits en toutes lettres : le bundler doit pouvoir suivre chaque fichier.
const fontFiles = [
  [400, new URL("./fonts/archivo-400.ttf", import.meta.url)],
  [600, new URL("./fonts/archivo-600.ttf", import.meta.url)],
  [800, new URL("./fonts/archivo-800.ttf", import.meta.url)],
] as const;
const fonts = Promise.all(
  fontFiles.map(async ([weight, url]) => {
    const bytes = await readFile(url);
    return {
      name: "Archivo",
      // Copie exacte des octets (un Buffer peut partager une zone mémoire plus grande).
      data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      weight,
      style: "normal" as const,
    };
  }),
);

const tones: Record<OrderStatus, { bg: string; fg: string; label: string }> = {
  "Demande reçue": { bg: "#fff1e0", fg: "#a35200", label: "Demande reçue" },
  "En attente de validation": { bg: "#fff6d6", fg: "#8a6300", label: "En attente de validation" },
  Acceptée: { bg: "#e3efff", fg: "#0b5bd3", label: "Commande confirmée" },
  "En préparation": { bg: "#ecebff", fg: "#4a43c9", label: "En préparation" },
  Prête: { bg: "#e2f6e8", fg: "#17803d", label: "Prête à retirer" },
  Retirée: { bg: "#eeece9", fg: "#3f3c39", label: "Retirée · merci !" },
  Annulée: { bg: "#fde8e7", fg: "#b81d24", label: "Commande annulée" },
};

/** Logo en data URI (ou rien si indisponible). */
async function logoData(settings: Settings) {
  try {
    const url = settings.logo.startsWith("http") ? settings.logo : `${siteUrl}${settings.logo}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return "";
    const type = response.headers.get("content-type") || "image/png";
    return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  } catch {
    return "";
  }
}

const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

/** Lignes du reçu : désignation, détail, montant (final si pesé). */
function lines(order: Order) {
  return order.items.map((item) => {
    const details: string[] = [];
    let quantity: string;
    if (isFree(item)) {
      quantity = freeQuantity(item.quantity, item.unit);
      if (item.cut) details.push(`Découpe : ${item.cut}`);
      if (item.note) details.push(item.note);
    } else {
      quantity = `${item.quantity > 1 ? `${item.quantity} × ` : ""}${portionLabel(item.unit, item.grams)}`;
      if (item.options.length) details.push(item.options.join(" · "));
    }
    if (item.preparedWeight) details.push(`Pesé : ${weightLabel(item.preparedWeight)}`);
    if (item.substitution) details.push(`Remplacé par : ${item.substitution}`);
    const amount = item.finalPrice ?? item.total;
    return { name: item.name, quantity, details, amount, final: item.finalPrice !== undefined && item.finalPrice !== null };
  });
}

export async function receiptImage(order: Order, settings: Settings) {
  const rows = lines(order);
  const tone = tones[order.status];
  const total = orderTotal(order.items);
  const allFinal = rows.length > 0 && rows.every((r) => r.final);
  const logo = await logoData(settings);
  const name = order.pro?.company || [order.firstName, order.lastName].filter(Boolean).join(" ") || order.name;
  const pickup = order.date ? `${capital(longDate(order.date))}${order.time ? ` · ${formatTime(order.time)}` : ""}` : "À convenir";
  // Hauteur estimée large : le pied reste collé en bas (marginTop auto).
  const height =
    820 +
    (pickup.length > 22 ? 48 : 0) +
    rows.reduce((h, r) => h + 132 + r.details.length * 36 + (r.name.length > 28 ? 42 : 0), 0) +
    (order.notes ? 160 + Math.floor(order.notes.length / 50) * 34 : 0) +
    (order.paidAmount !== undefined ? 60 : 0);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#f5f4f2", fontFamily: "Archivo", color: "#121212" }}>
        {/* En-tête de la boutique */}
        <div style={{ display: "flex", alignItems: "center", gap: 28, padding: "48px 60px", background: "#121212", color: "#ffffff" }}>
          {logo ? (
            <img src={logo} width={104} height={104} style={{ borderRadius: 52, background: "#ffffff" }} />
          ) : (
            <div style={{ display: "flex" }} />
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: -1 }}>{settings.name}</div>
            <div style={{ fontSize: 26, color: "#cfcac3" }}>{settings.address}</div>
            {settings.phone ? <div style={{ fontSize: 26, color: "#cfcac3" }}>{settings.phone}</div> : <div style={{ display: "flex" }} />}
          </div>
        </div>

        {/* Statut, référence, retrait */}
        <div style={{ display: "flex", flexDirection: "column", padding: "44px 60px 0", gap: 26 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", padding: "14px 28px", borderRadius: 999, background: tone.bg, color: tone.fg, fontSize: 32, fontWeight: 800 }}>
              {tone.label}
            </div>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: "#6e6a65" }}>{order.id}</div>
          </div>
          <div style={{ display: "flex", gap: 20 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "26px 30px", borderRadius: 28, background: "#ffffff", gap: 6 }}>
              <div style={{ fontSize: 22, fontWeight: 600, color: "#6e6a65", letterSpacing: 2 }}>RETRAIT EN BOUTIQUE</div>
              <div style={{ fontSize: 38, fontWeight: 800, letterSpacing: -0.5 }}>{pickup}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "26px 30px", borderRadius: 28, background: "#ffffff", gap: 6 }}>
              <div style={{ fontSize: 22, fontWeight: 600, color: "#6e6a65", letterSpacing: 2 }}>CLIENT</div>
              <div style={{ fontSize: 34, fontWeight: 800 }}>{name}</div>
              <div style={{ fontSize: 26, color: "#3f3c39" }}>{order.origin === "catalogue" ? "Commande en ligne" : origins[order.origin]}</div>
            </div>
          </div>
        </div>

        {/* Articles */}
        <div style={{ display: "flex", flexDirection: "column", margin: "26px 60px 0", padding: "12px 36px", borderRadius: 28, background: "#ffffff" }}>
          {rows.map((r, i) => (
            <div
              key={i}
              style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "24px 0", borderTop: i ? "2px solid #eeece9" : "0px solid #ffffff" }}
            >
              <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 6 }}>
                <div style={{ fontSize: 34, fontWeight: 800 }}>{r.name}</div>
                <div style={{ fontSize: 28, color: "#3f3c39" }}>{r.quantity}</div>
                {r.details.map((d, k) => (
                  <div key={k} style={{ fontSize: 26, color: "#6e6a65" }}>
                    {d}
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", fontSize: 32, fontWeight: 800, color: r.amount === null || r.amount === undefined ? "#a35200" : "#121212" }}>
                {amountLabel(r.amount)}
              </div>
            </div>
          ))}
        </div>

        {order.notes ? (
          <div style={{ display: "flex", flexDirection: "column", margin: "20px 60px 0", padding: "22px 30px", borderRadius: 24, background: "#fff7da", gap: 4 }}>
            <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: 2, color: "#8a6300" }}>INSTRUCTIONS</div>
            <div style={{ fontSize: 28 }}>{order.notes.slice(0, 160)}</div>
          </div>
        ) : (
          <div style={{ display: "flex" }} />
        )}

        {/* Totaux */}
        <div style={{ display: "flex", flexDirection: "column", margin: "26px 60px 0", padding: "30px 36px", borderRadius: 28, background: "#121212", color: "#ffffff", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 32, fontWeight: 600 }}>{allFinal ? "Total" : total === null ? "Total" : "Total estimé"}</div>
            <div style={{ fontSize: 52, fontWeight: 800, letterSpacing: -1 }}>{amountLabel(total)}</div>
          </div>
          {order.paidAmount !== undefined ? (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: "#9be3b1" }}>
              <div>Payé en boutique</div>
              <div style={{ fontWeight: 800 }}>{money(order.paidAmount)}</div>
            </div>
          ) : (
            <div style={{ display: "flex", fontSize: 24, color: "#cfcac3" }}>
              {total === null
                ? "Prix confirmés par la boucherie à la préparation · paiement au retrait"
                : allFinal
                  ? "Montant pesé et confirmé · paiement au retrait"
                  : "Montant final selon le poids préparé · paiement au retrait"}
            </div>
          )}
        </div>

        {/* Pied */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, marginTop: "auto", padding: "36px 60px 44px", color: "#6e6a65" }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: "#121212" }}>Merci pour votre confiance !</div>
          <div style={{ fontSize: 24 }}>{`Suivi en direct : ${siteUrl.replace(/^https?:\/\//, "")}/mes-commandes`}</div>
        </div>
      </div>
    ),
    {
      width: WIDTH,
      height,
      fonts: await fonts,
      headers: { "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename="recu-${order.id}.png"` },
    },
  );
}
