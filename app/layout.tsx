import type { Metadata, Viewport } from "next";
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
  title: "Rommana Ops",
  description: "Rommana Café operations",
  applicationName: "Rommana Ops",
  // iPhone "Add to Home Screen": open full-screen with this name (icon comes from app/apple-icon.png)
  appleWebApp: { capable: true, title: "Rommana Ops", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#620b0b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
