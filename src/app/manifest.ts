import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Stoq Finance",
    short_name: "Stoq",
    description: "Trade stocks, crypto and perps from one balance on Solana.",
    start_url: "/app",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/stoq-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
