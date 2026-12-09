/**
 * How a booked furniture service reads on an order line, wherever the order's
 * items are listed (checkout, order details, PDF, emails):
 * "Double bed frame × 1 — Disassembly & reassembly".
 *
 * Pure and Prisma-free; the caller passes the translated service name
 * (`common.shared.assemblyKind.<KIND>`).
 */

import {
  isAssemblyServiceKind,
  type AssemblyServiceKind,
} from "@/lib/orders/assembly";

/** One stored `OrderItem`'s columns this reads. */
export type AssemblyItemLine = {
  label: string;
  quantity: number;
  assemblyService: string | null;
};

/** `Label × qty — Service`, or `null` when no service is booked on the line. */
export function assemblyLineText(
  item: AssemblyItemLine,
  serviceName: (kind: AssemblyServiceKind) => string,
): string | null {
  if (!isAssemblyServiceKind(item.assemblyService)) {
    return null;
  }
  return `${item.label} × ${item.quantity} — ${serviceName(item.assemblyService)}`;
}

/** Every serviced line of an order, as `assemblyLineText`, in order. */
export function assemblyLineTexts(
  items: readonly AssemblyItemLine[],
  serviceName: (kind: AssemblyServiceKind) => string,
): string[] {
  return items.flatMap((item) => {
    const text = assemblyLineText(item, serviceName);
    return text === null ? [] : [text];
  });
}
