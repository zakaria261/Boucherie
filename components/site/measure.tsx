"use client";
// Mesure d'audience anonyme du site (voir lib/server/analytics.ts) : page vue,
// présence toutes les minutes tant que la page est affichée, clics sur les
// liens de contact et contenu du panier (nombre d'articles et montant).
// Rien n'est déposé sur l'appareil pour la mesure ; seul le refus du visiteur
// est gardé sur son navigateur.
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { contactKind } from "@/lib/analytics";

const OPT_OUT_KEY = "faubourg-mesure";
const PING_MS = 60_000;
/** Sans geste depuis 30 minutes, la page est considérée comme oubliée. */
const IDLE_MS = 30 * 60_000;

function allowed() {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return false;
    return localStorage.getItem(OPT_OUT_KEY) !== "non";
  } catch {
    return false;
  }
}

function send(payload: Record<string, unknown>) {
  if (!allowed()) return;
  fetch("/api/mesure", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

// La provenance ne se lit qu'à l'arrivée sur le site.
let arrival = true;

export function SiteMeasure({ ready, items, value }: { ready: boolean; items: number; value: number }) {
  const pathname = usePathname();
  const cart = useRef({ items, value });
  const active = useRef(0);

  useEffect(() => {
    cart.current = { items, value };
  }, [items, value]);

  // Page vue (une fois le panier relu, pour envoyer son vrai contenu).
  useEffect(() => {
    if (!ready) return;
    active.current = Date.now();
    const first = arrival;
    arrival = false;
    send({
      t: "vue",
      path: pathname,
      ref: first ? document.referrer : "",
      utm: first ? new URLSearchParams(location.search).get("utm_source") || "" : "",
      ...cart.current,
    });
  }, [pathname, ready]);

  // Panier modifié : signalé après un court délai (plusieurs ajouts d'affilée = un envoi).
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const key = `${items}:${value}`;
    if (sent.current === null) {
      sent.current = key;
      return;
    }
    if (sent.current === key) return;
    const timer = setTimeout(() => {
      sent.current = key;
      send({ t: "ping", ...cart.current });
    }, 2000);
    return () => clearTimeout(timer);
  }, [items, value, ready]);

  // Présence : toutes les minutes tant que la page est affichée et utilisée.
  useEffect(() => {
    if (!ready) return;
    const touch = () => (active.current = Date.now());
    const ping = () => {
      if (document.visibilityState === "visible" && Date.now() - active.current < IDLE_MS)
        send({ t: "ping", ...cart.current });
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      touch();
      ping();
    };
    // Clic sur un lien de contact (appel, itinéraire, WhatsApp, e-mail, réseaux).
    const onClick = (event: MouseEvent) => {
      touch();
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const kind = link && contactKind(link.getAttribute("href") || "");
      if (kind) send({ t: "clic", kind, path: location.pathname, ...cart.current });
    };
    const timer = setInterval(ping, PING_MS);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", onClick, true);
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("keydown", touch);
    window.addEventListener("scroll", touch, { passive: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("scroll", touch);
    };
  }, [ready]);

  return null;
}

/** Bouton de la page Informations : refuser (ou accepter de nouveau) la mesure d'audience. */
export function MeasureChoice() {
  const [state, setState] = useState<"oui" | "non" | "navigateur" | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return setState("navigateur");
    try {
      setState(localStorage.getItem(OPT_OUT_KEY) === "non" ? "non" : "oui");
    } catch {
      setState("non");
    }
  }, []);
  if (!state) return null;
  if (state === "navigateur")
    return (
      <p className="measure-choice" role="status">
        Votre navigateur demande à ne pas être suivi : vos visites ne sont pas comptées.
      </p>
    );
  const toggle = () => {
    const next = state === "oui" ? "non" : "oui";
    try {
      if (next === "non") localStorage.setItem(OPT_OUT_KEY, "non");
      else localStorage.removeItem(OPT_OUT_KEY);
    } catch {}
    setState(next);
  };
  return (
    <p className="measure-choice">
      <span role="status">
        {state === "oui" ? "Vos visites sont comptées de façon anonyme." : "Vos visites ne sont plus comptées sur ce navigateur."}
      </span>{" "}
      <button type="button" className="link-button" onClick={toggle}>
        {state === "oui" ? "Ne pas être compté" : "Accepter de nouveau la mesure"}
      </button>
    </p>
  );
}
