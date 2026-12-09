/**
 * The admin Orders list's URL handling: `?q=&status=&page=` → a validated
 * filter, the filter → a Prisma `where`, and back → the pagination links'
 * query string.
 *
 * **Why this runs with no browser and no database**, as
 * `tests/order-photo-rules.spec.ts` does: `src/lib/admin/orders-filters.ts` is
 * free of `server-only` and of any Prisma value import (its Prisma imports are
 * type-only), so every rule can be asserted on plain objects. Keep it that way.
 */

import { expect, test } from "@playwright/test";

import {
  ADMIN_ORDER_STATUSES,
  ADMIN_ORDERS_MAX_FIELD_LENGTH,
  ADMIN_ORDERS_MAX_QUERY_LENGTH,
  ADMIN_ORDERS_PAGE_SIZE,
  adminOrdersPageCount,
  adminOrdersQueryString,
  adminOrderTotalGel,
  adminDateTimeBound,
  buildAdminOrderWhere,
  EMPTY_ADMIN_ORDER_FILTERS,
  hasAdminOrderFilters,
  normaliseAdminDateTime,
  normaliseOrderReference,
  parseAdminOrderFilters,
} from "@/lib/admin/orders-filters";

test.describe("parseAdminOrderFilters", () => {
  test("defaults every field when the URL carries none", () => {
    expect(parseAdminOrderFilters({})).toEqual(EMPTY_ADMIN_ORDER_FILTERS);
  });

  test("trims the search and caps its length", () => {
    expect(parseAdminOrderFilters({ q: "  GE-48210  " }).query).toBe(
      "GE-48210",
    );
    expect(parseAdminOrderFilters({ q: "x".repeat(500) }).query).toHaveLength(
      ADMIN_ORDERS_MAX_QUERY_LENGTH,
    );
  });

  test("takes the first value of a repeated param", () => {
    expect(parseAdminOrderFilters({ q: ["first", "second"] }).query).toBe(
      "first",
    );
  });

  test("accepts a known status in any case and drops an unknown one", () => {
    expect(parseAdminOrderFilters({ status: "IN_TRANSIT" }).status).toBe(
      "IN_TRANSIT",
    );
    expect(parseAdminOrderFilters({ status: "claimed" }).status).toBe(
      "CLAIMED",
    );
    expect(parseAdminOrderFilters({ status: "SHIPPED" }).status).toBeNull();
    // Inherited object keys must not pass as statuses.
    expect(parseAdminOrderFilters({ status: "toString" }).status).toBeNull();
  });

  test("falls back to page 1 for anything but a positive integer", () => {
    for (const raw of ["0", "-3", "2.5", "2abc", "abc", "", "1e400"]) {
      expect(parseAdminOrderFilters({ page: raw }).page, raw).toBe(1);
    }
    expect(parseAdminOrderFilters({ page: "7" }).page).toBe(7);
  });
});

test.describe("buildAdminOrderWhere", () => {
  test("is empty with no filters", () => {
    expect(buildAdminOrderWhere({ query: "", status: null })).toEqual({});
  });

  test("searches reference, client email/name and guest contact, case-insensitively", () => {
    expect(buildAdminOrderWhere({ query: "giorgi", status: null })).toEqual({
      OR: [
        { reference: { contains: "giorgi", mode: "insensitive" } },
        { client: { email: { contains: "giorgi", mode: "insensitive" } } },
        { client: { name: { contains: "giorgi", mode: "insensitive" } } },
        { guestFirstName: { contains: "giorgi", mode: "insensitive" } },
        { guestLastName: { contains: "giorgi", mode: "insensitive" } },
        { guestEmail: { contains: "giorgi", mode: "insensitive" } },
        { guestPhone: { contains: "giorgi" } },
      ],
    });
  });

  test("a Zomo ID also matches the order's client, guest or driver by number", () => {
    const zomoClauses = [
      { client: { clientProfile: { zomoNumber: 100004 } } },
      { guestClient: { zomoNumber: 100004 } },
      { driver: { driverProfile: { zomoNumber: 100004 } } },
    ];

    for (const query of ["ZBD-100004", "zbd100004", "IC-100004", "100004"]) {
      const where = buildAdminOrderWhere({ query, status: null });
      // The text matches stay, so a bare number still finds a phone or a
      // reference containing it.
      expect(where.OR).toHaveLength(10);
      expect(where.OR?.slice(7)).toEqual(zomoClauses);
    }
  });

  test("text that is not a Zomo ID adds no account match", () => {
    for (const query of ["GE-48210", "giorgi", "+995555123456", "XX-100004"]) {
      expect(buildAdminOrderWhere({ query, status: null }).OR).toHaveLength(7);
    }
  });

  test("combines the status with the search", () => {
    const where = buildAdminOrderWhere({ query: "GE-1", status: "PENDING" });
    expect(where.status).toBe("PENDING");
    expect(where.OR).toHaveLength(7);
  });
});

