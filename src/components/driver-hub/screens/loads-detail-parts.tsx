"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  HUB_STATUS_TONE_CLASSES,
  type HubStatusTone,
} from "@/components/driver-hub/hub-status";
import type { HubLoad } from "@/components/driver-hub/screens/loads-context";
import {
  EM_DASH,
  cargoCategoryLabel,
  formatGelExact,
  formatHelperRequest,
  formatLoadDims,
  formatRelativeAgo,
  formatStopWork,
  formatVolumeM3,
  formatWeightKg,
  sortedHandlingTags,
  type HandlingTagTranslator,
} from "@/components/driver-hub/screens/loads-format";
import type { Translator } from "@/i18n/translator";
import {
  OrderPhotoGallery,
  type OrderPhotoGalleryItem,
} from "@/components/order-photo-gallery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatAssemblyItem,
  type AssemblyItem,
} from "@/lib/orders/assembly-items";
import { hasStopWork, type StopWork } from "@/lib/orders/stop-work";
import { cn } from "@/lib/utils";

/**
 * The pieces the desktop detail drawer (`loads-drawer.tsx`) and the mobile
 * detail sheet (`loads-detail-sheet.tsx`) render **identically**, so that they
 * cannot say two different things about one load.
 *
 * ## Why this module exists
 *
 * The two surfaces were written by two agents in the same wave with no ordering
 * between them, so each carried its own copy of the status maps, the pill and
 * note class strings, the route markers, the cargo table and the photo tiles.
 * Both files' doc comments called the extraction "a worthwhile follow-up"; a
 * review found that the duplication had already cost users twice, and in the
 * one direction that matters:
 *
 * - the sheet rendered **neither compliance note** — a driver on a phone, the
 *   primary device for this feature, could accept a `HAZMAT` load without ever
 *   being asked to confirm an ADR certification, which is the exact assumption
 *   `specs/driver-load-board/requirements.md` leans on when it accepts ungated
 *   hazmat as a risk ("tagged and warned about, not gated");
 * - the sheet's "Claimed by another driver." dropped the claim age the drawer
 *   renders from the same `updatedAt`.
 *
 * Both of those are *copy* divergences, not layout ones. So the rule for this
 * module is: **anything that decides what a load says goes here** — wording,
 * tone, ordering, the em-dash-versus-"None declared" distinctions — while the
 * two surfaces keep only their own chrome.
 *
 * ## What deliberately does NOT belong here
 *
 * - **Either surface's frame.** The drawer is a fixed 400px `<aside>` under a
 *   61px sticky header; the sheet is a Radix bottom panel that is portalled out
 *   of the hub's subtree and carries its own non-modal focus management. They
 *   have nothing in common but the word "panel".
 * - **The action block.** Both end in Accept/Reject, Restore, or an "Open job
 *   sheet" link to `/dashboard/jobs/[id]`, but the drawer sizes its controls at
 *   40px and the sheet at the mobile 44px touch floor, and the two disable
 *   Reject and Restore against different things. Only the *notes* inside that
 *   block are shared; the buttons stay where their metrics are decided.
 *
 *   That control used to need a shared string. It shipped `disabled` behind an
 *   exported `JOB_SHEET_TITLE` — one sentence for the `title` and its `sr-only`
 *   twin on both surfaces — because there was no job sheet to open and
 *   inventing one was out of scope (`specs/driver-load-board/requirements.md`,
 *   Non-Goals; the gap was tracked in `action-required.md` under "Design the
 *   job sheet"). The screen exists now, so both surfaces link to it and the
 *   explanatory string is gone: the only copy left is the label "Open job
 *   sheet", which each surface can spell correctly on its own.
 * - **`RouteStop` itself.** The two lay a stop out differently *for a reason*:
 *   the drawer puts the time on the right of the label row and truncates the
 *   address behind a `title`, while the sheet stacks the time under a wrapped
 *   address because a phone has no hover to reveal an elided Tbilisi address.
 *   Folding both into one component behind a `layout` prop would preserve the
 *   difference while hiding the reason for it. What is shared is the part that
 *   carries a decision — the marker's geometry and the label/city pair — and
 *   those are exported separately, so each surface composes its own layout out
 *   of pieces it cannot spell differently.
 *
 * ## The money rule
 *
 * Nothing here reads, imports, derives from or renders `Order.price`. It is not
 * merely avoided: `GET /api/loads` does not select the fare columns, so
 * `HubLoad` has no `price` field and reaching for one is a compile error. The
 * headline payout is formatted at each call site, because that is where the
 * `formatGel` / `formatGelExact` choice is made — see the note on
 * `formatGelExact` in `loads-format.ts`.
 */

