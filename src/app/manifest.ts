import type { MetadataRoute } from "next";

/** Lets phones "Add to Home screen" with the Acumen name, icon and colours. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Acumen",
    short_name: "Acumen",
    description: "A five-round business and analytics challenge for student teams.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#2563eb",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
