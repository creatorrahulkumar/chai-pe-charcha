# Chai pe Charcha

Ordering and monthly-plan tracking for the Chai pe Charcha canteen.

- **PG mates** (`/`) see the menu, order in two taps, track their order with an ETA, and check their plan wallet. They enter wing, flat and mobile number once. Name is optional. The details are saved on their phone.
- **PG mates** also see their full history, day by day: every meal of the current plan month, plus one line for each earlier month that opens to show the orders.
- **Sardaarji** (`/sardaarji`, or `/counter`) logs in with a password. He gets a live orders board with a ding for each new order, one-tap Call and WhatsApp buttons, a menu on/off switch, customer dues and renewals, and walk-in logging.

## Simple counter (Sardaarji's default)
`/sardaarji` opens in a **simple Hindi view**: one big open/close switch, a "बनाना है" (to cook) list, and big order cards showing the flat number, the dishes, the money tag ("₹40 लेना है" → tap → "₹40 मिल गया ✓") and one **तैयार ✓** (ready) button. Ready orders move to the side list with a Call button, and they're marked served automatically an hour after the meal's cutoff. **आज का हिसाब** shows the day like a registry.
- **और ☰** opens Full view, Menu, Customers, Walk-in and Log out. **Full view** is the original counter. Its **Simple view** button switches back. The choice is remembered on each device.
- **EN / हि** switches the language on that device.
- On a laptop (900px+ wide) the cards spread into columns, with the ready list beside them.

## Ordering windows

Ordering is **closed until Sardaarji opens it**. Before that, PG mates see "Lunch menu isn't out yet · usually around 12:00 pm".
1. On the Orders tab he taps **Open lunch orders** (or **Open dinner orders**), then **Post menu on WhatsApp**.
2. Orders **close by themselves** at the cutoff (1:30 pm lunch, 9:30 pm dinner).
3. **Stop orders** closes it early (for example, if the food runs out). **+30 min** keeps it open longer.

The server enforces this too, so a late order can't sneak in. He can change the timings in the **Menu** tab → Timings. Walk-in meals he logs himself are always allowed.

Plain HTML, CSS and JS (no build step) on Netlify, with Supabase as the database.

## PIN (privacy)
- When PG mates enter their wing, flat and number, they also pick a **4-digit PIN**. Their phone remembers it, so daily ordering stays 2 taps.
- Seeing orders, the wallet and history, ordering, and asking to stop the plan **all need the PIN**. Typing someone's number on another phone shows nothing.
- **5 wrong PINs lock that number for 15 minutes.** PINs are stored only as hashes, so nobody, not even Sardaarji, can read them.
- **Forgot PIN?** Sardaarji opens the customer and taps **Reset PIN** (tap twice). The person picks a new PIN the next time they open the app.

## Joining the plan / already on the plan
- Right after a PG mate sets their PIN, the app asks: **already paid this month**, **want to join**, or **pay per meal**. The same options are in the Wallet later.
- **Already paid:** they enter the plan start date, the amount paid, and what they ate at each lunch and dinner since then. Each meal can have several items (dish, qty, price each); menu dishes are suggested, anything else can be typed. **Saving starts their plan right away** and records those meals with the ₹100-per-meal rule (extras marked as already paid). It can only be done once, while they're not on a plan. Sardaarji sees an **Added own plan** tag and a note with exactly what they entered.
- **Want to join:** shows on the counter as **Wants to join**. Once they pay, he taps **Start plan**.

## Leaving the plan
- A PG mate taps **Stop my monthly plan** at the bottom of their Wallet. Their plan keeps working until Sardaarji settles it.
- Sardaarji sees **Wants to stop** at the top of Customers. He opens the person and taps **End plan · refund ₹X**, then taps again to confirm. The refund is recorded in their payments.
- Sardaarji can also end anyone's plan from their details page.

## Customer details (counter)
Search by flat in any style (`B804`, `b-804`, `804`), by name or by number. Tap a person to see their plan, what it covers today, meals, average meal, favourite dish, every order by date, and their payments.

## The money rule

- The monthly plan (₹3,300 for 30 days) covers **₹100 per meal** (one lunch, one dinner). Two orders in the same meal share that ₹100.
- Skipped meals do **not** carry forward. Every meal is simply ₹100 from the plan.
- Anything above that is **extra due**, to be paid at the counter. For pay-per-meal customers, the whole bill is extra due.
- Prices are always taken from the menu in the database, never from the phone.
- Cancelled orders are never charged.

You can change the cap, the plan price, the plan length and the ETA timings in Supabase → Table Editor → `cpc_settings`. Order timings can be changed from the counter itself.

## Setup (about 15 minutes)

### 1. Database (Supabase)
1. Open your Supabase project → **SQL Editor** → New query. Paste in all of `supabase/schema.sql` and click **Run**.
   Every table starts with `cpc_`, so your other app's tables aren't touched.
2. **Authentication → Sign In / Providers → Email**: turn it on. Your Google login for the other app stays on.
3. **Authentication → Users → Add user → Create new user**
   - Email: `sardaarji@chaipecharcha.in` (or any email, as long as it matches `assets/config.js`)
   - Password: the counter password Sardaarji will type
   - Tick **Auto Confirm User**
4. Back in the SQL Editor, run:
   ```sql
   insert into cpc_admins select id from auth.users where email = 'sardaarji@chaipecharcha.in';
   ```
   Only accounts in `cpc_admins` can open the counter. Google users from your other app can't open it.

### 2. Config
Open **Project Settings → API**. Copy the **Project URL** and the **anon** (or **publishable**) key into `assets/config.js`.
This key is meant to be public. The database rules protect the data.

### 3. GitHub and Netlify
```bash
git init && git add . && git commit -m "Chai pe Charcha v1"
git branch -M main
git remote add origin https://github.com/<your-username>/chai-pe-charcha.git
git push -u origin main
```
In Netlify: **Add new site → Import from Git** and pick the repo. Leave the build command empty and set the publish directory to `.`. Then deploy.

### 4. Try it
- Open `/sardaarji` on another phone and log in. Tap **Open dinner orders** (ordering stays closed until you do).
- Place an order from your phone. It should appear on the counter with a ding.
- In **Customers**, tap **Start plan** on yourself, then order again. Watch the wallet fill up.

## Files
```
index.html            PG mate app
sardaarji/index.html  Counter (password login)
assets/style.css      Shared design
assets/config.js      Your Supabase URL and key  ← edit this
assets/common.js      Shared helpers
assets/app.js         PG mate logic
assets/admin.js       Counter logic
supabase/schema.sql   Tables, security rules, functions, starter menu
netlify.toml          Netlify settings and the /counter shortcut
```

## Known limits for the pilot
- **Paused projects.** Free Supabase projects pause after about a week with no use. Daily orders keep it awake.
- **Opening the site.** PG mates open it from the link in the WhatsApp group. They can also tap "Add to Home screen" so it opens like an app.
