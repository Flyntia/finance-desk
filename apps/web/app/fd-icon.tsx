import { ImageResponse } from "next/og";

/** The app icon: black square, white "FD" and a red rule (original, no third-party logo). */
export function fdIcon(size: number): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#000", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ color: "#fff", fontSize: size * 0.42, fontWeight: 800, letterSpacing: -size * 0.01, lineHeight: 1 }}>FD</div>
        <div style={{ width: size * 0.36, height: Math.max(2, size * 0.035), background: "#d0021b", marginTop: size * 0.06 }} />
      </div>
    ),
    { width: size, height: size },
  );
}
