import type { NextConfig } from "next";

const csp = [
  "default-src 'self'",
  // Next injecte des scripts en ligne ; telegram.org sert le SDK officiel des Mini Apps.
  `script-src 'self' 'unsafe-inline' https://telegram.org${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.supabase.co",
  "media-src 'self' https://*.supabase.co",
  "connect-src 'self'",
  "font-src 'self'",
  "frame-ancestors 'self' https://web.telegram.org",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  // PGlite ne sert qu'à la simulation locale : inutile de l'envoyer sur Vercel.
  outputFileTracingExcludes: { "*": ["node_modules/@electric-sql/**", ".data/**"] },
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    }];
  },
};
export default config;
