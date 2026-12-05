import Link from "next/link";
import { isDatabaseConfigured, listerCommandes } from "@/lib/db";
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

const STATUT_COULEUR: Record<string, string> = {
  payee: "bg-emerald-500/15 text-emerald-300",
  en_attente_paiement: "bg-amber-500/15 text-amber-300",
  expediee: "bg-sky-500/15 text-sky-300",
  livree: "bg-emerald-500/15 text-emerald-300",
  annulee: "bg-zinc-500/15 text-zinc-300",
  remboursee: "bg-fuchsia-500/15 text-fuchsia-300",
  echouee: "bg-rose-500/15 text-rose-300",
  brouillon: "bg-zinc-500/15 text-zinc-300",
};

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

export default async function AdminCommandesPage() {
  if (!isDatabaseConfigured()) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        Base de données non configurée. Définissez <code>NEXT_PUBLIC_SUPABASE_URL</code> et{" "}
        <code>SUPABASE_SERVICE_ROLE_KEY</code> dans les variables d&apos;environnement Vercel.
      </div>
    );
  }

  let commandes;
  try {
    commandes = await listerCommandes(100);
  } catch (error) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        Lecture des commandes impossible : {String(error instanceof Error ? error.message : error)}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Commandes</h1>
          <p className="mt-1 text-sm text-muted">
            {commandes.length} dernière{commandes.length > 1 ? "s" : ""} commande
            {commandes.length > 1 ? "s" : ""} — les plus récentes d&apos;abord.
          </p>
        </div>
      </div>

      {commandes.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-black/20 p-8 text-center text-sm text-muted">
          Aucune commande pour le moment.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10">
          <table className="min-w-full divide-y divide-white/10 text-sm">
            <thead className="bg-black/40 text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Référence</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Client</th>
                <th className="px-4 py-3 font-medium">Statut</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {commandes.map((c) => (
                <tr key={c.id} className="hover:bg-white/5">
                  <td className="px-4 py-3 font-mono text-xs">
                    <Link
                      href={`/admin/commandes/${c.id}`}
                      className="text-accent hover:underline"
                    >
                      {c.reference}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted">{formatDate(c.cree_le)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{c.client_nom}</div>
                    <div className="text-xs text-muted">{c.client_email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        STATUT_COULEUR[c.statut] ?? "bg-zinc-500/15 text-zinc-300"
                      }`}
                    >
                      {STATUT_LIBELLE[c.statut] ?? c.statut}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatPrice(c.total_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
