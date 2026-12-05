import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Protection HTTP Basic sur /admin/*.
 *
 * ⚠️ TEMPORAIRE — à remplacer par une vraie authentification (Supabase Auth,
 * NextAuth, ou passerelle du cabinet) quand l'admin passera entre les mains
 * de plusieurs utilisateurs. Pour l'instant, un seul couple
 * identifiant/mot de passe suffit : la cliente et la direction MEDEGNAN
 * consultent la même interface.
 *
 * Variables d'environnement requises :
 *   - ADMIN_BASIC_AUTH_USER
 *   - ADMIN_BASIC_AUTH_PASSWORD
 * Si l'une est absente, l'accès est refusé par défaut (fail closed).
 */
export function middleware(request: NextRequest) {
  const user = process.env.ADMIN_BASIC_AUTH_USER;
  const password = process.env.ADMIN_BASIC_AUTH_PASSWORD;

  if (!user || !password) {
    return new NextResponse(
      "Accès administrateur non configuré. Définir ADMIN_BASIC_AUTH_USER et ADMIN_BASIC_AUTH_PASSWORD côté serveur.",
      { status: 503 },
    );
  }

  const header = request.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    const encoded = header.slice("Basic ".length).trim();
    let decoded: string;
    try {
      decoded = atob(encoded);
    } catch {
      decoded = "";
    }
    const idx = decoded.indexOf(":");
    if (idx > -1) {
      const providedUser = decoded.slice(0, idx);
      const providedPassword = decoded.slice(idx + 1);
      if (providedUser === user && providedPassword === password) {
        return NextResponse.next();
      }
    }
  }

  return new NextResponse("Authentification requise", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="RAF Shop administration", charset="UTF-8"',
    },
  });
}

export const config = {
  matcher: ["/admin/:path*"],
};
