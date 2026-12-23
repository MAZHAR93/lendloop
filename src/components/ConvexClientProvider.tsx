"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { ReactNode } from "react";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const clerkPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

function createConvexClient(): ConvexReactClient | null {
  if (!convexUrl || convexUrl.includes("YOUR-DEPLOYMENT")) return null;
  try {
    return new ConvexReactClient(convexUrl);
  } catch {
    return null;
  }
}

const convexClient = createConvexClient();

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  const client = convexClient;

  const hasValidClerkKey =
    Boolean(clerkPublishableKey) &&
    !clerkPublishableKey!.includes("replace_me");

  if (!client || !hasValidClerkKey) {
    return (
      <div className="min-h-screen bg-[#faf9f6] px-6 py-20 text-[#1c1b18]">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#e7e5df] bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">
            LendLoop local setup required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5f5d56]">
            Add your Clerk and Convex environment variables to{" "}
            <code className="rounded bg-[#f3f1eb] px-1.5 py-0.5 text-xs">
              .env.local
            </code>{" "}
            and restart <code className="rounded bg-[#f3f1eb] px-1.5 py-0.5 text-xs">npm run dev</code>.
          </p>
          <ul className="mt-5 space-y-2 text-sm text-[#5f5d56]">
            <li>
              Clerk key:{" "}
              <strong className={hasValidClerkKey ? "text-[#1f513b]" : "text-red-700"}>
                {hasValidClerkKey ? "configured" : "missing NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"}
              </strong>
            </li>
            <li>
              Convex URL:{" "}
              <strong className={client ? "text-[#1f513b]" : "text-red-700"}>
                {client ? "configured" : "missing NEXT_PUBLIC_CONVEX_URL"}
              </strong>
            </li>
          </ul>
        </div>
      </div>
    );
  }

  return (
    <ClerkProvider
      appearance={{
        variables: {
          colorPrimary: "#1f513b",
          borderRadius: "0.75rem",
        },
      }}
    >
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
