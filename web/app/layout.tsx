import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nunito } from "next/font/google";
import { Header } from "../components/Header";
import { SITE } from "../lib/site";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito", display: "swap" });

export const metadata: Metadata = { title: `${SITE.name} Practice` };

// Applies the saved/preferred theme before first paint to avoid a flash.
const themeInit = `try{var t=JSON.parse(localStorage.getItem("archetype:theme:v1"));if(t!=="mocha"&&t!=="latte")t=matchMedia("(prefers-color-scheme: dark)").matches?"mocha":"latte";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="mocha"}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={nunito.variable} data-theme="mocha" suppressHydrationWarning>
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
