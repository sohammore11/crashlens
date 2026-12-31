import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CrashLens — Production Incident & Root-Cause Workbench",
  description:
    "ML log deduplication, GitHub commit correlation, and LLM root-cause diagnostics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} bg-[#09090b] text-zinc-100 antialiased selection:bg-zinc-700 selection:text-white`}
      >
        {children}
      </body>
    </html>
  );
}
