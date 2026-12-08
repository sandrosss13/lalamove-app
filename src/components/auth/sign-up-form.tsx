"use client";

import * as React from "react";
import { useTranslations } from "next-intl";

import { useRouter } from "@/i18n/navigation";
import {
  takeLocaleCarryover,
  useLocaleSwitchCarryover,
} from "@/lib/locale-switch-carryover";
import { AccountTypeStep } from "@/components/auth/account-type-step";
import {
  AuthHeading,
  AuthSubheading,
  BackLink,
  ERROR_INPUT_CLASS,
  Eyebrow,
  FieldError,
  FormAlert,
  InlineLinkButton,
  PasswordStrengthMeter,
  PhoneField,
  useAccountTypeLabels,
} from "@/components/auth/auth-primitives";
import { AuthShell } from "@/components/auth/auth-shell";
import {
  defaultAuthMethod,
  parseAuthMethod,
  type AuthMethod,
  type PhoneAuthFailure,
  type PhoneAuthRecovery,
} from "@/components/auth/phone-auth-flow";
import {
  ChooseMethodHint,
  PhoneCodeStep,
  useResendCooldown,
} from "@/components/auth/phone-code-step";
import {
  sendPhoneCode,
  verifyPhoneCode,
} from "@/components/auth/phone-otp-client";
import {
  fetchOwnProfile,
  readSessionRole,
} from "@/components/auth/portal-check";
import { RoleStep } from "@/components/auth/role-step";
import { SignUpSuccess } from "@/components/auth/sign-up-success";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarketingConsentChoice } from "@/components/marketing-consent-choice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { authClient, signOut, signUp } from "@/lib/auth-client";
import {
  accountTypeParam,
  isValidEmail,
  isValidGeorgianPhone,
  MIN_PASSWORD_LENGTH,
  MODE_PATHS,
  passwordStrength,
  phoneDigits,
  roleParam,
  useRoleLabels,
  type AccountType,
  type FlowMode,
  type FlowRole,
} from "@/lib/auth-flow";
import {
  LEGAL_ADDRESS_MAX_LENGTH,
  parseLegalAddress,
} from "@/lib/client-profile/legal-address";
import { DEFAULT_MARKETING_CONSENT } from "@/lib/client-profile/marketing-consent";
import { useLocalizedCityOptions } from "@/lib/georgian-cities";
import {
  appendGoodsParam,
  postAuthDestination,
} from "@/lib/goods-param-threading";
import type { GoodsShortcutCode } from "@/lib/goods-shortcuts";
import { merchantOrigin, type Audience } from "@/lib/host";
import { normalizePhoneNumber } from "@/lib/phone-number";
import { cn } from "@/lib/utils";

/**
 * The registration wizard — screens 1, 2, 7 and 8 of the auth handoff
 * (`UI:UX/Sign-in:up/design_handoff_auth_redesign/README.md`).
 *
 * ## Where the wizard's position lives
 *
 * In the query string, not in state: `/sign-up?role=driver&type=business`. The
 * page component parses and *validates* those params and hands the result down
 * as props, so this component never reads the URL itself and never has to
 * decide whether a value is trustworthy — by the time it arrives, it is. Every
 * step advances with `router.push`, which is what makes browser back/forward
 * walk the wizard a step at a time and a refresh stay where it was.
 *
 * Only step 3's field values are component state, because they are the only
 * thing that is neither a position in the flow nor safe to put in a URL.
 *
 * ## The audience split
 *
 * Scoped to the audience of the host it is served from (`src/lib/host.ts`). The
 * form itself — the fields, the follow-up profile writes — is identical for
 * every audience; only which roles step 1 offers and the post-success
 * destination differ:
 *
 * - `"BOTH"` (split disabled): the full two-role wizard.
 * - `"CLIENT"`: step 1 offers two cards — Client, which continues the wizard
 *   here, and Driver, which is a cross-origin link to the merchant host's own
 *   sign-up page rather than a role this host can create.
 * - `"MERCHANT"`: only the Driver card is offered, and a newly created account
 *   lands on `/dashboard` rather than `/`, which is a client-host path the
 *   merchant host would immediately bounce it off.
 *
 * The Driver card is not one-to-one with the DRIVER role: picking the Business
 * account type in step 2 resolves it to a COMPANY account with a
 * `LogisticsCompany` row instead (see `isCompanySignUp` in `handleSubmit`).
 *
 * ## What the redesign dropped on purpose
 *
 * The old wizard varied its heading by role and audience ("Sign up as an
 * individual driver", "Sign up as a logistics company"). The new design puts a
 * fixed "Create your account" over a context sub-line that names the role and
 * type instead, so those per-audience headings — and the merchant host's
 * "Individual Driver" card label — are gone. The step-1 card now reads "Driver
 * or fleet", which covers the individual, the entrepreneur and the company that
 * step 2 goes on to separate, and is correct on the merchant host too.
 */

/* -------------------------------------------------------------------------- */
/* The role written to `User.role`                                            */
/* -------------------------------------------------------------------------- */

/**
 * The role actually written to `User.role`. COMPANY is not a card: it is what
 * the Driver card resolves to once the Business account type is picked, which
 * is the path someone registering a haulage business already takes today.
 */
type SignUpRole = FlowRole | "COMPANY";

/* -------------------------------------------------------------------------- */
/* URL helpers                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Builds a flow URL carrying whatever the user has answered so far.
 *
 * Every navigation in this file goes through here so the two params are
 * serialised in one place and in one casing (`roleParam` / `accountTypeParam`
 * only ever emit lowercase, which is what the parsers round-trip exactly).
 * A `null` is simply omitted, which is how "not answered yet" is spelled — the
 * absence of `type` is what puts the wizard on step 2.
 *
 * `goods` is the landing page's shortcut, if the visitor arrived with one. It
 * rides along on every hop — including the toggle across to `/sign-in`, whose
 * own `flowHref` carries it back — so that wherever the visitor finishes, the
 * booking form opens on what they picked. Only a validated shortcut code is
 * ever appended (`appendGoodsParam` re-checks it), never a path.
 */
