import type { Metadata } from "next";
import { Inter, Montserrat } from "next/font/google";
import "./globals.css";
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
  title: "Malamig Blotter",
  icons: {
    icon: "/brand/seal.png",
    shortcut: "/brand/seal.png",
    apple: "/brand/seal.png",
  },
  description:
    "Private administrative dashboard for Barangay Malamig, City of Mandaluyong — Barangay Incident Intelligence System.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${montserrat.variable}`}>
      <body className="font-sans antialiased">
        <BiisProvider>
          <AppShell>{children}</AppShell>
        </BiisProvider>
      </body>
    </html>
  );
}
