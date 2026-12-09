/**
 * The admin Orders screens' pure mappings (`src/lib/admin/order-view.ts`):
 * the date format, which stored column each amount comes from, the contact
 * and driver-company fallbacks, the masked card and the order log.
 *
 * No browser and no database: the module is free of `server-only` and of any
 * Prisma value import, as `tests/admin-order-filters.spec.ts` relies on too.
 */

import { expect, test } from "@playwright/test";

import {
  adminDriverCompanyName,
  adminOrderContact,
  adminOrderMoney,
  adminPaymentAttempts,
  buildOrderLog,
  flattenLogPayload,
  formatAdminDateTime,
  maskedCard,
  type OrderLogSource,
} from "@/lib/admin/order-view";
import { quotedOrderPayout } from "@/lib/orders/payout";
import {
  roundCurrency,
  serviceLevelAdjustment,
  vatAmountFor,
} from "@/lib/pricing-engine";

test("dates print as dd/MM/yyyy HH:mm in Tbilisi time", () => {
  expect(formatAdminDateTime(new Date("2026-11-13T10:05:00Z"))).toBe(
    "13/11/2026 14:05",
  );
  // Past 20:00 UTC is already the next day in Tbilisi.
  expect(formatAdminDateTime(new Date("2026-12-31T21:30:00Z"))).toBe(
    "01/01/2027 01:30",
  );
  expect(formatAdminDateTime(null)).toBeNull();
});

test.describe("adminOrderMoney", () => {
  const v1 = {
    // transport 100, Pooling -10, helpers 14, assembly 20 → price 134
    price: 134,
    serviceLevelAdjustment: -10,
    vatRate: 0.18,
    vatAmount: 22.32,
    overtimeFee: 0,
    helperOvertimeFee: 0,
    transportFare: 100,
    helperFee: 14,
    assemblyFee: 20,
    commissionRate: 0.15,
    // round(90 * 0.85) + 14 + 20
    driverPayout: 110.5,
    overtimeDriverPayout: 0,
    helperPayout: 14,
    assemblyPayout: 20,
  };

  /** `paidAmount - vatAmount - totalDriverCost`, in tetri. */
  const feeByIdentity = (money: ReturnType<typeof adminOrderMoney>) =>
    Math.round(
      (money.paidAmount - money.vatAmount - money.totalDriverCost) * 100,
    ) / 100;

  test("maps a pricing-v1 order to its stored columns, in two groups", () => {
    expect(adminOrderMoney(v1)).toEqual({
      // Client paid
      transportation: 100,
      helper: 14,
      additionalService: 20,
      surcharge: 0,
      discount: 10,
      overtime: 0,
      feeAmount: 13.5,
      commissionRate: 0.15,
      vatAmount: 22.32,
      vatRate: 0.18,
      paidAmount: 146.32,
      // Driver side
      driverSplitStored: true,
      driverTransport: 76.5,
      driverHelper: 14,
      driverAdditionalService: 20,
      driverOvertime: 0,
      totalDriverCost: 110.5,
    });
  });

  test("driver lines add up to the total driver cost", () => {
    const money = adminOrderMoney(v1);
    expect(
      money.driverTransport +
        (money.driverHelper ?? 0) +
        (money.driverAdditionalService ?? 0) +
        money.driverOvertime,
    ).toBeCloseTo(money.totalDriverCost, 2);
  });

  test("client lines add up to the total paid", () => {
    for (const order of [
      v1,
      {
        ...v1,
        serviceLevelAdjustment: 25,
        vatAmount: 28.62,
        driverPayout: 140.25,
      },
    ]) {
      const money = adminOrderMoney(order);
      expect(
        money.transportation +
          money.helper +
          money.additionalService +
          money.surcharge -
          money.discount +
          money.overtime +
          money.vatAmount,
      ).toBeCloseTo(money.paidAmount, 2);
    }
  });

  // The owner's sanity check: Total paid − VAT − Total driver cost = zomo fee,
  // and on a v1 order that fee is the booking-time commission. Orders built
  // the way `POST /api/orders` stamps them (pricing engine + payout split).
  for (const level of ["REGULAR", "PRIORITY", "POOLING"] as const) {
    for (const [transportFare, helperFee, assemblyFee, commissionRate] of [
      [400.21, 80, 0, 0.12],
      [87.37, 21, 45, 0.15],
      [55, 0, 0, 0.2],
      [133.33, 7, 12.5, 0.17],
    ] as const) {
      test(`v1 identity: ${level} ${transportFare}/${helperFee}/${assemblyFee} @ ${commissionRate}`, () => {
        const adj = serviceLevelAdjustment(level, transportFare);
        const price = roundCurrency(transportFare + helperFee + assemblyFee);
        const vatRate = 0.18;
        const vatAmount = vatAmountFor(roundCurrency(price + adj), vatRate);
        const payout = quotedOrderPayout({
          transportFare,
          serviceLevelAdjustment: adj,
          helperFee,
          assemblyFee,
          commissionRate,
        });
        const money = adminOrderMoney({
          price,
          serviceLevelAdjustment: adj,
          vatRate,
          vatAmount,
          overtimeFee: 0,
          helperOvertimeFee: 0,
          transportFare,
          helperFee,
          assemblyFee,
          commissionRate,
          driverPayout: payout.driverPayout,
          overtimeDriverPayout: 0,
          helperPayout: payout.helperPayout,
          assemblyPayout: payout.assemblyPayout,
        });

        expect(feeByIdentity(money)).toBe(money.feeAmount);
        expect(money.feeAmount).toBe(payout.commission);
        expect(money.driverTransport).toBe(payout.driverTransportPayout);
        expect(money.driverHelper).toBe(payout.helperPayout);
        expect(money.driverAdditionalService).toBe(payout.assemblyPayout);
      });
    }
  }

  test("Priority is a surcharge, not a discount", () => {
    const money = adminOrderMoney({ ...v1, serviceLevelAdjustment: 25 });
    expect(money.discount).toBe(0);
    expect(money.surcharge).toBe(25);
  });

  test("a pre-v1 order: transport is the price less helpers and assembly; the driver split is not stored", () => {
    const money = adminOrderMoney({
      ...v1,
      transportFare: null,
      price: 80,
      helperFee: 15,
      assemblyFee: 0,
      serviceLevelAdjustment: 0,
      vatAmount: 0,
      overtimeFee: 12.5,
      helperOvertimeFee: 5,
      driverPayout: 68,
      overtimeDriverPayout: 15.63,
      helperPayout: 0,
      assemblyPayout: 0,
    });
    expect(money.transportation).toBe(65);
    expect(money.helper).toBe(20);
    expect(money.overtime).toBe(12.5);
    expect(money.paidAmount).toBe(97.5);
    expect(money.feeAmount).toBe(13.87);
    expect(money.driverSplitStored).toBe(false);
    expect(money.driverTransport).toBe(68);
    expect(money.driverHelper).toBeNull();
    expect(money.driverAdditionalService).toBeNull();
    expect(money.driverOvertime).toBe(15.63);
    expect(money.totalDriverCost).toBe(83.63);
    // The identity holds for old orders too.
    expect(feeByIdentity(money)).toBe(money.feeAmount);
  });
});

