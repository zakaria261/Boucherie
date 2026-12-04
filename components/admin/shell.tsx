"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  CalendarDays,
  CircleEllipsis,
  Megaphone,
  Package,
  ShoppingBag,
  BellRing,
  WifiOff,
} from "lucide-react";
import type { Order, OrderStatus } from "@/lib/types";
import { api, haptic } from "./api";

type OrdersContext = {
  orders: Order[];
  refresh: () => Promise<void>;
  replace: (order: Order) => void;
  /** Retire des commandes de la liste (après suppression définitive). */
  remove: (ids: string[]) => void;
  setStatus: (order: Order, status: OrderStatus, paidAmount?: number) => Promise<Order>;
  offline: boolean;
};
const Orders = createContext<OrdersContext | null>(null);
export function useOrders() {
  const value = useContext(Orders);
  if (!value) throw new Error("Orders unavailable");
  return value;
}

const tabs = [
  { href: "/admin", label: "Aujourd’hui", icon: CalendarDays },
  { href: "/admin/commandes", label: "Commandes", icon: ShoppingBag },
  { href: "/admin/produits", label: "Produits", icon: Package },
  { href: "/admin/publications", label: "Publications", icon: Megaphone },
  { href: "/admin/plus", label: "Plus", icon: CircleEllipsis },
];
const extra: Record<string, string> = {
  "/admin/stock": "/admin/produits",
  "/admin/devis": "/admin/commandes",
  "/admin/clients": "/admin/plus",
  "/admin/fiches-clients": "/admin/plus",
  "/admin/boutique": "/admin/plus",
};

