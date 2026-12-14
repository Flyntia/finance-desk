import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Finance Desk",
  description: "Professional wealth management workspace"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="it"><body>{children}</body></html>;
}
