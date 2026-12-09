"use client";

import { Fragment, useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

import type { DriverAccountType } from "@prisma/client";

// Type-only import, so nothing of the server route (Prisma, Better Auth) is
// pulled into this client bundle — it is erased at compile time. Sharing the
// row shape with the endpoint that produces it is what stops the table and the
// API drifting apart.
import type {
  AdminSellerListResponse,
  AdminSellerRow,
  AdminSellerType,
} from "@/app/api/admin/users/sellers/route";
import {
  SuspendDialog,
  type SuspendTarget,
} from "@/components/admin/users/suspend-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCity } from "@/lib/format-city";
import { useLocalizedCityOptions } from "@/lib/georgian-cities";

/** Columns in the table, so the full-width state rows can span all of them. */
const COLUMN_COUNT = 7;

/** How long typing has to pause before the list is re-queried. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The two kinds of account this table moderates side by side: an independent
 * driver and a fleet operator. Both fulfil orders, which is why staff see them
 * as one "Sellers" list rather than two tabs.
 */
const SELLER_TYPE_LABEL_KEYS: Record<AdminSellerType, string> = {
  DRIVER: "driver",
  COMPANY: "company",
};

/** Full message path for each driver account type's name. */
const DRIVER_ACCOUNT_TYPE_LABEL_KEYS: Record<DriverAccountType, string> = {
  INDIVIDUAL: "common.shared.individual",
  INDIVIDUAL_ENTREPRENEUR: "admin.adminUsersSellers.individualEntrepreneur",
  BUSINESS: "common.shared.business",
};

/** Matches how every other dashboard in the app renders a date. */
const ACCOUNT_DATE_FORMAT = {
  day: "numeric",
  month: "short",
  year: "numeric",
} as const;

/**
 * Pulls the API's `{ error }` message out of a failed response — a `403` for a
 * role that may not read this list says so, instead of showing the same
 * "could not load" as a network failure.
 */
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

/** One label/value pair in an expanded row's detail panel. */
function DetailField({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value ?? "—"}</dd>
    </div>
  );
}

/**
 * `/admin/users/sellers` — the supply side of the marketplace: independent
 * drivers and logistics companies in one moderated list, told apart by the Type
 * column. They live in two different tables (`DriverProfile`,
 * `LogisticsCompany`) but are the same thing to staff answering a complaint
 * about a delivery, so the endpoint merges them and this page never has to know
 * which table a row came from.
 *
 * Structurally a twin of the Clients tab, deliberately duplicated rather than
 * abstracted behind a shared table component: the two lists show different
 * columns and are likely to diverge further (vehicle and payout context belong
 * only here), and a premature shared shell would have to grow a flag per
 * difference.
 *
 * Moderation is narrow on purpose — read the account, suspend or unsuspend it.
 * Staff never edit a seller's own profile data on their behalf.
 */
