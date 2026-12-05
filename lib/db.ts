/**
 * Accès base de données RAF Shop — Supabase REST via fetch natif.
 *
 * Choix d'implémentation : pas de SDK @supabase/supabase-js pour ne pas
 * alourdir le bundle ni introduire de dépendance qui demanderait une mise
 * à jour du package-lock.json. L'API REST Supabase (PostgREST) suffit
 * amplement pour la charge d'une boutique en démarrage.
 *
 * ⚠️ Ce fichier n'est utilisable que côté serveur : il lit la clé
 * SUPABASE_SERVICE_ROLE_KEY qui ne doit JAMAIS fuiter côté client.
 */

import type { CheckoutTotals } from "@/lib/checkout";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function isDatabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

function requireConfig(): { url: string; key: string } {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      "Base de données non configurée : NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant.",
    );
  }
  return { url: SUPABASE_URL, key: SUPABASE_SERVICE_ROLE_KEY };
}

interface CustomerInput {
  fullName: string;
  email: string;
  address: string;
  postalCode: string;
  city: string;
  phone?: string;
}

export interface CommandeCree {
  id: string;
  reference: string;
}

async function pgrstFetch(
  path: string,
  init: RequestInit & { preferReturn?: "representation" | "minimal" } = {},
): Promise<Response> {
  const { url, key } = requireConfig();
  const { preferReturn = "representation", headers, ...rest } = init;
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...rest,
    cache: "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: `return=${preferReturn}`,
      ...(headers ?? {}),
    },
  });
  return response;
}

async function journaliserEvenement(
  commandeId: string,
  type: string,
  source: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const response = await pgrstFetch("evenement_commande", {
    method: "POST",
    preferReturn: "minimal",
    body: JSON.stringify({
      commande_id: commandeId,
      type,
      source,
      payload_json: payload,
    }),
  });
  if (!response.ok) {
    // On ne casse pas la commande pour un évènement manqué — on log uniquement.
    const body = await response.text();
    console.error("[db] Journalisation évènement échouée", { type, body });
  }
}

/**
 * Crée une commande (ligne commande + lignes + évènement de création).
 * À appeler AVANT la création du paiement Mollie, pour que la référence
 * existe dans le description Mollie.
 */
export async function creerCommande(
  customer: CustomerInput,
  totals: CheckoutTotals,
): Promise<CommandeCree> {
  const creationBody = {
    statut: "en_attente_paiement",
    client_email: customer.email.trim().toLowerCase(),
    client_nom: customer.fullName.trim(),
    client_telephone: customer.phone?.trim() || null,
    livraison_rue: customer.address.trim(),
    livraison_ville: customer.city.trim(),
    livraison_code_postal: customer.postalCode.trim(),
    livraison_pays: "FR",
    sous_total_cents: totals.subtotalCents,
    livraison_cents: totals.shippingCents,
    total_cents: totals.totalCents,
    devise: "EUR",
  };

  const response = await pgrstFetch("commande", {
    method: "POST",
    body: JSON.stringify(creationBody),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Création commande rejetée (${response.status}) : ${body}`);
  }

  const rows = (await response.json()) as Array<{ id: string; reference: string }>;
  const commande = rows[0];
  if (!commande?.id) {
    throw new Error("Création commande : réponse vide.");
  }

  // Insertion des lignes
  const lignesBody = totals.lines.map((l) => ({
    commande_id: commande.id,
    produit_slug: l.slug,
    produit_nom: l.name,
    produit_prix_cents: l.unitPriceCents,
    quantite: l.quantity,
    ligne_total_cents: l.lineTotalCents,
  }));

  const lignesResponse = await pgrstFetch("ligne_commande", {
    method: "POST",
    preferReturn: "minimal",
    body: JSON.stringify(lignesBody),
  });

  if (!lignesResponse.ok) {
    const body = await lignesResponse.text();
    throw new Error(`Insertion lignes rejetée (${lignesResponse.status}) : ${body}`);
  }

  await journaliserEvenement(commande.id, "commande_creee", "api_checkout", {
    total_cents: totals.totalCents,
    nb_articles: totals.lines.reduce((s, l) => s + l.quantity, 0),
  });

  return { id: commande.id, reference: commande.reference };
}

/**
 * Rattache une commande au paiement Mollie créé ensuite.
 */
export async function attacherMolliePayment(
  commandeId: string,
  mollieId: string,
  checkoutUrl: string,
): Promise<void> {
  const response = await pgrstFetch(
    `commande?id=eq.${encodeURIComponent(commandeId)}`,
    {
      method: "PATCH",
      preferReturn: "minimal",
      body: JSON.stringify({
        mollie_payment_id: mollieId,
        mollie_checkout_url: checkoutUrl,
      }),
    },
  );
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Attachement Mollie rejeté (${response.status}) : ${body}`);
  }
  await journaliserEvenement(commandeId, "paiement_demarre", "api_checkout", {
    mollie_payment_id: mollieId,
  });
}

