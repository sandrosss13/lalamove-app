"use client";

/**
 * Keeps a half-filled form across a language switch.
 *
 * The locale is the first segment of every URL (`/en/book` ↔ `/ka/book`), so
 * `LanguageToggle`'s navigation re-renders the whole `[locale]` layout and
 * every form under it remounts blank — a client who typed two addresses and a
 * list of furniture, then pressed "EN", lost all of it.
 *
 * The hand-off is deliberately narrow:
 *
 * 1. `LanguageToggle` calls `announceLocaleSwitch()` synchronously, just before
 *    it navigates. That fires a window event.
 * 2. Every mounted form that opted in (`useLocaleSwitchCarryover`) answers it by
 *    writing a snapshot of its own state to `sessionStorage`, under one
 *    versioned key per form, stamped with the time and the locale-free path.
 * 3. The form, remounted in the new language, calls `takeLocaleCarryover` once
 *    on mount: the snapshot is read *and removed*, and only honoured when it is
 *    fresh and was written on the same page.
 *
 * Nothing is written on a keystroke, so a plain reload still opens a blank
 * form exactly as before, and nothing outlives the switch it was written for.
 * Each form decides what goes in its snapshot (never payment details or
 * passwords) and validates it field by field on the way back — storage is
 * writable by anything running on the origin.
 *
 * Every storage access is wrapped: `sessionStorage` throws in some private
 * modes and when site data is blocked, and a snapshot that cannot be saved or
 * read must cost the visitor nothing but the carry-over.
 */

import { useEffect, useRef } from "react";

import { LOCALES } from "@/i18n/routing";

const LOCALE_SWITCH_EVENT = "zomo:locale-switch";

const STORAGE_PREFIX = "zomo.localeCarryover.v1.";

/**
 * A snapshot older than this is ignored. A switch remounts the form within a
 * second or two; the margin only covers a slow network, never a later visit.
 */
const MAX_AGE_MS = 10 * 60 * 1000;

/** The path without its `/en` / `/ka` prefix, so both languages agree on it. */
function localeFreePath(): string {
  const [, first = "", ...rest] = window.location.pathname.split("/");
  const segments = (LOCALES as readonly string[]).includes(first)
    ? rest
    : [first, ...rest];
  return `/${segments.join("/")}`;
}

/** Called by `LanguageToggle` right before it navigates to the other locale. */
export function announceLocaleSwitch(): void {
  try {
    window.dispatchEvent(new Event(LOCALE_SWITCH_EVENT));
  } catch {
    // Nothing listening can be helped; the switch itself goes ahead.
  }
}

export function writeLocaleCarryover(formKey: string, data: unknown): void {
  try {
    window.sessionStorage.setItem(
      STORAGE_PREFIX + formKey,
      JSON.stringify({ savedAt: Date.now(), path: localeFreePath(), data }),
    );
  } catch {
    // Storage unavailable (or the data would not serialise): no carry-over.
  }
}

export function clearLocaleCarryover(formKey: string): void {
  try {
    window.sessionStorage.removeItem(STORAGE_PREFIX + formKey);
  } catch {
    // Nothing to clear that could be read either.
  }
}

/**
 * The snapshot written for `formKey` by the switch that remounted this page, or
 * `null` — none, stale, from another page, or unreadable. Removed as it is
 * read: one switch, one restore. The caller validates `data`'s shape.
 */
export function takeLocaleCarryover(formKey: string): unknown {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(STORAGE_PREFIX + formKey);
    window.sessionStorage.removeItem(STORAGE_PREFIX + formKey);
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const { savedAt, path, data } = parsed as {
      savedAt?: unknown;
      path?: unknown;
      data?: unknown;
    };
    if (
      typeof savedAt !== "number" ||
      Date.now() - savedAt > MAX_AGE_MS ||
      path !== localeFreePath()
    ) {
      return null;
    }
    return data ?? null;
  } catch {
    return null;
  }
}

/**
 * Saves `getSnapshot()` under `formKey` when the language is switched. The
 * latest `getSnapshot` is always the one called (it is kept in a ref), so the
 * caller can pass an inline closure over its current state. Returning `null`
 * saves nothing — e.g. for a form with nothing typed into it yet.
 */
export function useLocaleSwitchCarryover(
  formKey: string,
  getSnapshot: () => unknown,
  enabled = true,
): void {
  const getSnapshotRef = useRef(getSnapshot);
  useEffect(() => {
    getSnapshotRef.current = getSnapshot;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }
    function handleSwitch() {
      const snapshot = getSnapshotRef.current();
      if (snapshot !== null && snapshot !== undefined) {
        writeLocaleCarryover(formKey, snapshot);
      }
    }
    window.addEventListener(LOCALE_SWITCH_EVENT, handleSwitch);
    return () => window.removeEventListener(LOCALE_SWITCH_EVENT, handleSwitch);
  }, [formKey, enabled]);
}
