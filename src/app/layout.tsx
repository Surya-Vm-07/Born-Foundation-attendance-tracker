import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/app/providers";

const sans = Geist({ variable: "--font-sans-app", subsets: ["latin"], display: "swap" });
const mono = Geist_Mono({ variable: "--font-mono-app", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Born Foundation Attendance", template: "%s · Born Foundation Attendance" },
  description: "Attendance, eligibility and leave management for Born Foundation programs.",
  applicationName: "Born Attendance",
  appleWebApp: { capable: true, title: "Born Attendance", statusBarStyle: "default" },
  robots: { index: false, follow: false },
  icons: { icon: "/icons/icon.svg", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1e3a8a" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1020" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
