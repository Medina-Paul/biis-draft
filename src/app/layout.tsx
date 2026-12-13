import type { Metadata } from "next";
import { Inter, Montserrat } from "next/font/google";
import "./globals.css";
import { loadSeedBlotterEntries } from "@/lib/seed-loader";
import { BiisProvider } from "@/components/BiisProvider";
import { AppShell } from "@/components/AppShell";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["700"],
  variable: "--font-montserrat",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BIIS — Barangay Malamig Digital Blotter Admin",
  description:
    "Private administrative dashboard for Barangay Malamig, City of Mandaluyong — Barangay Incident Intelligence System.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const seedEntries = loadSeedBlotterEntries();

  return (
    <html lang="en" className={`${inter.variable} ${montserrat.variable}`}>
      <body className="font-sans antialiased">
        <BiisProvider initialEntries={seedEntries}>
          <AppShell>{children}</AppShell>
        </BiisProvider>
      </body>
    </html>
  );
}
