import { Geist, Geist_Mono } from "next/font/google";
import "remixicon/fonts/remixicon.css";
import AppProviders from "@/components/providers/AppProviders";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata = {
  title: "OpsIntel — Ship with confidence. Recover with control.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="bg-[#f4f2ec] font-sans text-[#111815] antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
