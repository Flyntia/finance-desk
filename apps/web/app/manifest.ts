import type { MetadataRoute } from "next";

/** Lets the app be added to the Home screen of phones and installed on computers. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Finance Desk", short_name: "Finance Desk", lang: "it",
    description: "Lo strumento di lavoro del consulente.",
    start_url: "/", scope: "/", display: "standalone", orientation: "portrait",
    background_color: "#ffffff", theme_color: "#000000",
    icons: [
      { src: "/icona/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icona/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icona/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
