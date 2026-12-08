/**
 * The furniture services booked on an order, as a carrier reads them: one
 * entry per `OrderItem` line carrying an `assemblyService`, e.g. "Double bed
 * frame × 1 — Disassembly & reassembly". No money: the driver's assembly pay
 * is `Order.assemblyPayout`, never the line's client price.
 *
 * Pure (a Prisma select fragment is a plain object), so loaders, serializers
 * and the browser share it.
 */

import {
  isAssemblyServiceKind,
  type AssemblyServiceKind,
} from "@/lib/orders/assembly";

/** The `items` relation select every carrier loader uses. */
export const ASSEMBLY_ITEMS_SELECT = {
  where: { assemblyService: { not: null } },
  orderBy: { id: "asc" },
  select: { label: true, quantity: true, assemblyService: true },
} as const;

/** One serviced line: the snapshot label, its quantity and the service. */
export type AssemblyItem = {
  label: string;
  quantity: number;
  assemblyService: AssemblyServiceKind;
};

/** The selected rows as `AssemblyItem`s (rows without a service dropped). */
export function assemblyItemsOf(
  items:
    | readonly {
        label: string;
        quantity: number;
        assemblyService: string | null;
      }[]
    | null
    | undefined,
): AssemblyItem[] {
  const out: AssemblyItem[] = [];
  for (const item of items ?? []) {
    if (isAssemblyServiceKind(item.assemblyService)) {
      out.push({
        label: item.label,
        quantity: item.quantity,
        assemblyService: item.assemblyService,
      });
    }
  }
  return out;
}

/**
 * One line of text, "Double bed frame × 1 — Disassembly & reassembly", with
 * the service named by `serviceLabel` (the caller's translation).
 */
export function formatAssemblyItem(
  item: AssemblyItem,
  serviceLabel: (kind: AssemblyServiceKind) => string,
): string {
  return `${item.label} × ${item.quantity} — ${serviceLabel(item.assemblyService)}`;
}