/* -------------------------------------------------------------------------- */
/* Shared class strings                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The uppercase section heading above Route and Cargo.
 *
 * Exported because each surface writes its own `<h3>Cargo</h3>` — the heading
 * sits in that surface's own section frame — while the type must not drift.
 */
export const SECTION_LABEL_CLASSES =
  "text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase";

/** A pill: the status badge and the handling tags share the design's metrics. */
const PILL_CLASSES =
  "h-auto rounded-full px-[9px] py-[3px] text-[11px] font-medium " +
  "tracking-[0.02em]";

/** A boxed note in the actions block — the advisory, claimed and mine notes. */
const NOTE_CLASSES = "rounded-md border p-2.5 text-[13px] leading-relaxed";

/* -------------------------------------------------------------------------- */
/* Status pill                                                                */
/* -------------------------------------------------------------------------- */

type LoadStatus = HubLoad["status"];

/**
 * The three row states mapped onto `hub-status.ts`'s six tones — **no seventh
 * colour pair is invented here.**
 *
 * The design draws these three pills in literal dark/grey/emerald, which are not
 * words in `TONE_BY_STATUS`'s vocabulary, so this is a small local lookup rather
 * than a `hubStatusTone()` call. `HubStatusBadge` is deliberately not reused for
 * the same reason: its `status` prop expects a word from that vocabulary, and
 * neither "Open · first to confirm" nor "Yours" is one — both would fall
 * silently through to `neutral`.
 */
const DETAIL_STATUS_TONE: Record<LoadStatus, HubStatusTone> = {
  // Urgent, and wants the driver to act now. `warning` is the closest of the six
  // (Pending / Invited / Due soon): "still fine, but it needs you to do
  // something soon" is exactly what an open, racing load is.
  available: "warning",
  // Settled and no longer actionable — `neutral`, the same tone as Offline and
  // Idle: a real, deliberate state that is not an alert.
  claimed: "neutral",
  // The state the driver wants. `success`, the family the design's own emerald
  // pill implies.
  mine: "success",
};

/** Catalog keys, resolved in `LoadStatusPill`. */
const DETAIL_STATUS_LABEL_KEY: Record<
  LoadStatus,
  | "driverHub.loadsDetailParts.statusOpenFirstToConfirm"
  | "driverHub.loadsTable.claimed"
  | "driverHub.loadsTable.yours"
> = {
  available: "driverHub.loadsDetailParts.statusOpenFirstToConfirm",
  claimed: "driverHub.loadsTable.claimed",
  mine: "driverHub.loadsTable.yours",
};

/**
 * The status pill in either detail header.
 *
 * `className` exists for one reason: the drawer's badge sits inside a
 * `flex-none` wrapper it shares with the ✕ button, and the sheet's is a direct
 * flex child that has to declare `flex-none` itself. Everything that decides
 * what the pill *says* — the tone and the label — is fixed here.
 */
