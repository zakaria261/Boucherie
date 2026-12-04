"use client";
// Offres par e-mail côté site : choix dans les formulaires de commande,
// inscription (avec confirmation par e-mail) et désinscription.
import { useState } from "react";
import { Check, Mail } from "lucide-react";

/**
 * Sous le champ e-mail des commandes : le client est prévenu et peut refuser
 * (exception « client » de la CNIL). Case décochée par défaut.
 */
export function OffersChoice({ email, refused, onChange }: { email: string; refused: boolean; onChange: (refused: boolean) => void }) {
  if (!email.trim()) return null;
  return (
    <div className="offers-choice">
      <p>Vous recevrez aussi nos offres et nouveautés à cette adresse. Désinscription en un clic dans chaque e-mail.</p>
      <label className="check-row">
        <input type="checkbox" checked={refused} onChange={(e) => onChange(e.target.checked)} />
        Non merci, je ne veux pas recevoir les offres
      </label>
    </div>
  );
}

/** Formulaire « Recevez nos offres » (page /offres et pied de page). */
export function OffersSignup({ compact = false }: { compact?: boolean }) {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Vérifiez l’adresse e-mail.");
    setState("busy");
    try {
      const response = await fetch("/api/offres", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), firstName: firstName.trim() }),
      });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error);
      setState("done");
    } catch (e) {
      setError((e as Error).message || "Une erreur est survenue. Réessayez.");
      setState("idle");
    }
  }

  if (state === "done")
    return (
      <p className={`offers-done ${compact ? "compact" : ""}`} role="status">
        <Check size={18} aria-hidden="true" /> Presque fini : cliquez sur le lien que nous venons de vous envoyer par
        e-mail pour confirmer.
      </p>
    );
  return (
    <form className={`offers-form ${compact ? "compact" : ""}`} onSubmit={submit} noValidate>
      {!compact && (
        <label>
          Prénom <small>(facultatif)</small>
          <input autoComplete="given-name" maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </label>
      )}
      <label>
        {compact ? <span className="sr-only">Votre adresse pour les offres</span> : "E-mail"}
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={150}
          placeholder={compact ? "Votre e-mail" : undefined}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(error)}
        />
      </label>
      <button type="submit" className="button primary" disabled={state === "busy"}>
        <Mail size={18} aria-hidden="true" /> {state === "busy" ? "Envoi…" : "Recevoir les offres"}
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Page de désinscription : un bouton, et c'est fini. */
export function UnsubscribeButton({ query }: { query: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  async function go() {
    setState("busy");
    try {
      const response = await fetch(`/api/offres/desinscription?${query}`, { method: "POST" });
      setState(response.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }
  if (state === "done")
    return (
      <p className="offers-done" role="status">
        <Check size={18} aria-hidden="true" /> C’est fait : vous ne recevrez plus nos offres par e-mail. Les e-mails de
        suivi de vos commandes continuent normalement.
      </p>
    );
  return (
    <>
      <button type="button" className="button primary" onClick={go} disabled={state === "busy"}>
        {state === "busy" ? "Un instant…" : "Me désinscrire"}
      </button>
      {state === "error" && (
        <p className="form-error" role="alert">
          Ce lien n’est pas valide. Écrivez-nous et nous vous désinscrirons.
        </p>
      )}
    </>
  );
}
