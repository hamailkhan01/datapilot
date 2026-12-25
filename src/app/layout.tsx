import type { Metadata } from "next";
import "./globals.css";

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

export const metadata: Metadata = {
  metadataBase: new URL(host ? `https://${host}` : "http://localhost:3000"),
  title: "DataPilot | Ask your business data in plain English",
  description: "A talk-to-your-data AI agent for restaurants, factories and hospitals. Ask a question, get an answer with a chart and the exact read-only SQL behind it.",
  openGraph: { title: "DataPilot: ask your data in plain English", description: "Answers with a chart and the exact SQL. Read-only, checked, explainable.", type: "website" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
