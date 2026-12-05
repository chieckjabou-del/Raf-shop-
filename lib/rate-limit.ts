/**
 * Limitation de débit sur les routes publiques.
 *
 * Choix d'implémentation : on s'appuie sur la fonction SQL
 * `rate_limit_check(ip, endpoint, max, window_seconds)` déjà en base
 * (migration v2). Un store externe (Upstash Redis, Vercel KV) serait
 * surdimensionné à ce stade, et l'appel SQL est négligeable sur une
 * boutique à faible trafic — 1 écriture courte par requête acceptée.
 *
 * ⚠️ En environnement serverless, un limiteur en mémoire JavaScript ne
 * fonctionnerait pas : chaque instance de fonction serveur est isolée et
 * repart de zéro. La persistance est obligatoire.
 */

import { isDatabaseConfigured } from "@/lib/db";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * Renvoie l'adresse IP de l'appelant à partir des en-têtes Vercel.
 * Fallback sur "inconnue" si rien n'est disponible : on applique quand
 * même la limite, pour que l'absence d'IP ne devienne pas un laissez-passer.
 */
export function extractClientIp(request: Request): string {
  const header = request.headers.get("x-forwarded-for");
  if (header) {
    // "x-forwarded-for" peut être "client, proxy1, proxy2" — on prend la première.
    return header.split(",")[0]!.trim();
  }
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("cf-connecting-ip") ??
    "inconnue"
  );
}

interface RateLimitParams {
  ip: string;
  endpoint: string;
  max: number;
  windowSeconds: number;
}

/**
 * Appelle la fonction SQL rate_limit_check. Renvoie true si le client
 * peut continuer, false si la limite est atteinte.
 *
 * Fail-open : si la base n'est pas joignable, on laisse passer plutôt
 * que de bloquer tout un formulaire pour un incident d'infrastructure
 * (la couche métier a ses propres validations qui attrapent les abus).
 */
export async function verifierRateLimit(params: RateLimitParams): Promise<boolean> {
  if (!isDatabaseConfigured() || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.warn("[rate-limit] DB non configurée : limite non appliquée.");
    return true;
  }

  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rate_limit_check`, {
      method: "POST",
      cache: "no-store",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_ip: params.ip,
        p_endpoint: params.endpoint,
        p_max: params.max,
        p_window_seconds: params.windowSeconds,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      console.error("[rate-limit] Appel SQL échoué", { status: response.status, body });
      return true; // fail-open
    }

    const allowed = (await response.json()) as unknown;
    // La fonction renvoie un booléen simple.
    return allowed === true;
  } catch (error) {
    console.error("[rate-limit] Exception", error);
    return true; // fail-open
  }
}

/**
 * Helper qui construit la réponse 429 standard avec en-tête Retry-After.
 */
export function reponseTropDeRequetes(windowSeconds: number): Response {
  return new Response(
    JSON.stringify({
      error: "Trop de requêtes. Réessayez dans un instant.",
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(windowSeconds),
      },
    },
  );
}
