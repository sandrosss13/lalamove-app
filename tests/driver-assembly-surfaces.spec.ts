import { expect, test } from "@playwright/test";

import { buildHubPayoutLines } from "@/components/driver-hub/hub-job-parts";
import { LOADS_SELECT } from "@/lib/loads/select";
import {
  ASSEMBLY_ITEMS_SELECT,
  assemblyItemsOf,
  formatAssemblyItem,
} from "@/lib/orders/assembly-items";

/**
 * Furniture disassembly / assembly on the carrier side: the driver's payout
 * split gains an Assembly line (a pass-through inside `driverPayout`), and the
 * serviced items are shown per line, with no price.
 */

const LABELS = {
  payout: "Payout",
  transport: "Transport",
  helpers: "Helpers",
  assembly: "Assembly",
  overtime: () => "Overtime",
};

test.describe("buildHubPayoutLines with furniture assembly", () => {
  test("splits transport, helpers and assembly, transport net of both", () => {
    expect(
      buildHubPayoutLines(
        {
          driverPayout: 576.18,
          overtimeDriverPayout: 0,
          waitingMinutes: null,
          helperPayout: 80,
          assemblyPayout: 144,
        },
        LABELS,
      ),
    ).toEqual([
      { label: "Transport", amountGel: 352.18 },
      { label: "Helpers", amountGel: 80 },
      { label: "Assembly", amountGel: 144 },
    ]);
  });

  test("assembly alone still splits off transport", () => {
    expect(
      buildHubPayoutLines(
        {
          driverPayout: 158.5,
          overtimeDriverPayout: 0,
          waitingMinutes: null,
          helperPayout: 0,
          assemblyPayout: 58.5,
        },
        LABELS,
      ),
    ).toEqual([
      { label: "Transport", amountGel: 100 },
      { label: "Assembly", amountGel: 58.5 },
    ]);
  });

  test("no pass-throughs keeps the single payout line", () => {
    expect(
      buildHubPayoutLines(
        { driverPayout: 100, overtimeDriverPayout: 0, waitingMinutes: null },
        LABELS,
      ),
    ).toEqual([{ label: "Payout", amountGel: 100 }]);
  });
});

test.describe("assembly items for carriers", () => {
  test("keeps serviced lines only and formats them per item", () => {
    const items = assemblyItemsOf([
      {
        label: "Double bed frame",
        quantity: 1,
        assemblyService: "DISASSEMBLY_REASSEMBLY",
      },
      { label: "Box, medium", quantity: 15, assemblyService: null },
      { label: "Desk", quantity: 2, assemblyService: "ASSEMBLY" },
    ]);
    const names = {
      DISASSEMBLY: "Disassembly",
      ASSEMBLY: "Assembly",
      DISASSEMBLY_REASSEMBLY: "Disassembly & reassembly",
    } as const;
    expect(
      items.map((item) => formatAssemblyItem(item, (k) => names[k])),
    ).toEqual([
      "Double bed frame × 1 — Disassembly & reassembly",
      "Desk × 2 — Assembly",
    ]);
  });

  test("the item selects never read a price", () => {
    expect(ASSEMBLY_ITEMS_SELECT.select).not.toHaveProperty(
      "assemblyUnitPrice",
    );
    expect(LOADS_SELECT.items.select).toEqual({
      label: true,
      quantity: true,
      assemblyService: true,
    });
    expect(LOADS_SELECT).toHaveProperty("assemblyPayout", true);
    expect(LOADS_SELECT).not.toHaveProperty("assemblyFee");
  });
});
