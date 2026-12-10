# Setting up the Rosse Engraving HQ database (Supabase)

This is the one-time setup for the HQ app's database. It takes about 15
minutes. You only do it once — after this, the app just works, and Knox
handles the data side.

**Do not create anything yet if you haven't read all the steps.** Nothing
here costs money and nothing here publishes anything.

## What you need

- Your own email address (use the one you want to sign in with — your
  business email `rosseengraving@gmail.com` is the natural choice).
- A password you choose for the Supabase account (different from your
  email password is best).

## Step 1 — Create a free Supabase account

1. Go to **https://supabase.com** and click **Start your project** (or
   **Sign up**).
2. Sign up with your own email address and a password. Confirm the email
   if Supabase asks you to.
3. You do **not** need to add a credit card. The free plan is enough for
   this app.

## Step 2 — Create a free project

1. On the Supabase dashboard, click **New project**.
2. Pick any name, e.g. `rosse-engraving-hq`.
3. Set a **database password** — write it down somewhere safe (a password
   manager, or on paper). You will rarely need it, but don't lose it.
4. Leave the region as-is (pick the closest one if it asks — anything in
   Canada/US is fine).
5. Click **Create new project** and wait a minute or two while it builds.

## Step 3 — Run the database setup (two files, in order)

1. In the left sidebar, click the **SQL Editor** (the `</>` icon).
2. Click **New query**.
3. Open the file `supabase/schema.sql` from the HQ project Knox gave you,
   copy its entire contents, paste them into the query box, and click
   **Run**. It should say it ran successfully.
4. Click **New query** again.
5. Open the file `supabase/seed.sql`, copy its entire contents, paste,
   and click **Run**. This loads your real orders, payments, and stock
   (24 orders, 14 payments, 4 production steps, 2 stock lines) from the
   old tracker.
6. **Run `schema.sql` first, then `seed.sql`.** Running them in the other
   order will fail.

## Step 4 — Turn on email sign-in

1. In the left sidebar, click **Authentication**, then **Sign In / Providers**
   (in newer Supabase versions: **Auth → Configuration → Sign In**).
2. Find **Email** in the provider list and make sure it is **enabled**.
3. Leave the settings as they are — password sign-in and magic link both
   come from this one Email switch. You don't need to turn on Google,
   Apple, or anything else.

## Step 5 — Add yourself as the owner (SQL Editor, one line)

Until you have a row in the `members` table, nobody — including you — can
see any data. So add yourself first. This uses the SQL Editor, which
bypasses the app's permissions, so it works even before anyone can sign in.

1. In the **SQL Editor**, click **New query**.
2. Paste this, replacing the email with the **exact email you will sign in
   with** (it must match the email you used in Step 1):

```sql
INSERT INTO public.members (email, name, role)
VALUES ('rosseengraving@gmail.com', 'Landon', 'owner');
```

3. Click **Run**.

After that, add Mom and Wade as sales users the same way — one line each,
with their own email addresses and role `'sales'`:

```sql
INSERT INTO public.members (email, name, role) VALUES ('charlene@example.com', 'Charlene', 'sales');
INSERT INTO public.members (email, name, role) VALUES ('wade@example.com', 'Wade', 'sales');
```

(Use their real email addresses — the ones they will sign in with. They
will each get a sign-in email / magic link from Supabase when they first
sign in, and they set their own passwords.)

## Step 6 — Give Knox the project URL and anon key

1. In the left sidebar, click **Project Settings** (gear icon), then
   **API**.
2. You will see **Project URL** and, under **Project API keys**, the
   **anon `public`** key.
3. Copy those two values and give them to Knox **through the Secure
   Vault only — never paste keys in chat, email, or a message.** Knox
   will tell you when he's ready for them.

These two values are safe to put in the app: the anon key only works
together with a signed-in user, and the database rules decide what each
person can see or change.

## What stays with Knox only

The **service_role key** (also on that same API settings page, under
**Project API keys**) is the master key: it bypasses all the permission
rules. **Do not share it with anyone, do not put it in the app, and do
not paste it in chat.** Knox keeps it on his own machine for his
command-line helper (`scripts/knox-supabase.mjs`), which reads it from
an environment variable. If it ever leaks, tell Knox immediately — it
can be regenerated from that same settings page.

## One quirk of the free plan

**The free tier pauses a project after 1 week of inactivity.** A paused
project just needs to be woken up from the dashboard (one click, free),
and no data is lost — but the app stops working until then. To keep it
awake, the app gets used at least once a week (any sign-in counts), or
Knox pings it weekly. If you ever open the app and it says the project
is paused, tell Knox — it's a 30-second fix.

## Hosting (already covered)

The app itself is hosted on **GitHub Pages** — that part is covered by
the frontend work, and you don't need to do anything for it here. This
page is only about the database.

## If something goes wrong

- **"Relation does not exist" when running seed.sql** — you ran seed.sql
  before schema.sql. Run schema.sql first, then seed.sql.
- **You can sign in but see no orders** — your email isn't in the
  `members` table yet, or it doesn't match exactly. Redo Step 5 and
  check for typos.
- **Email sign-in says the provider is disabled** — redo Step 4 and
  make sure the Email provider toggle is on.
- Anything else: tell Knox exactly what the screen said and he'll sort
  it out. Don't delete the project — everything here can be fixed
  without starting over.
