/* eslint-disable no-console -- A seed script whose output (the plan) is its interface. */
/**
 * Seeds the support-chat knowledge base (`SupportArticle`) with starter
 * articles in Georgian and English.
 *
 *   source ../local-dev/env.sh && pnpm seed:support-articles            # create missing articles
 *   source ../local-dev/env.sh && pnpm seed:support-articles --dry-run  # print the plan only
 *
 * Idempotent and non-destructive: every article has a stable id, and only
 * articles whose id does not exist yet are created. An article staff have
 * edited in admin → Support → Knowledge base is never overwritten. (One staff
 * have DELETED is recreated by a re-run — unpublish it instead of deleting.)
 *
 * Deliberately loads NO env file: it uses `DATABASE_URL` from the environment
 * only, and prints the database host before writing, so it cannot silently
 * reach whatever an `.env` points at.
 *
 * Every fact below comes from the site's own copy (`src/messages/**`) or code
 * (`src/lib/pricing*.ts`, `prisma/schema.prisma`, the booking/checkout flow).
 * Figures that staff can change (rates, limits, minutes) are left out on
 * purpose: the booking page shows the live values.
 */

import { PrismaClient } from "@prisma/client";

type SeedArticle = {
  id: string;
  category: string;
  sortOrder: number;
  titleEn: string;
  bodyEn: string;
  titleKa: string;
  bodyKa: string;
};

