"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the Maps JavaScript API has rejected this page's key — a referrer
 * the key is not authorised for (a new host, a local dev origin such as
 * `127.0.0.1:3112`), a disabled API, billing. Google reports it by calling the
 * global `window.gm_authFailure` (its documented hook) and then leaves the map
 * half-initialised: overlay instances still exist, but calling into them
 * throws — `<Polyline>` re-syncing its path after a quote resolved crashed the
 * whole booking page with "Cannot read properties of undefined (reading
 * 'getAt')". Components gate their imperative overlays on this flag so a
 * broken map degrades to Google's own "Oops" tile instead of taking the page
 * down with it.
 */

let failed = false;
const listeners = new Set<() => void>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

function install(): void {
  if (typeof window === "undefined") {
    return;
  }
  const previous = window.gm_authFailure;
  if ((previous as { zomo?: true } | undefined)?.zomo) {
    return;
  }
  const handler = Object.assign(
    () => {
      failed = true;
      for (const listener of listeners) {
        listener();
      }
      previous?.();
    },
    { zomo: true as const },
  );
  window.gm_authFailure = handler;
}

function subscribe(listener: () => void): () => void {
  install();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True once Google has reported an authentication failure for this page. */
export function useGoogleMapsAuthFailed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => failed,
    () => false,
  );
}

// Installed as soon as this module loads in the browser, before any map
// component mounts and asks the SDK to load.
install();
