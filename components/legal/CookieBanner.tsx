"use client";

import { useEffect, useState } from "react";

/**
 * Bandeau de consentement cookies — conforme CNIL.
 *
 * Règles respectées :
 * - Le refus est aussi simple que l'acceptation (deux boutons au même niveau,
 *   pas de « X » qui ferme implicitement sans refus).
 * - Le choix est stocké durablement (localStorage) et respecté tant qu'il
 *   n'est pas changé (6 mois est la recommandation CNIL).
 * - Rien n'est chargé avant le choix (aucun script tiers, aucune mesure).
 *
 * État actuel du site : seul le panier utilise localStorage, et c'est un
 * cookie « strictement nécessaire » (le panier n'aurait pas de sens sans).
 * Il ne demande donc pas de consentement. Le bandeau est posé en avance
 * pour accueillir, le jour venu, des scripts tiers (analytics, marketing)
 * qui, eux, le demanderont.
 *
 * API pour les scripts tiers : les autres composants peuvent lire
 * `localStorage.getItem(CONSENT_KEY)` pour savoir si l'utilisateur a
 * accepté, et écouter l'évènement "raf-consent-change" pour réagir.
 */

const CONSENT_KEY = "raf-shop:cookie-consent";
const CONSENT_EVENT = "raf-consent-change";

type Consent = "accepte" | "refuse";

function enregistrerChoix(choix: Consent): void {
  try {
    const payload = JSON.stringify({ choix, date: new Date().toISOString() });
    localStorage.setItem(CONSENT_KEY, payload);
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: choix }));
  } catch {
    // localStorage indisponible (navigation privée très stricte, iframe) :
    // on n'enregistre rien, le bandeau se ré-affichera la prochaine fois.
  }
}

export function CookieBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const existant = localStorage.getItem(CONSENT_KEY);
      if (!existant) setVisible(true);
    } catch {
      // En cas de blocage localStorage, on affiche quand même le bandeau.
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const accepter = () => {
    enregistrerChoix("accepte");
    setVisible(false);
  };
  const refuser = () => {
    enregistrerChoix("refuse");
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Consentement aux cookies"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-[90] border-t border-white/10 bg-black/90 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">
          Nous utilisons uniquement les cookies nécessaires au fonctionnement
          du site (panier, préférences). Aucun traceur publicitaire. Vous
          pouvez modifier votre choix à tout moment depuis la page{" "}
          <a href="/confidentialite" className="underline hover:text-foreground">
            Confidentialité
          </a>
          .
        </p>
        <div className="flex gap-2 sm:shrink-0">
          <button
            type="button"
            onClick={refuser}
            className="rounded-full border border-white/20 px-4 py-2 text-sm font-medium text-foreground hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Tout refuser
          </button>
          <button
            type="button"
            onClick={accepter}
            className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Tout accepter
          </button>
        </div>
      </div>
    </div>
  );
}
