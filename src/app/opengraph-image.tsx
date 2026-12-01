import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The preview card shown when the site link is shared on WhatsApp, Instagram, LinkedIn, etc. */
export const alt = "Acumen: think sharp, solve sharper";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OgImage() {
  const icon = await readFile(join(process.cwd(), "src/app/icon.svg"), "utf8");
  const iconSrc = `data:image/svg+xml;base64,${Buffer.from(icon).toString("base64")}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #eff6ff 0%, #ffffff 55%, #fef3c7 100%)",
          color: "#0a0f1c",
          fontFamily: "sans-serif",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={iconSrc} width={120} height={120} />
        <div style={{ marginTop: 40, fontSize: 96, fontWeight: 800, letterSpacing: -2 }}>Acumen</div>
        <div style={{ marginTop: 8, fontSize: 40, color: "#2563eb", fontWeight: 600 }}>Think sharp. Solve sharper.</div>
        <div style={{ marginTop: 28, fontSize: 30, color: "#4b5563" }}>A five-round business and analytics challenge for teams of two.</div>
      </div>
    ),
    size,
  );
}
