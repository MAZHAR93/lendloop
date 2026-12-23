import type { AuthConfig } from "convex/server";

const clerkIssuerDomain = process.env.CLERK_JWT_ISSUER_DOMAIN;

if (!clerkIssuerDomain) {
  throw new Error(
    "Missing CLERK_JWT_ISSUER_DOMAIN environment variable in Convex. " +
      "Set it in the Convex Dashboard (Settings -> Environment Variables) " +
      "to your Clerk JWT Issuer URL (e.g. https://<your-app>.clerk.accounts.dev)."
  );
}

export default {
  providers: [
    {
      domain: clerkIssuerDomain,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