function flowHref(
  path: string,
  role: FlowRole | null,
  accountType: AccountType | null,
  goods: GoodsShortcutCode | null,
): string {
  const params = new URLSearchParams();

  if (role !== null) {
    params.set("role", roleParam(role));
  }
  if (accountType !== null) {
    params.set("type", accountTypeParam(accountType));
  }
  appendGoodsParam(params, goods);

  const query = params.toString();
  return query.length > 0 ? `${path}?${query}` : path;
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

/** Every field step 3 can complain about. */
type SignUpFieldKey =
  | "firstName"
  | "lastName"
  | "companyName"
  | "vatId"
  | "legalAddress"
  | "phone"
  | "email"
  | "password"
  | "city"
  | "terms";

type FieldErrors = Partial<Record<SignUpFieldKey, string>>;

/**
 * The link a form-level alert offers alongside its message: the phone
 * refusals' own recoveries, plus `signIn` for a verified number that already
 * has an account (see `handleVerify`).
 */
type FormRecovery = PhoneAuthRecovery | "signIn";

/** The phone path's two screens: the details form, then the code. */
type PhoneStage = "details" | "code";

/** The raw field values, exactly as typed. */
type SignUpValues = {
  firstName: string;
  lastName: string;
  companyName: string;
  vatId: string;
  /** Optional; only shown to, and only checked for, a BUSINESS client. */
  legalAddress: string;
  phone: string;
  email: string;
  password: string;
  city: string;
  termsAccepted: boolean;
};

/**
 * The handoff's "Validation" section, as a pure function of the form's values.
 *
 * Kept out of the component so the rules can be read as a list rather than
 * traced through a submit handler, and so the handler's only job is deciding
 * what to do with the result.
 *
 * Client-side validation is a courtesy, never the authority: `src/lib/auth.ts`
 * and the three profile routes enforce their own requirements, and anything
 * that gets past this still fails there and surfaces through `FormAlert`.
 *
 * `method` changes exactly two rules. The phone path has no password, and its
 * email is optional — checked for shape only when something was typed, and
 * never verified. Everything else (identity, phone, city, terms) is the same
 * on both paths, because both end in the same profile write.
 */
/**
 * A `next-intl` translator, narrowed to what `validateSignUp` needs. Passed in
 * rather than called here because hooks cannot run outside a component.
 */
type Translate = (key: string, values?: Record<string, number>) => string;

function validateSignUp(
  role: FlowRole,
  accountType: AccountType,
  method: AuthMethod,
  values: SignUpValues,
  /** Bound to `auth.signUpForm`. */
  t: Translate,
  /** Bound to `auth.signInForm`, which owns the shared email message. */
  tSignIn: Translate,
): FieldErrors {
  const errors: FieldErrors = {};

  // The identity fields swap wholesale on a business account: a company has a
  // registered name and a VAT ID where a person has a first name and a surname.
  if (accountType === "BUSINESS") {
    if (values.companyName.trim().length === 0) {
      errors.companyName = t("enterCompanyName");
    }
    if (values.vatId.trim().length === 0) {
      errors.vatId = t("enterVatId");
    }
    // Optional, and a client's field only — a DRIVER + BUSINESS sign-up is a
    // logistics company, which never sees it. Blank is fine; only a value
    // past the column's limit is refused, mirroring `POST /api/client-profile`.
    if (
      role === "CLIENT" &&
      "error" in parseLegalAddress(values.legalAddress)
    ) {
      errors.legalAddress = t("legalAddressTooLong", {
        max: LEGAL_ADDRESS_MAX_LENGTH,
      });
    }
  } else {
    if (values.firstName.trim().length === 0) {
      errors.firstName = t("enterFirstName");
    }
    if (values.lastName.trim().length === 0) {
      errors.lastName = t("enterSurname");
    }
  }

  if (!isValidGeorgianPhone(phoneDigits(values.phone))) {
    errors.phone = t("enterPhoneDigits");
  }

  const emailOptional = method === "phone";
  if (
    !(emailOptional && values.email.trim().length === 0) &&
    !isValidEmail(values.email)
  ) {
    errors.email = tSignIn("enterAValidEmailAddress");
  }

  if (method === "email" && values.password.length < MIN_PASSWORD_LENGTH) {
    errors.password = t("useAtLeastCharacters", {
      min: MIN_PASSWORD_LENGTH,
    });
  }

  // Drivers only. A `DriverProfile` cannot be written without a city, and a
  // `LogisticsCompany` is registered in one — clients are never asked.
  if (role === "DRIVER" && values.city.length === 0) {
    errors.city = t("selectYourCity");
  }

  if (!values.termsAccepted) {
    errors.terms = t("acceptTerms");
  }

  return errors;
}

/* -------------------------------------------------------------------------- */
/* Field plumbing                                                             */
/* -------------------------------------------------------------------------- */

/**
 * A field's helper and error ids are derived from its own id rather than
 * generated separately, so `aria-describedby` can be assembled without keeping
 * a second set of ids in sync. Same shape `PhoneField` uses internally.
 */
function helperIdFor(fieldId: string): string {
  return `${fieldId}-helper`;
}

function errorIdFor(fieldId: string): string {
  return `${fieldId}-error`;
}

function describedBy(
  fieldId: string,
  hasHelper: boolean,
  hasError: boolean,
): string | undefined {
  return (
    [
      hasHelper ? helperIdFor(fieldId) : null,
      hasError ? errorIdFor(fieldId) : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined
  );
}

type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: React.ComponentProps<"input">["type"];
  placeholder?: string;
  autoComplete?: string;
  /** Muted line under the control. */
  helper?: React.ReactNode;
  /** Non-empty switches the input to the error styling and announces it. */
  error?: string;
  /** Rendered between the input and its helper — the strength meter. */
  children?: React.ReactNode;
  /**
   * Drops `aria-required`. Only the business client's legal address uses it:
   * it is the one field on this form a visitor may leave empty.
   */
  optional?: boolean;
};

/**
 * One labelled text field in the handoff's shape: `Label`, a 44px `Input`, and
 * the helper/error lines beneath it.
 *
 * Every field on this form is required unless it says `optional` (only the
 * business client's legal address does), so `aria-required` is the default —
 * and it is `aria-required` rather than the HTML `required` attribute for the
 * reason `job-sheet-actions.tsx` gives at its waiting-minutes field: the form
 * validates in `handleSubmit` so the messages are the ones this design
 * specifies, and a native `required` would put a browser bubble on top of them
 * saying something we did not write. This announces the obligation without
 * changing the behaviour.
 */
function TextField({
  id,
  label,
  value,
  onChange,
  type,
  placeholder,
  autoComplete,
  helper,
  error,
  children,
  optional = false,
}: TextFieldProps) {
  const hasHelper = helper !== undefined;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-required={optional ? undefined : "true"}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hasHelper, Boolean(error))}
        className={cn("h-11 text-base", error && ERROR_INPUT_CLASS)}
      />
      {children}
      {hasHelper ? (
        <span
          id={helperIdFor(id)}
          className="text-[13px] text-[var(--landing-muted)]"
        >
          {helper}
        </span>
      ) : null}
      {error ? <FieldError id={errorIdFor(id)}>{error}</FieldError> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The wizard                                                                 */
/* -------------------------------------------------------------------------- */

export type SignUpFormProps = {
  audience: Audience;
  /** Step 1's answer, already checked against the audience by the page. */
  role: FlowRole | null;
  /** Step 2's answer, already checked against the role by the page. */
  accountType: AccountType | null;
  /**
   * The landing page's goods shortcut, already narrowed to an exact
   * `GOODS_SHORTCUTS` code by the page. Carried through every step and onto
   * the post-sign-up destination; `null` when the visitor came without one.
   */
  goods: GoodsShortcutCode | null;
};

/** This form's `sessionStorage` slot for a language switch. */
const SIGN_UP_CARRYOVER_KEY = "signUp";

export function SignUpForm({
  audience,
  role,
  accountType,
  goods,
}: SignUpFormProps) {
  const t = useTranslations("auth.signUpForm");
  const tPhone = useTranslations("auth.phoneAuth");
  const tShared = useTranslations("common.shared");
  const tSignIn = useTranslations("auth.signInForm");
  const roleLabels = useRoleLabels();
  const accountTypeLabels = useAccountTypeLabels();
  const cityOptions = useLocalizedCityOptions();
  const router = useRouter();
  // One generated base per mount; every field id and every `aria-describedby`
  // target is derived from it, so nothing on the page can collide with it.
  const fieldId = React.useId();

  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [companyName, setCompanyName] = React.useState("");
  const [vatId, setVatId] = React.useState("");
  const [legalAddress, setLegalAddress] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [city, setCity] = React.useState("");
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  /** Clients only. Starts switched on — the product owner's decision. */
  const [marketingConsent, setMarketingConsent] = React.useState(
    DEFAULT_MARKETING_CONSENT,
  );

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  /** Server- and API-level failures. Rendered as the alert above the fields. */
  const [formError, setFormError] = React.useState<string | null>(null);
  /** The link shown inside the form-level alert, if any. */
  const [formRecovery, setFormRecovery] = React.useState<FormRecovery>("none");
  const [loading, setLoading] = React.useState(false);

  const [phoneStage, setPhoneStage] = React.useState<PhoneStage>("details");
  /** The E.164 number the current code was sent to. */
  const [sentPhone, setSentPhone] = React.useState("");
  const [code, setCode] = React.useState("");
  const [codeError, setCodeError] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);
  const cooldown = useResendCooldown();

  /*
   * Phone | Email. Opens on the account type's default (`defaultAuthMethod`),
   * which is `null` — nothing picked, no fields — for an individual client.
   * Re-derived when the type changes: stepping back to step 2 and picking
   * another type keeps this component mounted, so a `useState` initialiser
   * alone would keep the first type's default. Adjusted during render, the
   * same "adjust state when a prop changes" pattern the sign-in form uses.
   */
  const defaultMethod =
    role !== null && accountType !== null
      ? defaultAuthMethod(role, accountType)
      : null;
  const [method, setMethod] = React.useState<AuthMethod | null>(defaultMethod);
  const methodKey = `${role ?? ""}:${accountType ?? ""}`;
  const [renderedMethodKey, setRenderedMethodKey] = React.useState(methodKey);
  if (methodKey !== renderedMethodKey) {
    setRenderedMethodKey(methodKey);
    setMethod(defaultMethod);
    setPhoneStage("details");
    setFormError(null);
  }
  /**
   * Set once the account and its profile row both exist. Holds the picks and
   * the destination rather than reading them back from props, because the
   * success screen must keep saying what was created even though nothing about
   * the URL changes underneath it.
   */
  const [created, setCreated] = React.useState<{
    role: FlowRole;
    accountType: AccountType;
    destination: string;
  } | null>(null);

  /*
   * A language switch remounts this form blank; carry the details typed so far
   * across it (`src/lib/locale-switch-carryover.ts`). The role and account
   * type are in the URL already. Never the password or a one-time code, and
   * not the terms / marketing ticks — consent is given again in the language
   * now being read. Nothing is saved once the account exists or a request is
   * in flight.
   */
  useLocaleSwitchCarryover(SIGN_UP_CARRYOVER_KEY, () =>
    created !== null || loading
      ? null
      : {
          method,
          firstName,
          lastName,
          companyName,
          vatId,
          legalAddress,
          phone,
          email,
          city,
        },
  );
  React.useEffect(() => {
    const saved = takeLocaleCarryover(SIGN_UP_CARRYOVER_KEY);
    if (typeof saved !== "object" || saved === null) {
      return;
    }
    const record = saved as Record<string, unknown>;
    const text = (value: unknown) =>
      typeof value === "string" ? value.slice(0, 500) : "";
    if (record.method === "phone" || record.method === "email") {
      setMethod(record.method);
    }
    setFirstName(text(record.firstName));
    setLastName(text(record.lastName));
    setCompanyName(text(record.companyName));
    setVatId(text(record.vatId));
    setLegalAddress(text(record.legalAddress));
    setPhone(text(record.phone));
    setEmail(text(record.email));
    setCity(text(record.city));
  }, []);

  /** Clears one field's error as soon as the user acts on that field. */
  function clearFieldError(key: SignUpFieldKey) {
    setFieldErrors((previous) => {
      if (previous[key] === undefined) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  /** Sets the form-level alert, with its recovery link (none by default). */
  function showFormError(message: string, recovery: FormRecovery = "none") {
    setFormError(message);
    setFormRecovery(recovery);
  }

  /**
   * The role actually written to `User.role`. The Driver card plus the
   * Business account type is a logistics company, not a driver. No audience
   * branch is needed: the client host renders its Driver card as a
   * cross-origin link rather than a role it can create, so this combination is
   * only reachable on the merchant host and on "BOTH", where COMPANY is
   * legitimate. `src/lib/auth.ts`'s `before` hook is the server-side backstop
   * either way.
   */
  function resolveSignUpRole(
    pickedRole: FlowRole,
    pickedType: AccountType,
  ): SignUpRole {
    return pickedRole === "DRIVER" && pickedType === "BUSINESS"
      ? "COMPANY"
      : pickedRole;
  }

  /**
   * Better Auth requires a `name`, but the form never shows a bare name field
   * — the identity fields are identical across roles, so the name is derived
   * uniformly: the company name for a business account, the full name
   * otherwise. Both paths use it: email sign-up sends it with the account, the
   * phone path writes it afterwards (a phone account is born named after its
   * number).
   */
  function resolveDisplayName(pickedType: AccountType): string {
    return pickedType === "BUSINESS"
      ? companyName
      : `${firstName} ${lastName}`.trim();
  }

  /** Runs `validateSignUp` and shows the result. True when the form is clean. */
  function validate(
    pickedRole: FlowRole,
    pickedType: AccountType,
    pickedMethod: AuthMethod,
  ): boolean {
    const nextErrors = validateSignUp(
      pickedRole,
      pickedType,
      pickedMethod,
      {
        firstName,
        lastName,
        companyName,
        vatId,
        legalAddress,
        phone,
        email,
        password,
        city,
        termsAccepted,
      },
      t,
      tSignIn,
    );

    setFieldErrors(nextErrors);
    // Each message is already rendered against its own field and reachable
    // through that field's `aria-describedby`, so the form-level alert is
    // cleared rather than restating them in a second place.
    setFormError(null);

    return Object.keys(nextErrors).length === 0;
  }

  /**
   * The follow-up profile write both paths make once the account and its
   * session exist. Returns the message to show on failure, or `null`.
   *
   * `profilePhone` is the number as typed on the email path (unverified, as
   * it always was) and the verified E.164 number on the phone path — the one
   * the code was actually sent to.
   *
   * A company creates a LogisticsCompany row instead of a DriverProfile — the
   * two are mutually exclusive. Each body is exactly the fields the route
   * requires: the six fields step 1 of the onboarding wizard collects are
   * optional on that endpoint and are deliberately not sent from here — a
   * registration form that demanded an IBAN before the account existed would
   * be a worse funnel, and the upsert is keyed on the user id, so the wizard
   * fills them in later on the very same row.
   *
   * On failure the account exists by now, so the server's own message is
   * surfaced and the form stays put rather than navigating away as if
   * everything succeeded. A duplicate phone arrives as a 409 whose message is
   * the useful one, so it is rendered verbatim from `payload.error` rather
   * than restated as a constant here.
   */
  async function saveProfile(
    pickedRole: FlowRole,
    pickedType: AccountType,
    profilePhone: string,
  ): Promise<string | null> {
    let endpoint: string;
    let body: Record<string, unknown>;
    let fallback: string;

    if (resolveSignUpRole(pickedRole, pickedType) === "COMPANY") {
      endpoint = "/api/logistics-company";
      body = { companyName, vatId, phone: profilePhone, city };
      fallback = t("couldNotSaveCompany");
    } else if (pickedRole === "DRIVER") {
      // Only Individual and Individual Entrepreneur reach here: DRIVER +
      // BUSINESS is a company (above) on every audience, so this branch never
      // sees a BUSINESS account type and sends no company-shaped body.
      endpoint = "/api/driver-profile";
      body = {
        accountType: pickedType,
        firstName,
        lastName,
        phone: profilePhone,
        city,
      };
      fallback = t("couldNotSaveDriver");
    } else {
      // Clients send only the fields relevant to the chosen account type.
      endpoint = "/api/client-profile";
      body =
        pickedType === "BUSINESS"
          ? {
              accountType: pickedType,
              companyName,
              vatId,
              legalAddress,
              phone: profilePhone,
              marketingConsent,
            }
          : {
              accountType: pickedType,
              firstName,
              lastName,
              phone: profilePhone,
              marketingConsent,
            };
      fallback = t("couldNotSaveAccount");
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);

    if (response?.ok) {
      return null;
    }

    const payload = (await response?.json().catch(() => null)) as {
      error?: string;
    } | null;
    return payload?.error ?? fallback;
  }

  /**
   * Hands over to screen 8 once the account and its profile both exist.
   *
   * `/` is the client landing page, and neither provider role has anything
   * there: a new driver and a new company both land on `/dashboard` whatever
   * the audience. Sending a driver to `/` first was what made `/` flash a
   * dead-end "you're signed in as a driver" screen before bouncing them on,
   * and on the merchant host — which doesn't serve `/` at all — it bounced
   * them straight off the host they had just signed up on. Only a new client
   * still goes to `/`.
   *
   * `/dashboard` is the end of this form's responsibility. Deciding where a
   * COMPANY session goes from there — the onboarding wizard, the application
   * status screen or the ops dashboard — needs the application row, which
   * this form has not read, so no onboarding path is pushed here and no
   * second redirect is chained.
   *
   * The navigation itself (`router.push` then `router.refresh`) happens in
   * `SignUpSuccess`, once its progress bar has run.
   *
   * A new client with a landing-page goods shortcut lands on `/?goods=<code>`
   * so the booking form opens on it; `postAuthDestination` only ever decorates
   * `/`, and only with a validated code, so `SignUpSuccess` needs no knowledge
   * of the shortcut and still pushes a destination this form chose.
   */
  function finish(pickedRole: FlowRole, pickedType: AccountType) {
    const resolvedRole = resolveSignUpRole(pickedRole, pickedType);

    setLoading(false);
    setCreated({
      role: pickedRole,
      accountType: pickedType,
      destination: postAuthDestination(
        resolvedRole === "DRIVER" || resolvedRole === "COMPANY"
          ? "/dashboard"
          : audience === "MERCHANT"
            ? "/dashboard"
            : "/",
        goods,
      ),
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The form only renders in step 3, which every role reaches by way of
    // steps 1 and 2, so both `role` and `accountType` are always set here —
    // and only once a method is picked. These guards narrow the nullable
    // values and are a defensive no-op in practice.
    if (!role) return;
    if (!accountType) return;
    if (!method) return;

    if (!validate(role, accountType, method)) return;

    if (method === "phone") {
      await sendCode(role, accountType);
      return;
    }

    setLoading(true);

    const { error: signUpError } = await signUp.email({
      name: resolveDisplayName(accountType),
      email,
      password,
      role: resolveSignUpRole(role, accountType),
    });

    if (signUpError) {
      setLoading(false);
      showFormError(
        signUpError.message ?? tShared("somethingWentWrongPleaseTryAgain"),
      );
      return;
    }

    // Better Auth has created the account and a session by this point.
    const profileError = await saveProfile(role, accountType, phone);
    if (profileError !== null) {
      setLoading(false);
      showFormError(profileError);
      return;
    }

    finish(role, accountType);
  }

  /* ------------------------------------------------------------------ */
  /* The phone path                                                     */
  /* ------------------------------------------------------------------ */

  /**
   * Routes a phone refusal to where it belongs: under the number or the
   * email (and back to the details screen, where those fields are), under
   * the code, or in the form-level alert with its recovery link. A spent
   * code is cleared so the input is ready for the next one.
   */
  function showPhoneFailure(failure: PhoneAuthFailure) {
    const message = tPhone(failure.messageKey);

    if (failure.recovery === "resend") {
      setCode("");
    }

    if (failure.target === "phone" || failure.target === "email") {
      setPhoneStage("details");
      setFieldErrors((previous) => ({
        ...previous,
        [failure.target]: message,
      }));
    } else if (failure.target === "code") {
      setCodeError(message);
    } else {
      showFormError(message, failure.recovery);
    }
  }

  /**
   * The phone path's submit: the number (already shape-checked by
   * `validateSignUp`) is normalised to E.164 and a code is sent.
   *
   * The optional email rides along on the send, not only on the verify, so
   * the server can refuse a malformed or taken address *before* an SMS is
   * paid for. The role header is the role the account will be created with.
   */
  async function sendCode(pickedRole: FlowRole, pickedType: AccountType) {
    // Nine digits that are not a Georgian *mobile* number (a landline, say)
    // pass the shape check but cannot receive an SMS.
    const phoneNumber = normalizePhoneNumber(phoneDigits(phone));
    if (phoneNumber === null) {
      setFieldErrors((previous) => ({
        ...previous,
        phone: tPhone("errorInvalidPhone"),
      }));
      return;
    }

    setLoading(true);
    const result = await sendPhoneCode(
      phoneNumber,
      resolveSignUpRole(pickedRole, pickedType),
      email,
    );
    setLoading(false);

    if (!result.ok) {
      showPhoneFailure(result);
      return;
    }

    setSentPhone(phoneNumber);
    setCode("");
    setCodeError(null);
    setPhoneStage("code");
    cooldown.start();
  }

  /** "Resend code", once the cooldown allows it. Same number, same headers. */
  async function handleResend() {
    if (!role || !accountType) return;

    setFormError(null);
    setCodeError(null);
    setResending(true);
    const result = await sendPhoneCode(
      sentPhone,
      resolveSignUpRole(role, accountType),
      email,
    );
    setResending(false);

    if (!result.ok) {
      showPhoneFailure(result);
      return;
    }

    setCode("");
    cooldown.start();
  }

  /**
   * Verify with the sign-up intent, then finish the account the way the
   * email path does.
   *
   * 1. The verify creates the user — with the role and the optional email
   *    from the headers, named after its number — and signs it in. It creates
   *    no profile row.
   * 2. A number that *already* has an account is simply signed in to it by
   *    the server, whatever the intent. That is not a registration, and
   *    writing this form's details over that account's profile would be
   *    worse than refusing, so: a session of another role, or one whose
   *    profile row already exists, is signed back out and pointed at sign-in.
   *    An account with no profile yet (a registration interrupted after this
   *    very step) carries on and is completed — the recovery the email path
   *    has no equivalent for. If the profile cannot be read at all, the
   *    upsert below proceeds, as the email path would.
   * 3. The same profile write the email path makes, with the verified number.
   * 4. The real display name, through Better Auth's `update-user` (which
   *    accepts `name`; `role` and the phone columns are refused there). A
   *    failure here is not worth stranding a finished account over — the
   *    name is cosmetic and editable later — so it does not block.
   */
  async function handleVerify(enteredCode: string) {
    if (!role || !accountType) return;
    const resolvedRole = resolveSignUpRole(role, accountType);

    setFormError(null);
    setCodeError(null);
    setLoading(true);

    const result = await verifyPhoneCode(
      sentPhone,
      enteredCode,
      "sign-up",
      resolvedRole,
      email,
    );

    if (!result.ok) {
      setLoading(false);
      showPhoneFailure(result);
      return;
    }

    const sessionRole = await readSessionRole();
    const existingProfile =
      sessionRole === resolvedRole
        ? await fetchOwnProfile(resolvedRole)
        : undefined;

    if (
      (sessionRole !== undefined && sessionRole !== resolvedRole) ||
      (existingProfile !== null && existingProfile !== undefined)
    ) {
      await signOut();
      setLoading(false);
      setPhoneStage("details");
      setCode("");
      showFormError(tPhone("numberAlreadyRegistered"), "signIn");
      return;
    }

    const profileError = await saveProfile(role, accountType, sentPhone);
    if (profileError !== null) {
      // The account exists and is signed in; the code screen has nothing left
      // to offer, so the alert goes back over the details where the fix is.
      setLoading(false);
      setPhoneStage("details");
      showFormError(profileError);
      return;
    }

    await authClient
      .updateUser({ name: resolveDisplayName(accountType) })
      .catch(() => null);

    finish(role, accountType);
  }

  /* ------------------------------------------------------------------ */
  /* Screen 8 — success                                                 */
  /* ------------------------------------------------------------------ */

  // Checked before the step branches below: the URL still says `?role=…&type=…`
  // at this point, so nothing about the props has changed and step 3 would
  // otherwise render straight over the account that was just created.
  if (created !== null) {
    return (
      <SignUpSuccess
        role={created.role}
        accountType={created.accountType}
        destination={created.destination}
      />
    );
  }

  /* ------------------------------------------------------------------ */
  /* Screen 1 — role                                                    */
  /* ------------------------------------------------------------------ */

  if (role === null) {
    // Which cards step 1 *shows*, which is a different question from which
    // roles this host may create (the page component owns that one, because it
    // is the trust boundary for the query string). The client host shows a
    // Driver card it cannot fulfil on purpose — as a link to the host that can.
    //
    // `merchantOrigin()` is only null while the split is disabled — an audience
    // of "CLIENT" means it is on — so the empty-string fallback (which degrades
    // to a same-host "/sign-up") is purely defensive.
    const roles: readonly FlowRole[] =
      audience === "MERCHANT" ? ["DRIVER"] : ["CLIENT", "DRIVER"];
    const hrefs =
      audience === "CLIENT"
        ? { DRIVER: `${merchantOrigin() ?? ""}/sign-up` }
        : undefined;

    /**
     * The toggle switches which flow the wizard *ends* in, and nothing else —
     * it must never skip step 2, which both modes run through. Since role and
     * type are still unanswered here, the sign-in route is entered at its own
     * step 1; `flowHref` carries whatever has been picked anyway, so this stays
     * correct if the toggle is ever shown on a later step.
     *
     * Selecting the segment that is already active is a no-op rather than a
     * navigation to the page we are already on.
     */
    const handleModeChange = (mode: FlowMode) => {
      if (mode === "signup") return;
      router.push(flowHref(MODE_PATHS[mode], role, accountType, goods));
    };

    return (
      <AuthShell maxWidth="860">
        <RoleStep
          mode="signup"
          onModeChange={handleModeChange}
          onSelectRole={(picked) =>
            router.push(flowHref("/sign-up", picked, null, goods))
          }
          roles={roles}
          hrefs={hrefs}
        />
      </AuthShell>
    );
  }

  /* ------------------------------------------------------------------ */
  /* Screen 2 — account type                                            */
  /* ------------------------------------------------------------------ */

  if (accountType === null) {
    return (
      <AuthShell maxWidth="560">
        <AccountTypeStep
          role={role}
          // Always null, and necessarily so: `?type=` present *is* step 3, so
          // there is no URL that means "on step 2 with a type already picked".
          // Stepping back from step 3 therefore drops the param — which is what
          // makes step 2 render at all — and the row set comes up unselected.
          // `AccountTypeStep`'s selected styling is still live for the sign-in
          // flow; this branch just cannot reach it.
          value={null}
          onSelect={(picked) =>
            router.push(flowHref("/sign-up", role, picked, goods))
          }
          onBack={() => router.push(flowHref("/sign-up", null, null, goods))}
        />
      </AuthShell>
    );
  }

  /* ------------------------------------------------------------------ */
  /* Screen 7 — details                                                 */
  /* ------------------------------------------------------------------ */

  const firstNameId = `${fieldId}-first-name`;
  const lastNameId = `${fieldId}-last-name`;
  const companyNameId = `${fieldId}-company-name`;
  const vatIdId = `${fieldId}-vat-id`;
  const legalAddressId = `${fieldId}-legal-address`;
  const phoneId = `${fieldId}-phone`;
  const emailId = `${fieldId}-email`;
  const passwordId = `${fieldId}-password`;
  const cityId = `${fieldId}-city`;
  const termsId = `${fieldId}-terms`;
  const methodHintId = `${fieldId}-method-hint`;
  const isPhone = method === "phone";

  // The form-level alert, shared by the details form and the code screen. Its
  // recovery link sits inside it, so "this number is already registered" and
  // "sign in" are read as one thing.
  const alert = formError ? (
    <FormAlert title={formError}>
      {formRecovery === "signIn" ? (
        <InlineLinkButton
          href={flowHref(MODE_PATHS.signin, role, accountType, goods)}
        >
          {tShared("signIn")}
        </InlineLinkButton>
      ) : formRecovery === "signUp" ? (
        <InlineLinkButton
          href={flowHref(MODE_PATHS.signup, role, accountType, goods)}
        >
          {tShared("createAccount")}
        </InlineLinkButton>
      ) : formRecovery === "driverSite" ? (
        // Drivers and companies are created on the merchant host only; this
        // host refused to create one. `merchantOrigin()` is only null while
        // the split is off, in which case this host *is* that site.
        <InlineLinkButton href={`${merchantOrigin() ?? ""}/sign-up`} external>
          {tPhone("goToDriverSite")}
        </InlineLinkButton>
      ) : null}
    </FormAlert>
  ) : null;

  return (
    <AuthShell maxWidth="420" className="gap-6">
      <BackLink
        onClick={() => router.push(flowHref("/sign-up", role, null, goods))}
      />

      <div className="flex flex-col gap-2.5">
        <Eyebrow>{t("step3Of3Details")}</Eyebrow>
        <AuthHeading>{t("createYourAccount")}</AuthHeading>
        <AuthSubheading>
          {t("takesAboutAMinute", {
            role: roleLabels[role],
            accountType: accountTypeLabels[accountType],
          })}
        </AuthSubheading>
      </div>

      {/* Phone | Email. The design system's `Tabs`, as on sign-in, but only
          the strip is a switch: both methods share one form (the identity,
          city, marketing and terms fields are the same either way, and what
          has been typed survives a switch), so there is a single panel whose
          value is the current method. `value=""` — the individual client's
          neutral start — selects neither trigger and renders no panel, only
          the hint, so a method has to be picked before there is anything to
          submit. `activationMode="manual"` keeps that true for keyboard users,
          who would otherwise select Phone just by tabbing into the strip.

          `gap-0` cancels the DS root's own 8px gap, so the 20px between the
          strip and the panel is the `pt-5` below and nothing else. */}
      <Tabs
        value={method ?? ""}
        onValueChange={(value) => {
          const next = parseAuthMethod(value);
          if (next === null) return;
          setMethod(next);
          // A code sent for the phone path is no use to the email path, and
          // a password error is no use to the phone one.
          setPhoneStage("details");
          setFormError(null);
          setFieldErrors({});
        }}
        activationMode="manual"
        className="w-full gap-0"
      >
        <TabsList
          className="w-full"
          aria-describedby={method === null ? methodHintId : undefined}
        >
          <TabsTrigger value="phone" className="flex-1">
            {tShared("phone")}
          </TabsTrigger>
          <TabsTrigger value="email" className="flex-1">
            {tShared("email")}
          </TabsTrigger>
        </TabsList>

        {method === null ? (
          <ChooseMethodHint
            id={methodHintId}
            text={tPhone("chooseSignUpMethod")}
          />
        ) : (
          <TabsContent value={method}>
            <div className="pt-5">
              {isPhone && phoneStage === "code" ? (
                <PhoneCodeStep
                  id={`${fieldId}-otp`}
                  phoneNumber={sentPhone}
                  code={code}
                  onCodeChange={(next) => {
                    setCode(next);
                    setCodeError(null);
                  }}
                  codeError={codeError}
                  alert={alert}
                  onVerify={handleVerify}
                  onResend={handleResend}
                  onChangeNumber={() => {
                    setPhoneStage("details");
                    setCode("");
                    setCodeError(null);
                    setFormError(null);
                  }}
                  verifying={loading}
                  resending={resending}
                  resendSecondsLeft={cooldown.secondsLeft}
                  submitLabel={tPhone("verifyAndCreateAccount")}
                />
              ) : (
                <form
                  onSubmit={handleSubmit}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  {alert}

                  {accountType === "BUSINESS" ? (
                    /*
            The handoff never designed the business identity fields — its
            section 7 says "not designed yet, follow the same field pattern or
            ask before building". This is that fallback: the same `Label` + 44px
            `Input` pattern as every other field, in the slot the name row
            occupies for an individual. They are not optional extras —
            `/api/logistics-company` and `/api/client-profile` both require a
            company name and a VAT ID, so a business account cannot be completed
            without them.
          */
                    <>
                      <TextField
                        id={companyNameId}
                        label={tShared("companyName")}
                        value={companyName}
                        onChange={(value) => {
                          setCompanyName(value);
                          clearFieldError("companyName");
                        }}
                        autoComplete="organization"
                        error={fieldErrors.companyName}
                      />
                      <TextField
                        id={vatIdId}
                        label={tShared("vatId")}
                        value={vatId}
                        onChange={(value) => {
                          setVatId(value);
                          clearFieldError("vatId");
                        }}
                        autoComplete="off"
                        error={fieldErrors.vatId}
                      />
                      {/* A client's company only: printed as the CLIENT block on its
                order documents. A logistics company (DRIVER + BUSINESS) has no
                such document, and `/api/logistics-company` no such column. */}
                      {role === "CLIENT" ? (
                        <TextField
                          id={legalAddressId}
                          label={t("legalAddress")}
                          value={legalAddress}
                          onChange={(value) => {
                            setLegalAddress(value);
                            clearFieldError("legalAddress");
                          }}
                          autoComplete="street-address"
                          helper={t("legalAddressHelper")}
                          error={fieldErrors.legalAddress}
                          optional
                        />
                      ) : null}
                    </>
                  ) : (
                    /* `auto-fit` with a 150px floor is what drops the pair to one column
             under ~330px — no breakpoint to keep in sync with the content. */
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
                      <TextField
                        id={firstNameId}
                        label={tShared("firstName")}
                        value={firstName}
                        onChange={(value) => {
                          setFirstName(value);
                          clearFieldError("firstName");
                        }}
                        autoComplete="given-name"
                        error={fieldErrors.firstName}
                      />
                      <TextField
                        id={lastNameId}
                        label={tShared("surname")}
                        value={lastName}
                        onChange={(value) => {
                          setLastName(value);
                          clearFieldError("lastName");
                        }}
                        autoComplete="family-name"
                        error={fieldErrors.lastName}
                      />
                    </div>
                  )}

                  <PhoneField
                    id={phoneId}
                    value={phone}
                    onChange={(value) => {
                      setPhone(value);
                      clearFieldError("phone");
                    }}
                    helper={
                      isPhone ? tPhone("phoneHelperSignUp") : t("phoneHelper")
                    }
                    error={fieldErrors.phone}
                    // `PhoneField` now maps `required` to `aria-required`, not to the HTML
                    // attribute, so this announces the obligation the way every other
                    // field on this form does without letting a browser bubble fire ahead
                    // of `validateSignUp`'s message. The validation itself is unchanged
                    // and still lives in `handleSubmit`: an empty or malformed number
                    // fails `isValidGeorgianPhone` there and blocks the submit.
                    required
                  />

                  {/* Required on the email path, where it is the sign-in. Optional on the
            phone path and never verified — no code goes to it — which the
            label and helper both say, and `optional` drops `aria-required`. */}
                  <TextField
                    id={emailId}
                    label={isPhone ? tPhone("emailOptional") : tShared("email")}
                    helper={isPhone ? tPhone("emailOptionalHelper") : undefined}
                    optional={isPhone}
                    type="email"
                    value={email}
                    onChange={(value) => {
                      setEmail(value);
                      clearFieldError("email");
                    }}
                    placeholder={tShared("youCompanyGe")}
                    autoComplete="email"
                    error={fieldErrors.email}
                  />

                  {/* The email path only: a phone account has no password at all. */}
                  {isPhone ? null : (
                    <TextField
                      id={passwordId}
                      label={tShared("password")}
                      type="password"
                      value={password}
                      onChange={(value) => {
                        setPassword(value);
                        clearFieldError("password");
                      }}
                      autoComplete="new-password"
                      helper={t("passwordHelper")}
                      error={fieldErrors.password}
                    >
                      <PasswordStrengthMeter
                        strength={passwordStrength(password)}
                      />
                    </TextField>
                  )}

                  {/* Drivers only, exactly as before the redesign: a `DriverProfile` and a
            `LogisticsCompany` both require a city, and a client is never asked
            for one. Migrated from the old native `<select>` to the DS `Select`
            the handoff specifies. */}
                  {role === "DRIVER" ? (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor={cityId}>{tShared("city")}</Label>
                      <Select
                        value={city}
                        onValueChange={(value) => {
                          setCity(value);
                          clearFieldError("city");
                        }}
                      >
                        <SelectTrigger
                          id={cityId}
                          aria-required="true"
                          aria-invalid={fieldErrors.city ? true : undefined}
                          aria-describedby={describedBy(
                            cityId,
                            false,
                            Boolean(fieldErrors.city),
                          )}
                          // `data-[size=default]:h-11` alongside the plain `h-11` the
                          // handoff asks for: `SelectTrigger` writes its own height as
                          // `data-[size=default]:h-8`, and an attribute selector
                          // out-specifies a bare class — without this the trigger would
                          // keep its 32px and sit a step shorter than every input above
                          // it. Same fix `drivers-add-panel.tsx` makes.
                          className={cn(
                            "h-11 w-full text-base data-[size=default]:h-11",
                            fieldErrors.city && ERROR_INPUT_CLASS,
                          )}
                        >
                          <SelectValue placeholder={t("selectACity")} />
                        </SelectTrigger>
                        {/* Portalled out of the shell's subtree, so it has to carry
                  `data-admin-surface` itself or it renders in the site palette
                  (and, for a visitor in dark mode, in the dark one). */}
                        <SelectContent
                          data-admin-surface=""
                          className="max-h-72"
                        >
                          {cityOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors.city ? (
                        <FieldError id={errorIdFor(cityId)}>
                          {fieldErrors.city}
                        </FieldError>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Clients only: drivers and companies are not marketed to. Recorded
            with the profile by `POST /api/client-profile`. The policy opens in
            a new tab so following it does not throw away the form. */}
                  {role === "CLIENT" ? (
                    <MarketingConsentChoice
                      tone="auth"
                      value={marketingConsent}
                      onChange={setMarketingConsent}
                      disabled={loading}
                      policyInNewTab
                    />
                  ) : null}

                  <div className="flex flex-col gap-2">
                    {/* Checkbox and label as siblings tied by `htmlFor`, the pairing the
              rest of the app uses (`static-page-form-dialog.tsx` and friends)
              rather than nesting the control inside the `<label>`: Radix's
              checkbox is a `<button>`, and a labelable control inside its own
              label is the one arrangement where a stray second activation is
              even possible. */}
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id={termsId}
                        checked={termsAccepted}
                        // Radix models a third, indeterminate state; this box has only
                        // two, so anything that is not literally `true` is unchecked.
                        onCheckedChange={(checked) => {
                          setTermsAccepted(checked === true);
                          clearFieldError("terms");
                        }}
                        aria-required="true"
                        aria-invalid={fieldErrors.terms ? true : undefined}
                        aria-describedby={describedBy(
                          termsId,
                          false,
                          Boolean(fieldErrors.terms),
                        )}
                        // The box is 16px against a 19.5px line, so it needs a nudge to
                        // sit on the text's first line rather than above it.
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor={termsId}
                        className="text-[13px] leading-[1.5] font-normal text-[var(--landing-subtle)]"
                      >
                        {/*
                TODO: link these two phrases once the pages exist. The route is
                already there — `/pages/[slug]` in `src/app/(public)` serves the
                back office's Static Pages section — but nothing seeds a `terms`
                or a `privacy` slug, so `/pages/terms` and `/pages/privacy` are
                both 404s today. Until staff publish them these stay plain text
                with the handoff's underline: a dead `href="#"` would land
                keyboard focus on something that does nothing, which is the same
                call `auth-shell.tsx` makes for its "Need help?" link.
              */}
                        <span>
                          {t.rich("iAgreeToTerms", {
                            terms: (chunks) => (
                              <span className="underline decoration-[var(--landing-line-strong)] underline-offset-4">
                                {chunks}
                              </span>
                            ),
                            privacy: (chunks) => (
                              <span className="underline decoration-[var(--landing-line-strong)] underline-offset-4">
                                {chunks}
                              </span>
                            ),
                          })}
                        </span>
                      </Label>
                    </div>
                    {fieldErrors.terms ? (
                      <FieldError id={errorIdFor(termsId)}>
                        {fieldErrors.terms}
                      </FieldError>
                    ) : null}
                  </div>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="h-11 w-full text-base"
                  >
                    {isPhone
                      ? loading
                        ? tPhone("sendingCode")
                        : tSignIn("sendCode")
                      : loading
                        ? t("creatingAccount")
                        : tShared("createAccount")}
                  </Button>
                </form>
              )}
            </div>
          </TabsContent>
        )}
      </Tabs>

      <p className="text-sm text-[var(--landing-muted)]">
        {t("alreadyRegistered")}{" "}
        <InlineLinkButton
          href={flowHref(MODE_PATHS.signin, role, accountType, goods)}
        >
          {tShared("signIn")}
        </InlineLinkButton>
      </p>
    </AuthShell>
  );
}
