#!/usr/bin/env node
/**
 * knox-supabase.mjs — Knox's command-line helper for the Rosse Engraving HQ
 * Supabase backend. Zero dependencies, Node 18+ (uses global fetch).
 *
 * Reads credentials STRICTLY from environment variables — never hardcode
 * them, never write them to any file:
 *   SUPABASE_URL          e.g. https://xyzcompany.supabase.co
 *   SUPABASE_SERVICE_KEY  the service_role key (Knox only — never share it,
 *                         never paste it in chat, never put it in the PWA)
 *
 * The service key bypasses Row Level Security, so this script acts with
 * full access. Keep it on Knox's machine only.
 *
 * Commands:
 *   node knox-supabase.mjs orders
 *       List orders with status / total / paid / balance.
 *
 *   node knox-supabase.mjs orders-add --customer "..." --item "..." --qty N
 *       [--total N] [--status quote]
 *       Add an order. Status defaults to "quote".
 *
 *   node knox-supabase.mjs stock
 *       List stock lines.
 *
 *   node knox-supabase.mjs stock-set --id N --count N
 *       Set a stock line's on-hand count.
 *
 *   node knox-supabase.mjs turnaround --stock-id N --qty N [--detailed]
 *       Can this job be done? Checks stock cover, counts the paid_ready /
 *       in_production jobs ahead of it (with their quantities), totals the
 *       engraving minutes ahead at 2 min/unit (simple) or 7 min/unit
 *       (detailed), and prints a plain YES / NO plus the numbers.
 *       It NEVER prints a date — only whether stock and queue allow it.
 */

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;

if (!URL || !KEY) {
  const missing = [!URL && "SUPABASE_URL", !KEY && "SUPABASE_SERVICE_KEY"]
    .filter(Boolean)
    .join(" and ");
  console.error(`Missing environment variable(s): ${missing}.`);
  console.error("Set them before running, e.g.:");
  console.error("  SUPABASE_URL=https://xyzcompany.supabase.co \\");
  console.error("  SUPABASE_SERVICE_KEY=<service_role key> \\");
  console.error("    node knox-supabase.mjs orders");
  console.error("Never paste keys in chat — give them to Knox via the Secure Vault.");
  process.exit(1);
}

const BASE = URL.replace(/\/$/, "");

function headers() {
  return {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
}

async function rest(path, { method = "GET", body = undefined } = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method,
    headers: headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const detail = data && typeof data === "object" ? data.message || JSON.stringify(data) : data;
    throw new Error(`Supabase ${method} ${path} failed (${res.status}): ${detail}`);
  }
  return data;
}

const money = (n) =>
  n === null || n === undefined ? "—" : `$${Number(n).toFixed(2)}`;

// Minimal --flag value parser: --key value, --key=value, --flag (boolean).
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq !== -1) {
      out[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) {
      out[a.slice(2)] = argv[++i];
    } else {
      out[a.slice(2)] = true;
    }
  }
  return out;
}

function need(args, ...names) {
  for (const n of names) {
    if (args[n] === undefined || args[n] === true || args[n] === "") {
      console.error(`Missing required option: --${n}`);
      process.exit(1);
    }
  }
}

async function cmdOrders() {
  const orders = await rest(
    "orders?select=id,customer_name,item_description,quantity,total_cad,status,due_date&order=id.asc"
  );
  const payments = await rest("payments?select=order_id,amount_cad");
  const paidByOrder = new Map();
  for (const p of payments) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) || 0) + Number(p.amount_cad));
  }
  if (orders.length === 0) {
    console.log("No orders.");
    return;
  }
  for (const o of orders) {
    const paid = paidByOrder.get(o.id) || 0;
    const total = o.total_cad === null ? null : Number(o.total_cad);
    const balance = total === null ? null : total - paid;
    console.log(
      `#${o.id} [${o.status}] ${o.customer_name} — ${o.item_description} x${o.quantity}` +
        ` | total ${money(total)} | paid ${money(paid)} | balance ${money(balance)}` +
        (o.due_date ? ` | due ${o.due_date}` : "")
    );
  }
}

