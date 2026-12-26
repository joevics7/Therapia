import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import MeetingProvider from "@/components/MeetingProvider";
import { QuickExitProvider } from "@/components/QuickExit";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.offchest.app").replace(/\/$/, "");
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "OffChest",
  description: "Anonymous voice support groups. Say it out loud. Nobody has to know it's you.",
  applicationName: "OffChest",
  openGraph: { title: "OffChest", description: "Anonymous voice support groups. Say it out loud. Nobody has to know it's you.", siteName: "OffChest", type: "website" },
  twitter: { card: "summary_large_image", title: "OffChest", description: "Anonymous voice support groups. Say it out loud. Nobody has to know it's you." },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f4fb" }, { media: "(prefers-color-scheme: dark)", color: "#120d29" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Figtree:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <AuthProvider><QuickExitProvider><MeetingProvider><main className="shell">{children}</main></MeetingProvider></QuickExitProvider></AuthProvider>
      </body>
    </html>
  );
}
