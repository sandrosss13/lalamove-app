"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MAX_ADMIN_CANCEL_REASON_LENGTH } from "@/lib/orders/admin-cancel-rules";
import {
  MAX_REFUND_REASON_LENGTH,
  MAX_REFUND_TITLE_LENGTH,
} from "@/lib/orders/refund-rules";

/*
 * The super admin's actions on the admin order page: cancel the order, and
 * record / complete / void refunds. Each calls its own admin endpoint, which
 * re-checks the role and every rule; on success the server page re-renders
 * (`router.refresh()`), so what is shown comes from the database.
 */

type Message = { tone: "error" | "success"; text: string };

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

async function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function MessageLine({ message }: { message: Message | null }) {
  if (!message) {
    return null;
  }

  return (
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
  );
}

/**
 * "Cancel order" with its required reason. On success for a paid order the
 * page reopens with the refund form open (`?refund=new`).
 */
export function AdminCancelOrder({ orderId }: { orderId: string }) {
  const t = useTranslations("admin.orderManagement");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  async function submit() {
    setBusy(true);
    setMessage(null);

    try {
      const response = await postJson(
        `/api/admin/orders/${encodeURIComponent(orderId)}/cancel`,
        { reason },
      );

      if (!response.ok) {
        setMessage({
          tone: "error",
          text: await readErrorMessage(response, t("cancelFailed")),
        });
        return;
      }

      const body = (await response.json().catch(() => null)) as {
        wasPaid?: boolean;
      } | null;

      setOpen(false);
      setMessage({ tone: "success", text: t("orderCancelledMessage") });

      if (body?.wasPaid) {
        router.replace(
          `/admin/orders/${encodeURIComponent(orderId)}?refund=new`,
        );
      }
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: t("cancelFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {open ? (
        <div className="flex max-w-xl flex-col gap-2 rounded-lg border border-destructive/40 p-3">
          <Label htmlFor="admin-cancel-reason">{t("cancelReason")}</Label>
          <Textarea
            id="admin-cancel-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t("cancelReasonPlaceholder")}
            maxLength={MAX_ADMIN_CANCEL_REASON_LENGTH}
            rows={3}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={busy || reason.trim() === ""}
              onClick={() => void submit()}
            >
              {busy ? t("cancelling") : t("confirmCancel")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("keepOrder")}
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setMessage(null);
              setOpen(true);
            }}
          >
            {t("cancelOrder")}
          </Button>
        </div>
      )}
      <MessageLine message={message} />
    </div>
  );
}

/**
 * "Create refund": title, amount, reason and an optional driver charge.
 * Records it as Pending; nothing is charged until it is completed.
 */
export function CreateRefund({
  orderId,
  initiallyOpen,
  remainingLabel,
  driverChargeMaxLabel,
}: {
  orderId: string;
  /** Opened from a cancellation of a paid order (`?refund=new`). */
  initiallyOpen: boolean;
  /** What may still be refunded, formatted. */
  remainingLabel: string;
  /** What may still be charged to the driver, formatted; null when none may. */
  driverChargeMaxLabel: string | null;
}) {
  const t = useTranslations("admin.orderManagement");
  const router = useRouter();
  const [open, setOpen] = useState(initiallyOpen);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [driverCharge, setDriverCharge] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  async function submit() {
    setBusy(true);
    setMessage(null);

    try {
      const response = await postJson(
        `/api/admin/orders/${encodeURIComponent(orderId)}/refunds`,
        {
          title,
          reason,
          amount,
          driverChargeAmount: driverCharge.trim() === "" ? null : driverCharge,
        },
      );

      if (!response.ok) {
        setMessage({
          tone: "error",
          text: await readErrorMessage(response, t("refundActionFailed")),
        });
        return;
      }

      setTitle("");
      setAmount("");
      setReason("");
      setDriverCharge("");
      setOpen(false);
      setMessage({ tone: "success", text: t("refundCreated") });
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: t("refundActionFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {open ? (
        <div
          id="refund-form"
          className="grid max-w-2xl gap-3 rounded-lg border border-border p-3 sm:grid-cols-2"
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-title">{t("refundTitle")}</Label>
            <Input
              id="refund-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={MAX_REFUND_TITLE_LENGTH}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-amount">{t("refundAmount")}</Label>
            <Input
              id="refund-amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              {t("remainingRefundable", { max: remainingLabel })}
            </span>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <Label htmlFor="refund-reason">{t("refundReason")}</Label>
            <Textarea
              id="refund-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={MAX_REFUND_REASON_LENGTH}
              rows={2}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-driver-charge">{t("chargeDriver")}</Label>
            <Input
              id="refund-driver-charge"
              inputMode="decimal"
              value={driverCharge}
              disabled={driverChargeMaxLabel === null}
              onChange={(event) => setDriverCharge(event.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              {driverChargeMaxLabel === null
                ? t("driverChargeUnavailable")
                : t("driverChargeHint", { max: driverChargeMaxLabel })}
            </span>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Button
              size="sm"
              disabled={
                busy ||
                title.trim() === "" ||
                reason.trim() === "" ||
                amount.trim() === ""
              }
              onClick={() => void submit()}
            >
              {busy ? t("savingRefund") : t("saveRefund")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("close")}
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button
            size="sm"
            onClick={() => {
              setMessage(null);
              setOpen(true);
            }}
          >
            {t("createRefund")}
          </Button>
        </div>
      )}
      <MessageLine message={message} />
    </div>
  );
}

/** "Mark completed" and "Void" on a pending refund's row. */
export function RefundRowActions({
  orderId,
  refundId,
  reference,
}: {
  orderId: string;
  refundId: string;
  reference: string;
}) {
  const t = useTranslations("admin.orderManagement");
  const router = useRouter();
  const [busy, setBusy] = useState<"complete" | "cancel" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  async function run(action: "complete" | "cancel") {
    const confirmText =
      action === "complete"
        ? t("confirmCompleteRefund", { reference })
        : t("confirmVoidRefund", { reference });

    if (!window.confirm(confirmText)) {
      return;
    }

    setBusy(action);
    setMessage(null);

    try {
      const response = await postJson(
        `/api/admin/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}/${action}`,
        {},
      );

      if (!response.ok) {
        setMessage({
          tone: "error",
          text: await readErrorMessage(response, t("refundActionFailed")),
        });
        return;
      }

      router.refresh();
    } catch {
      setMessage({ tone: "error", text: t("refundActionFailed") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          disabled={busy !== null}
          onClick={() => void run("complete")}
        >
          {busy === "complete" ? t("savingRefund") : t("completeRefund")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void run("cancel")}
        >
          {t("voidRefund")}
        </Button>
      </div>
      <MessageLine message={message} />
    </div>
  );
}
