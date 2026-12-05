import { NextResponse } from "next/server";
import { getMolliePayment, isMolliePaymentConfigured } from "@/lib/payment/mollie";
import { isDatabaseConfigured, mettreAJourParMollieId } from "@/lib/db";

/**
 * Webhook Mollie — appelé par Mollie (pas par le navigateur du client) pour
 * confirmer l'état réel d'un paiement.
 *
 * Le webhook ne fait JAMAIS confiance au statut annoncé dans la requête :
 * on reçoit uniquement un `id`, on va chercher le vrai statut auprès de
 * Mollie, et on le propage en base. La base porte le journal d'audit des
 * évènements (table evenement_commande) pour reconstruire toute l'histoire
 * d'une commande en cas d'incident.
 */
export async function POST(request: Request) {
  if (!isMolliePaymentConfigured()) {
    return NextResponse.json({ error: "Paiement non configuré." }, { status: 503 });
  }

  const formData = await request.formData();
  const paymentId = formData.get("id");

  if (typeof paymentId !== "string" || !paymentId) {
    return NextResponse.json({ error: "id manquant." }, { status: 400 });
  }

  let payment;
  try {
    payment = await getMolliePayment(paymentId);
  } catch (error) {
    console.error("[webhook mollie] Échec de vérification auprès de Mollie", error);
    return NextResponse.json({ error: "Vérification impossible." }, { status: 502 });
  }

  console.info("[webhook mollie] Statut paiement", {
    id: payment.id,
    status: payment.status,
  });

  if (!isDatabaseConfigured()) {
    // On ne casse pas la chaîne Mollie si la DB n'est pas encore branchée :
    // on répond 200 pour que Mollie ne retape pas en boucle. L'anomalie est
    // loggée pour une reprise manuelle.
    console.error("[webhook mollie] DB non configurée : évènement non persisté.", {
      id: payment.id,
    });
    return NextResponse.json({ received: true, persisted: false });
  }

  try {
    const result = await mettreAJourParMollieId(payment.id, payment.status, {
      id: payment.id,
      status: payment.status,
    });
    return NextResponse.json({
      received: true,
      persisted: true,
      commandeId: result.commandeId,
      nouveauStatut: result.nouveauStatut,
    });
  } catch (error) {
    console.error("[webhook mollie] Persistance échouée", error);
    // On renvoie 500 pour que Mollie retente (politique de retry
    // automatique). La commande n'est ainsi jamais perdue.
    return NextResponse.json({ error: "Persistance échouée." }, { status: 500 });
  }
}
