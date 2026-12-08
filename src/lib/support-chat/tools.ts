import "server-only";

import type Anthropic from "@anthropic-ai/sdk";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
  clientChargeForServiceLevel,
  NO_HELP,
  orderChargeTotal,
  type LocationHelp,
} from "@/lib/pricing-engine";
import { estimateDelivery, MAX_FLOOR } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import type { ChatActivity, ChatLocale } from "@/lib/support-chat/contract";
import { flagConversation } from "@/lib/support-chat/persistence";
import { visibleVehicleTypeWhere } from "@/lib/vehicle-type-visibility";
import kaCommon from "@/messages/ka/common.json";

/**
 * The assistant's tools. Definitions are a fixed list sorted by name — tools
 * render first in the prompt, so they must be byte-identical on every request
 * for the prompt cache to hit. Every input is validated with zod before a tool
 * runs (eager input streaming means the API no longer validates it).
 */

export type ToolContext = {
  conversationId: string;
  /** The live session, re-read on every request — never the conversation's stored owner. */
  user: { id: string; role: string | null } | null;
  locale: ChatLocale;
  /** Mutable per-request state. */
  state: { flagged: boolean; estimates: number };
};

export type ToolOutcome = { content: string; isError?: boolean };

/** Geocoding + routing cost real API budget; cap them per request. */
const MAX_ESTIMATES_PER_REQUEST = 3;
const RECENT_ORDERS_LIMIT = 10;

const EmptyInput = z.object({}).strict();
const OrderRefInput = z
  .object({ order: z.string().trim().min(1).max(64) })
  .strict();
const FlagInput = z
  .object({ summary: z.string().trim().min(3).max(500) })
  .strict();
const LocationInput = z
  .object({
    helpers: z.number().int().min(0).max(10).optional(),
    floor: z.number().int().min(0).max(MAX_FLOOR).optional(),
    elevator: z.boolean().optional(),
  })
  .strict();
const EstimateInput = z
  .object({
    pickup: z.string().trim().min(2).max(200),
    dropoff: z.string().trim().min(2).max(200),
    vehicle_type: z.string().trim().max(64).optional(),
    pickup_help: LocationInput.optional(),
    dropoff_help: LocationInput.optional(),
  })
  .strict();

const locationSchema = {
  type: "object",
  properties: {
    helpers: {
      type: "integer",
      description:
        "Helpers (movers) at this address, beyond the driver. 0 = the driver works alone.",
    },
    floor: {
      type: "integer",
      description: "Floor the load is on. 0 = ground floor.",
    },
    elevator: {
      type: "boolean",
      description:
        "Whether a cargo or passenger elevator can be used at this address.",
    },
  },
  additionalProperties: false,
} as const;

