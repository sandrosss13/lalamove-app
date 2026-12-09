"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_INVOICE_REFERENCE_LENGTH } from "@/lib/orders/invoice-rules";

/** The API's `{ error }` message, or `fallback`. */
async function readErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const body: unknown = await response.json().catch(() => null);

  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }

  return fallback;
}

/**
 * The two staff actions on an **invoice order** (admin order page):
 *
 * - **Mark invoice paid** — with an optional bank transfer reference
 *   (`POST /api/admin/orders/[id]/invoice/mark-paid`). Records the company's
 *   transfer only — the driver is credited at completion regardless. Shown
 *   only while the invoice is unpaid and the order not cancelled, and only to
 *   roles that may press it.
 * - **Resend invoice** — emails the invoice PDF to the client again
 *   (`POST /api/admin/orders/[id]/invoice/resend`), waiting for the answer.
 *
 * Each success re-renders the server page (`router.refresh()`), so the
 * payment status, paid time and sent time shown above come from the database.
 */
export function InvoiceActions({
  orderId,
  canMarkPaid,
  canResend,
}: {
  orderId: string;
  /** Unpaid, not cancelled, and the viewer's role may mark it paid. */
  canMarkPaid: boolean;
  /** The order is in a status an invoice can be sent for. */
  canResend: boolean;
}) {
  const t = useTranslations("admin.adminOrders");
  const router = useRouter();
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState<"markPaid" | "resend" | null>(null);
  const [message, setMessage] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  async function run(
    action: "markPaid" | "resend",
    url: string,
    body: unknown,
    success: string,
  ) {
    setBusy(action);
    setMessage(null);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        setMessage({
          tone: "error",
          text: await readErrorMessage(response, t("invoiceActionFailed")),
        });
        return;
      }

      setMessage({ tone: "success", text: success });
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: t("invoiceActionFailed") });
    } finally {
      setBusy(null);
    }
  }

  if (!canMarkPaid && !canResend) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 pt-2">
      {canMarkPaid ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={t("bankReferencePlaceholder")}
            aria-label={t("bankReference")}
            maxLength={MAX_INVOICE_REFERENCE_LENGTH}
            className="w-full max-w-64"
          />
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void run(
                "markPaid",
                `/api/admin/orders/${encodeURIComponent(orderId)}/invoice/mark-paid`,
                { reference },
                t("invoiceMarkedPaid"),
              )
            }
          >
            {busy === "markPaid" ? t("saving") : t("markInvoicePaid")}
          </Button>
        </div>
      ) : null}
      {canResend ? (
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void run(
                "resend",
                `/api/admin/orders/${encodeURIComponent(orderId)}/invoice/resend`,
                {},
                t("invoiceResent"),
              )
            }
          >
            {busy === "resend" ? t("sending") : t("resendInvoice")}
          </Button>
        </div>
      ) : null}
      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={
            message.tone === "error"
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
