import Image from "next/image";
import type { ReactNode } from "react";
import { CatalogBrowser } from "./catalog-browser";
import { referenceDate, trips } from "./sample-catalog";
import "./catalog.css";

export function Catalog({ chat }: { chat?: ReactNode }) {
  return (
    <div className="catalog">
      <header className="catalog-header">
        <div className="catalog-width catalog-header-inner">
          <div className="catalog-identity">
            <span className="catalog-brand">WeRoad</span>
            <span className="catalog-product">Trip finder</span>
          </div>
          {chat}
        </div>
      </header>
      <main className="catalog-width catalog-main">
        <section className="catalog-hero" aria-labelledby="catalog-title">
          <Image
            src="/krabi-coast.webp"
            alt=""
            fill
            sizes="(max-width: 1280px) 100vw, 1200px"
            preload
          />
          <div className="catalog-hero-copy">
            <h1 id="catalog-title">Find your next group trip</h1>
            <p>Explore destinations and find a departure with room for everyone.</p>
          </div>
        </section>
        <CatalogBrowser trips={trips} initialDate={referenceDate} />
      </main>
    </div>
  );
}
