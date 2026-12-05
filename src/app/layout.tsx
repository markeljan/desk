import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Desk — Governed Agentic Trading Desk",
  description:
    "Institutional split-pane agentic trading desk backed by MongoDB Atlas, Cognee Graph Memory, Claude agents, and Coder workspace boundaries.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
