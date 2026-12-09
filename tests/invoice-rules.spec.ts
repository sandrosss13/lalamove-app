/**
 * Invoice clients (`src/lib/orders/invoice-rules.ts`): who may be invoiced,
 * the payment type an order snapshots at booking, the pay route's refusal,
 * the admin request bodies and how an invoice order's payment reads. Pure —
 * no database, no server.
 */

import { expect, test } from "@playwright/test";

import {
  CLIENT_PAYMENT_TYPES,
  INVOICE_GATEWAY_NAME,
  INVOICE_RESEND_ROLES,
  MARK_INVOICE_PAID_ROLES,
  MAX_INVOICE_REFERENCE_LENGTH,
  clientPaymentTypeRefusal,
  invoiceGatewayReference,
  invoicePaymentState,
  invoiceResendRefusal,
  isClientPaymentType,
  orderPaymentTypeFor,
  parseClientPaymentTypeBody,
  parseMarkInvoicePaidBody,
  payRouteRefusesOrder,
} from "@/lib/orders/invoice-rules";
import { walletCreditDecisionFor } from "@/lib/wallet/rules";

test.describe("who may be invoiced", () => {
  test("only a business client may be switched to INVOICE", () => {
    expect(clientPaymentTypeRefusal("BUSINESS", "INVOICE")).toBeNull();
    expect(clientPaymentTypeRefusal("INDIVIDUAL", "INVOICE")).toBe(
      "NOT_BUSINESS",
    );
  });

  test("anyone may be switched back to REGULAR", () => {
    expect(clientPaymentTypeRefusal("BUSINESS", "REGULAR")).toBeNull();
    expect(clientPaymentTypeRefusal("INDIVIDUAL", "REGULAR")).toBeNull();
  });
});

test.describe("the order's payment type snapshot", () => {
  test("INVOICE only for a business profile set to INVOICE", () => {
    expect(
      orderPaymentTypeFor({ accountType: "BUSINESS", paymentType: "INVOICE" }),
    ).toBe("INVOICE");
    expect(
      orderPaymentTypeFor({ accountType: "BUSINESS", paymentType: "REGULAR" }),
    ).toBe("REGULAR");
  });

  test("an individual left at INVOICE is not honoured", () => {
    expect(
      orderPaymentTypeFor({
        accountType: "INDIVIDUAL",
        paymentType: "INVOICE",
      }),
    ).toBe("REGULAR");
  });

  test("a guest (no profile) is always REGULAR", () => {
    expect(orderPaymentTypeFor(null)).toBe("REGULAR");
  });
});

test("the pay route refuses invoice orders only", () => {
  expect(payRouteRefusesOrder({ paymentType: "INVOICE" })).toBe(true);
  expect(payRouteRefusesOrder({ paymentType: "REGULAR" })).toBe(false);
});

test.describe("PATCH payment-type body", () => {
  test("accepts the two types", () => {
    for (const paymentType of CLIENT_PAYMENT_TYPES) {
      expect(parseClientPaymentTypeBody({ paymentType })).toEqual({
        paymentType,
      });
      expect(isClientPaymentType(paymentType)).toBe(true);
    }
  });

  test("refuses anything else", () => {
    for (const raw of [
      null,
      "INVOICE",
      [],
      {},
      { paymentType: "invoice" },
      { paymentType: "CARD" },
      { paymentType: 1 },
    ]) {
      expect(parseClientPaymentTypeBody(raw)).toEqual({
        error: "INVALID_BODY",
      });
    }
  });
});

