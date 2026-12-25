import type { Database, SqlValue } from "sql.js";
import type { Semantic } from "../types";
import { insertAll } from "./engine";

/**
 * Three fictional operational databases (restaurant, factory, hospital), generated from a fixed seed
 * relative to the plan date so "last month" always has data. No real people or patients: staff are
 * first names only and hospital rows are anonymous counts by department and age band.
 */

export interface SampleDef {
  id: string;
  name: string;
  industry: string;
  description: string;
  tables: Record<string, string>;
  suggestions: string[];
  semantic: Semantic;
  build: (db: Database, asOf: string) => void;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DAYS = 180;
const day = (asOf: string, offset: number) => new Date(Date.parse(`${asOf}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const dow = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const pad = (n: number) => String(n).padStart(2, "0");
const pick = <T,>(r: () => number, items: T[], weights: number[]) => {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = r() * total;
  for (let i = 0; i < items.length; i++) if ((x -= weights[i]) < 0) return items[i];
  return items[items.length - 1];
};
const poisson = (r: () => number, mean: number) => Math.max(0, Math.round(mean + Math.sqrt(mean) * (r() + r() + r() - 1.5) * 2));

// ---------------------------------------------------------------- Restaurant

const MENU: [string, string, number, number, number][] = [
  ["Butter Chicken", "Main", 18.5, 5.2, 10],
  ["Lamb Rogan Josh", "Main", 21, 7.5, 5],
  ["Paneer Tikka Masala", "Main", 16.5, 4.1, 6],
  ["Chicken Biryani", "Main", 17, 4.8, 7],
  ["Chana Masala", "Main", 13.5, 2.6, 3],
  ["Dal Makhani", "Main", 12.5, 2.2, 3],
  ["Garlic Naan", "Bread", 4, 0.6, 8],
  ["Plain Naan", "Bread", 3.5, 0.5, 4],
  ["Samosa (2)", "Starter", 7, 1.4, 5],
  ["Onion Bhaji", "Starter", 6.5, 1.1, 3],
  ["Tandoori Wings", "Starter", 11, 3.2, 3],
  ["Truffle Fries", "Starter", 9, 2.0, 0],
  ["Mango Lassi", "Drink", 5, 1.0, 5],
  ["Masala Chai", "Drink", 3.5, 0.5, 3],
  ["Gulab Jamun", "Dessert", 6, 0.9, 3],
  ["Pistachio Kulfi", "Dessert", 7, 1.3, 2],
];
const SERVERS = ["Marco", "Aisha", "Jonah", "Priya"];

function buildRestaurant(db: Database, asOf: string) {
  db.run(`CREATE TABLE menu_items (id INTEGER PRIMARY KEY, name TEXT, category TEXT, price REAL, cost REAL);
    CREATE TABLE staff (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, ordered_at TEXT, channel TEXT, server_id INTEGER, covers INTEGER);
    CREATE TABLE order_items (order_id INTEGER, menu_item_id INTEGER, qty INTEGER, unit_price REAL);
    CREATE INDEX oi_order ON order_items(order_id);`);
  insertAll(db, "menu_items", ["id", "name", "category", "price", "cost"], MENU.map((m, i) => [i + 1, m[0], m[1], m[2], m[3]]));
  insertAll(db, "staff", ["id", "name", "role"], [...SERVERS.map((n, i) => [i + 1, n, "server"]), [5, "Leo", "chef"], [6, "Sam", "manager"]]);
  const r = rng(101);
  const orders: SqlValue[][] = [];
  const items: SqlValue[][] = [];
  const week = [0.8, 0.8, 0.9, 1.0, 1.35, 1.5, 1.2];
  let id = 1;
  for (let k = DAYS; k >= 1; k--) {
    const d = day(asOf, -k);
    const progress = (DAYS - k) / DAYS;
    const n = poisson(r, 72 * week[dow(d)] * (1 + 0.1 * progress));
    for (let j = 0; j < n; j++) {
      const lunch = r() < 0.3;
      const hour = lunch ? 12 + Math.floor(r() * 3) : 17 + Math.floor(r() * 5);
      const channel = pick(r, ["dine-in", "takeaway", "delivery"], [0.62 - 0.15 * progress, 0.16, 0.22 + 0.15 * progress]);
      const server = channel === "dine-in" ? 1 + Math.floor(r() * SERVERS.length) : null;
      const covers = channel === "dine-in" ? 1 + Math.floor(r() * r() * 6) : 1 + Math.floor(r() * 2.5);
      orders.push([id, `${d} ${pad(hour)}:${pad(Math.floor(r() * 60))}`, channel, server, covers]);
      const upsell = server === 1 ? 1.6 : 1;
      const weights = MENU.map((m) => (m[0] === "Truffle Fries" ? (k <= 60 ? 2 + 4 * (1 - k / 60) : 0) : m[4]));
      const mains = MENU.map((m, i) => ({ m, i })).filter((x) => x.m[1] === "Main");
      for (let c = 0; c < covers; c++) {
        const main = pick(r, mains, mains.map((x) => weights[x.i]));
        items.push([id, main.i + 1, 1, main.m[2]]);
      }
      const extra = (cat: string, p: number) => {
        if (r() < p) {
          const opts = MENU.map((m, i) => ({ m, i })).filter((x) => x.m[1] === cat);
          const o = pick(r, opts, opts.map((x) => weights[x.i] || 0.01));
          items.push([id, o.i + 1, 1 + Math.floor(r() * Math.min(covers, 2)), o.m[2]]);
        }
      };
      extra("Bread", 0.85);
      extra("Starter", 0.35 * upsell);
      extra("Drink", 0.45);
      extra("Dessert", 0.18 * upsell);
      id++;
    }
  }
  insertAll(db, "orders", ["id", "ordered_at", "channel", "server_id", "covers"], orders);
  insertAll(db, "order_items", ["order_id", "menu_item_id", "qty", "unit_price"], items);
}

const restaurant: SampleDef = {
  id: "restaurant",
  name: "Saffron Table (restaurant)",
  industry: "Restaurant",
  description: "Orders, dishes, channels and servers for an Indian restaurant over the last 6 months.",
  tables: { menu_items: "Dishes with category, price and food cost", staff: "Servers and staff (first names)", orders: "One row per order: time, channel, server, guests", order_items: "Dishes on each order with quantity and price paid" },
  suggestions: ["Which dishes made the most revenue last month?", "Revenue per week", "Which day of the week is busiest?", "How much revenue came from delivery in the last 30 days?", "Average order value by server", "Gross margin by category"],
  semantic: {
    bases: {
      orders: { from: "orders o", time: "o.ordered_at", joins: { oi: "JOIN order_items oi ON oi.order_id = o.id", mi: "JOIN menu_items mi ON mi.id = oi.menu_item_id", st: "JOIN staff st ON st.id = o.server_id" } },
    },
    metrics: [
      { id: "revenue", label: "Revenue", synonyms: ["revenue", "sales", "money", "income", "takings", "turnover", "made", "earned", "earn"], base: "orders", sql: "SUM(oi.qty * oi.unit_price)", joins: ["oi"], format: "money", higherIsBetter: true, additive: true, level: "line" },
      { id: "orders", label: "Orders", synonyms: ["orders", "order count", "number of orders", "tickets", "checks"], base: "orders", sql: "COUNT(DISTINCT o.id)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" },
      { id: "covers", label: "Guests", synonyms: ["guests", "covers", "customers", "diners", "people", "busiest", "busy"], base: "orders", sql: "SUM(o.covers)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" },
      { id: "aov", label: "Average order value", synonyms: ["average order value", "aov", "average order", "average check", "average spend", "spend per order", "ticket size"], base: "orders", sql: "SUM(oi.qty * oi.unit_price) * 1.0 / COUNT(DISTINCT o.id)", joins: ["oi"], format: "money", higherIsBetter: true, additive: false, level: "line" },
      { id: "items", label: "Items sold", synonyms: ["items sold", "dishes sold", "units sold", "quantity", "sold", "popular", "best selling", "best-selling", "bestseller"], base: "orders", sql: "SUM(oi.qty)", joins: ["oi"], format: "count", higherIsBetter: true, additive: true, level: "line" },
      { id: "margin", label: "Gross margin", synonyms: ["gross margin", "margin", "profit", "gross profit", "profitable"], base: "orders", sql: "SUM(oi.qty * (oi.unit_price - mi.cost))", joins: ["oi", "mi"], format: "money", higherIsBetter: true, additive: true, level: "line" },
      { id: "margin_pct", label: "Margin %", synonyms: ["margin %", "margin percent", "margin percentage", "margin rate", "food cost %"], base: "orders", sql: "SUM(oi.qty * (oi.unit_price - mi.cost)) * 1.0 / SUM(oi.qty * oi.unit_price)", joins: ["oi", "mi"], format: "percent", higherIsBetter: true, additive: false, level: "line" },
    ],
    dimensions: [
      { id: "dish", label: "Dish", synonyms: ["dish", "dishes", "menu item", "menu items", "item", "items", "food", "product", "products"], on: { orders: { sql: "mi.name", joins: ["oi", "mi"], level: "line" } }, values: [] },
      { id: "category", label: "Category", synonyms: ["category", "categories", "menu category", "course"], on: { orders: { sql: "mi.category", joins: ["oi", "mi"], level: "line" } }, values: [] },
      { id: "channel", label: "Channel", synonyms: ["channel", "channels", "order type", "dine-in vs delivery", "source"], on: { orders: { sql: "o.channel", joins: [], level: "row" } }, values: [] },
      { id: "server", label: "Server", synonyms: ["server", "servers", "waiter", "waiters", "waitress", "staff", "employee", "employees"], on: { orders: { sql: "st.name", joins: ["st"], level: "row" } }, values: [] },
    ],
  },
  build: buildRestaurant,
};

// ---------------------------------------------------------------- Factory

const MACHINES: [string, string, string][] = [
  ["Press 1", "Line A", "press"], ["Press 2", "Line A", "press"], ["Press 3", "Line B", "press"], ["Press 4", "Line B", "press"],
  ["CNC 1", "Line A", "cnc"], ["CNC 2", "Line B", "cnc"], ["CNC 3", "Line B", "cnc"], ["Weld 1", "Line A", "weld"], ["Weld 2", "Line B", "weld"], ["Paint Booth", "Finishing", "paint"],
];
const PRODUCTS = ["Bracket-100", "Bracket-200", "Housing-50", "Panel-12"];
const REASONS = ["Changeover", "Planned maintenance", "Material shortage", "Tooling", "Electrical fault", "Operator absent", "Hydraulic leak"];

function buildFactory(db: Database, asOf: string) {
  db.run(`CREATE TABLE machines (id INTEGER PRIMARY KEY, name TEXT, line TEXT, type TEXT);
    CREATE TABLE production_runs (id INTEGER PRIMARY KEY, machine_id INTEGER, product TEXT, shift TEXT, started_at TEXT, ended_at TEXT, units_planned INTEGER, units_good INTEGER, units_scrap INTEGER);
    CREATE TABLE downtime_events (id INTEGER PRIMARY KEY, machine_id INTEGER, started_at TEXT, minutes INTEGER, reason TEXT);`);
  insertAll(db, "machines", ["id", "name", "line", "type"], MACHINES.map((m, i) => [i + 1, ...m]));
  const r = rng(202);
  const runs: SqlValue[][] = [];
  const downs: SqlValue[][] = [];
  let rid = 1;
  let did = 1;
  for (let k = DAYS; k >= 1; k--) {
    const d = day(asOf, -k);
    if (dow(d) >= 5) continue;
    const growth = k <= 42 ? 1.2 : 1;
    MACHINES.forEach((m, mi) => {
      (["Day", "Evening", "Night"] as const).forEach((shift, si) => {
        if (shift === "Night" && m[1] === "Finishing") return;
        const product = pick(r, PRODUCTS, [3, 2, 2, 1]);
        const planned = Math.round((400 + r() * 200) * growth);
        let scrapRate = 0.02 + r() * 0.01;
        if (m[1] === "Line B" && shift === "Night") scrapRate += 0.035;
        if (product === "Bracket-200") scrapRate += 0.02;
        const made = Math.round(planned * (0.86 + r() * 0.12));
        const scrap = Math.round(made * scrapRate);
        const start = `${d} ${pad(6 + si * 8 > 23 ? 22 : 6 + si * 8)}:00`;
        const end = si === 2 ? `${day(asOf, -k + 1)} 06:00` : `${d} ${pad(14 + si * 8)}:00`;
        runs.push([rid++, mi + 1, product, shift, start, end, planned, made - scrap, scrap]);
      });
      const events = m[0] === "Press 4" ? 1.6 : 0.6;
      for (let e = 0; e < poisson(r, events); e++) {
        const reason = m[0] === "Press 4" && r() < 0.55 ? "Hydraulic leak" : pick(r, REASONS, [5, 2, 2, 2, 1, 1, 0.5]);
        const minutes = Math.round((reason === "Changeover" ? 25 : reason === "Hydraulic leak" ? 95 : 45) * (0.5 + r()));
        downs.push([did++, mi + 1, `${d} ${pad(6 + Math.floor(r() * 16))}:${pad(Math.floor(r() * 60))}`, minutes, reason]);
      }
    });
  }
  insertAll(db, "production_runs", ["id", "machine_id", "product", "shift", "started_at", "ended_at", "units_planned", "units_good", "units_scrap"], runs);
  insertAll(db, "downtime_events", ["id", "machine_id", "started_at", "minutes", "reason"], downs);
}

const machineDim = { runs: { sql: "m.name", joins: ["m"], level: "row" as const }, downtime: { sql: "m.name", joins: ["m"], level: "row" as const } };
const factory: SampleDef = {
  id: "factory",
  name: "Northfield Components (factory)",
  industry: "Manufacturing",
  description: "Production runs, scrap and machine downtime for a metal-parts factory over the last 6 months.",
  tables: { machines: "Machines with production line and type", production_runs: "One row per machine shift: product, planned, good and scrapped units", downtime_events: "Machine stoppages with duration and reason" },
  suggestions: ["Which machine had the most downtime last month?", "Scrap rate by shift", "Downtime hours by reason", "Units produced per week", "Scrap rate by product", "Which line has the worst scrap rate?"],
  semantic: {
    bases: {
      runs: { from: "production_runs r", time: "r.started_at", joins: { m: "JOIN machines m ON m.id = r.machine_id" } },
      downtime: { from: "downtime_events d", time: "d.started_at", joins: { m: "JOIN machines m ON m.id = d.machine_id" } },
    },
    metrics: [
      { id: "units", label: "Good units produced", synonyms: ["units produced", "units", "output", "production", "produced", "good units", "parts made", "throughput"], base: "runs", sql: "SUM(r.units_good)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" },
      { id: "scrap", label: "Scrapped units", synonyms: ["scrapped units", "scrap units", "scrapped", "rejects", "defects", "defective"], base: "runs", sql: "SUM(r.units_scrap)", joins: [], format: "count", higherIsBetter: false, additive: true, level: "row" },
      { id: "scrap_rate", label: "Scrap rate", synonyms: ["scrap rate", "defect rate", "reject rate", "scrap %", "quality", "scrap"], base: "runs", sql: "SUM(r.units_scrap) * 1.0 / SUM(r.units_good + r.units_scrap)", joins: [], format: "percent", higherIsBetter: false, additive: false, level: "row" },
      { id: "attainment", label: "Plan attainment", synonyms: ["plan attainment", "attainment", "against plan", "vs plan", "target achieved", "efficiency"], base: "runs", sql: "SUM(r.units_good) * 1.0 / SUM(r.units_planned)", joins: [], format: "percent", higherIsBetter: true, additive: false, level: "row" },
      { id: "downtime", label: "Downtime", synonyms: ["downtime", "down time", "stoppages", "stopped", "breakdowns", "hours lost", "time lost"], base: "downtime", sql: "SUM(d.minutes) / 60.0", joins: [], format: "hours", higherIsBetter: false, additive: true, level: "row" },
      { id: "events", label: "Downtime events", synonyms: ["downtime events", "number of stoppages", "incidents", "breakdown count", "how many stoppages"], base: "downtime", sql: "COUNT(*)", joins: [], format: "count", higherIsBetter: false, additive: true, level: "row" },
    ],
    dimensions: [
      { id: "machine", label: "Machine", synonyms: ["machine", "machines", "equipment", "asset", "press"], on: machineDim, values: [] },
      { id: "line", label: "Line", synonyms: ["line", "lines", "production line", "cell"], on: { runs: { sql: "m.line", joins: ["m"], level: "row" }, downtime: { sql: "m.line", joins: ["m"], level: "row" } }, values: [] },
      { id: "product", label: "Product", synonyms: ["product", "products", "part", "parts", "sku"], on: { runs: { sql: "r.product", joins: [], level: "row" } }, values: [] },
      { id: "shift", label: "Shift", synonyms: ["shift", "shifts"], on: { runs: { sql: "r.shift", joins: [], level: "row" } }, values: [] },
      { id: "reason", label: "Reason", synonyms: ["reason", "reasons", "cause", "causes", "why"], on: { downtime: { sql: "d.reason", joins: [], level: "row" } }, values: [] },
    ],
  },
  build: buildFactory,
};

// ---------------------------------------------------------------- Hospital

const DEPTS = ["Cardiology", "Orthopedics", "Dermatology", "Pediatrics", "General Medicine", "Neurology", "Emergency"];
const AGES = ["0-17", "18-39", "40-64", "65-74", "75+"];

function buildHospital(db: Database, asOf: string) {
  db.run(`CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY, department_id INTEGER, scheduled_at TEXT, visit_type TEXT, status TEXT, wait_minutes INTEGER);
    CREATE TABLE admissions (id INTEGER PRIMARY KEY, department_id INTEGER, admitted_at TEXT, discharged_at TEXT, age_group TEXT, readmitted_30d INTEGER);`);
  insertAll(db, "departments", ["id", "name"], DEPTS.map((d, i) => [i + 1, d]));
  const r = rng(303);
  const appts: SqlValue[][] = [];
  const adms: SqlValue[][] = [];
  let aid = 1;
  let did = 1;
  for (let k = DAYS; k >= 1; k--) {
    const d = day(asOf, -k);
    const wd = dow(d);
    const progress = (DAYS - k) / DAYS;
    const n = wd >= 5 ? poisson(r, 18) : poisson(r, 150);
    for (let j = 0; j < n; j++) {
      const dept = pick(r, [0, 1, 2, 3, 4, 5], [4, 4, 3, 3, 5, 2]);
      const hour = 8 + Math.floor(r() * 9);
      const type = pick(r, ["new", "follow-up", "telehealth"], [0.35, 0.5 - 0.1 * progress, 0.15 + 0.1 * progress]);
      let noShow = 0.06 + (DEPTS[dept] === "Dermatology" ? 0.1 : 0) + (wd === 0 && hour < 10 ? 0.04 : 0) - (type === "telehealth" ? 0.03 : 0);
      noShow = Math.max(0.01, noShow);
      const x = r();
      const status = x < noShow ? "no-show" : x < noShow + 0.05 ? "cancelled" : "completed";
      const wait = status === "completed" ? Math.max(0, Math.round((DEPTS[dept] === "Orthopedics" ? 28 : 14) + (wd === 0 ? 9 : 0) + (type === "telehealth" ? -8 : 0) + 8 * (r() + r() - 1))) : null;
      appts.push([aid++, dept + 1, `${d} ${pad(hour)}:${pad(Math.floor(r() * 4) * 15)}`, type, status, wait]);
    }
    for (let j = 0; j < poisson(r, 26); j++) {
      const dept = pick(r, [6, 0, 4, 1, 5, 3], [8, 4, 5, 3, 2, 2]);
      const age = pick(r, AGES, [1.5, 2.5, 3, 2, 2]);
      const los = { 6: 1.2, 0: 4.2, 4: 3.5, 1: 3.1, 5: 4.8, 3: 2.2 }[dept as 0 | 1 | 3 | 4 | 5 | 6]! * (age === "75+" ? 1.4 : 1) * Math.exp(0.45 * (r() + r() + r() - 1.5));
      const admitted = Date.parse(`${d}T${pad(Math.floor(r() * 24))}:${pad(Math.floor(r() * 60))}:00Z`);
      const discharged = admitted + los * 86_400_000;
      const end = Date.parse(`${asOf}T00:00:00Z`);
      const fmt = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");
      adms.push([did++, dept + 1, fmt(admitted), discharged < end ? fmt(discharged) : null, age, r() < (age === "75+" ? 0.18 : 0.08) ? 1 : 0]);
    }
  }
  insertAll(db, "appointments", ["id", "department_id", "scheduled_at", "visit_type", "status", "wait_minutes"], appts);
  insertAll(db, "admissions", ["id", "department_id", "admitted_at", "discharged_at", "age_group", "readmitted_30d"], adms);
}

const deptDim = { appts: { sql: "dep.name", joins: ["dep"], level: "row" as const }, adm: { sql: "dep.name", joins: ["dep"], level: "row" as const } };
const hospital: SampleDef = {
  id: "hospital",
  name: "St. Aurelia General (hospital operations)",
  industry: "Healthcare",
  description: "Anonymous outpatient appointments and admissions by department over the last 6 months. No patient records.",
  tables: { departments: "Hospital departments", appointments: "Outpatient appointments: time, visit type, status, wait in minutes", admissions: "Anonymous inpatient stays: department, dates, age band, 30-day readmission" },
  suggestions: ["Which department has the highest no-show rate?", "Average wait time by department", "Admissions per week", "Readmission rate by age group", "Average length of stay by department", "How many telehealth appointments last month?"],
  semantic: {
    bases: {
      appts: { from: "appointments a", time: "a.scheduled_at", joins: { dep: "JOIN departments dep ON dep.id = a.department_id" } },
      adm: { from: "admissions ad", time: "ad.admitted_at", joins: { dep: "JOIN departments dep ON dep.id = ad.department_id" } },
    },
    metrics: [
      { id: "appointments", label: "Appointments", synonyms: ["appointments", "visits", "consultations", "bookings", "appointment"], base: "appts", sql: "COUNT(*)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" },
      { id: "no_show_rate", label: "No-show rate", synonyms: ["no-show rate", "no show rate", "no-shows", "no shows", "missed appointments", "dna rate", "no-show"], base: "appts", sql: "AVG(CASE WHEN a.status = 'no-show' THEN 1.0 ELSE 0 END)", joins: [], format: "percent", higherIsBetter: false, additive: false, level: "row" },
      { id: "wait", label: "Average wait", synonyms: ["average wait", "wait time", "waiting time", "wait", "waiting", "delay"], base: "appts", sql: "AVG(CASE WHEN a.status = 'completed' THEN a.wait_minutes END)", joins: [], format: "minutes", higherIsBetter: false, additive: false, level: "row" },
      { id: "cancel_rate", label: "Cancellation rate", synonyms: ["cancellation rate", "cancellations", "cancelled", "canceled"], base: "appts", sql: "AVG(CASE WHEN a.status = 'cancelled' THEN 1.0 ELSE 0 END)", joins: [], format: "percent", higherIsBetter: false, additive: false, level: "row" },
      { id: "admissions", label: "Admissions", synonyms: ["admissions", "admitted", "inpatients", "hospitalizations", "hospitalisations", "stays"], base: "adm", sql: "COUNT(*)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" },
      { id: "los", label: "Average length of stay", synonyms: ["length of stay", "los", "average stay", "days in hospital", "stay length"], base: "adm", sql: "AVG(julianday(ad.discharged_at) - julianday(ad.admitted_at))", joins: [], format: "days", higherIsBetter: false, additive: false, level: "row" },
      { id: "readmit", label: "30-day readmission rate", synonyms: ["readmission rate", "readmissions", "readmitted", "readmission"], base: "adm", sql: "AVG(ad.readmitted_30d * 1.0)", joins: [], format: "percent", higherIsBetter: false, additive: false, level: "row" },
    ],
    dimensions: [
      { id: "department", label: "Department", synonyms: ["department", "departments", "ward", "wards", "specialty", "specialties", "clinic", "clinics", "unit"], on: deptDim, values: [] },
      { id: "visit_type", label: "Visit type", synonyms: ["visit type", "appointment type", "type of visit", "visit types"], on: { appts: { sql: "a.visit_type", joins: [], level: "row" } }, values: [] },
      { id: "status", label: "Status", synonyms: ["status", "outcome"], on: { appts: { sql: "a.status", joins: [], level: "row" } }, values: [] },
      { id: "age", label: "Age group", synonyms: ["age group", "age groups", "age band", "age", "ages"], on: { adm: { sql: "ad.age_group", joins: [], level: "row" } }, values: [] },
    ],
  },
  build: buildHospital,
};

export const SAMPLES: SampleDef[] = [restaurant, factory, hospital];