const ARTICLES: SeedArticle[] = [
  {
    id: "seed-what-is-zomo",
    category: "General",
    sortOrder: 10,
    titleEn: "What is zomo?",
    bodyEn: `zomo (zomo.ge) is an online service for booking freight transport, moves and deliveries in Georgia. You book a van or a truck for your cargo, optionally with helpers (movers) at the pickup and drop-off, and you see the price before you confirm.

Drivers and logistics companies registered with zomo take the job at the price set when you book — there is no bidding or haggling.

You can book for a move across town or between cities, for example from Tbilisi to Batumi or Kutaisi. Book at /en/book.`,
    titleKa: "რა არის ზომო?",
    bodyKa: `ზომო (zomo.ge) არის ონლაინ სერვისი საქართველოში ტვირთის გადაზიდვის, ბინის გადაზიდვისა და მიწოდების დასაჯავშნად. ტვირთისთვის ჯავშნით ფურგონს ან სატვირთოს, სურვილისამებრ მტვირთავებით აღებისა და ჩაბარების მისამართზე, და ფასს დადასტურებამდე ხედავთ.

ზომოზე რეგისტრირებული მძღოლები და ლოჯისტიკური კომპანიები შეკვეთას დაჯავშნისას განსაზღვრული ფასით იღებენ — ვაჭრობა და ფასის შეთავაზებები არ არის.

შეგიძლიათ დაჯავშნოთ როგორც ქალაქის შიგნით, ისე ქალაქებს შორის, მაგალითად თბილისიდან ბათუმში ან ქუთაისში. დაჯავშნა: /ka/book.`,
  },
  {
    id: "seed-how-booking-works",
    category: "Booking",
    sortOrder: 20,
    titleEn: "How booking works",
    bodyEn: `Book on the booking page (/en/book). You can book signed in or as a guest.

1. Enter the pickup and drop-off addresses.
2. Choose the date and time the driver should come. A pickup window and a delivery deadline are optional.
3. Say what you are moving and list the items (or pallets). zomo uses their size and weight to recommend vehicles that fit, cheapest first.
4. Pick the vehicle and, if you need them, helpers at the pickup and the drop-off.
5. Choose a service level (Priority, Regular or Pooling). The full price is shown before you confirm.
6. Review and pay at checkout.

Optional extras: contact info for each address (name, phone, building, entrance, floor, comment), cargo photos so the driver knows what to expect, and notes for the driver.

After payment, the order goes out to drivers and you can follow it from your orders (or with your tracking link if you booked as a guest).`,
    titleKa: "როგორ ხდება დაჯავშნა",
    bodyKa: `დაჯავშნა ხდება დაჯავშნის გვერდზე (/ka/book). შეგიძლიათ დაჯავშნოთ ანგარიშით ან სტუმრის სახით.

1. მიუთითეთ აღებისა და ჩაბარების მისამართები.
2. აირჩიეთ თარიღი და დრო, როდის მოვიდეს მძღოლი. აღების დროის ინტერვალი და მიწოდების ბოლო ვადა არასავალდებულოა.
3. მიუთითეთ, რას გადაზიდავთ, და ჩამოთვალეთ ნივთები (ან პალეტები). ზომო მათი ზომითა და წონით გირჩევთ ავტომობილებს, რომლებშიც ყველაფერი ჩაეტევა, ყველაზე იაფიდან დაწყებული.
4. აირჩიეთ ავტომობილი და, საჭიროების შემთხვევაში, მტვირთავები აღებისა და ჩაბარების მისამართზე.
5. აირჩიეთ მომსახურების დონე (პრიორიტეტული, სტანდარტული ან გაერთიანებული). სრულ ფასს დადასტურებამდე ხედავთ.
6. გადაამოწმეთ და გადაიხადეთ გადახდის გვერდზე.

არასავალდებულო დეტალები: საკონტაქტო ინფორმაცია თითოეულ მისამართზე (სახელი, ტელეფონი, შენობა, სადარბაზო, სართული, კომენტარი), ტვირთის ფოტოები, რომ მძღოლმა იცოდეს, რას უნდა ელოდოს, და შენიშვნა მძღოლისთვის.

გადახდის შემდეგ შეკვეთა მძღოლებს ეგზავნებათ და მას თქვენი შეკვეთებიდან ადევნებთ თვალს (ან თვალყურის დევნების ბმულით, თუ სტუმრად დაჯავშნეთ).`,
  },
  {
    id: "seed-vehicle-types",
    category: "Vehicles",
    sortOrder: 30,
    titleEn: "Vehicle types",
    bodyEn: `zomo offers vans and trucks of different sizes, for example: minivan, MPV / estate, cargo van, closed box van, refrigerated van, box truck, curtainsider truck, flatbed truck, refrigerated truck and large freight truck.

You don't have to know which one you need. When you list your items on the booking page, zomo compares each item's length, width, height and weight with each vehicle's load space and payload, and only shows vehicles that can carry everything, cheapest first. You can also pick one size up for more room.

Load spaces: an enclosed dry box (weather-proof), an open flatbed (loadable from any side) or a refrigerated body for chilled goods. If your items don't all fit in one vehicle, the booking form tells you and suggests splitting the booking.

Heavy loads such as a whole home move, industrial supplies or construction materials need a truck rather than a van.`,
    titleKa: "ავტომობილის ტიპები",
    bodyKa: `ზომოზე სხვადასხვა ზომის ფურგონები და სატვირთოებია, მაგალითად: მინივენი, მინივენი / უნივერსალი, სატვირთო ფურგონი, დახურული ფურგონი, მაცივარ-ფურგონი, დახურულძარიანი სატვირთო, ტენტიანი სატვირთო, ღია პლატფორმიანი სატვირთო, მაცივარი სატვირთო და დიდი სატვირთო.

წინასწარ ცოდნა არ გჭირდებათ, რომელი გჭირდებათ. როცა დაჯავშნის გვერდზე ნივთებს ჩამოთვლით, ზომო თითოეული ნივთის სიგრძეს, სიგანეს, სიმაღლესა და წონას ავტომობილის ძარასა და ტვირთამწეობას ადარებს და მხოლოდ იმ ავტომობილებს გაჩვენებთ, რომლებიც ყველაფერს წაიღებენ, ყველაზე იაფიდან დაწყებული. მეტი სივრცისთვის შეგიძლიათ ერთი ზომით დიდიც აირჩიოთ.

ძარის ტიპები: დახურული მშრალი ფურგონი (ამინდისგან დაცული), ღია პლატფორმა (იტვირთება ნებისმიერი მხრიდან) ან მაცივარ-ფურგონი გაგრილებული ტვირთისთვის. თუ ნივთები ერთ ავტომობილში არ ეტევა, ფორმა ამას გეტყვით და შეკვეთის გაყოფას გირჩევთ.

მძიმე ტვირთს — მაგალითად მთელი ბინის გადაზიდვას, სამრეწველო მასალას ან სამშენებლო მასალებს — ფურგონი არა, სატვირთო სჭირდება.`,
  },
  {
    id: "seed-helpers",
    category: "Helpers",
    sortOrder: 40,
    titleEn: "Helpers (movers and loaders)",
    bodyEn: `You can add helpers (movers) to a delivery. You set the number separately for the pickup and the drop-off address; 0 means the driver works alone. The booking form shows the maximum per address. For items like a sofa, the form recommends adding a helper.

Helper price: per helper, per address, set by the floor — the higher the floor, the higher the price. It goes down when a cargo or passenger elevator can be used. The helpers' cost is part of the full price you see before you confirm.

Part of the helpers' time at each address is included; how much is shown when you book. Extra time beyond that is charged after the job is done, for each started time increment (the booking form shows the exact rule).

You can have helpers only at the drop-off (set 0 at the pickup if you load yourself). Helpers come with the vehicle: they can't be booked on their own without a delivery.`,
    titleKa: "მტვირთავები",
    bodyKa: `გადაზიდვის შეკვეთას შეგიძლიათ მტვირთავები დაამატოთ. მათ რაოდენობას აღებისა და ჩაბარების მისამართზე ცალ-ცალკე უთითებთ; 0 ნიშნავს, რომ მძღოლი მარტო მუშაობს. ზღვარს თითოეულ მისამართზე შეკვეთის ფორმა გაჩვენებთ. ისეთი ნივთებისთვის, როგორიცაა დივანი, ფორმა მტვირთავის დამატებას გირჩევთ.

მტვირთავების ფასი: თითო მტვირთავზე, თითოეულ მისამართზე, სართულის მიხედვით — რაც უფრო მაღალია სართული, მით მეტია ფასი. სატვირთო ან სამგზავრო ლიფტის არსებობისას ფასი მცირდება. მტვირთავების ღირებულება სრულ ფასში შედის, რომელსაც დადასტურებამდე ხედავთ.

თითო მისამართზე მტვირთავების სამუშაო დროის ნაწილი ფასში შედის — რამდენი, დაჯავშნისას ჩანს. ამაზე მეტი დრო სამუშაოს დასრულების შემდეგ ემატება, ყოველ დაწყებულ მონაკვეთზე (ზუსტ წესს შეკვეთის ფორმა გაჩვენებთ).

მტვირთავები შეიძლება მხოლოდ ჩაბარების მისამართზე იყვნენ (თუ თავად ჩატვირთავთ, აღების მისამართზე მიუთითეთ 0). მტვირთავები ავტომობილთან ერთად მოდიან: ცალკე, გადაზიდვის გარეშე, მათი დაჯავშნა არ ხდება.`,
  },
  {
    id: "seed-how-pricing-works",
    category: "Pricing",
    sortOrder: 50,
    titleEn: "How the price is calculated",
    bodyEn: `The price is calculated automatically from:
- the route distance and the vehicle type (bigger vehicles cost more),
- whether the trip is within a city or between cities: a city trip also counts the expected driving time and has a minimum fare per vehicle type; an intercity trip is priced by distance and includes a return-trip allowance,
- helpers, if you add them (by floor, cheaper with an elevator),
- the service level you choose (it adjusts the transport charge only, not the helpers).

You see the full price, with a breakdown, on the booking page before you confirm. The quote is kept for a limited time; if the tariff changes before you book, the form shows the new total and asks you to review it.

VAT (18%) is added on top and is included in the total you see.

zomo doesn't publish fixed price lists here: for an exact price, enter your route on /en/book. The support assistant can give a rough estimate, but the booking page is what counts.`,
    titleKa: "როგორ ითვლება ფასი",
    bodyKa: `ფასი ავტომატურად ითვლება:
- მარშრუტის მანძილითა და ავტომობილის ტიპით (დიდი ავტომობილი უფრო ძვირია),
- იმის მიხედვით, მგზავრობა ქალაქის შიგნითაა თუ ქალაქებს შორის: ქალაქში მგზავრობის დროც ითვლება და თითოეულ ავტომობილის ტიპს მინიმალური ტარიფი აქვს; ქალაქთაშორისი მგზავრობა მანძილით ითვლება და დაბრუნების გზის კომპენსაციას მოიცავს,
- მტვირთავებით, თუ დაამატებთ (სართულის მიხედვით, ლიფტით უფრო იაფია),
- თქვენ მიერ არჩეული მომსახურების დონით (ის მხოლოდ ტრანსპორტირების ღირებულებას ცვლის და არა მტვირთავებისას).

სრულ ფასს დეტალური გაშიფვრით დაჯავშნის გვერდზე დადასტურებამდე ხედავთ. წინასწარი ფასი შეზღუდული დროით მოქმედებს; თუ ტარიფი დაჯავშნამდე შეიცვალა, ფორმა ახალ ჯამს გაჩვენებთ და გადამოწმებას გთხოვთ.

ფასს ემატება დღგ (18%), რომელიც უკვე შედის თქვენ მიერ ნანახ ჯამში.

ზუსტი ფასისთვის მარშრუტი /ka/book გვერდზე შეიყვანეთ. ასისტენტს შეუძლია მიახლოებითი ფასის თქმა, მაგრამ საბოლოოა ის, რასაც დაჯავშნის გვერდი გაჩვენებთ.`,
  },
  {
    id: "seed-service-levels",
    category: "Pricing",
    sortOrder: 60,
    titleEn: "Service levels: Priority, Regular, Pooling",
    bodyEn: `When you book you choose a service level. The booking form shows the price for each side by side.

- Priority: flagged to dispatch as time-critical. Costs more than Regular.
- Regular: the standard collection and delivery window.
- Pooling: you accept a wider collection and delivery window, for a discount.

The service level adjusts the transport charge only; helper fees stay the same.`,
    titleKa: "მომსახურების დონეები: პრიორიტეტული, სტანდარტული, გაერთიანებული",
    bodyKa: `დაჯავშნისას მომსახურების დონეს ირჩევთ. შეკვეთის ფორმა თითოეულის ფასს გვერდიგვერდ გაჩვენებთ.

- პრიორიტეტული: დისპეტჩერისთვის მონიშნულია, როგორც სასწრაფო. სტანდარტულზე ძვირია.
- სტანდარტული: აღებისა და მიწოდების სტანდარტული დროის ინტერვალი.
- გაერთიანებული: ეთანხმებით აღებისა და მიწოდების უფრო ფართო ინტერვალს, ფასდაკლებით.

მომსახურების დონე მხოლოდ ტრანსპორტირების ღირებულებას ცვლის; მტვირთავების ღირებულება იგივე რჩება.`,
  },
  {
    id: "seed-intercity-long-routes",
    category: "Pricing",
    sortOrder: 70,
    titleEn: "Intercity trips and very long routes",
    bodyEn: `You can book between cities across Georgia, for example Tbilisi to Batumi, Kutaisi or Zugdidi. It is booked the same way as a trip across town; the price comes from the route distance and is shown before you confirm. Intercity prices include a return-trip allowance.

Some routes are too long to price online. In that case the booking form says the route needs a personal quote; email support@zomo.ge for one.`,
    titleKa: "ქალაქთაშორისი გადაზიდვა და ძალიან გრძელი მარშრუტები",
    bodyKa: `შეგიძლიათ დაჯავშნოთ საქართველოს ქალაქებს შორის, მაგალითად თბილისიდან ბათუმში, ქუთაისში ან ზუგდიდში. ის ისევე ფორმდება, როგორც ქალაქის შიგნით; ფასი მარშრუტის მანძილით ითვლება და დადასტურებამდე ჩანს. ქალაქთაშორისი ფასი დაბრუნების გზის კომპენსაციას მოიცავს.

ზოგი მარშრუტი ონლაინ ფასის გამოსათვლელად ძალიან გრძელია. ასეთ შემთხვევაში ფორმა გეტყვით, რომ ინდივიდუალური ფასია საჭირო; მის მისაღებად მოგვწერეთ support@zomo.ge-ზე.`,
  },
  {
    id: "seed-payment-methods",
    category: "Payments",
    sortOrder: 80,
    titleEn: "Payment methods",
    bodyEn: `You pay at checkout, after booking. Checkout shows the payment methods available to you:
- Card (credit or debit). Signed-in clients can save a card; guests pay with a one-off card that isn't saved.
- Bank transfer, when it is offered.
- Pay later (settle after the delivery) is for business accounts only.

Business accounts can also add a PO or cost-centre reference, which appears on the order record.

An unpaid order isn't sent to drivers; it goes out once it's paid. If no payment method is available at the moment, your booking is saved and you can come back to pay later from your orders.`,
    titleKa: "გადახდის მეთოდები",
    bodyKa: `გადახდა ხდება დაჯავშნის შემდეგ, გადახდის გვერდზე, სადაც თქვენთვის ხელმისაწვდომი გადახდის მეთოდები ჩანს:
- ბარათი (საკრედიტო ან სადებეტო). ანგარიშის მქონე კლიენტებს ბარათის შენახვა შეუძლიათ; სტუმრები ერთჯერადი ბარათით იხდიან, რომელიც არ ინახება.
- საბანკო გადარიცხვა, როცა ხელმისაწვდომია.
- მოგვიანებით გადახდა (ანგარიშსწორება მიწოდების შემდეგ) მხოლოდ ბიზნეს ანგარიშებისთვისაა.

ბიზნეს ანგარიშებს ასევე შეუძლიათ შესყიდვის შეკვეთის (PO) ან დანახარჯების ცენტრის კოდის მითითება, რომელიც შეკვეთის ჩანაწერზე ჩანს.

გადაუხდელი შეკვეთა მძღოლებს არ ეგზავნებათ; ის გადახდის შემდეგ იგზავნება. თუ ამ მომენტში გადახდის მეთოდი არ არის ხელმისაწვდომი, ჯავშანი ინახება და გადახდა მოგვიანებით შეგიძლიათ თქვენი შეკვეთებიდან.`,
  },
  {
    id: "seed-change-or-cancel",
    category: "Orders",
    sortOrder: 90,
    titleEn: "Changing or cancelling an order",
    bodyEn: `Before payment: an unpaid order isn't visible to drivers yet. Open it from your orders (/en/orders) and you can edit it, cancel it (nothing is charged) or pay for it. A cancellation can't be undone.

After payment: a paid order can no longer be changed or cancelled on the website. If you need to change or cancel a paid order, email support@zomo.ge with your order reference (it starts with GE-).`,
    titleKa: "შეკვეთის შეცვლა ან გაუქმება",
    bodyKa: `გადახდამდე: გადაუხდელ შეკვეთას მძღოლები ჯერ ვერ ხედავენ. გახსენით ის თქვენი შეკვეთებიდან (/ka/orders) და შეგიძლიათ შეცვალოთ, გააუქმოთ (არაფერი ჩამოგეჭრებათ) ან გადაიხადოთ. გაუქმების დაბრუნება შეუძლებელია.

გადახდის შემდეგ: გადახდილი შეკვეთის შეცვლა ან გაუქმება ვებგვერდზე აღარ შეიძლება. თუ გადახდილი შეკვეთის შეცვლა ან გაუქმება გჭირდებათ, მოგვწერეთ support@zomo.ge-ზე და მიუთითეთ შეკვეთის ნომერი (იწყება GE-ით).`,
  },
  {
    id: "seed-tracking",
    category: "Orders",
    sortOrder: 100,
    titleEn: "Tracking your delivery",
    bodyEn: `Signed in: open your orders (/en/orders) and choose "Track delivery" on the order. The tracking page shows the vehicle on the map and, when available, an estimated arrival time at the pickup or the drop-off.

Booked as a guest: after checkout you get a private tracking link. Keep it — it's the only way to follow the delivery from another device (the browser you booked in also keeps access). Anyone with the link can see the delivery's status and route.`,
    titleKa: "მიწოდების თვალყურის დევნება",
    bodyKa: `ანგარიშით: გახსენით თქვენი შეკვეთები (/ka/orders) და შეკვეთაზე აირჩიეთ თვალყურის დევნება. გვერდზე ავტომობილი რუკაზე ჩანს და, როცა შესაძლებელია, აღების ან ჩაბარების მისამართზე მისვლის სავარაუდო დროც.

სტუმრად დაჯავშნისას: გადახდის შემდეგ იღებთ პირად ბმულს თვალყურის დევნებისთვის. შეინახეთ ის — მხოლოდ მისი საშუალებით შეძლებთ მიწოდებას სხვა მოწყობილობიდან თვალყური ადევნოთ (ბრაუზერიც, საიდანაც დაჯავშნეთ, ინარჩუნებს წვდომას). ბმულის მქონე ნებისმიერ პირს შეუძლია მიწოდების სტატუსისა და მარშრუტის ნახვა.`,
  },
  {
    id: "seed-order-statuses",
    category: "Orders",
    sortOrder: 110,
    titleEn: "What the order statuses mean",
    bodyEn: `- Initiated: booked but not paid yet. Drivers can't see it. You can pay, change or cancel it.
- Pending: paid and waiting for a driver to accept it.
- Claimed: a logistics company has taken it and is assigning one of its drivers.
- Accepted: a driver has accepted the job.
- In transit: the driver is on the way; you can follow it on the map.
- Completed: delivered.
- Cancelled: the order was cancelled.`,
    titleKa: "რას ნიშნავს შეკვეთის სტატუსები",
    bodyKa: `- ინიცირებული: დაჯავშნილია, მაგრამ ჯერ არ არის გადახდილი. მძღოლები მას ვერ ხედავენ. შეგიძლიათ გადაიხადოთ, შეცვალოთ ან გააუქმოთ.
- მოლოდინში: გადახდილია და ელოდება, რომ მძღოლმა მიიღოს.
- აღებული: ლოჯისტიკურმა კომპანიამ აიღო და მას თავის მძღოლს უნიშნავს.
- დადასტურებული: მძღოლმა შეკვეთა მიიღო.
- გზაში: მძღოლი გზაშია; შეგიძლიათ რუკაზე ადევნოთ თვალი.
- დასრულებული: ჩაბარებულია.
- გაუქმებული: შეკვეთა გაუქმდა.`,
  },
  {
    id: "seed-guest-vs-account",
    category: "Accounts",
    sortOrder: 120,
    titleEn: "Booking as a guest or with an account",
    bodyEn: `You can book without an account. At checkout a guest gives a first name, last name and phone number (email is optional); zomo uses them only to reach you about that delivery, and no account is created. Guests pay by card and follow the order with a private tracking link.

With an account (/en/sign-up) you see all your orders in one place (/en/orders), can save cards and addresses, and can follow every delivery from any device after signing in (/en/sign-in). When you sign up you choose Individual (a private person) or Business (a registered company with a VAT ID).`,
    titleKa: "დაჯავშნა სტუმრად თუ ანგარიშით",
    bodyKa: `დაჯავშნა ანგარიშის გარეშეც შეიძლება. გადახდისას სტუმარი უთითებს სახელს, გვარსა და ტელეფონის ნომერს (ელფოსტა არასავალდებულოა); ზომო მათ მხოლოდ ამ მიწოდებასთან დაკავშირებით დასაკავშირებლად იყენებს და ანგარიში არ იქმნება. სტუმრები ბარათით იხდიან და შეკვეთას პირადი ბმულით ადევნებენ თვალს.

ანგარიშით (/ka/sign-up) ყველა შეკვეთას ერთ ადგილას ხედავთ (/ka/orders), შეგიძლიათ ბარათებისა და მისამართების შენახვა და ნებისმიერი მოწყობილობიდან, ანგარიშში შესვლის შემდეგ (/ka/sign-in), ყველა მიწოდების თვალყურის დევნება. რეგისტრაციისას ირჩევთ ფიზიკურ პირს ან იურიდიულ პირს (რეგისტრირებული კომპანია დღგ-ის გადამხდელის ნომრით).`,
  },
  {
    id: "seed-business-accounts",
    category: "Accounts",
    sortOrder: 130,
    titleEn: "Business (company) accounts",
    bodyEn: `Companies can sign up as a Business client: a registered company with a VAT ID. What a business account adds:
- Your company details, including the legal address if you give it, are printed on the order details document.
- You can add a PO or cost-centre reference to an order for your finance team.
- Pay later (settle after the delivery) is available to business accounts.

Sign up at /en/sign-up and choose Business. This is for companies that book deliveries; logistics companies that want to carry loads join on the driver site instead.`,
    titleKa: "ბიზნეს (კომპანიის) ანგარიში",
    bodyKa: `კომპანიებს შეუძლიათ დარეგისტრირდნენ როგორც იურიდიული პირი: რეგისტრირებული კომპანია დღგ-ის გადამხდელის ნომრით. რას იძლევა ბიზნეს ანგარიში:
- კომპანიის მონაცემები, მათ შორის იურიდიული მისამართი, თუ მიუთითებთ, შეკვეთის დეტალების დოკუმენტზე იბეჭდება.
- შეკვეთას შეგიძლიათ დაურთოთ შესყიდვის შეკვეთის (PO) ან დანახარჯების ცენტრის კოდი თქვენი ფინანსური გუნდისთვის.
- ბიზნეს ანგარიშებისთვის ხელმისაწვდომია მოგვიანებით გადახდა (ანგარიშსწორება მიწოდების შემდეგ).

დარეგისტრირდით /ka/sign-up გვერდზე და აირჩიეთ იურიდიული პირი. ეს კომპანიებისთვისაა, რომლებიც გადაზიდვებს ჯავშნიან; ლოჯისტიკური კომპანიები, რომლებსაც ტვირთის გადაზიდვა სურთ, მძღოლების საიტზე რეგისტრირდებიან.`,
  },
  {
    id: "seed-drivers-joining",
    category: "Drivers",
    sortOrder: 140,
    titleEn: "Joining zomo as a driver or logistics company",
    bodyEn: `Drivers and logistics companies can work with zomo: an individual, an individual entrepreneur or a company, with one vehicle or a whole fleet.

- Pick jobs from the load board. Each job shows its payout up front; you accept or decline it — there is no bidding.
- Weekly payouts, no monthly fee.

Driver and logistics company accounts are created on zomo's driver site, not on this client site. You fill in an application (with documents such as your driving licence and a profile photo, or your company and vehicle details), and zomo reviews it before you can take jobs. If something needs correcting, you are told what to fix and can resubmit.`,
    titleKa: "ზომოსთან შემოერთება მძღოლად ან ლოჯისტიკურ კომპანიად",
    bodyKa: `ზომოსთან თანამშრომლობა შეუძლიათ მძღოლებსა და ლოჯისტიკურ კომპანიებს: ფიზიკურ პირს, ინდ. მეწარმეს ან კომპანიას, ერთი ავტომობილით ან მთელი ავტოპარკით.

- აირჩიეთ რეისები გადაზიდვების დაფიდან. თითოეულ რეისზე ანაზღაურება წინასწარ ჩანს; თქვენ მას იღებთ ან უარს ამბობთ — ფასის შეთავაზებები არ არის.
- ყოველკვირეული ანაზღაურება, ყოველთვიური გადასახადის გარეშე.

მძღოლისა და ლოჯისტიკური კომპანიის ანგარიშები ზომოს მძღოლების საიტზე იქმნება და არა ამ, კლიენტების საიტზე. ავსებთ განაცხადს (დოკუმენტებით, მაგალითად მართვის მოწმობითა და პროფილის ფოტოთი, ან კომპანიისა და ავტომობილების მონაცემებით) და ზომო მას განიხილავს, სანამ რეისების აღებას შეძლებთ. თუ რამე გამოსასწორებელია, გეტყვით, რა უნდა შეცვალოთ, და თავიდან გაგზავნით.`,
  },
  {
    id: "seed-services",
    category: "Services",
    sortOrder: 150,
    titleEn: "What you can move with zomo",
    bodyEn: `Common jobs booked on zomo:
- House and apartment moves, in a city or to another city (/en/momsakhureba/binis-gadazidva).
- Furniture delivery and moving: one item or a whole room, including straight from a shop (/en/momsakhureba/avejis-gadazidva).
- Appliance delivery: fridges, washing machines, cookers, air conditioners (/en/momsakhureba/teqnikis-gadazidva).
- Office moves: desks, chairs, equipment, archive boxes (/en/momsakhureba/opisis-gadazidva).
- Building materials by van, truck or open flatbed (/en/momsakhureba/samsheneblo-masalebis-gadazidva).
- Movers and loaders together with the vehicle (/en/momsakhureba/mtvirtavebi).
- Business goods: pallets, cartons, retail stock, event equipment, chilled goods in a refrigerated vehicle.

For a pickup from a shop or warehouse, set it as the pickup address and add the purchase number or buyer's name in the note for the driver.`,
    titleKa: "რისი გადაზიდვა შეიძლება ზომოთი",
    bodyKa: `ზომოზე ხშირად დაჯავშნილი სამუშაოები:
- ბინის გადაზიდვა, ქალაქში ან სხვა ქალაქში (/ka/momsakhureba/binis-gadazidva).
- ავეჯის გადაზიდვა: ერთი ნივთი ან მთელი ოთახი, მათ შორის პირდაპირ მაღაზიიდან (/ka/momsakhureba/avejis-gadazidva).
- საყოფაცხოვრებო ტექნიკის გადაზიდვა: მაცივარი, სარეცხი მანქანა, ქურა, კონდიციონერი (/ka/momsakhureba/teqnikis-gadazidva).
- ოფისის გადაზიდვა: მაგიდები, სკამები, ტექნიკა, საარქივო ყუთები (/ka/momsakhureba/opisis-gadazidva).
- სამშენებლო მასალები ფურგონით, სატვირთოთი ან ღია პლატფორმით (/ka/momsakhureba/samsheneblo-masalebis-gadazidva).
- მტვირთავების მომსახურება ავტომობილთან ერთად (/ka/momsakhureba/mtvirtavebi).
- ბიზნეს ტვირთი: პალეტები, ყუთები, სასაქონლო მარაგი, ღონისძიებების აღჭურვილობა, გაგრილებული ტვირთი მაცივარ-ფურგონით.

მაღაზიიდან ან საწყობიდან აღებისას მიუთითეთ ის აღების მისამართად და შენიშვნაში მძღოლისთვის დაწერეთ შესყიდვის ნომერი ან მყიდველის სახელი.`,
  },
  {
    id: "seed-contact-support",
    category: "Support",
    sortOrder: 160,
    titleEn: "Contacting zomo support",
    bodyEn: `Write to zomo's team on Facebook Messenger (https://m.me/61595019787280) or Instagram Direct (https://ig.me/m/zomo.ge): the buttons under the support chat open them. You can also email support@zomo.ge. Include your order reference (it starts with GE-) if your question is about an order.

zomo has no customer support phone line. Requests the chat assistant can't answer are also passed to the support team for review.`,
    titleKa: "ზომოს მხარდაჭერასთან დაკავშირება",
    bodyKa: `მოგვწერეთ Facebook Messenger-ში (https://m.me/61595019787280) ან Instagram Direct-ში (https://ig.me/m/zomo.ge): ორივე იხსნება მხარდაჭერის ჩატის ქვემოთ არსებული ღილაკებით. ასევე შეგიძლიათ მოგვწეროთ support@zomo.ge-ზე. თუ კითხვა შეკვეთას ეხება, მიუთითეთ შეკვეთის ნომერი (იწყება GE-ით).

ზომოს კლიენტების მხარდაჭერის სატელეფონო ხაზი არ აქვს. კითხვები, რომლებსაც ჩატის ასისტენტი ვერ პასუხობს, განსახილველად მხარდაჭერის გუნდს გადაეცემა.`,
  },
];

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Source the environment first (locally: source ../local-dev/env.sh).",
    );
  }
  const host = url.replace(/^.*@([^:/?]+).*$/, "$1");
  console.log(`Database host: ${host}${dryRun ? " (dry run)" : ""}`);

  const ids = new Set(ARTICLES.map((article) => article.id));
  if (ids.size !== ARTICLES.length) throw new Error("Duplicate article id.");

  const prisma = new PrismaClient();
  try {
    const existing = new Set(
      (
        await prisma.supportArticle.findMany({
          where: { id: { in: [...ids] } },
          select: { id: true },
        })
      ).map((row) => row.id),
    );

    let created = 0;
    for (const article of ARTICLES) {
      if (existing.has(article.id)) {
        console.log(`  keep    ${article.id}`);
        continue;
      }
      console.log(`  create  ${article.id}`);
      if (!dryRun) {
        // Upsert with an empty update: creates only, never overwrites, and
        // stays safe if two runs race.
        await prisma.supportArticle.upsert({
          where: { id: article.id },
          create: { ...article, published: true },
          update: {},
        });
      }
      created += 1;
    }
    console.log(
      `${dryRun ? "Would create" : "Created"} ${created}, kept ${ARTICLES.length - created}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Seeding support articles failed:", error);
  process.exitCode = 1;
});
