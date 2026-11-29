import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist } from "next/font/google";
import { Header } from "../components/Header";
import { SITE } from "../lib/site";
import "./globals.css";
import "./highlight.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = { title: `${SITE.name} Practice` };

// Applies the saved/preferred theme before first paint to avoid a flash.
const themeInit = `try{var t=JSON.parse(localStorage.getItem("archetype:theme:v1"));if(t!=="mocha")t="latte";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="latte"}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable} data-theme="latte" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body>
        <Header />
        <main>{children}</main>
      </body>
    </html>
  );
}
