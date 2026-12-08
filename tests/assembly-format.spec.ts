import { expect, test } from "@playwright/test";

import {
  assemblyLineText,
  assemblyLineTexts,
} from "@/lib/orders/assembly-format";

const NAMES = {
  DISASSEMBLY: "Disassembly",
  ASSEMBLY: "Assembly",
  DISASSEMBLY_REASSEMBLY: "Disassembly & reassembly",
} as const;

test.describe("assemblyLineText", () => {
  test("label × quantity — service", () => {
    expect(
      assemblyLineText(
        {
          label: "Double bed frame",
          quantity: 1,
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        (kind) => NAMES[kind],
      ),
    ).toBe("Double bed frame × 1 — Disassembly & reassembly");
  });

  test("no (or an unknown) service is no line", () => {
    const name = (kind: keyof typeof NAMES) => NAMES[kind];
    expect(
      assemblyLineText(
        { label: "Box", quantity: 3, assemblyService: null },
        name,
      ),
    ).toBeNull();
    expect(
      assemblyLineText(
        { label: "Box", quantity: 3, assemblyService: "REPAINT" },
        name,
      ),
    ).toBeNull();
  });

  test("assemblyLineTexts keeps only the serviced lines, in order", () => {
    expect(
      assemblyLineTexts(
        [
          { label: "Desk", quantity: 2, assemblyService: "ASSEMBLY" },
          { label: "Box", quantity: 8, assemblyService: null },
          { label: "Cot", quantity: 1, assemblyService: "DISASSEMBLY" },
        ],
        (kind) => NAMES[kind],
      ),
    ).toEqual(["Desk × 2 — Assembly", "Cot × 1 — Disassembly"]);
  });
});