async function cmdOrdersAdd(args) {
  need(args, "customer", "item", "qty");
  const qty = Number(args.qty);
  if (!Number.isInteger(qty) || qty < 1) {
    console.error("--qty must be a whole number of 1 or more.");
    process.exit(1);
  }
  const status = args.status || "quote";
  const valid = ["quote", "awaiting_payment", "paid_ready", "in_production", "done", "picked_up", "cancelled"];
  if (!valid.includes(status)) {
    console.error(`--status must be one of: ${valid.join(", ")}.`);
    process.exit(1);
  }
  const row = {
    customer_name: args.customer,
    item_description: args.item,
    quantity: qty,
    total_cad: args.total === undefined ? null : Number(args.total),
    status,
    notes: "",
  };
  const created = await rest("orders", { method: "POST", body: row });
  const o = Array.isArray(created) ? created[0] : created;
  console.log(`Order #${o.id} added: ${o.customer_name} — ${o.item_description} x${o.quantity} [${o.status}] total ${money(o.total_cad)}`);
}

async function cmdStock() {
  const items = await rest("stock_items?select=id,item,colour,on_hand&order=id.asc");
  if (items.length === 0) {
    console.log("No stock lines.");
    return;
  }
  for (const s of items) {
    console.log(`#${s.id} ${s.item} (${s.colour}): ${s.on_hand} on hand`);
  }
}

async function cmdStockSet(args) {
  need(args, "id", "count");
  const count = Number(args.count);
  if (!Number.isInteger(count) || count < 0) {
    console.error("--count must be a whole number of 0 or more.");
    process.exit(1);
  }
  const updated = await rest(`stock_items?id=eq.${encodeURIComponent(args.id)}`, {
    method: "PATCH",
    body: { on_hand: count },
  });
  const row = Array.isArray(updated) ? updated[0] : updated;
  if (!row) {
    console.error(`No stock line with id ${args.id}.`);
    process.exit(1);
  }
  console.log(`Stock #${row.id} ${row.item} (${row.colour}) set to ${row.on_hand} on hand.`);
}

async function cmdTurnaround(args) {
  need(args, "stock-id", "qty");
  const qty = Number(args.qty);
  if (!Number.isInteger(qty) || qty < 1) {
    console.error("--qty must be a whole number of 1 or more.");
    process.exit(1);
  }
  const detailed = args.detailed === true || args.detailed === "true";
  const perUnit = detailed ? 7 : 2;

  const stockRows = await rest(`stock_items?id=eq.${encodeURIComponent(args["stock-id"])}&select=id,item,colour,on_hand`);
  const stock = stockRows[0];
  if (!stock) {
    console.error(`No stock line with id ${args["stock-id"]}. Run "stock" to list them.`);
    process.exit(1);
  }

  // Jobs already in the queue ahead of this one.
  const queued = await rest(
    "orders?select=id,quantity,status&status=in.(paid_ready,in_production)&order=id.asc"
  );
  const jobsAhead = queued.length;
  const unitsAhead = queued.reduce((sum, o) => sum + Number(o.quantity), 0);
  const minutesAhead = unitsAhead * perUnit;
  const thisJobMinutes = qty * perUnit;

  const stockCovers = stock.on_hand >= qty;
  const stockAfter = stock.on_hand - qty;

  console.log(`Stock: ${stock.item} (${stock.colour}) — ${stock.on_hand} on hand, job needs ${qty}.`);
  console.log(`Queue ahead: ${jobsAhead} job(s), ${unitsAhead} unit(s), ${minutesAhead} engrave minutes (${perUnit} min/unit ${detailed ? "detailed" : "simple"}).`);
  console.log(`This job: ${qty} unit(s), ${thisJobMinutes} engrave minutes.`);
  console.log(`Total engrave time including this job: ${minutesAhead + thisJobMinutes} minutes.`);
  if (stockCovers) {
    console.log(`YES — stock covers it (${stockAfter} left after this job).`);
  } else {
    console.log(`NO — not enough stock (short by ${qty - stock.on_hand}).`);
  }
}

async function main() {
  const [cmd, ...restArgs] = process.argv.slice(2);
  const args = parseArgs(restArgs);
  try {
    switch (cmd) {
      case "orders":
        await cmdOrders();
        break;
      case "orders-add":
        await cmdOrdersAdd(args);
        break;
      case "stock":
        await cmdStock();
        break;
      case "stock-set":
        await cmdStockSet(args);
        break;
      case "turnaround":
        await cmdTurnaround(args);
        break;
      default:
        console.error("Usage: node knox-supabase.mjs <orders|orders-add|stock|stock-set|turnaround> [options]");
        console.error("  orders-add --customer \"...\" --item \"...\" --qty N [--total N] [--status quote]");
        console.error("  stock-set --id N --count N");
        console.error("  turnaround --stock-id N --qty N [--detailed]");
        process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