test.describe("adminOrderContact", () => {
  const guestBase = {
    client: null,
    guestFirstName: " Nino ",
    guestLastName: "Beridze",
    guestEmail: "nino@example.ge",
    guestPhone: "+995555000111",
    guestClient: { zomoNumber: 100007, phone: "+995555000111" },
  };

  test("a guest is Not authorized, with the GC ID once paid", () => {
    expect(adminOrderContact(guestBase)).toEqual({
      isGuest: true,
      zomoId: "GC-100007",
      firstName: "Nino",
      lastName: "Beridze",
      email: "nino@example.ge",
      phone: "+995555000111",
    });
    expect(adminOrderContact({ ...guestBase, guestClient: null }).zomoId).toBe(
      null,
    );
  });

  test("an account uses its profile, hiding a phone placeholder email", () => {
    expect(
      adminOrderContact({
        ...guestBase,
        client: {
          name: "Giorgi B",
          email: "995555123456@phone.driver-app.invalid",
          phoneNumber: "+995555123456",
          clientProfile: {
            accountType: "BUSINESS",
            zomoNumber: 100002,
            firstName: "Giorgi",
            lastName: "Beridze",
            phone: null,
          },
        },
      }),
    ).toEqual({
      isGuest: false,
      zomoId: "BC-100002",
      firstName: "Giorgi",
      lastName: "Beridze",
      email: null,
      phone: "+995555123456",
    });
  });

  test("an account with no profile name falls back to the account name", () => {
    const contact = adminOrderContact({
      ...guestBase,
      client: {
        name: "Ana",
        email: "ana@example.ge",
        phoneNumber: null,
        clientProfile: null,
      },
    });
    expect(contact.firstName).toBe("Ana");
    expect(contact.zomoId).toBeNull();
  });
});

test("driver company: the order's fleet, then the driver's, then their own business", () => {
  const driver = {
    accountType: "BUSINESS" as const,
    companyName: "Own LLC",
    company: { companyName: "Fleet Ltd" },
  };
  expect(
    adminDriverCompanyName({ orderCompanyName: "Claimer Co", driver }),
  ).toBe("Claimer Co");
  expect(adminDriverCompanyName({ orderCompanyName: null, driver })).toBe(
    "Fleet Ltd",
  );
  expect(
    adminDriverCompanyName({
      orderCompanyName: null,
      driver: { ...driver, company: null },
    }),
  ).toBe("Own LLC");
  expect(
    adminDriverCompanyName({
      orderCompanyName: null,
      driver: { ...driver, accountType: "INDIVIDUAL", company: null },
    }),
  ).toBeNull();
});