export const SUPPORT_CHAT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "estimate_price",
    description:
      "Rough price estimate for a delivery, using zomo's real pricing engine. Needs a pickup and a drop-off in Georgia (a city name or street address) and a vehicle type code. Call it without vehicle_type to get the list of available vehicle types (codes, names, payload and load-space size). The result is an estimate: the exact price is shown on the booking page before the visitor confirms.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        pickup: {
          type: "string",
          description:
            'Pickup city or address, e.g. "Tbilisi" or "Rustaveli Ave 12, Tbilisi".',
        },
        dropoff: { type: "string", description: "Drop-off city or address." },
        vehicle_type: {
          type: "string",
          description:
            "Vehicle type code from the list this tool returns, e.g. CARGO_VAN. Omit to get the list.",
        },
        pickup_help: {
          ...locationSchema,
          description: "Helpers needed at the pickup (optional).",
        },
        dropoff_help: {
          ...locationSchema,
          description: "Helpers needed at the drop-off (optional).",
        },
      },
      required: ["pickup", "dropoff"],
      additionalProperties: false,
    },
  },
  {
    name: "flag_for_review",
    description:
      "Flag this conversation for zomo's support team because you could not fully answer (the information is not in the knowledge base, or the visitor needs a person: complaints, refunds, damage, account problems). Then tell the visitor they can also email support@zomo.ge.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description:
            "One or two sentences in English: what the visitor needed that you could not answer.",
        },
      },
      required: ["summary"],
      additionalProperties: false,
    },
  },
  {
    name: "get_order_details",
    description:
      "Details and status timeline of one of the signed-in visitor's own orders, by its reference (e.g. GE-1234) or id. Returns 'not found' for any order that is not theirs.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        order: {
          type: "string",
          description: "The order reference (GE-…) or order id.",
        },
      },
      required: ["order"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_orders",
    description:
      "The signed-in visitor's 10 most recent orders: reference, status, dates, route, vehicle, total price and the assigned driver's first name.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

/** What the widget shows while a tool runs (`null`: no hint). */
export function activityForTool(name: string): ChatActivity | null {
  switch (name) {
    case "list_my_orders":
    case "get_order_details":
      return "looking_up_orders";
    case "estimate_price":
      return "estimating_price";
    default:
      return null;
  }
}

/** Runs one tool call. Never throws: failures come back as `isError` results. */
export async function runTool(
  name: string,
  input: unknown,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  try {
    switch (name) {
      case "list_my_orders": {
        const parsed = EmptyInput.safeParse(input ?? {});
        if (!parsed.success) return invalidInput(input);
        return await listMyOrders(ctx);
      }
      case "get_order_details": {
        const parsed = OrderRefInput.safeParse(input);
        if (!parsed.success) return invalidInput(input);
        return await getOrderDetails(parsed.data.order, ctx);
      }
      case "estimate_price": {
        const parsed = EstimateInput.safeParse(input);
        if (!parsed.success) return invalidInput(input);
        return await estimatePrice(parsed.data, ctx);
      }
      case "flag_for_review": {
        const parsed = FlagInput.safeParse(input);
        if (!parsed.success) return invalidInput(input);
        await flagConversation(ctx.conversationId, parsed.data.summary);
        ctx.state.flagged = true;
        return {
          content: json({
            flagged: true,
            next: "Tell the visitor the support team will review this conversation and that they can also email support@zomo.ge.",
          }),
        };
      }
      default:
        return { content: `Unknown tool: ${name}`, isError: true };
    }
  } catch (error) {
    console.error(`[support-chat] tool ${name} failed`, error);
    return {
      content:
        "The tool failed unexpectedly. Apologise, do not guess the answer, and suggest the visitor try again later or email support@zomo.ge.",
      isError: true,
    };
  }
}

function invalidInput(input: unknown): ToolOutcome {
  return {
    content: JSON.stringify({ INVALID_INPUT: JSON.stringify(input ?? null) }),
    isError: true,
  };
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function signInRequired(ctx: ToolContext): ToolOutcome {
  return {
    content: json({
      signedIn: false,
      message: `The visitor is not signed in, so their orders cannot be looked up. Ask them to sign in at /${ctx.locale}/sign-in and then ask again. Guests who booked without an account can follow their order with the private tracking link they received after booking.`,
    }),
  };
}

const KA_VEHICLE_LABEL_KEYS: Readonly<
  Record<string, keyof typeof kaCommon.vehicleTypeSpecs>
> = {
  MINIVAN: "minivan",
  MPV: "mpv",
  CARGO_VAN: "cargoVan",
  CLOSED_BOX_VAN: "closedBoxVan",
  REFRIGERATED_VAN: "refrigeratedVan",
  BOX_TRUCK: "boxTruck",
  FLATBED_TRUCK: "flatbedTruck",
  CURTAINSIDER_TRUCK: "curtainsiderTruck",
  REFRIGERATED_TRUCK: "refrigeratedTruck",
  LARGE_FREIGHT_TRUCK: "largeFreightTruck",
  TRAILER_TRUCK: "trailerTruck",
};

function vehicleNames(code: string, label: string): { en: string; ka: string } {
  const key = KA_VEHICLE_LABEL_KEYS[code];
  return { en: label, ka: key ? kaCommon.vehicleTypeSpecs[key] : label };
}

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function shortAddress(address: string): string {
  const trimmed = address.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
}

function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

const ORDER_SUMMARY_SELECT = {
  id: true,
  reference: true,
  status: true,
  createdAt: true,
  scheduledAt: true,
  pickupAddress: true,
  pickupCity: true,
  dropoffAddress: true,
  dropoffCity: true,
  price: true,
  serviceLevelAdjustment: true,
  vatAmount: true,
  overtimeFee: true,
  helperOvertimeFee: true,
  serviceLevel: true,
  vehicleTypeSpec: { select: { code: true, label: true } },
  driver: { select: { name: true } },
} satisfies Prisma.OrderSelect;

type OrderSummaryRow = Prisma.OrderGetPayload<{
  select: typeof ORDER_SUMMARY_SELECT;
}>;

function summariseOrder(order: OrderSummaryRow, locale: ChatLocale) {
  const extras = money(order.overtimeFee + order.helperOvertimeFee);
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    createdAt: isoDate(order.createdAt),
    scheduledAt: isoDate(order.scheduledAt),
    pickup: {
      city: order.pickupCity,
      address: shortAddress(order.pickupAddress),
    },
    dropoff: {
      city: order.dropoffCity,
      address: shortAddress(order.dropoffAddress),
    },
    vehicle: vehicleNames(
      order.vehicleTypeSpec.code,
      order.vehicleTypeSpec.label,
    ),
    serviceLevel: order.serviceLevel,
    total: money(orderChargeTotal(order)),
    ...(extras > 0 ? { extraTimeChargedAfterCompletion: extras } : {}),
    currency: "GEL",
    driverFirstName: firstName(order.driver?.name),
    detailsPage: `/${locale}/orders/${order.id}`,
  };
}

async function listMyOrders(ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.user) return signInRequired(ctx);

  const orders = await prisma.order.findMany({
    where: { clientId: ctx.user.id },
    orderBy: { createdAt: "desc" },
    take: RECENT_ORDERS_LIMIT,
    select: ORDER_SUMMARY_SELECT,
  });

  return {
    content: json({
      signedIn: true,
      ordersShown: orders.length,
      note:
        orders.length === 0
          ? "This account has no orders as a client."
          : `The ${RECENT_ORDERS_LIMIT} most recent orders at most. All orders: /${ctx.locale}/orders`,
      orders: orders.map((order) => summariseOrder(order, ctx.locale)),
    }),
  };
}

