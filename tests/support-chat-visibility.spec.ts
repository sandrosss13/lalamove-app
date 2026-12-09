/**
 * Where the floating support-chat button is mounted:
 * `src/components/support-chat/visibility.ts`.
 */
import { expect, test } from "@playwright/test";

import {
  isSupportChatHost,
  isSupportChatLauncherPath,
} from "@/components/support-chat/visibility";

test("shows the launcher on client-facing pages", () => {
  for (const path of [
    "/",
    "/ka",
    "/en",
    "/ka/book",
    "/en/checkout/abc",
    "/ka/gadazidva/tbilisi",
    "/en/momsakhureba/mtvirtavebi",
    "/ka/coming-soon",
    "/en/sign-in",
    "/ka/orders/1/track",
    "/en/supportive",
  ]) {
    expect(isSupportChatLauncherPath(path), path).toBe(true);
  }
});

test("hides the launcher in the back office, driver hub and on /support", () => {
  for (const path of [
    "/admin",
    "/ka/admin",
    "/en/admin/support-chats",
    "/dashboard",
    "/ka/dashboard/loads",
    "/ka/support",
    "/en/support",
    "/support",
  ]) {
    expect(isSupportChatLauncherPath(path), path).toBe(false);
  }
});

test("hides the launcher on the merchant and admin hosts", () => {
  expect(isSupportChatHost("zomo.ge", "driver.zomo.ge", "admin.zomo.ge")).toBe(
    true,
  );
  expect(
    isSupportChatHost("driver.zomo.ge", "driver.zomo.ge", "admin.zomo.ge"),
  ).toBe(false);
  expect(
    isSupportChatHost("Admin.Zomo.ge", "driver.zomo.ge", "admin.zomo.ge"),
  ).toBe(false);
  expect(isSupportChatHost("localhost", "", undefined)).toBe(true);
});