test("a masked card shows the brand and last four only", () => {
  expect(maskedCard("Visa", "4242")).toBe("Visa •••• 4242");
  expect(maskedCard(null, "4242")).toBe("•••• 4242");
  // Never more than four digits, whatever reached the column.
  expect(maskedCard("Visa", "4111111111111111")).toBe("Visa •••• 1111");
  expect(maskedCard("Visa", "12")).toBeNull();
  expect(maskedCard("Visa", null)).toBeNull();
});

test.describe("adminPaymentAttempts", () => {
  const payment = {
    id: "pay_1",
    status: "PAID" as const,
    provider: "none",
    providerPaymentId: null,
    gatewayName: null,
    gatewayReference: null,
    bankRrn: null,
    cardBrand: null,
    cardLast4: null,
  };
  const savedCard = {
    brand: "Mastercard",
    last4: "5100",
    expMonth: 3,
    expYear: 2029,
  };

  test("no payment, no attempts", () => {
    expect(
      adminPaymentAttempts({
        payment: null,
        paymentMethodType: "CARD",
        savedCard,
      }),
    ).toEqual([]);
  });

  test("a saved card order shows the card and its expiry", () => {
    expect(
      adminPaymentAttempts({ payment, paymentMethodType: "CARD", savedCard }),
    ).toEqual([
      {
        identifier: "pay_1",
        status: "PAID",
        isSuccessful: true,
        cardNumber: "Mastercard •••• 5100",
        cardType: "saved",
        providerId: "none",
        externalId: null,
        bankRrn: null,
        cardExpiresAt: "03/2029",
      },
    ]);
  });

  test("a guest's one-off card has no expiry", () => {
    const [attempt] = adminPaymentAttempts({
      payment: { ...payment, cardBrand: "Visa", cardLast4: "4242" },
      paymentMethodType: "CARD",
      savedCard: null,
    });
    expect(attempt?.cardNumber).toBe("Visa •••• 4242");
    expect(attempt?.cardType).toBe("oneOff");
    expect(attempt?.cardExpiresAt).toBeNull();
  });

  test("an invoice payment shows its references and no card", () => {
    const [attempt] = adminPaymentAttempts({
      payment: {
        ...payment,
        status: "PENDING",
        provider: "invoice",
        providerPaymentId: "TRF-1",
        // Never gateway-confirmed: no order id leaks into the external id.
        gatewayReference: null,
        bankRrn: " 6001 ",
      },
      paymentMethodType: "BANK_TRANSFER",
      savedCard,
    });
    expect(attempt).toMatchObject({
      isSuccessful: null,
      cardNumber: null,
      cardType: null,
      providerId: "invoice",
      externalId: "TRF-1",
      bankRrn: "6001",
      cardExpiresAt: null,
    });
  });

  test("a failed payment is not successful; duplicate references show once", () => {
    const [attempt] = adminPaymentAttempts({
      payment: {
        ...payment,
        status: "FAILED",
        providerPaymentId: "X",
        gatewayReference: "X",
      },
      paymentMethodType: "CASH",
      savedCard: null,
    });
    expect(attempt?.isSuccessful).toBe(false);
    expect(attempt?.externalId).toBe("X");
  });
});

test("flattenLogPayload flattens nested JSON into readable pairs", () => {
  expect(
    flattenLogPayload({
      reference: "GE-1",
      gateway: { name: "invoice", ref: null },
      to: ["a@b.ge", "c@d.ge"],
      ok: true,
    }),
  ).toEqual([
    ["reference", "GE-1"],
    ["gateway.name", "invoice"],
    ["to", "a@b.ge, c@d.ge"],
    ["ok", "true"],
  ]);
  expect(flattenLogPayload(null)).toEqual([]);
  expect(flattenLogPayload("plain")).toEqual([["value", "plain"]]);
});

