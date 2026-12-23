import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { toolCategoryValidator, toolConditionValidator } from "./schema";
import { requireOwner, requireOwnerOrAdmin, requireUser } from "./lib/auth";
import { sanitizeText } from "./lib/constants";

function validateToolFields(args: {
  name: string;
  description: string;
}): { name: string; description: string } {
  const name = sanitizeText(args.name, 80);
  const description = sanitizeText(args.description, 280);

  if (name.length < 2) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Tool name must be at least 2 characters.",
    });
  }
  if (description.length < 5) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Short description must be at least 5 characters.",
    });
  }

  return { name, description };
}

/**
 * PUBLIC query — strict data minimization:
 * Returns ONLY tool name and category for currently available listings.
 * Never exposes owner IDs, names, emails, conditions, or internal notes.
 */
export const listPublicAvailableTools = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_availability", (q) => q.eq("isAvailable", true))
      .collect();

    return tools
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const listAllTools = query({
  args: {
    category: v.optional(toolCategoryValidator),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireUser(ctx);

    const tools = await ctx.db.query("tools").collect();
    const filtered = args.category
      ? tools.filter((t) => t.category === args.category)
      : tools;

    const ownerIds = [...new Set(filtered.map((t) => t.ownerId))];
    const owners = await Promise.all(ownerIds.map((id) => ctx.db.get(id)));
    const ownerMap = new Map(
      owners.filter((u): u is NonNullable<typeof u> => u !== null).map((u) => [u._id, u])
    );

    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    const activeLoanByTool = new Map(activeLoans.map((l) => [l.toolId, l]));

    return filtered
      .map((tool) => {
        const owner = ownerMap.get(tool.ownerId);
        const activeLoan = activeLoanByTool.get(tool._id);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          isAvailable: tool.isAvailable,
          ownerName: owner?.name ?? "Neighbor",
          ownerIsTrustedLender: owner?.isTrustedLender ?? false,
          isMine: tool.ownerId === currentUser._id,
          activeLoanReturnDate: activeLoan?.endDate ?? null,
          createdAt: tool.createdAt,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();

    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();

    const pendingCounts = new Map<string, number>();
    for (const req of requests) {
      if (req.status === "pending") {
        pendingCounts.set(req.toolId, (pendingCounts.get(req.toolId) ?? 0) + 1);
      }
    }

    return tools
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        isAvailable: tool.isAvailable,
        pendingRequestsCount: pendingCounts.get(tool._id) ?? 0,
        createdAt: tool.createdAt,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const createTool = mutation({
  args: {
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { name, description } = validateToolFields(args);
    const now = Date.now();

    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }
    requireOwner(user, tool.ownerId);

    const { name, description } = validateToolFields(args);
    await ctx.db.patch(args.toolId, {
      name,
      category: args.category,
      condition: args.condition,
      description,
      updatedAt: Date.now(),
    });
    return args.toolId;
  },
});

export const deleteTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }
    requireOwnerOrAdmin(user, tool.ownerId);

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();
    if (loans.some((l) => l.status === "active")) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Mark the active loan as returned before deleting this listing.",
      });
    }

    const pendingRequests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();

    const now = Date.now();
    for (const req of pendingRequests) {
      if (req.status === "pending") {
        await ctx.db.patch(req._id, {
          status: "declined",
          decisionAt: now,
          updatedAt: now,
        });
      }
    }

    await ctx.db.delete(args.toolId);
    return { deleted: true, toolId: args.toolId };
  },
});
