/**
 * The line-drawn truck shown in place of a vehicle type's photo while none has
 * been uploaded. Shared by the homepage catalogue and the `/vehicles` page.
 */
export function VehicleGlyph() {
  return (
    <svg
      viewBox="0 0 48 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="h-12 w-24"
    >
      <path d="M1 18V4h25v14" />
      <path d="M26 9h9l6 6v3" />
      <path d="M1 18h4M15 18h13M38 18h9" />
      <circle cx="10" cy="18" r="3" />
      <circle cx="33" cy="18" r="3" />
    </svg>
  );
}