export function AdminShell({
  children,
  initialOrders,
  logo,
}: {
  children: React.ReactNode;
  initialOrders: Order[];
  logo: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [orders, setOrders] = useState(initialOrders);
  const [offline, setOffline] = useState(false);
  const [banner, setBanner] = useState<Order | null>(null);
  const known = useRef(new Set(initialOrders.map((o) => o.id)));
  // Commandes modifiées ici à l'instant : une page préchargée avant
  // l'enregistrement ne doit pas effacer la modification (ligne cochée…).
  const touched = useRef(new Map<string, number>());

  useEffect(() => {
    // Les données du serveur font foi à chaque navigation, sauf pour une
    // commande modifiée dans les 30 dernières secondes.
    const now = Date.now();
    setOrders((list) => {
      const local = new Map(list.map((o) => [o.id, o]));
      return initialOrders.map((o) => {
        const mine = local.get(o.id);
        const at = touched.current.get(o.id);
        return mine && at && now - at < 30_000 && mine.updatedAt >= o.updatedAt ? mine : o;
      });
    });
    initialOrders.forEach((o) => known.current.add(o.id));
  }, [initialOrders]);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/orders", { cache: "no-store" });
      if (response.status === 401) {
        window.location.assign(`/admin/connexion?suite=${encodeURIComponent(location.pathname)}`);
        return;
      }
      if (!response.ok) throw new Error();
      const { orders: next } = (await response.json()) as { orders: Order[] };
      setOffline(false);
      const fresh = next.filter((o) => !known.current.has(o.id));
      next.forEach((o) => known.current.add(o.id));
      setOrders(next);
      if (fresh.length) {
        setBanner(fresh[0]);
        haptic("success");
      }
    } catch {
      setOffline(true);
    }
  }, []);

  // Actualisation fiable : au retour au premier plan, au retour du réseau et
  // toutes les 20 secondes tant que l'application est visible.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(onVisible, 20000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    window.addEventListener("offline", () => setOffline(true));
    // Message du service worker : une notification a été reçue.
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "refresh-orders") void refresh();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [refresh]);

  // Service worker (notifications) et pastille sur l'icône de l'application.
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/admin/sw.js", { scope: "/admin/", updateViaCache: "none" })
        .catch(() => {});
  }, []);
  const waiting = orders.filter((o) => o.status === "Demande reçue" || o.status === "En attente de validation").length;
  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (n: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (waiting) nav.setAppBadge?.(waiting).catch(() => {});
    else nav.clearAppBadge?.().catch(() => {});
  }, [waiting]);

  // Masque la barre d'onglets lorsque le clavier est ouvert (iPhone, Android).
  useEffect(() => {
    const root = document.documentElement;
    const isField = (el: Element | null) =>
      !!el &&
      (el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        (el.tagName === "INPUT" &&
          !["checkbox", "radio", "button", "submit", "file", "range"].includes(
            (el as HTMLInputElement).type,
          )));
    const update = () => {
      const vv = window.visualViewport;
      const keyboard = vv ? window.innerHeight - vv.height - vv.offsetTop : 0;
      root.style.setProperty("--kb", `${Math.max(0, keyboard)}px`);
      root.classList.toggle(
        "kb-open",
        isField(document.activeElement) && matchMedia("(pointer: coarse)").matches,
      );
    };
    const later = () => setTimeout(update, 50);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, []);

  // Comme une app native : thème du système suivi en direct (sauf choix
  // enregistré) et barre d'état de la même couleur que l'écran.
  useEffect(() => {
    const root = document.documentElement;
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const paintStatusBar = () => {
      const color = root.dataset.theme === "dark" ? "#000000" : "#f2f2f7";
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
    };
    const followSystem = () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem("faubourg-theme");
      } catch {}
      if (saved !== "dark" && saved !== "light") root.dataset.theme = scheme.matches ? "dark" : "light";
    };
    paintStatusBar();
    const observer = new MutationObserver(paintStatusBar);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    scheme.addEventListener("change", followSystem);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", followSystem);
    };
  }, []);

  // Pas de zoom : Safari ignore parfois user-scalable=no, on bloque donc
  // aussi le pincement (événements « gesture » de WebKit). Le double tape est
  // neutralisé en CSS (touch-action: manipulation), sans ralentir les boutons.
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const pinch = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    document.addEventListener("gesturestart", stop, { passive: false });
    document.addEventListener("gesturechange", stop, { passive: false });
    document.addEventListener("touchmove", pinch, { passive: false });
    return () => {
      document.removeEventListener("gesturestart", stop);
      document.removeEventListener("gesturechange", stop);
      document.removeEventListener("touchmove", pinch);
    };
  }, []);

  // Retour haptique cohérent sur les actions principales et les filtres.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.(
        ".btn.filled, .btn.destructive, .filter-chips > button, .chip, .nav-text, .sheet-done",
      );
      if (el && !(el as HTMLButtonElement).disabled) haptic();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(timer);
  }, [banner]);

  const replace = useCallback((order: Order) => {
    known.current.add(order.id);
    touched.current.set(order.id, Date.now());
    setOrders((list) =>
      list.some((o) => o.id === order.id)
        ? list.map((o) => (o.id === order.id ? order : o))
        : [order, ...list],
    );
  }, []);
  const remove = useCallback((ids: string[]) => {
    setOrders((list) => list.filter((o) => !ids.includes(o.id)));
  }, []);
  const setStatus = useCallback(
    async (order: Order, status: OrderStatus, paidAmount?: number) => {
      const { order: next } = await api<{ order: Order }>(
        `/api/admin/orders/${order.id}`,
        "PATCH",
        { status, updatedAt: order.updatedAt, paidAmount },
      );
      replace(next);
      router.refresh();
      return next;
    },
    [replace, router],
  );

  const current = (href: string) => {
    const path =
      extra[pathname] ||
      Object.entries(extra).find(([prefix]) => pathname.startsWith(`${prefix}/`))?.[1] ||
      pathname;
    return href === "/admin" ? path === "/admin" : path.startsWith(href);
  };

  return (
    <Orders.Provider value={{ orders, refresh, replace, remove, setStatus, offline }}>
      <div className="app">
        <a className="skip-link" href="#contenu">
          Aller au contenu
        </a>
        <nav className="tabbar" aria-label="Navigation de l’application">
          <div className="sidebar-brand">
            <img src={logo} alt="" width={40} height={40} />
            <span>
              <strong>Faubourg Pro</strong>
              <small>Boucherie du Faubourg</small>
            </span>
          </div>
          {tabs.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="tab"
              aria-current={current(href) ? "page" : undefined}
              onClick={() => haptic()}
            >
              <span className="tab-icon">
                <Icon size={25} strokeWidth={current(href) ? 2.3 : 1.8} />
                {href === "/admin/commandes" && waiting > 0 && (
                  <span className="tab-badge" aria-label={`${waiting} nouvelles`}>
                    {waiting}
                  </span>
                )}
              </span>
              <span className="tab-label">{label}</span>
            </Link>
          ))}
        </nav>
        <main id="contenu" className="screen">
          {offline && (
            <div className="offline" role="status">
              <WifiOff size={16} /> Hors connexion — les données affichées
              peuvent ne pas être à jour.
            </div>
          )}
          {children}
        </main>
        {banner && (
          <Link
            href={`/admin/commandes/${banner.id}`}
            className="order-banner"
            onClick={() => setBanner(null)}
            role="alert"
          >
            <BellRing size={22} />
            <span>
              <strong>{banner.origin === "liste" ? "Nouvelle liste de courses" : banner.customerType === "pro" ? "Nouvelle demande PRO" : "Nouvelle commande"} {banner.id}</strong>
              <small>
                {banner.name} · {banner.items.length} produit
                {banner.items.length > 1 ? "s" : ""}
              </small>
            </span>
          </Link>
        )}
      </div>
    </Orders.Provider>
  );
}
