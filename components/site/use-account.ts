"use client";
import { useEffect, useState } from "react";

/** Coordonnées du client connecté, pour préremplir les formulaires. */
export type AccountContact = { email: string; firstName: string; lastName: string; phone: string };

let pending: Promise<AccountContact | null> | null = null;

/** Oublie le compte mis en cache (connexion, déconnexion, profil modifié). */
export function forgetAccount() {
  pending = null;
}

function load() {
  pending ??= fetch("/api/compte", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((a) =>
      a?.email
        ? {
            email: String(a.email),
            firstName: String(a.profile?.firstName || ""),
            lastName: String(a.profile?.lastName || ""),
            phone: String(a.profile?.phone || ""),
          }
        : null,
    )
    .catch(() => null);
  return pending;
}

/**
 * Client connecté (ou null). Chargé une seule fois par visite : tous les
 * formulaires de commande se préremplissent sans requête supplémentaire.
 */
export function useAccount() {
  const [account, setAccount] = useState<AccountContact | null>(null);
  useEffect(() => {
    let alive = true;
    void load().then((a) => alive && setAccount(a));
    return () => {
      alive = false;
    };
  }, []);
  return account;
}