const STATUT_MOLLIE_VERS_COMMANDE: Record<string, string> = {
  paid: "payee",
  failed: "echouee",
  canceled: "annulee",
  expired: "echouee",
  pending: "en_attente_paiement",
  open: "en_attente_paiement",
};

const TYPE_EVT_PAR_STATUT_MOLLIE: Record<string, string> = {
  paid: "paiement_reussi",
  failed: "paiement_echoue",
  canceled: "paiement_annule",
  expired: "paiement_expire",
  pending: "webhook_recu",
  open: "webhook_recu",
};

/**
 * Appelé par le webhook Mollie : met à jour la commande selon le statut réel.
 * Ne fait jamais confiance au statut annoncé côté client — c'est déjà vérifié
 * en amont, mais on double la ceinture.
 */
export async function mettreAJourParMollieId(
  mollieId: string,
  nouveauStatutMollie: string,
  payload: Record<string, unknown>,
): Promise<{ commandeId: string | null; nouveauStatut: string }> {
  const statutCommande = STATUT_MOLLIE_VERS_COMMANDE[nouveauStatutMollie] ?? "en_attente_paiement";

  const patchBody: Record<string, unknown> = { statut: statutCommande };
  if (statutCommande === "payee") {
    patchBody.paye_le = new Date().toISOString();
  }

  const response = await pgrstFetch(
    `commande?mollie_payment_id=eq.${encodeURIComponent(mollieId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patchBody),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`MAJ commande rejetée (${response.status}) : ${body}`);
  }

  const rows = (await response.json()) as Array<{ id: string }>;
  const commandeId = rows[0]?.id ?? null;

  if (commandeId) {
    const typeEvt = TYPE_EVT_PAR_STATUT_MOLLIE[nouveauStatutMollie] ?? "webhook_recu";
    await journaliserEvenement(commandeId, typeEvt, "webhook_mollie", payload);
  } else {
    console.warn("[db] Webhook Mollie reçu pour un id inconnu en base", { mollieId });
  }

  return { commandeId, nouveauStatut: statutCommande };
}

export interface CommandeResume {
  id: string;
  reference: string;
  statut: string;
  client_email: string;
  client_nom: string;
  total_cents: number;
  devise: string;
  cree_le: string;
  paye_le: string | null;
}

export async function listerCommandes(limit = 50): Promise<CommandeResume[]> {
  const params = new URLSearchParams({
    select:
      "id,reference,statut,client_email,client_nom,total_cents,devise,cree_le,paye_le",
    order: "cree_le.desc",
    limit: String(limit),
  });
  const response = await pgrstFetch(`commande?${params.toString()}`, { method: "GET" });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Liste commandes rejetée (${response.status}) : ${body}`);
  }
  return (await response.json()) as CommandeResume[];
}

export interface CommandeDetail extends CommandeResume {
  client_telephone: string | null;
  livraison_rue: string;
  livraison_ville: string;
  livraison_code_postal: string;
  livraison_pays: string;
  sous_total_cents: number;
  livraison_cents: number;
  mollie_payment_id: string | null;
  mollie_checkout_url: string | null;
  notes_internes: string | null;
  expediee_le: string | null;
}

export interface CommandeDetailComplet {
  commande: CommandeDetail;
  lignes: Array<{
    produit_slug: string;
    produit_nom: string;
    produit_prix_cents: number;
    quantite: number;
    ligne_total_cents: number;
  }>;
  evenements: Array<{
    type: string;
    source: string;
    payload_json: Record<string, unknown>;
    cree_le: string;
  }>;
}

export async function recupererCommandeComplete(
  id: string,
): Promise<CommandeDetailComplet | null> {
  const paramsC = new URLSearchParams({ id: `eq.${id}`, limit: "1" });
  const respC = await pgrstFetch(`commande?${paramsC.toString()}`, { method: "GET" });
  if (!respC.ok) return null;
  const rows = (await respC.json()) as CommandeDetail[];
  const commande = rows[0];
  if (!commande) return null;

  const paramsL = new URLSearchParams({
    select: "produit_slug,produit_nom,produit_prix_cents,quantite,ligne_total_cents",
    commande_id: `eq.${id}`,
  });
  const respL = await pgrstFetch(`ligne_commande?${paramsL.toString()}`, { method: "GET" });
  const lignes = respL.ok
    ? ((await respL.json()) as CommandeDetailComplet["lignes"])
    : [];

  const paramsE = new URLSearchParams({
    select: "type,source,payload_json,cree_le",
    commande_id: `eq.${id}`,
    order: "cree_le.desc",
    limit: "50",
  });
  const respE = await pgrstFetch(`evenement_commande?${paramsE.toString()}`, { method: "GET" });
  const evenements = respE.ok
    ? ((await respE.json()) as CommandeDetailComplet["evenements"])
    : [];

  return { commande, lignes, evenements };
}
