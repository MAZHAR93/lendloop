import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { roleValidator } from "./schema";
import {
  getCurrentUserOrNull,
  parseAdminEmails,
  requireAdmin,
} from "./lib/auth";
import { sanitizeText } from "./lib/constants";

function deriveDisplayName(
  name: string | undefined,
  givenName: string | undefined,
  email: string
): string {
  const candidate = name?.trim() || givenName?.trim();
  if (candidate) return sanitizeText(candidate, 80);
  const localPart = email.split("@")[0]?.trim() || "Neighbor";
  return sanitizeText(localPart, 80);
}

/**
 * Creates or refreshes the authenticated user's Convex profile.
 * Role assignment is strictly server-side (never accepted from the client):
 * users default to "user" unless their verified email is in ADMIN_EMAILS.
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({
        code: "UNAUTHENTICATED",
        message: "You must be signed in to sync your profile.",
      });
    }

    const email = (identity.email ?? "").trim().toLowerCase();
    const displayName = deriveDisplayName(
      identity.name,
      identity.givenName,
      email || "neighbor@lendloop.local"
    );
    const adminEmails = parseAdminEmails();
    const shouldBeAdmin =
      email.length > 0 &&
      identity.emailVerified !== false &&
      adminEmails.has(email);

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier)
      )
      .unique();

    const now = Date.now();
    if (existing) {
      const nextRole = shouldBeAdmin ? "admin" : existing.role;
      const needsPatch =
        existing.name !== displayName ||
        (email && existing.email !== email) ||
        existing.role !== nextRole;

      if (needsPatch) {
        await ctx.db.patch(existing._id, {
          name: displayName,
          email: email || existing.email,
          role: nextRole,
          updatedAt: now,
        });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      email: email || "",
      name: displayName,
      role: shouldBeAdmin ? "admin" : "user",
      isTrustedLender: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const getMe = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUserOrNull(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});

export const listUsersForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users
      .map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        isTrustedLender: u.isTrustedLender,
        createdAt: u.createdAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    isTrustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "User not found.",
      });
    }
    await ctx.db.patch(args.userId, {
      isTrustedLender: args.isTrustedLender,
      updatedAt: Date.now(),
    });
    return { userId: args.userId, isTrustedLender: args.isTrustedLender };
  },
});

/**
 * Internal-only role promotion helper (CLI / Dashboard only, never callable by clients):
 * npx convex run users:setRoleInternal '{"email":"you@example.com","role":"admin"}'
 */
export const setRoleInternal = internalMutation({
  args: {
    email: v.string(),
    role: roleValidator,
  },
  handler: async (ctx, args) => {
    const normalizedEmail = args.email.trim().toLowerCase();
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .first();

    if (!user) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `No user found with email ${normalizedEmail}. Sign in once first.`,
      });
    }

    await ctx.db.patch(user._id, {
      role: args.role,
      updatedAt: Date.now(),
    });

    return { userId: user._id, email: normalizedEmail, role: args.role };
  },
});