test.describe("adminOrdersQueryString", () => {
  test("omits every default so the plain list has no query string", () => {
    expect(adminOrdersQueryString(EMPTY_ADMIN_ORDER_FILTERS)).toBe("");
  });

  test("round-trips through the parser", () => {
    const filters = {
      ...EMPTY_ADMIN_ORDER_FILTERS,
      query: "a&b c",
      status: "COMPLETED" as const,
      page: 3,
    };
    const qs = adminOrdersQueryString(filters);
    const parsed = parseAdminOrderFilters(
      Object.fromEntries(new URLSearchParams(qs.slice(1))),
    );
    expect(qs.startsWith("?")).toBe(true);
    expect(parsed).toEqual(filters);
  });
});

test("page count is at least one and rounds up", () => {
  expect(adminOrdersPageCount(0)).toBe(1);
  expect(adminOrdersPageCount(ADMIN_ORDERS_PAGE_SIZE)).toBe(1);
  expect(adminOrdersPageCount(ADMIN_ORDERS_PAGE_SIZE + 1)).toBe(2);
});

test("lists every status once, in lifecycle order", () => {
  expect(ADMIN_ORDER_STATUSES).toEqual([
    "INITIATED",
    "PENDING",
    "CLAIMED",
    "ACCEPTED",
    "IN_TRANSIT",
    "COMPLETED",
    "CANCELLED",
  ]);
});

test("the total adds the tier adjustment and overtime, rounded to tetri", () => {
  expect(
    adminOrderTotalGel({
      price: 100.1,
      serviceLevelAdjustment: 25.2,
      vatAmount: 0,
      overtimeFee: 0,
    }),
  ).toBe(125.3);
  expect(
    adminOrderTotalGel({
      price: 80,
      serviceLevelAdjustment: -8,
      vatAmount: 0,
      overtimeFee: 12.5,
    }),
  ).toBe(84.5);
});

/* ------------------------------------------------------------------------- */
/* Orders management filters                                                 */
/* ------------------------------------------------------------------------- */

