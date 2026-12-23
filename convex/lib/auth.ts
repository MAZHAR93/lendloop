import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

type AuthCtx = QueryCtx | MutationCtx;

export async function getCurrentUserOrNull(
  ctx: AuthCtx
): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier)
    )
    .unique();
}

export async function requireUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "You must be signed in to perform this action.",
    });
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier)
    )
    .unique();

  if (!user) {
    throw new ConvexError({
      code: "USER_NOT_SYNCED",
      message: "Your profile is still initializing. Please retry in a moment.",
    });
  }

  return user;
}

export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Admin privileges are required for this action.",
    });
  }
  return user;
}

export function requireOwner(user: Doc<"users">, ownerId: Id<"users">): void {
  if (user._id !== ownerId) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You can only manage your own records.",
    });
  }
}

export function requireOwnerOrAdmin(
  user: Doc<"users">,
  ownerId: Id<"users">
): void {
  if (user._id !== ownerId && user.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You do not have permission to modify this resource.",
    });
  }
}

export function parseAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}
