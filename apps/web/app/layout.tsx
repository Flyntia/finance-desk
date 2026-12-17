import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Finance Desk",
  description: "Lo strumento di lavoro del consulente: prodotti, KID ufficiali, listino fondi, mercati, clienti e chat.",
  manifest: "/manifest.webmanifest",
  // Added to the iPhone Home screen it opens full screen, like an app.
  appleWebApp: { capable: true, title: "Finance Desk", statusBarStyle: "black" },
  formatDetection: { telephone: false },
};

// No pinch or double-tap zoom on phones (the owner's request); inputs are 16px so iOS never zooms on focus either.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, themeColor: "#000000" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="it"><body>{children}</body></html>;
}