test.describe("mark-paid body", () => {
  test("no body, no reference, or a blank one is 'no reference'", () => {
    for (const raw of [null, undefined, {}, { reference: null }]) {
      expect(parseMarkInvoicePaidBody(raw)).toEqual({ reference: null });
    }
    expect(parseMarkInvoicePaidBody({ reference: "   " })).toEqual({
      reference: null,
    });
  });

  test("a reference is trimmed", () => {
    expect(parseMarkInvoicePaidBody({ reference: "  TBC-778812 " })).toEqual({
      reference: "TBC-778812",
    });
  });

  test("a reference at the limit passes; one over is refused", () => {
    const max = "x".repeat(MAX_INVOICE_REFERENCE_LENGTH);
    expect(parseMarkInvoicePaidBody({ reference: max })).toEqual({
      reference: max,
    });
    expect(parseMarkInvoicePaidBody({ reference: `${max}x` })).toEqual({
      error: "REFERENCE_TOO_LONG",
    });
  });

  test("a wrong shape is refused", () => {
    for (const raw of ["ref", 5, [], { reference: 42 }]) {
      expect(parseMarkInvoicePaidBody(raw)).toEqual({ error: "INVALID_BODY" });
    }
  });
});

test.describe("invoice payment state", () => {
  test("a regular order is not an invoice", () => {
    expect(
      invoicePaymentState({
        paymentType: "REGULAR",
        payment: { gatewayConfirmedAt: new Date() },
      }),
    ).toBe("NOT_INVOICE");
  });

  test("awaiting until confirmed, paid after", () => {
    expect(
      invoicePaymentState({
        paymentType: "INVOICE",
        payment: { gatewayConfirmedAt: null },
      }),
    ).toBe("AWAITING");
    expect(invoicePaymentState({ paymentType: "INVOICE", payment: null })).toBe(
      "AWAITING",
    );
    expect(
      invoicePaymentState({
        paymentType: "INVOICE",
        payment: { gatewayConfirmedAt: new Date("2026-12-12T10:00:00Z") },
      }),
    ).toBe("PAID");
  });
});

test.describe("resend", () => {
  test("only an invoice order, booked and not cancelled", () => {
    expect(
      invoiceResendRefusal({ paymentType: "REGULAR", status: "PENDING" }),
    ).toBe("NOT_INVOICE");
    for (const status of [
      "PENDING",
      "CLAIMED",
      "ACCEPTED",
      "IN_TRANSIT",
      "COMPLETED",
    ]) {
      expect(invoiceResendRefusal({ paymentType: "INVOICE", status })).toBe(
        null,
      );
    }
    for (const status of ["INITIATED", "CANCELLED"]) {
      expect(invoiceResendRefusal({ paymentType: "INVOICE", status })).toBe(
        "NOT_SENDABLE",
      );
    }
  });
});

test.describe("settlement", () => {
  test("the confirmation is recorded as the invoice gateway, keyed by order", () => {
    expect(INVOICE_GATEWAY_NAME).toBe("invoice");
    // Never the "no gateway" marker `confirmGatewayPayment` refuses.
    expect(INVOICE_GATEWAY_NAME).not.toBe("none");
    // Stable per order, so a repeat press is the same confirmation.
    expect(invoiceGatewayReference("ord_1")).toBe(
      invoiceGatewayReference("ord_1"),
    );
    expect(invoiceGatewayReference("ord_1")).not.toBe(
      invoiceGatewayReference("ord_2"),
    );
  });

  // An invoice order is BANK_TRANSFER; the wallet rule must credit it once it
  // is both completed and confirmed — in either order — and never before.
  const job = (orderStatus: string, gatewayConfirmed: boolean) =>
    walletCreditDecisionFor({
      orderStatus,
      paymentMethodType: "BANK_TRANSFER",
      gatewayConfirmed,
      orderCompanyId: null,
      claimedAs: "INDEPENDENT",
      driver: { companyId: null },
    });

  test("credits only when completed and marked paid", () => {
    expect(job("IN_TRANSIT", true)).toEqual({
      kind: "SKIP",
      reason: "NOT_COMPLETED",
    });
    expect(job("COMPLETED", false)).toEqual({
      kind: "SKIP",
      reason: "NOT_GATEWAY_CONFIRMED",
    });
    expect(job("COMPLETED", true)).toEqual({ kind: "CREDIT" });
  });
});

test("staff roles", () => {
  expect([...MARK_INVOICE_PAID_ROLES]).toEqual(["SUPER_ADMIN"]);
  expect([...INVOICE_RESEND_ROLES].sort()).toEqual(
    ["SUPER_ADMIN", "SUPPORT", "USER_MANAGER"].sort(),
  );
});