test.describe("buildOrderLog", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 13, 10, minute));
  const base: OrderLogSource = {
    order: {
      reference: "GE-48210",
      status: "COMPLETED",
      paymentType: "REGULAR",
      paymentMethodType: "CARD",
      createdAt: at(0),
      updatedAt: at(50),
      claimedAt: null,
      acceptedAt: null,
      cancelledAt: null,
      inTransitAt: at(20),
      completedAt: at(40),
      invoiceSentAt: null,
      receivedBy: "Nino",
      waitingMinutes: null,
      paidAmount: 118,
      driverZomoId: "ZI-100003",
      companyName: null,
    },
    payment: {
      provider: "none",
      amount: 118,
      status: "PAID",
      createdAt: at(1),
      paidAt: at(1),
      gatewayConfirmedAt: null,
      gatewayName: null,
      gatewayReference: null,
    },
    offers: [
      {
        status: "ACCEPTED",
        driverZomoId: "ZI-100003",
        createdAt: at(5),
        expiresAt: at(7),
        respondedAt: at(6),
      },
    ],
    rejections: [],
    cargoPhotos: [],
    podPhotos: [{ createdAt: at(39), takenAt: at(38) }],
    walletEntries: [
      {
        type: "JOB_PAYOUT",
        amountTetri: 8500,
        driverZomoId: "ZI-100003",
        createdAt: at(40),
      },
    ],
    creditHold: null,
    serviceSnapshotLockedAt: at(20),
    audits: [
      {
        action: "order.invoice_resend",
        actor: "admin@zomo.ge",
        metadata: { reference: "GE-48210" },
        createdAt: at(10),
      },
    ],
  };

  test("lists every recorded step, oldest first", () => {
    expect(buildOrderLog(base).map((entry) => entry.type)).toEqual([
      "order.created",
      "payment.created",
      "payment.paid",
      "offer.sent",
      "offer.accepted",
      "order.invoice_resend",
      "trip.started",
      "document.provider_locked",
      "pod.photo_uploaded",
      "order.completed",
      "wallet.job_payout",
    ]);
  });

  test("payloads are readable key/values", () => {
    const log = buildOrderLog(base);
    expect(log[0]?.payload).toEqual([
      ["reference", "GE-48210"],
      ["type", "REGULAR"],
      ["paymentMethod", "CARD"],
      ["paidAmount", "118.00 GEL"],
    ]);
    expect(log.find((e) => e.type === "wallet.job_payout")?.payload).toEqual([
      ["driver", "ZI-100003"],
      ["amount", "85.00 GEL"],
    ]);
    expect(log.find((e) => e.type === "order.invoice_resend")?.payload).toEqual(
      [
        ["actor", "admin@zomo.ge"],
        ["reference", "GE-48210"],
      ],
    );
    expect(log.find((e) => e.type === "offer.sent")?.payload).toEqual([
      ["driver", "ZI-100003"],
      ["expiresAt", "13/11/2026 14:07"],
    ]);
  });

  test("claim and accept are logged at their exact times", () => {
    // A driver's own claim: one instant for both.
    const own = buildOrderLog({
      ...base,
      order: { ...base.order, claimedAt: at(6), acceptedAt: at(6) },
    });
    expect(own.find((e) => e.type === "order.claimed")).toEqual({
      type: "order.claimed",
      at: at(6),
      payload: [["driver", "ZI-100003"]],
    });
    expect(own.find((e) => e.type === "order.accepted")?.at).toEqual(at(6));

    // A company claim, dispatched later: the claim names the company only.
    const fleet = buildOrderLog({
      ...base,
      offers: [],
      order: {
        ...base.order,
        claimedAt: at(3),
        acceptedAt: at(9),
        companyName: "Fleet LLC",
      },
    });
    expect(fleet.map((e) => e.type).slice(0, 5)).toEqual([
      "order.created",
      "payment.created",
      "payment.paid",
      "order.claimed",
      "order.accepted",
    ]);
    expect(fleet.find((e) => e.type === "order.claimed")?.payload).toEqual([
      ["company", "Fleet LLC"],
    ]);
    expect(fleet.find((e) => e.type === "order.accepted")).toEqual({
      type: "order.accepted",
      at: at(9),
      payload: [["driver", "ZI-100003"]],
    });
  });

  test("a cancelled order is logged at cancelledAt, without the fallback note", () => {
    const log = buildOrderLog({
      ...base,
      order: {
        ...base.order,
        status: "CANCELLED",
        cancelledAt: at(30),
        inTransitAt: null,
        completedAt: null,
      },
      payment: null,
      offers: [],
      podPhotos: [],
      walletEntries: [],
      serviceSnapshotLockedAt: null,
      audits: [],
    });
    expect(log).toEqual([
      expect.objectContaining({ type: "order.created" }),
      { type: "order.cancelled", at: at(30), payload: [] },
    ]);
  });

  test("a cancelled order without cancelledAt (before the column) is logged at its last update; unset steps are left out", () => {
    const log = buildOrderLog({
      ...base,
      order: {
        ...base.order,
        status: "CANCELLED",
        inTransitAt: null,
        completedAt: null,
      },
      payment: null,
      offers: [],
      podPhotos: [],
      walletEntries: [],
      serviceSnapshotLockedAt: null,
      audits: [],
    });
    expect(log.map((entry) => entry.type)).toEqual([
      "order.created",
      "order.cancelled",
    ]);
    expect(log[1]?.at).toEqual(at(50));
  });
});
