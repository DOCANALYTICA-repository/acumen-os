import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** Search engines may index the public pages; signed-in areas and the API stay out of results. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/dashboard", "/judge", "/host", "/rounds"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
