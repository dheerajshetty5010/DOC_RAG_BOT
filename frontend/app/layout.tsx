import type { Metadata } from "next";
import { Literata, Public_Sans } from "next/font/google";
import "./globals.css";

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
});

const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Doc Q&A - RAG Agent",
  description: "Ask questions about your documents and see where each answer came from.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${publicSans.variable} ${literata.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
