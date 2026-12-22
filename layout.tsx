import type { ReactNode } from "react";
import "./globals.css";
import { getLang, getNonce } from "../lib/page.ts";
import { isRtl } from "../lib/i18n/config.ts";
import { errorDict } from "../lib/i18n/errors.ts";
import { ErrorProvider } from "../components/error-context.tsx";

export const metadata = { title: "Mom's Touch Academy", robots: { index: false, follow: false } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getLang(); const nonce = await getNonce();
  return (
    <html lang={lang} dir={isRtl(lang) ? "rtl" : "ltr"} suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){}` }} />
      </head>
      <body className="min-h-screen antialiased"><ErrorProvider dict={errorDict(lang)}>{children}</ErrorProvider></body>
    </html>
  );
}
