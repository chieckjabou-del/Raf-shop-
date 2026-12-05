import type { Metadata, Viewport } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: {
    default: "Administration — RAF Shop",
    template: "%s — Admin RAF Shop",
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-white/10 bg-black/40 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link href="/admin/commandes" className="text-sm font-semibold tracking-wide">
            Admin RAF Shop
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted">
            <Link href="/admin/commandes" className="hover:text-foreground">
              Commandes
            </Link>
            <Link href="/" className="hover:text-foreground">
              ← Retour au site
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
