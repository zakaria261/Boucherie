import type { Metadata } from "next";
import { Catalog } from "@/components/site/catalog";
import { Photo } from "@/components/site/photo";
import { block } from "@/lib/home-content";
import { getHome } from "@/lib/server/home";

export const metadata: Metadata = {
  title: "Barbecue",
  description:
    "Brochettes, merguez maison, saucisses et marinades préparées par votre artisan boucher à Amiens.",
  alternates: { canonical: "/barbecue" },
};

export default async function Barbecue() {
  const head = block(await getHome(), "barbecue");
  return (
    <div className="page">
      <header className="page-head with-image">
        <div>
          {head.kicker && <span className="eyebrow">{head.kicker}</span>}
          <h1>{head.title}</h1>
          <p>{head.text}</p>
        </div>
        <Photo src={head.image} focus={head.focus} alt="" sizes="(max-width: 900px) 100vw, 40vw" preload />
      </header>
      <Catalog barbecue base="/barbecue" />
    </div>
  );
}
