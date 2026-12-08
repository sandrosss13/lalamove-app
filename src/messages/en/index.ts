// Barrel for the `en` catalogs. Static imports (rather than a dynamic
// `import(\`./${namespace}.json\`)`) so the bundler resolves every namespace at
// build time: a dynamic template import creates a context module that pulls
// *every* JSON file in this directory into the bundle regardless of locale,
// which is exactly the opposite of what splitting the catalogs per locale is
// for.
//
// Adding a namespace means adding it here and in the sibling locale's barrel.
// `tests/i18n-catalogs.spec.ts` fails if the two ever drift apart.
import account from "./account.json";
import admin from "./admin.json";
import auth from "./auth.json";
import booking from "./booking.json";
import checkout from "./checkout.json";
import cities from "./cities.json";
import cityLanding from "./cityLanding.json";
import common from "./common.json";
import dashboard from "./dashboard.json";
import driverHub from "./driverHub.json";
import errors from "./errors.json";
import fleet from "./fleet.json";
import home from "./home.json";
import landing from "./landing.json";
import onboarding from "./onboarding.json";
import orderDocument from "./orderDocument.json";
import orderEmails from "./orderEmails.json";
import orderTracking from "./orderTracking.json";
import orders from "./orders.json";
import savedAddresses from "./savedAddresses.json";
import serviceLanding from "./serviceLanding.json";
import sitePages from "./sitePages.json";
import faqPage from "./faqPage.json";
import coveragePage from "./coveragePage.json";
import driversPage from "./driversPage.json";
import vehiclesCatalogue from "./vehiclesCatalogue.json";
import howItWorksPage from "./howItWorksPage.json";
import sitePageShell from "./sitePageShell.json";
import supportChat from "./supportChat.json";
import wallet from "./wallet.json";

const messages = {
  account,
  admin,
  auth,
  booking,
  checkout,
  cities,
  cityLanding,
  common,
  dashboard,
  driverHub,
  errors,
  fleet,
  home,
  landing,
  onboarding,
  orderDocument,
  orderEmails,
  orderTracking,
  orders,
  savedAddresses,
  serviceLanding,
  sitePages,
  faqPage,
  coveragePage,
  driversPage,
  vehiclesCatalogue,
  howItWorksPage,
  sitePageShell,
  supportChat,
  wallet,
};

export default messages;
