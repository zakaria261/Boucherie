import { Fragment } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ClipboardList, MapPin, Phone } from "lucide-react";
import {
  getPublicPosts,
  getPublicProducts,
  getRecipes,
  getSettings,
} from "@/lib/server/db";
import { getHome, shopState } from "@/lib/server/home";
import { block, siteCards } from "@/lib/home-content";
import { directionsUrl, reviewUrl, siteUrl, telHref } from "@/lib/site";
import { scheduleLines } from "@/lib/pickup";
import { Photo } from "@/components/site/photo";
import { ProductCard } from "@/components/site/product-card";
import { PostCard } from "@/components/site/post-card";
import { SocialTiles } from "@/components/site/social-links";
import { HeroSlider, ProductTabs, Rail } from "@/components/site/home";

export default async function Home() {
  const settings = await getSettings();
  const products = await getPublicProducts();
  const promos = products.filter((p) => p.promo && p.available);
  const today = products.filter(
    (p) => p.readyToday && p.available && (p.stock === null || p.stock > 0),
  );
  const featured = products.filter((p) => p.featured).slice(0, 12);
  const recipes = (await getRecipes()).slice(0, 3);
  // Actualités : celles mises en avant d'abord, depuis l'application.
  const posts = (await getPublicPosts())
    .sort((a, b) => Number(b.featured) - Number(a.featured))
    .slice(0, 3);
  const home = await getHome();
  const shop = await shopState();
  const slides = siteCards(home.slides, shop);
  const specialties = siteCards(home.specialties, shop);
  const trade = ["metier-1", "metier-2", "metier-3"].map((id) => block(home, id));
  const guide = block(home, "guide");
  const tile = {
    recipes: block(home, "recettes"),
    pickup: block(home, "retrait"),
    pro: block(home, "professionnels"),
  };
  const grill = products.filter((p) => p.grill && p.available).slice(0, 12);

  const tabs = [
    { id: "promos", label: "Promotions du boucher", href: "/promotions", products: promos.slice(0, 12) },
    { id: "choix", label: "Le choix du boucher", href: "/boutique", products: featured },
    { id: "jour", label: "Prêt aujourd’hui", href: "/boutique", products: today.slice(0, 12) },
  ].filter((t) => t.products.length);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ButcherShop",
    name: settings.name,
    image: `${siteUrl}${settings.hero}`,
    logo: `${siteUrl}${settings.logo}`,
    url: siteUrl,
    telephone: settings.phone || undefined,
    email: settings.email,
    address: {
      "@type": "PostalAddress",
      streetAddress: "6 rue d’Abbeville",
      postalCode: "80000",
      addressLocality: "Amiens",
      addressCountry: "FR",
    },
    openingHoursSpecification: scheduleLines(settings.pickup).flatMap((line) =>
      (settings.pickup.week.find((d) => d.day === line.day)?.ranges || []).map(
        ([opens, closes]) => ({
          "@type": "OpeningHoursSpecification",
          dayOfWeek: `https://schema.org/${
            [
              "Sunday",
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
            ][line.day]
          }`,
          opens,
          closes,
        }),
      ),
    ),
    foundingDate: "2018",
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <h1 className="sr-only">Boucherie du Faubourg</h1>
      <p className="sr-only">{settings.headline}</p>

      {slides.length > 0 && <HeroSlider slides={slides} />}

      {tabs.length > 0 && (
        <section className="home-section" id="promotions" aria-label="Sélections du boucher">
          <ProductTabs tabs={tabs} />
        </section>
      )}

      <section className="manifesto" aria-label="Notre métier">
        <p>
          {trade.map((t, i) => (
            <Fragment key={t.id}>
              {i > 0 && " "}
              {t.title}{" "}
              <span className="manifesto-img">
                <Photo src={t.image} focus={t.focus} sizes="160px" />
              </span>
            </Fragment>
          ))}
        </p>
        <Link className="button pill dark" href="/notre-maison">
          Notre maison
        </Link>
      </section>

      {posts.length > 0 && (
        <section className="home-section">
          <div className="rail-head">
            <h2 className="home-title">Au comptoir cette semaine</h2>
            <Link className="rail-link" href="/actualites">
              Toutes les actualités
            </Link>
          </div>
          <div className="news-row">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </section>
      )}

      {grill.length > 0 && (
        <section className="home-section">
          <Rail
            label="Pour vos grillades"
            title={<h2 className="home-title">Pour vos grillades</h2>}
            link={{ href: "/barbecue", label: "Voir tout" }}
          >
            {grill.map((p) => (
              <div role="listitem" className="rail-item" key={p.id}>
                <ProductCard product={p} />
              </div>
            ))}
          </Rail>
        </section>
      )}

      {specialties.length > 0 && (
        <section className="home-section">
          <Rail label={block(home, "specialites").title} wide title={<h2 className="home-title">{block(home, "specialites").title}</h2>}>
            {specialties.map((c) => (
              <article role="listitem" className="special-card" key={c.id}>
                <Photo src={c.image} focus={c.focus} sizes="(min-width: 900px) 760px, 90vw" />
                <div className="special-text">
                  {c.kicker && <span className="mono-kicker">{c.kicker}</span>}
                  <h3>{c.title}</h3>
                  {c.text && <p>{c.text}</p>}
                  <Link className="button pill dark" href={c.href}>
                    {c.cta}
                  </Link>
                </div>
              </article>
            ))}
          </Rail>
        </section>
      )}

      <section className="home-section">
        <div className="guide-band">
          <div className="guide-photo">
            <Photo src={guide.image} focus={guide.focus} sizes="(min-width: 900px) 640px, 100vw" />
            <span className="guide-badge">Bœuf · agneau · veau</span>
          </div>
          <div className="guide-text">
            {guide.kicker && <span className="mono-kicker">{guide.kicker}</span>}
            <h2 className="home-title">{guide.title}</h2>
            <p>{guide.text}</p>
            <div className="pill-actions">
              <Link className="button pill dark" href="/morceaux">
                <BookOpen size={17} aria-hidden="true" /> Explorer le guide
              </Link>
              <Link className="button pill" href="/que-cuisiner">
                Que cuisiner ?
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="home-section">
        <div className="answers">
          <div className="answers-intro">
            <h2 className="home-title">On vous répond !</h2>
            <p>Commande, paiement, découpe : l’essentiel en quelques questions. Pour le reste, appelez-nous ou passez au comptoir.</p>
            <div className="pill-actions">
              <Link className="button pill dark" href="/contact#questions">
                Contact et horaires
              </Link>
              {settings.phone && (
                <a className="button pill" href={telHref(settings.phone)}>
                  <Phone size={17} aria-hidden="true" /> {settings.phone}
                </a>
              )}
            </div>
          </div>
          <div className="answers-list">
            {home.faq.map((f) => (
              <details key={f.question}>
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {Object.values(settings.social).some(Boolean) && (
        <section className="home-section">
          <div className="social-band">
            <div>
              <h2 className="home-title">Suivez le Faubourg</h2>
              <p>Arrivages, promotions et coulisses de la boucherie, chaque semaine.</p>
              <a className="button pill review-link" href={reviewUrl(settings)} target="_blank" rel="noreferrer">
                ★ Laisser un avis Google
              </a>
            </div>
            <SocialTiles links={settings.social} />
          </div>
        </section>
      )}

      <section className="home-section">
        <div className="tiles">
          <Link className="tile" href="/recettes">
            <Photo src={tile.recipes.image || recipes[0]?.image || "/images/gigot.jpg"} focus={tile.recipes.focus} sizes="(min-width: 900px) 420px, 100vw" />
            <span className="tile-body">
              <strong>{tile.recipes.title}</strong>
              <small>{tile.recipes.text || (recipes.length ? `${recipes[0].title} et nos autres recettes` : "Nos recettes, pas à pas")}</small>
              <span className="button pill">Je découvre</span>
            </span>
          </Link>
          <a className="tile" href={directionsUrl(settings.address)} target="_blank" rel="noreferrer">
            <Photo src={tile.pickup.image} focus={tile.pickup.focus} sizes="(min-width: 900px) 420px, 100vw" />
            <span className="tile-body">
              <strong>{tile.pickup.title}</strong>
              <small>{tile.pickup.text || settings.address}</small>
              <span className="button pill">
                <MapPin size={16} aria-hidden="true" /> Itinéraire
              </span>
            </span>
          </a>
          <Link className="tile" href="/professionnels">
            <Photo src={tile.pro.image} focus={tile.pro.focus} sizes="(min-width: 900px) 420px, 100vw" />
            <span className="tile-body">
              <strong>{tile.pro.title}</strong>
              <small>{tile.pro.text}</small>
              <span className="button pill">
                <ClipboardList size={16} aria-hidden="true" /> Espace pro
              </span>
            </span>
          </Link>
        </div>
      </section>
    </>
  );
}
