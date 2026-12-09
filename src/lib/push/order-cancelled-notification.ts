// Reads device tokens through Prisma and sends through the push service;
// server code only.
import "server-only";

import { usersAcceptingPush } from "@/lib/notifications/settings";
import { prisma } from "@/lib/prisma";
import { ORDER_CANCELLED_PUSH_COPY } from "@/lib/push/copy";
import { buildOrderCancelledPushMessage } from "@/lib/push/rules";
import { getPushSender } from "@/lib/push/sender";

/**
 * Push "your order was cancelled" to each account's devices — the order's
 * driver and the fleet that claimed it — after Zomo staff cancelled it.
 *
 * Gated as a **job reminder** in the recipient's notification settings: it
 * is about a job they already hold, which is that category's meaning, and
 * like a reminder it is urgent (quiet hours do not hold it back).
 *
 * **Never throws**: the cancellation has already committed and the inbox
 * entry records it; a push only makes it sooner. Dead tokens are pruned, as
 * the offer push does.
 */
export async function notifyOrderCancelled(
  orderId: string,
  userIds: readonly string[],
): Promise<void> {
  try {
    const sender = getPushSender();

    if (!sender.enabled || userIds.length === 0) {
      return;
    }

    const now = new Date();
    const recipients = await usersAcceptingPush(
      "JOB_REMINDERS",
      [...new Set(userIds)],
      now,
    );

    if (recipients.size === 0) {
      return;
    }

    const devices = await prisma.deviceToken.findMany({
      where: {
        userId: { in: [...recipients] },
        session: { expiresAt: { gt: now } },
      },
      select: { token: true, locale: true },
    });

    if (devices.length === 0) {
      return;
    }

    const { invalidTokens } = await sender.send(
      devices.map((device) =>
        buildOrderCancelledPushMessage({
          token: device.token,
          orderId,
          ...ORDER_CANCELLED_PUSH_COPY[device.locale],
        }),
      ),
    );

    if (invalidTokens.length > 0) {
      await prisma.deviceToken.deleteMany({
        where: { token: { in: invalidTokens } },
      });
    }
  } catch (error) {
    console.error("Failed to push an order cancellation:", error);
  }
}