export default function AdminSellersPage() {
  const t = useTranslations("admin.adminUsersSellers");
  const tShared = useTranslations("common.shared");
  const tRoot = useTranslations();
  const format = useFormatter();
  const formatDate = (iso: string) =>
    format.dateTime(new Date(iso), ACCOUNT_DATE_FORMAT);
  const cityOptions = useLocalizedCityOptions();
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminSellerListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<SuspendTarget | null>(
    null,
  );
  // Bumped after a suspension changes, purely to re-run the fetch below so the
  // table shows the state the database now holds rather than a patched copy.
  const [reloadToken, setReloadToken] = useState(0);

  // Debounced so a search is one request per pause, not one per keystroke.
  // Any new query starts back at page 1 — page 3 of the previous result set
  // says nothing about this one.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ page: String(page) });
    if (query !== "") {
      params.set("q", query);
    }

    async function load() {
      try {
        const response = await fetch(
          `/api/admin/users/sellers?${params.toString()}`,
          { signal: controller.signal },
        );

        if (!response.ok) {
          setError(await readErrorMessage(response, t("couldNotLoadSellers")));
          setLoading(false);
          return;
        }

        setData((await response.json()) as AdminSellerListResponse);
        setLoading(false);
      } catch {
        // An abort is this effect being cleaned up (a newer query is already in
        // flight), not a failure worth showing.
        if (controller.signal.aborted) {
          return;
        }

        setError(t("couldNotLoadSellers"));
        setLoading(false);
      }
    }

    void load();

    return () => controller.abort();
  }, [page, query, reloadToken, t]);

  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={tShared("searchByNameEmailPhoneOrZomoId")}
          aria-label={t("searchSellersByNameEmailPhoneOrZomoId")}
          className="w-full max-w-72"
        />
        {data ? (
          <p className="text-sm text-muted-foreground">
            {t("sellerCount", { count: data.total })}
          </p>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tShared("zomoId")}</TableHead>
              <TableHead>{t("seller")}</TableHead>
              <TableHead>{tShared("type")}</TableHead>
              <TableHead>{tShared("contact")}</TableHead>
              <TableHead>{tShared("city")}</TableHead>
              <TableHead>{tShared("status")}</TableHead>
              <TableHead className="text-right">{tShared("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {error ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-destructive"
                >
                  <span role="alert">{error}</span>
                </TableCell>
              </TableRow>
            ) : loading && data === null ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-muted-foreground"
                >
                  {t("loadingSellers")}
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-muted-foreground"
                >
                  {query === ""
                    ? t("noDriverOrCompanyAccountsYet")
                    : t("noSellersMatchThatSearch")}
                </TableCell>
              </TableRow>
            ) : (
              items.map((seller: AdminSellerRow) => {
                const expanded = expandedUserId === seller.userId;

                return (
                  // Each account is a row plus, when opened, a full-width
                  // detail row beneath it — two siblings that must stay direct
                  // children of `<tbody>`, so a fragment carries the key.
                  <Fragment key={seller.userId}>
                    <TableRow>
                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {seller.zomoId ?? "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{seller.name}</span>
                          {seller.companyName &&
                          seller.companyName !== seller.name ? (
                            <span className="text-xs text-muted-foreground">
                              {seller.companyName}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            seller.type === "COMPANY" ? "secondary" : "outline"
                          }
                        >
                          {tShared(SELLER_TYPE_LABEL_KEYS[seller.type])}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          {seller.email ? <span>{seller.email}</span> : null}
                          <span className="text-xs text-muted-foreground">
                            {seller.phone}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {cityOptions.find(
                          (option) => option.value === seller.city,
                        )?.label ?? formatCity(seller.city)}
                      </TableCell>
                      <TableCell>
                        {seller.isSuspended ? (
                          <Badge variant="destructive">
                            {tShared("suspended")}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">{tShared("active")}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-expanded={expanded}
                            onClick={() =>
                              setExpandedUserId(expanded ? null : seller.userId)
                            }
                          >
                            {expanded
                              ? tShared("hideDetails")
                              : tShared("details")}
                          </Button>
                          <Button
                            variant={
                              seller.isSuspended ? "outline" : "destructive"
                            }
                            size="sm"
                            onClick={() =>
                              setSuspendTarget({
                                userId: seller.userId,
                                name: seller.name,
                                isSuspended: seller.isSuspended,
                                suspendedReason: seller.suspendedReason,
                              })
                            }
                          >
                            {seller.isSuspended
                              ? tShared("unsuspend")
                              : tShared("suspend")}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>

                    {expanded ? (
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableCell colSpan={COLUMN_COUNT}>
                          <dl className="grid grid-cols-2 gap-4 py-1 sm:grid-cols-4">
                            <DetailField
                              label={tShared("account")}
                              value={tShared(
                                SELLER_TYPE_LABEL_KEYS[seller.type],
                              )}
                            />
                            <DetailField
                              label={t("registration")}
                              value={
                                seller.accountType === null
                                  ? // A logistics company has no
                                    // `DriverAccountType` — it is a business by
                                    // definition.
                                    tShared("business")
                                  : tRoot(
                                      DRIVER_ACCOUNT_TYPE_LABEL_KEYS[
                                        seller.accountType
                                      ],
                                    )
                              }
                            />
                            <DetailField
                              label={tShared("vatId")}
                              value={seller.vatId}
                            />
                            <DetailField
                              label={tShared("joined")}
                              value={formatDate(seller.createdAt)}
                            />
                            {seller.isSuspended ? (
                              <>
                                <DetailField
                                  label={tShared("suspendedOn")}
                                  value={
                                    seller.suspendedAt
                                      ? formatDate(seller.suspendedAt)
                                      : null
                                  }
                                />
                                <DetailField
                                  label={tShared("suspensionReason")}
                                  value={seller.suspendedReason}
                                />
                              </>
                            ) : null}
                          </dl>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {data && data.pageCount > 1 ? (
        <div className="flex items-center justify-end gap-3">
          <span className="text-sm text-muted-foreground">
            {tShared("pageOf", {
              page: data.page,
              pageCount: data.pageCount,
            })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || data.page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            {tShared("previous")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || data.page >= data.pageCount}
            onClick={() => setPage((current) => current + 1)}
          >
            {tShared("next")}
          </Button>
        </div>
      ) : null}

      {suspendTarget ? (
        <SuspendDialog
          // Keyed by account so the dialog's reason box and error state start
          // clean for each one, without an effect to reset them.
          key={suspendTarget.userId}
          target={suspendTarget}
          onClose={() => setSuspendTarget(null)}
          onCompleted={() => {
            setSuspendTarget(null);
            setReloadToken((token) => token + 1);
          }}
        />
      ) : null}
    </div>
  );
}