async function getOrderDetails(
  orderRef: string,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  if (!ctx.user) return signInRequired(ctx);

  const normalised = orderRef.trim().toUpperCase().replace(/\s+/g, "");
  const reference = /^\d+$/.test(normalised) ? `GE-${normalised}` : normalised;

  const order = await prisma.order.findFirst({
    where: {
      clientId: ctx.user.id,
      OR: [{ reference }, { id: orderRef.trim() }],
    },
    select: {
      ...ORDER_SUMMARY_SELECT,
      pickupWindowStart: true,
      pickupWindowEnd: true,
      deliveryDeadline: true,
      quotedAt: true,
      inTransitAt: true,
      completedAt: true,
      updatedAt: true,
      distanceKm: true,
      pickupHelpers: true,
      dropoffHelpers: true,
      helperFee: true,
      paymentMethodType: true,
      payment: { select: { status: true, paidAt: true } },
    },
  });

  if (!order) {
    return {
      content: json({
        found: false,
        message:
          "No order with that reference belongs to the signed-in visitor. Say it was not found; do not speculate about whether it exists.",
      }),
    };
  }

  const timeline: { event: string; at: string }[] = [];
  const push = (event: string, at: Date | null) => {
    if (at) timeline.push({ event, at: at.toISOString() });
  };
  push("booked", order.createdAt);
  push("paid", order.payment?.paidAt ?? null);
  push("in_transit", order.inTransitAt);
  push("completed", order.completedAt);
  if (order.status === "CANCELLED")
    push("cancelled (last update)", order.updatedAt);

  return {
    content: json({
      found: true,
      order: {
        ...summariseOrder(order, ctx.locale),
        pickupWindow:
          order.pickupWindowStart && order.pickupWindowEnd
            ? {
                from: isoDate(order.pickupWindowStart),
                to: isoDate(order.pickupWindowEnd),
              }
            : null,
        deliveryDeadline: isoDate(order.deliveryDeadline),
        distanceKm: Math.round(order.distanceKm),
        helpers: {
          pickup: order.pickupHelpers,
          dropoff: order.dropoffHelpers,
          fee: money(order.helperFee),
        },
        paymentMethod: order.paymentMethodType,
        paymentStatus: order.payment?.status ?? null,
        timeline,
        trackingPage:
          order.status === "COMPLETED" || order.status === "CANCELLED"
            ? null
            : `/${ctx.locale}/orders/${order.id}/track`,
        statusMeaning: STATUS_MEANING[order.status],
      },
    }),
  };
}

/** Plain facts from the `OrderStatus` lifecycle (prisma/schema.prisma). */
const STATUS_MEANING: Record<string, string> = {
  INITIATED:
    "Booked but not paid yet, so no driver can see it. It can still be changed or cancelled from the order page, or paid there.",
  PENDING: "Paid and waiting for a driver to accept it.",
  CLAIMED:
    "Taken by a logistics company, which is assigning one of its drivers.",
  ACCEPTED: "A driver has accepted the job.",
  IN_TRANSIT:
    "The driver is on the way with the cargo; it can be followed live on the tracking page.",
  COMPLETED: "Delivered.",
  CANCELLED: "Cancelled.",
};

