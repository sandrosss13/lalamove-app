"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

// Type-only import: erased at compile time, so no server code reaches the
// browser bundle.
import type { AdminVehiclePhotoRow } from "@/app/api/admin/content/vehicle-photos/route";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  BODY_TYPES,
  LOADING_ACCESS_TYPES,
  MAX_DESCRIPTION_LENGTH,
  TEMP_C_MAX,
  TEMP_C_MIN,
  type BodyTypeValue,
  type LoadingAccessTypeValue,
} from "@/lib/vehicles-page";

const ENDPOINT = "/api/admin/content/vehicle-photos";

/** The API's `{ error }` message, else `fallback`. */
export async function readApiError(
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

/** A number field's text as a number: blank is `null`, junk is `NaN`. */
function parseNumberInput(value: string): number | null {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") {
    return null;
  }
  return Number(trimmed);
}

function numberText(value: number | null): string {
  return value === null ? "" : String(value);
}

type SaveState = { pending: boolean; error: string | null; saved: boolean };

const IDLE: SaveState = { pending: false, error: null, saved: false };

/**
 * Sends one PATCH for this vehicle type and reports back. The page reloads
 * its list on success (`onSaved`), which remounts this editor with the values
 * the database now holds.
 */
function usePatch(vehicleTypeId: string, onSaved: () => void) {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  const tShared = useTranslations("common.shared");
  const [state, setState] = useState<SaveState>(IDLE);

  async function patch(body: Record<string, unknown>) {
    setState({ pending: true, error: null, saved: false });
    try {
      const response = await fetch(`${ENDPOINT}/${vehicleTypeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setState({
          pending: false,
          error: await readApiError(response, t("couldNotSaveVehicle")),
          saved: false,
        });
        return;
      }
      setState({ pending: false, error: null, saved: true });
      onSaved();
    } catch {
      setState({
        pending: false,
        error: tShared("somethingWentWrongPleaseTryAgain"),
        saved: false,
      });
    }
  }

  return { state, patch };
}

function StatusLine({ state }: { state: SaveState }) {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  if (state.error !== null) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.saved) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t("saved")}
      </p>
    );
  }
  return null;
}

/**
 * The `/vehicles` page fields of one type: listed or not, a short blurb per
 * language and the cooling range.
 */
function VehiclesPageFields({
  vehicleType,
  onSaved,
}: {
  vehicleType: AdminVehiclePhotoRow;
  onSaved: () => void;
}) {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  const tShared = useTranslations("common.shared");
  const toggle = usePatch(vehicleType.id, onSaved);
  const form = usePatch(vehicleType.id, onSaved);

  const [descriptionEn, setDescriptionEn] = useState(
    vehicleType.descriptionEn ?? "",
  );
  const [descriptionKa, setDescriptionKa] = useState(
    vehicleType.descriptionKa ?? "",
  );
  const [minTemp, setMinTemp] = useState(numberText(vehicleType.minTempC));
  const [maxTemp, setMaxTemp] = useState(numberText(vehicleType.maxTempC));
  const [localError, setLocalError] = useState<string | null>(null);

  const isRefrigerated = vehicleType.bodyTypes.includes("REFRIGERATED");
  const id = (suffix: string) => `vehicle-${vehicleType.id}-${suffix}`;

  function save() {
    const minTempC = parseNumberInput(minTemp);
    const maxTempC = parseNumberInput(maxTemp);
    const outOfRange = (value: number | null) =>
      value !== null &&
      (!Number.isFinite(value) || value < TEMP_C_MIN || value > TEMP_C_MAX);

    if (outOfRange(minTempC) || outOfRange(maxTempC)) {
      setLocalError(
        t("temperatureRangeHint", { min: TEMP_C_MIN, max: TEMP_C_MAX }),
      );
      return;
    }
    if (minTempC !== null && maxTempC !== null && minTempC > maxTempC) {
      setLocalError(t("temperatureOrderHint"));
      return;
    }
    setLocalError(null);
    void form.patch({ descriptionEn, descriptionKa, minTempC, maxTempC });
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">{t("vehiclesPageSection")}</h3>

      <div className="flex items-center gap-2">
        <Checkbox
          id={id("vehicles-page")}
          checked={vehicleType.showOnVehiclesPage}
          disabled={toggle.state.pending}
          onCheckedChange={(checked) =>
            void toggle.patch({ showOnVehiclesPage: checked === true })
          }
        />
        <Label htmlFor={id("vehicles-page")}>{t("showOnVehiclesPage")}</Label>
      </div>
      <StatusLine state={toggle.state} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("description-en")}>{t("descriptionEn")}</Label>
        <Textarea
          id={id("description-en")}
          value={descriptionEn}
          maxLength={MAX_DESCRIPTION_LENGTH}
          rows={2}
          disabled={form.state.pending}
          onChange={(event) => setDescriptionEn(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("description-ka")}>{t("descriptionKa")}</Label>
        <Textarea
          id={id("description-ka")}
          value={descriptionKa}
          maxLength={MAX_DESCRIPTION_LENGTH}
          rows={2}
          disabled={form.state.pending}
          onChange={(event) => setDescriptionKa(event.target.value)}
        />
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">
          {t("coolingRange")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <Label
              htmlFor={id("min-temp")}
              className="text-xs text-muted-foreground"
            >
              {t("minTempC")}
            </Label>
            <Input
              id={id("min-temp")}
              inputMode="decimal"
              value={minTemp}
              placeholder="−18"
              disabled={form.state.pending}
              onChange={(event) => setMinTemp(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label
              htmlFor={id("max-temp")}
              className="text-xs text-muted-foreground"
            >
              {t("maxTempC")}
            </Label>
            <Input
              id={id("max-temp")}
              inputMode="decimal"
              value={maxTemp}
              placeholder="4"
              disabled={form.state.pending}
              onChange={(event) => setMaxTemp(event.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {isRefrigerated
            ? t("coolingHintRefrigerated")
            : t("coolingHintOther")}
        </p>
      </fieldset>

      {localError !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {localError}
        </p>
      ) : null}
      <StatusLine state={form.state} />

      <div>
        <Button
          type="button"
          size="sm"
          disabled={form.state.pending}
          onClick={save}
        >
          {form.state.pending ? tShared("saving") : t("saveVehiclesPage")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The physical specification. Editable only by `SPEC_EDIT_ROLES` (the server
 * enforces it; `canEdit` only decides whether to offer the form), and
 * prefaced with a warning: these values drive booking cargo-fit, dispatch
 * matching and the load board from the next request on.
 */
function SpecFields({
  vehicleType,
  canEdit,
  onSaved,
}: {
  vehicleType: AdminVehiclePhotoRow;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  const tPage = useTranslations("landing.vehiclesPage");
  const tShared = useTranslations("common.shared");
  const form = usePatch(vehicleType.id, onSaved);

  const [payload, setPayload] = useState(String(vehicleType.maxPayloadKg));
  const [length, setLength] = useState(String(vehicleType.cargoLengthM));
  const [width, setWidth] = useState(String(vehicleType.cargoWidthM));
  const [height, setHeight] = useState(String(vehicleType.cargoHeightM));
  const [loadingAccess, setLoadingAccess] = useState<LoadingAccessTypeValue>(
    vehicleType.loadingAccessType,
  );
  const [bodies, setBodies] = useState<BodyTypeValue[]>(vehicleType.bodyTypes);
  const [localError, setLocalError] = useState<string | null>(null);
  const id = (suffix: string) => `vehicle-${vehicleType.id}-spec-${suffix}`;

  function toggleBody(body: BodyTypeValue, checked: boolean) {
    setBodies((current) =>
      checked
        ? BODY_TYPES.filter(
            (entry) => entry === body || current.includes(entry),
          )
        : current.filter((entry) => entry !== body),
    );
  }

  function save() {
    const values = {
      maxPayloadKg: parseNumberInput(payload),
      cargoLengthM: parseNumberInput(length),
      cargoWidthM: parseNumberInput(width),
      cargoHeightM: parseNumberInput(height),
    };
    const invalid = Object.entries(values).some(
      ([key, value]) =>
        value === null ||
        !Number.isFinite(value) ||
        value < 0 ||
        (value === 0 && key !== "cargoHeightM"),
    );
    if (invalid) {
      setLocalError(t("specNumbersHint"));
      return;
    }
    if (bodies.length === 0) {
      setLocalError(t("bodyTypesHint"));
      return;
    }
    setLocalError(null);
    void form.patch({
      ...values,
      loadingAccessType: loadingAccess,
      bodyTypes: bodies,
    });
  }

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <h3 className="text-sm font-semibold">{t("specSection")}</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">{t("maxPayloadKg")}</dt>
          <dd>{vehicleType.maxPayloadKg}</dd>
          <dt className="text-muted-foreground">{t("cargoDimensions")}</dt>
          <dd>
            {vehicleType.cargoLengthM} × {vehicleType.cargoWidthM} ×{" "}
            {vehicleType.cargoHeightM}
          </dd>
          <dt className="text-muted-foreground">{t("loadingAccess")}</dt>
          <dd>{tPage(`loadingAccess.${vehicleType.loadingAccessType}`)}</dd>
          <dt className="text-muted-foreground">{t("bodyTypes")}</dt>
          <dd>
            {vehicleType.bodyTypes
              .map((body) => tPage(`bodyTypes.${body}`))
              .join(", ")}
          </dd>
        </dl>
        <p className="text-xs text-muted-foreground">{t("specReadOnly")}</p>
      </div>
    );
  }

  const numberField = (
    suffix: string,
    label: string,
    value: string,
    setValue: (value: string) => void,
  ) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id(suffix)} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id(suffix)}
        inputMode="decimal"
        value={value}
        disabled={form.state.pending}
        onChange={(event) => setValue(event.target.value)}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">{t("specSection")}</h3>
      <p
        role="note"
        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
      >
        {t("specWarning")}
      </p>

      <div className="grid grid-cols-2 gap-2">
        {numberField("payload", t("maxPayloadKg"), payload, setPayload)}
        {numberField("length", t("cargoLengthM"), length, setLength)}
        {numberField("width", t("cargoWidthM"), width, setWidth)}
        {numberField("height", t("cargoHeightM"), height, setHeight)}
      </div>
      <p className="text-xs text-muted-foreground">{t("heightZeroHint")}</p>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("loading")}>{t("loadingAccess")}</Label>
        <Select
          value={loadingAccess}
          onValueChange={(value) =>
            setLoadingAccess(value as LoadingAccessTypeValue)
          }
          disabled={form.state.pending}
        >
          <SelectTrigger id={id("loading")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LOADING_ACCESS_TYPES.map((value) => (
              <SelectItem key={value} value={value}>
                {tPage(`loadingAccess.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{t("bodyTypes")}</legend>
        {BODY_TYPES.map((body) => (
          <div key={body} className="flex items-center gap-2">
            <Checkbox
              id={id(`body-${body}`)}
              checked={bodies.includes(body)}
              disabled={form.state.pending}
              onCheckedChange={(checked) => toggleBody(body, checked === true)}
            />
            <Label htmlFor={id(`body-${body}`)}>
              {tPage(`bodyTypes.${body}`)}
            </Label>
          </div>
        ))}
      </fieldset>

      {localError !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {localError}
        </p>
      ) : null}
      <StatusLine state={form.state} />

      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={form.state.pending}
          onClick={save}
        >
          {form.state.pending ? tShared("saving") : t("saveSpec")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Everything about one vehicle type beyond its homepage photo: the `/vehicles`
 * page fields and the physical specification. Rendered inside each card of
 * Admin → Content → Vehicles.
 */
export function VehicleTypeDetailsEditor({
  vehicleType,
  canEditSpecs,
  onSaved,
}: {
  vehicleType: AdminVehiclePhotoRow;
  canEditSpecs: boolean;
  onSaved: () => void;
}) {
  return (
    <>
      <VehiclesPageFields vehicleType={vehicleType} onSaved={onSaved} />
      <SpecFields
        vehicleType={vehicleType}
        canEdit={canEditSpecs}
        onSaved={onSaved}
      />
    </>
  );
}
