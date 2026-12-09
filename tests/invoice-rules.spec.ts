/**
 * Invoice clients (`src/lib/orders/invoice-rules.ts`): who may be invoiced,
 * the payment type an order snapshots at booking, the pay route's refusal,
 * the admin request bodies, how an invoice order's payment reads, and that
 * an invoice job credits its driver on completion. Pure —
 * no database, no server.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  CLIENT_PAYMENT_TYPES,
  INVOICE_GATEWAY_NAME,
  INVOICE_RESEND_ROLES,
  MARK_INVOICE_PAID_ROLES,
  MAX_INVOICE_REFERENCE_LENGTH,
  clientPaymentTypeRefusal,
  invoicePaymentState,
  invoiceResendRefusal,
  isClientPaymentType,
  markInvoicePaidRefusal,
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
        payment: { status: "PAID" },
      }),
    ).toBe("NOT_INVOICE");
  });

  test("awaiting until the payment is PAID, paid after", () => {
    expect(
      invoicePaymentState({
        paymentType: "INVOICE",
        payment: { status: "PENDING" },
      }),
    ).toBe("AWAITING");
    expect(invoicePaymentState({ paymentType: "INVOICE", payment: null })).toBe(
      "AWAITING",
    );
    expect(
      invoicePaymentState({
        paymentType: "INVOICE",
        payment: { status: "PAID" },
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

test.describe("driver credit", () => {
  // An invoice is post-payment: the company pays after delivery, so the
  // driver is credited on completion with no gateway confirmation at all.
  const job = (
    orderStatus: string,
    paymentType: "REGULAR" | "INVOICE",
    gatewayConfirmed = false,
  ) =>
    walletCreditDecisionFor({
      orderStatus,
      paymentMethodType: "BANK_TRANSFER",
      gatewayConfirmed,
      paymentType,
      orderCompanyId: null,
      claimedAs: "INDEPENDENT",
      driver: { companyId: null },
    });

  test("an invoice job credits on completion, unconfirmed", () => {
    expect(job("COMPLETED", "INVOICE")).toEqual({ kind: "CREDIT" });
  });

  test("never before completion, whatever the invoice's payment", () => {
    for (const status of ["PENDING", "ACCEPTED", "IN_TRANSIT", "CANCELLED"]) {
      expect(job(status, "INVOICE", true)).toEqual({
        kind: "SKIP",
        reason: "NOT_COMPLETED",
      });
    }
  });

  test("a regular bank-transfer job still waits for a confirmation", () => {
    expect(job("COMPLETED", "REGULAR")).toEqual({
      kind: "SKIP",
      reason: "NOT_GATEWAY_CONFIRMED",
    });
  });

  test("company and roster rules still apply to an invoice job", () => {
    expect(
      walletCreditDecisionFor({
        orderStatus: "COMPLETED",
        paymentMethodType: "BANK_TRANSFER",
        gatewayConfirmed: false,
        paymentType: "INVOICE",
        orderCompanyId: "company",
        claimedAs: "INDEPENDENT",
        driver: { companyId: null },
      }),
    ).toEqual({ kind: "SKIP", reason: "COMPANY_JOB" });
  });
});

test.describe("mark invoice paid", () => {
  test("only an invoice order, in any status but cancelled", () => {
    expect(
      markInvoicePaidRefusal({ paymentType: "REGULAR", status: "COMPLETED" }),
    ).toBe("NOT_INVOICE");
    for (const status of [
      "INITIATED",
      "PENDING",
      "CLAIMED",
      "ACCEPTED",
      "IN_TRANSIT",
      "COMPLETED",
    ]) {
      expect(markInvoicePaidRefusal({ paymentType: "INVOICE", status })).toBe(
        null,
      );
    }
    expect(
      markInvoicePaidRefusal({ paymentType: "INVOICE", status: "CANCELLED" }),
    ).toBe("ORDER_CANCELLED");
  });

  test("the invoice provider is never the no-gateway marker", () => {
    expect(INVOICE_GATEWAY_NAME).toBe("invoice");
    expect(INVOICE_GATEWAY_NAME).not.toBe("none");
  });

  test("it has no wallet effect: no confirmation, no ledger call", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "lib", "orders", "invoice-payment.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/confirmGatewayPayment\(|creditWalletForOrder/);
    expect(source).not.toMatch(/gatewayReference\s*:/);
  });
});

test("staff roles", () => {
  expect([...MARK_INVOICE_PAID_ROLES]).toEqual(["SUPER_ADMIN"]);
  expect([...INVOICE_RESEND_ROLES].sort()).toEqual(
    ["SUPER_ADMIN", "SUPPORT", "USER_MANAGER"].sort(),
  );
});
