import type { Metadata, Viewport } from "next";
import "./globals.css";

/**
 * Inline SVG favicon (obsidian tile + emerald "D" mark with a live status dot).
 * Shipping it as a data URI means the browser never requests /favicon.ico,
 * so the console stays free of 404 noise during the judge demo.
 */
const FAVICON_SVG = [
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>",
  "<rect width='32' height='32' rx='7' fill='#07090d'/>",
  "<rect x='0.5' y='0.5' width='31' height='31' rx='6.5' fill='none' stroke='#27272a'/>",
  "<path d='M9 8h7.2c4.6 0 7.8 3.2 7.8 8s-3.2 8-7.8 8H9z' fill='none' stroke='#10b981' stroke-width='2.6' stroke-linejoin='round'/>",
  "<circle cx='25' cy='7' r='2.6' fill='#06b6d4'/>",
  "</svg>",
].join("");

const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`;

export const metadata: Metadata = {
  title: "Desk — Apex Ridge Institutional Control Plane",
  description:
    "Governed agentic trading desk: universal data pipeline, Cognee graph memory, Coder-isolated Claude agents, and a human-gated, hash-chained Financial Event ledger on MongoDB Atlas.",
  applicationName: "Desk",
  icons: {
    icon: [{ url: FAVICON_DATA_URI, type: "image/svg+xml" }],
    shortcut: [{ url: FAVICON_DATA_URI, type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#07090d",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#07090d] font-sans text-zinc-200 antialiased">{children}</body>
    </html>
  );
}
