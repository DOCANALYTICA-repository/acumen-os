import type { Metadata, Viewport } from "next";
import { unstable_cache } from "next/cache";
import { Geist_Mono, Inter } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/nav";
import { MotionProvider } from "@/components/motion";
import { db } from "@/lib/db";
import { SITE_URL } from "@/lib/site";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const DESCRIPTION = "Acumen: a five-round business and analytics challenge for teams of two. Register your team, pay, and compete live.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Acumen",
  description: DESCRIPTION,
  applicationName: "Acumen",
  openGraph: { type: "website", siteName: "Acumen", title: "Acumen", description: DESCRIPTION, url: "/", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: "Acumen", description: DESCRIPTION },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#2563eb", width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";

/**
 * The banner runs on every page and on every live refresh (the simulation and quiz screens refresh every few
 * seconds), so it is cached; adding or toggling an announcement clears it (revalidateTag in actions/admin.ts).
 */
const activeAnnouncement = unstable_cache(
  () => db.announcement.findFirst({ where: { active: true }, orderBy: { createdAt: "desc" }, select: { message: true } }),
  ["active-announcement"],
  { tags: ["announcement"], revalidate: 300 },
);

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const announcement = await activeAnnouncement();
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable}`} data-scroll-behavior="smooth">
      <body className="relative min-h-screen overflow-x-hidden font-sans antialiased">
        <MotionProvider>
          <Nav />
          <main className="pt-24 sm:pt-28">
            {announcement && (
              <div className="mx-auto mb-2 flex max-w-6xl justify-center px-4">
                <p className="rounded-full border border-amber-200 bg-amber-50/90 px-4 py-1.5 text-center text-xs font-medium text-amber-900 shadow-soft backdrop-blur">
                  {announcement.message}
                </p>
              </div>
            )}
            {children}
          </main>
        </MotionProvider>
      </body>
    </html>
  );
}