export function LoadStatusPill({
  status,
  className,
}: {
  status: LoadStatus;
  className?: string;
}) {
  const t = useTranslations();

  return (
    <Badge
      // `outline` so no variant background survives the merge if a tone class is
      // ever missing — the same reason `HubStatusBadge` uses it.
      variant="outline"
      className={cn(
        PILL_CLASSES,
        "border-transparent",
        HUB_STATUS_TONE_CLASSES[DETAIL_STATUS_TONE[status]],
        className,
      )}
    >
      {/* A rejected load keeps the "available" pill and label: rejecting hides
          the row from this driver's board and changes nothing about the load's
          real status, so there is nothing new for the pill to represent. */}
      {t(DETAIL_STATUS_LABEL_KEY[status])}
    </Badge>
  );
}

/* -------------------------------------------------------------------------- */
/* Route                                                                      */
/* -------------------------------------------------------------------------- */

/** Filled for the pick-up, a hollow ring for the drop-off. */
export type RouteStopMarkerKind = "filled" | "ring";

/**
 * The dot beside one end of the trip.
 *
 * Both markers are 8px. The drop-off's 2px ring reads as the same visual weight
 * as the pick-up's filled dot at that size, which is why the design uses a ring
 * rather than a smaller or lighter fill to distinguish them. `bg-primary` /
 * `border-primary` rather than the design's literal `oklch(0.205 0 0)`: inside
 * `[data-admin-surface]` that token *is* that colour, and going through it keeps
 * both detail surfaces free of colour literals that no other hub file would know
 * to change.
 */
export function RouteStopMarker({ marker }: { marker: RouteStopMarkerKind }) {
  return (
    // Decorative: the "PICK-UP"/"DROP-OFF" label beside it already says which
    // end this is, and a dot announced as "circle" tells a reader nothing.
    <span
      aria-hidden="true"
      className={cn(
        "mt-[5px] size-2 flex-none rounded-full",
        marker === "filled"
          ? "bg-primary"
          : "border-2 border-primary bg-transparent",
      )}
    />
  );
}

/**
 * The "PICK-UP · Tbilisi" pair at the top of a stop.
 *
 * `min-w-0` so the city truncates instead of pushing the drawer's time column
 * off the row; it is inert in the sheet, where this is a block child rather than
 * a flex item. The em dash is the city fallback for a pick-up the geocoder could
 * not place — the address below still identifies the stop.
 */