type EstimateArgs = z.infer<typeof EstimateInput>;

function toLocationHelp(input: EstimateArgs["pickup_help"]): LocationHelp {
  if (!input) return { ...NO_HELP };
  return {
    helpers: input.helpers ?? 0,
    floor: input.floor ?? 0,
    cargoElevator: input.elevator ?? false,
    passengerElevator: false,
  };
}

async function availableVehicleTypes() {
  const specs = await prisma.vehicleTypeSpec.findMany({
    where: {
      AND: [visibleVehicleTypeWhere(), { pricingRule: { isNot: null } }],
    },
    orderBy: [{ category: "asc" }, { maxPayloadKg: "asc" }],
    select: {
      code: true,
      label: true,
      maxPayloadKg: true,
      cargoLengthM: true,
      cargoWidthM: true,
      cargoHeightM: true,
      bodyTypes: true,
    },
  });
  return specs.map((spec) => ({
    code: spec.code,
    name: vehicleNames(spec.code, spec.label),
    maxPayloadKg: spec.maxPayloadKg,
    loadSpaceM: {
      length: spec.cargoLengthM,
      width: spec.cargoWidthM,
      height: spec.cargoHeightM,
    },
    bodyTypes: spec.bodyTypes,
  }));
}

async function estimatePrice(
  args: EstimateArgs,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const code = args.vehicle_type?.trim().toUpperCase();
  const types = await availableVehicleTypes();

  if (!code || !types.some((type) => type.code === code)) {
    return {
      content: json({
        needsVehicleType: true,
        message: code
          ? `"${code}" is not an available vehicle type. Pick one of these codes (or ask the visitor what they are moving and suggest one), then call again.`
          : "Pick one of these vehicle type codes (or ask the visitor what they are moving and suggest one), then call again.",
        vehicleTypes: types,
      }),
    };
  }

  if (ctx.state.estimates >= MAX_ESTIMATES_PER_REQUEST) {
    return {
      content: json({
        message: `No more estimates in this reply. Point the visitor to /${ctx.locale}/book for the exact price.`,
      }),
      isError: true,
    };
  }
  ctx.state.estimates += 1;

  const pickupHelp = toLocationHelp(args.pickup_help);
  const dropoffHelp = toLocationHelp(args.dropoff_help);
  const result = await estimateDelivery({
    pickupAddress: args.pickup,
    dropoffAddress: args.dropoff,
    vehicleTypeCode: code,
    // Cargo category only gates which vehicle categories are allowed, never
    // the price; furniture is allowed on every vehicle category.
    cargoCategory: "FURNITURE_FURNISHINGS",
    pickupHelp,
    dropoffHelp,
    helperCount: Math.max(pickupHelp.helpers, dropoffHelp.helpers),
    tariffVersion: null,
  });

  if (!result.ok) {
    switch (result.reason) {
      case "unresolved_address":
        return {
          content: json({
            ok: false,
            message: `This address could not be found on the map: "${result.unresolvedAddress}". Ask the visitor for a clearer address or the city name.`,
          }),
        };
      case "manual_quote_required":
        return {
          content: json({
            ok: false,
            message:
              "This route is too long to price online and needs a personal quote from the support team. Suggest emailing support@zomo.ge.",
          }),
        };
      case "helpers_out_of_range":
        return {
          content: json({
            ok: false,
            message: `At most ${result.maxHelpers} helpers per address.`,
          }),
        };
      default:
        return {
          content: json({
            ok: false,
            message: `This vehicle type cannot be priced right now. Point the visitor to /${ctx.locale}/book.`,
          }),
        };
    }
  }

  const { breakdown, distanceKm, vatRate } = result.estimate;
  const total = (level: "REGULAR" | "PRIORITY" | "POOLING") =>
    clientChargeForServiceLevel(level, breakdown, vatRate).total;
  return {
    content: json({
      ok: true,
      isEstimate: true,
      currency: "GEL",
      vehicleType: code,
      distanceKm: Math.round(distanceKm),
      tripType: breakdown.tripType,
      totalsByServiceLevel: {
        REGULAR: total("REGULAR"),
        PRIORITY: total("PRIORITY"),
        POOLING: total("POOLING"),
      },
      helperFeeIncluded: breakdown.helperFee,
      vatIncluded: `Totals include VAT (${Math.round(vatRate * 100)}%).`,
      caveats: `Estimate only, from the addresses as typed. The exact price depends on the exact addresses and items and is shown on /${ctx.locale}/book before the visitor confirms.`,
    }),
  };
}
