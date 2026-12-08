import { cn } from "@/lib/utils";

/**
 * Stroke icon paths (24×24 viewBox) for the `/how-it-works` cards, from the
 * site pages design canvas.
 */
const PATHS = {
  pin: "M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  truck:
    "M2 7h12v10H2zM14 10h4l4 4v3h-8M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  tag: "M3 12V3h9l9 9-9 9zM7.5 7.5h.01",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  building: "M3 21V8l9-5 9 5v13M9 21v-6h6v6",
  document: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  history: "M3 3v18h18M7 15l4-4 3 3 5-6",
  check: "M20 6 9 17l-5-5",
  share:
    "M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
  chat: "M4 5h16v12H8l-4 4z",
} as const;

export type HowItWorksIconName = keyof typeof PATHS;

export function HowItWorksIcon({
  name,
  className,
}: {
  name: HowItWorksIconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-[22px]", className)}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