test.describe("orders management: parsing", () => {
  test("reads every filter from its URL param", () => {
    expect(
      parseAdminOrderFilters({
        createdFrom: "2026-11-13T14:05",
        createdTo: "2026-11-14",
        completedFrom: "2026-11-13T09:00:00",
        completedTo: "2026-11-20T23:59",
        guest: "YES",
        ref: " ge-48210 ",
        type: "invoice",
        contact: " +995 555 ",
        extId: "abc-1",
        rrn: "123456789012",
        driver: "zi-100003",
        payMethod: "bank_transfer",
        payStatus: "paid",
      }),
    ).toEqual({
      ...EMPTY_ADMIN_ORDER_FILTERS,
      createdFrom: "2026-11-13T14:05",
      createdTo: "2026-11-14",
      completedFrom: "2026-11-13T09:00",
      completedTo: "2026-11-20T23:59",
      guest: "yes",
      reference: "ge-48210",
      type: "INVOICE",
      contact: "+995 555",
      externalId: "abc-1",
      bankRrn: "123456789012",
      driverId: "zi-100003",
      paymentMethod: "BANK_TRANSFER",
      paymentStatus: "PAID",
    });
  });

  test("drops unknown choices and invalid dates", () => {
    const filters = parseAdminOrderFilters({
      guest: "maybe",
      type: "CASH",
      payMethod: "PAYPAL",
      payStatus: "toString",
      createdFrom: "2026-02-30T10:00",
      createdTo: "yesterday",
      completedFrom: "2026-11-13T25:00",
      completedTo: "1999-01-01",
    });
    expect(filters).toEqual(EMPTY_ADMIN_ORDER_FILTERS);
    expect(hasAdminOrderFilters(filters)).toBe(false);
  });

  test("caps the text filters", () => {
    expect(
      parseAdminOrderFilters({ contact: "x".repeat(500) }).contact,
    ).toHaveLength(ADMIN_ORDERS_MAX_FIELD_LENGTH);
  });

  test("hasAdminOrderFilters ignores the page", () => {
    expect(
      hasAdminOrderFilters({ ...EMPTY_ADMIN_ORDER_FILTERS, page: 4 }),
    ).toBe(false);
    expect(
      hasAdminOrderFilters({ ...EMPTY_ADMIN_ORDER_FILTERS, bankRrn: "1" }),
    ).toBe(true);
  });

  test("normalises datetimes and keeps a bare date bare", () => {
    expect(normaliseAdminDateTime("2026-11-13T14:05:59.123")).toBe(
      "2026-11-13T14:05",
    );
    expect(normaliseAdminDateTime("2026-11-13 08:00")).toBe("2026-11-13T08:00");
    expect(normaliseAdminDateTime("2026-11-13")).toBe("2026-11-13");
    expect(normaliseAdminDateTime("13/11/2026")).toBe("");
  });

  test("reads datetime bounds as Tbilisi wall time (UTC+4)", () => {
    expect(adminDateTimeBound("2026-11-13T14:05", "from")?.toISOString()).toBe(
      "2026-11-13T10:05:00.000Z",
    );
    // `to` is exclusive: the next minute, so 14:05:59 is still in.
    expect(adminDateTimeBound("2026-11-13T14:05", "to")?.toISOString()).toBe(
      "2026-11-13T10:06:00.000Z",
    );
    // A bare date: from its midnight to the next midnight.
    expect(adminDateTimeBound("2026-11-13", "from")?.toISOString()).toBe(
      "2026-11-12T20:00:00.000Z",
    );
    expect(adminDateTimeBound("2026-11-30", "to")?.toISOString()).toBe(
      "2026-11-30T20:00:00.000Z",
    );
    expect(adminDateTimeBound("nope", "from")).toBeNull();
  });

  test("normalises an order reference with or without GE-", () => {
    for (const input of [
      "GE-48210",
      "ge-48210",
      "GE48210",
      " 48210 ",
      "ge 48210",
    ]) {
      expect(normaliseOrderReference(input), input).toBe("GE-48210");
    }
    expect(normaliseOrderReference("GE-48")).toBe("GE-48");
    expect(normaliseOrderReference("XX-48210")).toBeNull();
    expect(normaliseOrderReference("482a")).toBeNull();
  });

  test("round-trips every filter through the query string", () => {
    const filters = parseAdminOrderFilters({
      createdFrom: "2026-11-13T14:05",
      completedTo: "2026-11-20",
      guest: "no",
      ref: "48210",
      type: "REGULAR",
      contact: "a@b.ge",
      extId: "x y",
      rrn: "77",
      driver: "ZBD-100004",
      payMethod: "CARD",
      payStatus: "FAILED",
      status: "COMPLETED",
      q: "giorgi",
      page: "2",
    });
    const qs = adminOrdersQueryString(filters);
    expect(
      parseAdminOrderFilters(
        Object.fromEntries(new URLSearchParams(qs.slice(1))),
      ),
    ).toEqual(filters);
    expect(qs).toContain("payMethod=CARD");
    expect(qs).toContain("rrn=77");
  });
});

