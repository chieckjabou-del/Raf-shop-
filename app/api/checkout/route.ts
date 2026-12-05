import { NextResponse } from "next/server";
import { resolveCheckoutTotals, type CheckoutLineInput } from "@/lib/checkout";
import { createMolliePayment, isMolliePaymentConfigured } from "@/lib/payment/mollie";
import {
  attacherMolliePayment,
  creerCommande,
  isDatabaseConfigured,
} from "@/lib/db";
import {
  extractClientIp,
  reponseTropDeRequetes,
  verifierRateLimit,
} from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";

interface CheckoutRequestBody {
  lines: CheckoutLineInput[];
  customer: {
    fullName: string;
    email: string;
    address: string;
    postalCode: string;
    city: string;
    phone?: string;
  };
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request: Request) {
  // Limitation de debit : 10 tentatives par IP par minute sur ce checkout.
  // Un parcours normal depasse rarement 1 requete ; au-dela c'est du spam
  // ou une attaque par bruteforce sur la validation du panier.
  const ip = extractClientIp(request);
  const WINDOW = 60;
  const allowed = await verifierRateLimit({
    ip,
    endpoint: "checkout",
    max: 10,
    windowSeconds: WINDOW,
  });
  if (!allowed) {
    return reponseTropDeRequetes(WINDOW);
  }

  let body: CheckoutRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps de requête invalide." }, { status: 400 });
  }

  const { customer } = body ?? {};
  if (
    !customer ||
    !customer.fullName?.trim() ||
    !customer.address?.trim() ||
    !customer.postalCode?.trim() ||
    !customer.city?.trim() ||
    !isValidEmail(customer.email ?? "")
  ) {
    return NextResponse.json(
      { error: "Coordonnées de livraison incomplètes ou invalides." },
      { status: 400 },
    );
  }

  let totals;
  try {
    // Le prix n'est JAMAIS accepté depuis le client : seul le slug + la
    // quantité sont lus, le total est recalculé depuis lib/products.ts.
    totals = resolveCheckoutTotals(body.lines ?? []);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Panier invalide." },
      { status: 400 },
    );
  }

  if (!isMolliePaymentConfigured()) {
    return NextResponse.json({
      status: "demo_mode",
      message:
        "Le prestataire de paiement (Mollie) n'est pas encore connecté. Ceci est une démonstration : aucun paiement réel n'a été initié.",
      totals,
    });
  }

  if (!isDatabaseConfigured()) {
    console.error("[checkout] DB non configurée alors que Mollie l'est : refus par sécurité.");
    return NextResponse.json(
      {
        error:
          "La commande ne peut pas être enregistrée (base de données non configurée). Aucun paiement n'a été initié.",
      },
      { status: 503 },
    );
  }

  // 1) On crée la commande en base AVANT tout contact Mollie. La référence
  //    retournée (ex. RAF-2026-00001) est celle que le client voit.
  let commande;
  try {
    commande = await creerCommande(customer, totals);
  } catch (error) {
    console.error("[checkout] Création commande échouée", error);
    return NextResponse.json(
      { error: "La commande n'a pas pu être enregistrée. Réessayez dans un instant." },
      { status: 500 },
    );
  }

  // 2) On crée ensuite le paiement Mollie, puis on l'attache à la commande.
  try {
    const isPubliclyReachable = /^https:\/\//.test(SITE_URL);
    const payment = await createMolliePayment({
      amountCents: totals.totalCents,
      description: `Commande ${commande.reference} — RAF Shop`,
      redirectUrl: `${SITE_URL}/checkout/confirmation?orderRef=${commande.reference}`,
      webhookUrl: isPubliclyReachable ? `${SITE_URL}/api/webhooks/mollie` : undefined,
      metadata: {
        orderRef: commande.reference,
        commandeId: commande.id,
        email: customer.email,
        lines: totals.lines.map((l) => `${l.slug}x${l.quantity}`).join(","),
      },
    });

    try {
      await attacherMolliePayment(commande.id, payment.id, payment.checkoutUrl);
    } catch (error) {
      // On ne bloque pas le paiement si l'attachement loupe : le webhook
      // Mollie finira par identifier la commande par mollie_payment_id via
      // la metadata (le journal tracera l'anomalie).
      console.error("[checkout] Attachement Mollie en base échoué", error);
    }

    return NextResponse.json({
      status: "redirect",
      checkoutUrl: payment.checkoutUrl,
      orderRef: commande.reference,
    });
  } catch (error) {
    console.error("[checkout] Échec de création du paiement Mollie", error);
    return NextResponse.json(
      { error: "Le prestataire de paiement n'a pas pu être contacté. Réessayez plus tard." },
      { status: 502 },
    );
  }
}