export function RouteStopHeading({
  label,
  city,
}: {
  /** "Pick-up" or "Drop-off" — rendered uppercase by CSS, not by the string. */
  label: string;
  /** Already-humanised city label, or null when the geocoder could not place it. */
  city: string | null;
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span className={cn(SECTION_LABEL_CLASSES, "flex-none")}>{label}</span>
      <span className="truncate text-xs font-medium">{city ?? EM_DASH}</span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Cargo                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * What the cargo section needs to know about an order — and **all** it needs to
 * know.
 *
 * `HubLoad` satisfies this structurally, so the two load surfaces below are
 * unchanged by its existence. It is spelled out as its own type because a third
 * surface now renders the same section from a different view model: the driver's
 * Job sheet (`src/lib/dashboard/hub/job-sheet.ts`), which unions `HubLoad`'s
 * cargo with `HubJob`'s timeline and money and is therefore neither one.
 *
 * Widening the parameter was the alternative to a fourth copy of the eight-row
 * table, and this module exists precisely because copies of it had already
 * diverged in ways drivers could see. It is a *narrowing* of `HubLoad`, not a
 * union with anything: nothing here is optional, so a caller cannot satisfy it
 * by omitting a field, and any future row added to the table has to add its
 * column here — where both call sites will be type-checked against it — rather
 * than reading something only one of them happens to carry.
 *
 * `handlingTags` is `readonly string[]` for the same reason `sortedHandlingTags`
 * takes one: these values cross the wire as JSON on one path and come off Prisma
 * on the other, and neither caller has any business mutating them here.
 */
export type CargoSpec = {
  /** Raw `CargoCategory`; rendered through `cargoCategoryLabel()`. */
  cargoCategory: string;
  cargoWeightKg: number | null;
  cargoLengthM: number | null;
  cargoWidthM: number | null;
  cargoHeightM: number | null;
  packagingDescription: string | null;
  itemQuantity: string | null;
  /** Raw `CargoHandlingTag` values, in whatever order they were appended. */
  handlingTags: readonly string[];
  helperCount: number;
  /**
   * Pricing model v1: the work at each stop. When either says anything
   * (`hasStopWork`) the single Helpers row becomes one row per stop; a pre-v1
   * order carries the defaults at both ends and keeps the Helpers row.
   */
  pickupWork: StopWork;
  dropoffWork: StopWork;
  /**
   * The items with a furniture disassembly / assembly service booked. Optional:
   * absent (an older response) or empty prints no row.
   */
  assemblyItems?: readonly AssemblyItem[];
};

/**
 * What the compliance advisories need — the declared handling and the booked
 * body, which are the two halves of the cold-chain question.
 *
 * Separate from `CargoSpec` rather than folded into it: `bodyType` is a property
 * of the **vehicle body the client paid for**, not of the cargo, and the eight
 * cargo rows deliberately do not print it (see `cargoRows` below). Keeping the
 * two shapes apart is what stops a future row reading `bodyType` off the cargo
 * table's own type as though it belonged there.
 */
export type CargoCompliance = {
  handlingTags: readonly string[];
  /** Raw `ChassisType`, or null on any order placed before the filter existed. */
  bodyType: string | null;
};

/**
 * The cargo rows, in the design's order.
 *
 * Built as data rather than as hand-written `<dt>`/`<dd>` pairs so the grid's
 * alignment cannot drift row to row, and so the order is one list to read
 * rather than eighty lines of markup to scan.
 *
 * **A row the client never filled in is left out, not printed as "—".** The
 * booking form no longer asks for weight, dimensions, packaging, quantity or
 * handling — it asks for a weight bracket (the vehicle) and, optionally,
 * photos — so on a new order those rows would all be dashes, a table of
 * nothing that reads as data having failed to load. Type and Helpers are always
 * known and always shown. Volume follows Dimensions: both need all three axes.
 * Handling is hidden at zero tags for the same reason — "None declared" claimed
 * the client was asked and said nothing applied, which is no longer true.
 *
 * There is no Body type row — the booked chassis appears only in the cold-chain
 * mismatch note below, where it is the point rather than a detail.
 */
function cargoRows(
  load: CargoSpec,
  translators: {
    /** `useTranslations("driverHub.loadsDetailParts")`: the row labels. */
    t: Translator;
    /** `useTranslations("driverHub.loadsFormat")`: tags and helper counts. */
    tFormat: Translator & HandlingTagTranslator;
    /** `useTranslations()`: the shared cargo-category keys. */
    tRoot: Translator;
  },
): { key: string; label: string; value: string }[] {
  const { t, tFormat: translateTag, tRoot } = translators;
  const tags = sortedHandlingTags(load.handlingTags, translateTag);
  const dims = {
    lengthM: load.cargoLengthM,
    widthM: load.cargoWidthM,
    heightM: load.cargoHeightM,
  };
  const hasFullDims =
    dims.lengthM !== null && dims.widthM !== null && dims.heightM !== null;

  const rows: { key: string; label: string; value: string | null }[] = [
    {
      key: "type",
      label: t("rowType"),
      value: cargoCategoryLabel(load.cargoCategory, tRoot),
    },
    {
      key: "weight",
      label: t("rowWeight"),
      value:
        load.cargoWeightKg === null ? null : formatWeightKg(load.cargoWeightKg),
    },
    {
      key: "dimensions",
      label: t("rowDimensions"),
      value: hasFullDims ? formatLoadDims(dims) : null,
    },
    {
      key: "volume",
      label: t("rowVolume"),
      value: hasFullDims ? formatVolumeM3(dims) : null,
    },
    {
      key: "packaging",
      label: t("rowPackaging"),
      value: load.packagingDescription,
    },
    {
      key: "quantity",
      label: t("rowQuantity"),
      value: load.itemQuantity,
    },
    {
      key: "handling",
      label: t("rowHandling"),
      value: tags.length === 0 ? null : tags.map((tag) => tag.label).join(", "),
    },
    ...(hasStopWork(load.pickupWork) || hasStopWork(load.dropoffWork)
      ? [
          {
            key: "pickup-work",
            label: t("rowPickupWork"),
            value: formatStopWork(load.pickupWork, translateTag),
          },
          {
            key: "dropoff-work",
            label: t("rowDropoffWork"),
            value: formatStopWork(load.dropoffWork, translateTag),
          },
        ]
      : [
          {
            key: "helpers",
            label: t("rowHelpers"),
            value: formatHelperRequest(load.helperCount, translateTag),
          },
        ]),
    {
      // One line per serviced item: "Double bed frame × 1 — Disassembly &
      // reassembly". Shown only when the client booked the service.
      key: "assembly",
      label: t("rowAssembly"),
      value:
        load.assemblyItems && load.assemblyItems.length > 0
          ? load.assemblyItems
              .map((item) =>
                formatAssemblyItem(item, (kind) =>
                  tRoot(`common.shared.assemblyKind.${kind}`),
                ),
              )
              .join("\n")
          : null,
    },
  ];

  return rows.flatMap((row) =>
    row.value === null ? [] : [{ ...row, value: row.value }],
  );
}

/**
 * The driver's payout split into transport, helpers and furniture assembly
 * (pass-throughs), as one muted line under a headline payout:
 * `Transport ₾352.18 · Helpers ₾80.00 · Assembly ₾144.00`.
 *
 * Every figure is the driver's own stored column — `helperPayout`,
 * `assemblyPayout`, and `driverPayout` less both — never a client price or a
 * rate. Renders nothing when neither was booked, where the headline alone is
 * the answer.
 */
export function PayoutSplitLine({
  driverPayout,
  helperPayout,
  assemblyPayout = 0,
  className,
}: {
  driverPayout: number;
  helperPayout: number;
  assemblyPayout?: number;
  className?: string;
}) {
  const t = useTranslations("driverHub.loadsDetailParts");

  if (helperPayout <= 0 && assemblyPayout <= 0) {
    return null;
  }

  const transport =
    Math.round((driverPayout - helperPayout - assemblyPayout) * 100) / 100;
  const parts = [
    t("payoutSplitTransport", { amount: formatGelExact(transport) }),
    ...(helperPayout > 0
      ? [t("payoutSplitHelpers", { amount: formatGelExact(helperPayout) })]
      : []),
    ...(assemblyPayout > 0
      ? [t("payoutSplitAssembly", { amount: formatGelExact(assemblyPayout) })]
      : []),
  ];

  return (
    <p
      className={cn(
        "mt-1.5 font-price text-xs text-muted-foreground tabular-nums",
        className,
      )}
    >
      {parts.join(" · ")}
    </p>
  );
}

/** The cargo specification, as a two-column definition list. */
export function CargoSpecList({ load }: { load: CargoSpec }) {
  const t = useTranslations("driverHub.loadsDetailParts");
  const tFormat = useTranslations("driverHub.loadsFormat");
  const tRoot = useTranslations();

  return (
    <dl className="mt-2 grid grid-cols-[96px_1fr] gap-x-3 gap-y-2 text-[13px]">
      {cargoRows(load, { t, tFormat, tRoot }).map((row) => (
        <React.Fragment key={row.key}>
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 whitespace-pre-line break-words">
            {row.value}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

/**
 * The handling tags as pills, under the cargo table.
 *
 * Sorted by `CargoHandlingTag` declaration order, never by the order they sit in
 * `Order.handlingTags` — the booking form appends those in whatever order the
 * chips were tapped, so two loads carrying the same three tags would otherwise
 * show them in different sequences. `sortedHandlingTags` is the one place that
 * ordering is defined.
 *
 * Absent entirely at zero tags: the Handling row above already reads "None
 * declared", and an empty pill row would be a blank line under it.
 */
export function HandlingTagPills({
  load,
}: {
  load: Pick<CargoSpec, "handlingTags">;
}) {
  const tFormat = useTranslations("driverHub.loadsFormat");
  const tags = sortedHandlingTags(load.handlingTags, tFormat);

  if (tags.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag.value}
          className={cn(
            PILL_CLASSES,
            "border border-border bg-muted text-muted-foreground",
          )}
        >
          {tag.label}
        </span>
      ))}
    </div>
  );
}

/**
 * A load's cargo photos in the drawer and the mobile sheet: real thumbnails,
 * each opening full size, through the same `OrderPhotoGallery` the job sheet
 * and the client's tracking page render.
 *
 * **Fetched on open, never carried on the board.** `GET /api/loads` returns
 * only `photoCount`; the signed URLs come from `GET /api/loads/[id]/photos`
 * when this mounts, because the board is polled every ten seconds and signing
 * URLs for every row on every tick would be almost entirely wasted. That
 * endpoint applies the board's own visibility rule, so a photo is only ever
 * served for a load this account is already shown. Photos are shown before the
 * claim on purpose: they describe the cargo, not the client.
 *
 * **A load without photos renders nothing.** These used to be three permanent
 * dashed placeholders, from when no booking could attach a photo; now that
 * photos are optional and real, an empty tile would read as one that failed to
 * load. The board's 10-second poll replaces the `HubLoad` object without
 * changing `loadId` or `photoCount`, so it does not refetch.
 *
 * The request key folds in a retry counter, and the state remembers which key
 * it answers: a state whose key is not the current one *is* the loading state,
 * so the effect never has to reset state synchronously when the load changes.
 */
export function LoadCargoPhotos({
  loadId,
  photoCount,
}: {
  loadId: string;
  photoCount: number;
}) {
  const t = useTranslations("orders.orderPhotos");
  const [attempt, setAttempt] = React.useState(0);
  const [result, setResult] = React.useState<CargoPhotosResult | null>(null);
  const requestKey = `${loadId}:${photoCount}:${attempt}`;

  React.useEffect(() => {
    if (photoCount === 0) {
      return;
    }

    const controller = new AbortController();

    void fetchLoadPhotos(loadId, controller.signal).then((photos) => {
      if (!controller.signal.aborted) {
        setResult({ key: requestKey, photos });
      }
    });

    return () => controller.abort();
  }, [loadId, photoCount, requestKey]);

  if (photoCount === 0) {
    return null;
  }

  const current = result?.key === requestKey ? result : null;

  if (current !== null && current.photos !== null) {
    return (
      <OrderPhotoGallery
        photos={current.photos}
        className="mt-3"
        headingClassName={PHOTO_HEADING_CLASSES}
        headingLevel="h4"
      />
    );
  }

  return (
    <section className="mt-3 flex flex-col gap-2">
      <h4 className={PHOTO_HEADING_CLASSES}>{t("cargoPhotos")}</h4>

      {current === null ? (
        // One tile per photo the board counted, so the section does not
        // change height when the thumbnails arrive.
        <div
          role="status"
          aria-live="polite"
          className="grid grid-cols-3 gap-2"
        >
          <span className="sr-only">{t("loading")}</span>
          {Array.from({ length: photoCount }, (_, index) => (
            <div
              key={index}
              aria-hidden
              className="aspect-[4/3] animate-pulse rounded-md border border-border bg-muted"
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <p role="alert">{t("loadFailed")}</p>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t("retry")}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Quieter than the section label above it: a sub-part of "Cargo". */
const PHOTO_HEADING_CLASSES = "text-xs font-medium text-muted-foreground";

/**
 * One answered request. `photos: null` is a failure; the key ties the answer to
 * the request that produced it, so a stale answer reads as "still loading".
 */
type CargoPhotosResult = {
  key: string;
  photos: OrderPhotoGalleryItem[] | null;
};

/**
 * `GET /api/loads/[id]/photos`, reduced to the photos or `null` on any failure.
 *
 * An empty list is a failure here, not a success: this is only called for a
 * load the board counted photos on, and the endpoint answers an empty list
 * when Storage could not sign the URLs (it degrades rather than erroring), so
 * "no photos" from it means "could not get them" and earns the retry.
 */
async function fetchLoadPhotos(
  loadId: string,
  signal: AbortSignal,
): Promise<OrderPhotoGalleryItem[] | null> {
  try {
    const response = await fetch(
      `/api/loads/${encodeURIComponent(loadId)}/photos`,
      { signal, cache: "no-store" },
    );

    if (!response.ok) {
      return null;
    }

    const body = (await response.json()) as {
      photos?: OrderPhotoGalleryItem[];
    };

    return Array.isArray(body.photos) && body.photos.length > 0
      ? body.photos
      : null;
  } catch {
    // Aborted on unmount, or the network failed: either way there is nothing
    // to show, and the caller ignores an aborted answer.
    return null;
  }
}

/**
 * "📷 2" — how many photos a load carries, for the table row and the mobile
 * card. Renders nothing for a load without photos, so the many rows that have
 * none carry no extra mark.
 */
export function LoadPhotoCount({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const t = useTranslations("orders.orderPhotos");

  if (count === 0) {
    return null;
  }

  const label = t("count", { count });

  return (
    <span
      title={label}
      className={cn(
        "inline-flex flex-none items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums",
        className,
      )}
    >
      <Camera aria-hidden className="size-3" />
      <span aria-hidden>{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Notes                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The two compliance advisories, above whichever state block the surface shows.
 *
 * **Both surfaces must render this, and it is one component so that they
 * cannot render different halves of it.** The mobile sheet shipped without
 * either note, which is the failure the sheet exists to prevent: the tag pill
 * says "Hazmat", but the sentence telling the driver to verify their ADR
 * certification was desktop-only, on a feature whose primary device is a phone.
 *
 * ## What these notes are, and are not
 *
 * - **Hazmat is advisory, never enforcement.** Nothing in the schema gates it:
 *   `DriverLicence` carries no certification field, so any licensed driver can
 *   claim a hazmat load whether or not they hold a valid ADR certification. The
 *   note asks them to confirm it themselves. See
 *   `specs/driver-load-board/requirements.md`'s Non-Goals ("Hazmat loads are
 *   tagged and warned about, not gated") and the real compliance exposure this
 *   leaves, tracked in `specs/driver-load-board/action-required.md` under "Gate
 *   hazmat loads on driver certification".
 * - **Cold chain and body type are two different questions.** A `COLD_CHAIN`
 *   handling tag is a property of the **cargo** — what the client says the goods
 *   need. `bodyType` (`ChassisType`) is a property of the **vehicle body** the
 *   client picked and paid for at booking. They can disagree: a client can
 *   declare cold-chain cargo without having booked a refrigerated body, and
 *   `null` (no body type declared at all) is the common case on older orders.
 *   `null` therefore counts as a mismatch rather than as "probably fine" — an
 *   undeclared body is exactly the case where the driver most needs to check.
 *   The same reasoning is recorded on the `CargoHandlingTag` enum in
 *   `prisma/schema.prisma`.
 *
 * Additive on top of the state block that follows it, not a replacement for it:
 * a hazmat load that is already claimed still warrants the note, and a driver
 * reading it should see both.
 */
export function LoadComplianceNotes({ load }: { load: CargoCompliance }) {
  const t = useTranslations("driverHub.loadsDetailParts");
  const hasHazmat = load.handlingTags.includes("HAZMAT");
  const hasColdChainMismatch =
    load.handlingTags.includes("COLD_CHAIN") &&
    load.bodyType !== "REFRIGERATED";

  return (
    <>
      {hasHazmat ? (
        <p
          className={cn(
            NOTE_CLASSES,
            "border-transparent",
            HUB_STATUS_TONE_CLASSES.warning,
          )}
        >
          {t("hazmatNote")}
        </p>
      ) : null}

      {hasColdChainMismatch ? (
        <p
          className={cn(
            NOTE_CLASSES,
            "border-transparent",
            HUB_STATUS_TONE_CLASSES.neutral,
          )}
        >
          {t("coldChainMismatchNote")}
        </p>
      ) : null}
    </>
  );
}

/**
 * "Claimed by another driver 4 min ago. No longer available."
 *
 * The age is not decorative and not optional: it is the difference between a
 * driver believing the board is stale and knowing the load went seconds ago.
 * The sheet shipped with the unqualified sentence while the drawer carried the
 * age, from the same field — which is why the sentence lives in one place now.
 *
 * `updatedAt` is the claim instant on a `"claimed"` row: it is the only thing
 * that moves a row into that bucket — see the `CLAIMED_BY_OTHERS_STATUSES`
 * branch in `src/app/api/loads/route.ts` — and `HubLoad` documents it as such.
 * It degrades to the unqualified sentence rather than to a wrong number if the
 * timestamp is unusable or in the future: `formatRelativeAgo` answers `null` in
 * both cases, which is exactly the fallback this line wants and the reason the
 * shared helper returns the fragment unprefixed rather than the table's
 * "posted …" phrasing.
 *
 * `nowIso` is a parameter rather than a `useLoadsBoard()` read so that this note
 * measures against the same instant as the surface around it — the sheet threads
 * one clock down from `loads-mobile.tsx` so the card behind it and the sheet
 * cannot disagree.
 */
export function ClaimedElsewhereNote({
  load,
  nowIso,
}: {
  load: HubLoad;
  nowIso: string;
}) {
  const t = useTranslations("driverHub.loadsDetailParts");
  const tFormat = useTranslations("driverHub.loadsFormat");
  const claimedAgo = formatRelativeAgo(load.updatedAt, nowIso, tFormat);

  return (
    <p className={cn(NOTE_CLASSES, "border-border bg-muted")}>
      {claimedAgo === null
        ? t("claimedElsewhere")
        : t("claimedElsewhereAgo", { ago: claimedAgo })}
    </p>
  );
}

/**
 * The note above the "Open job sheet" link on a load the driver owns.
 *
 * Takes no props: it is one fixed sentence whose only job is to be the same
 * sentence on both surfaces. The control under it is not shared — its height is
 * decided per surface — and it no longer shares a string either, now that it is
 * a plain link rather than a disabled button needing an explanation.
 *
 * The sentence was written while the job sheet did not exist and reads as a
 * promise; it is now simply true, and it is left as it is deliberately — the
 * link beside it repeats the destination, and a note that only said "open it"
 * would tell the driver less than one naming what they will find there.
 *
 * **Contact details is the whole of the claim.** The job sheet captures no
 * photos and no signature — an explicit product decision; the only photos
 * anywhere on a job are the client's own cargo photos from booking, shown
 * read-only — so nothing here or on either surface may promise
 * proof-of-delivery capture.
 */
export function ClaimedByYouNote() {
  const t = useTranslations("driverHub.loadsDetailParts");

  return (
    <p
      className={cn(
        NOTE_CLASSES,
        "border-transparent",
        HUB_STATUS_TONE_CLASSES.success,
      )}
    >
      {t("youClaimedThisLoadContactDetails")}
    </p>
  );
}
