import Link from "next/link";
import { notFound } from "next/navigation";
import { isDatabaseConfigured, recupererCommandeComplete } from "@/lib/db";
import { formatPrice } from "@/lib/format";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const STATUT_LIBELLE: Record<string, string> = {
  brouillon: "Brouillon",
  en_attente_paiement: "En attente de paiement",
  payee: "Payée",
  expediee: "Expédiée",
  livree: "Livrée",
  annulee: "Annulée",
  remboursee: "Remboursée",
  echouee: "Échouée",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default async function AdminCommandeDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isDatabaseConfigured()) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        Base de données non configurée.
      </div>
    );
  }

  const { id } = await params;
  const detail = await recupererCommandeComplete(id);
  if (!detail) notFound();

  const { commande, lignes, evenements } = detail;

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/admin/commandes"
          className="text-sm text-muted hover:text-foreground"
        >
          ← Toutes les commandes
        </Link>
        <h1 className="mt-2 font-mono text-2xl font-semibold">{commande.reference}</h1>
        <p className="mt-1 text-sm text-muted">
          Créée le {formatDate(commande.cree_le)}
          {commande.paye_le ? ` · payée le ${formatDate(commande.paye_le)}` : ""}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <section className="rounded-lg border border-white/10 bg-black/20 p-5 md:col-span-2">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
            Articles
          </h2>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-white/5">
              {lignes.map((l, i) => (
                <tr key={i}>
                  <td className="py-2">
                    <div className="font-medium">{l.produit_nom}</div>
                    <div className="font-mono text-xs text-muted">{l.produit_slug}</div>
                  </td>
                  <td className="py-2 text-right text-muted">
                    {l.quantite} × {formatPrice(l.produit_prix_cents)}
                  </td>
                  <td className="py-2 pl-4 text-right font-mono">
                    {formatPrice(l.ligne_total_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 space-y-1 text-sm text-muted">
            <div className="flex justify-between">
              <dt>Sous-total</dt>
              <dd className="font-mono">{formatPrice(commande.sous_total_cents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Livraison</dt>
              <dd className="font-mono">
                {commande.livraison_cents === 0
                  ? "Offerte"
                  : formatPrice(commande.livraison_cents)}
              </dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-white/10 pt-2 text-base font-semibold text-foreground">
              <dt>Total</dt>
              <dd className="font-mono">{formatPrice(commande.total_cents)}</dd>
            </div>
          </dl>
        </section>

        <section className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-black/20 p-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
              Statut
            </h2>
            <p className="text-base font-medium">
              {STATUT_LIBELLE[commande.statut] ?? commande.statut}
            </p>
            {commande.mollie_payment_id && (
              <p className="mt-3 text-xs text-muted">
                Mollie : <span className="font-mono">{commande.mollie_payment_id}</span>
              </p>
            )}
          </div>

          <div className="rounded-lg border border-white/10 bg-black/20 p-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
              Client
            </h2>
            <p className="font-medium">{commande.client_nom}</p>
            <p className="text-sm text-muted">{commande.client_email}</p>
            {commande.client_telephone && (
              <p className="text-sm text-muted">{commande.client_telephone}</p>
            )}
          </div>

          <div className="rounded-lg border border-white/10 bg-black/20 p-5">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
              Livraison
            </h2>
            <address className="not-italic text-sm leading-relaxed">
              {commande.livraison_rue}
              <br />
              {commande.livraison_code_postal} {commande.livraison_ville}
              <br />
              {commande.livraison_pays}
            </address>
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-white/10 bg-black/20 p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
          Journal ({evenements.length})
        </h2>
        {evenements.length === 0 ? (
          <p className="text-sm text-muted">Aucun évènement enregistré.</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {evenements.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="font-mono text-xs text-muted">{formatDate(e.cree_le)}</span>
                <span className="font-medium">{e.type}</span>
                <span className="text-xs text-muted">({e.source})</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