test.describe("orders management: where clause", () => {
  test("created and completed ranges become gte/lt instants", () => {
    expect(
      buildAdminOrderWhere({
        createdFrom: "2026-11-13T14:05",
        createdTo: "2026-11-13T18:00",
        completedFrom: "2026-11-14",
      }),
    ).toEqual({
      createdAt: {
        gte: new Date("2026-11-13T10:05:00.000Z"),
        lt: new Date("2026-11-13T14:01:00.000Z"),
      },
      completedAt: { gte: new Date("2026-11-13T20:00:00.000Z") },
    });
    expect(buildAdminOrderWhere({ completedTo: "2026-11-14" })).toEqual({
      completedAt: { lt: new Date("2026-11-14T20:00:00.000Z") },
    });
  });

  test("Not Authorized: yes = no account, no = an account", () => {
    expect(buildAdminOrderWhere({ guest: "yes" })).toEqual({ clientId: null });
    expect(buildAdminOrderWhere({ guest: "no" })).toEqual({
      clientId: { not: null },
    });
  });

  test("Identifier matches the normalised reference exactly", () => {
    expect(buildAdminOrderWhere({ reference: "48210" })).toEqual({
      reference: { equals: "GE-48210", mode: "insensitive" },
    });
    expect(buildAdminOrderWhere({ reference: "GE-48" })).toEqual({
      reference: { equals: "GE-48", mode: "insensitive" },
    });
    // Not reference-shaped: falls back to a partial match.
    expect(buildAdminOrderWhere({ reference: "GE-4x" })).toEqual({
      reference: { contains: "GE-4x", mode: "insensitive" },
    });
  });

  test("Type, Status and Payment Type are column equalities", () => {
    expect(
      buildAdminOrderWhere({
        type: "INVOICE",
        status: "COMPLETED",
        paymentMethod: "BANK_TRANSFER",
      }),
    ).toEqual({
      status: "COMPLETED",
      paymentType: "INVOICE",
      paymentMethodType: "BANK_TRANSFER",
    });
  });

  test("Contact info matches account and guest email/phone, phones without spaces", () => {
    const c = (value: string) => ({ contains: value, mode: "insensitive" });
    expect(buildAdminOrderWhere({ contact: "+995 555-12" })).toEqual({
      AND: [
        {
          OR: [
            { client: { email: c("+995 555-12") } },
            { client: { phoneNumber: c("+99555512") } },
            { client: { clientProfile: { phone: c("+99555512") } } },
            { guestEmail: c("+995 555-12") },
            { guestPhone: c("+99555512") },
            { guestClient: { phone: c("+99555512") } },
          ],
        },
      ],
    });
  });

  test("Payment external id, Bank RRN and Payment status go through the payment", () => {
    expect(
      buildAdminOrderWhere({
        externalId: "ref-9",
        bankRrn: "6001",
        paymentStatus: "REFUNDED",
      }),
    ).toEqual({
      AND: [
        {
          payment: {
            OR: [
              { providerPaymentId: { contains: "ref-9", mode: "insensitive" } },
              { gatewayReference: { contains: "ref-9", mode: "insensitive" } },
            ],
          },
        },
        { payment: { bankRrn: { contains: "6001", mode: "insensitive" } } },
        { payment: { status: "REFUNDED" } },
      ],
    });
  });

  test("Driver ID matches the driver's zomo number; garbage matches nothing", () => {
    for (const driverId of ["ZI-100003", "zbd100003", "100003", "ZE 100003"]) {
      expect(buildAdminOrderWhere({ driverId }), driverId).toEqual({
        AND: [{ driver: { driverProfile: { zomoNumber: 100003 } } }],
      });
    }
    expect(buildAdminOrderWhere({ driverId: "nobody" })).toEqual({
      AND: [{ id: { in: [] } }],
    });
  });

  test("every filter combines with AND", () => {
    const where = buildAdminOrderWhere({
      query: "giorgi",
      guest: "yes",
      contact: "a@b",
      driverId: "ZI-100003",
      paymentStatus: "PAID",
      createdFrom: "2026-11-01",
    });
    expect(where.clientId).toBeNull();
    expect(where.OR).toHaveLength(7);
    expect(where.AND).toHaveLength(3);
    expect(where.createdAt).toEqual({
      gte: new Date("2026-10-31T20:00:00.000Z"),
    });
  });
});
