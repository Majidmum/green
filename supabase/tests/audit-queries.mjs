// Аудит запросов сайта к базе: сверяет код (supabase.from/.rpc/ссылки) с реальной схемой миграций.
// Ловит то, что не видно по сборке: несуществующие колонки и связи, неверные имена параметров RPC
// (PostgREST вызывает функции по ИМЕНАМ параметров), права ролей, битые внутренние ссылки.
// Запуск: npm run test:queries
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import fs from "node:fs";
import path from "node:path";
import { bootstrap } from "./bootstrap.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const APP = path.resolve(ROOT, "..");
const db = new PGlite({ extensions: { pg_trgm } });
await db.exec(bootstrap);
for (const f of fs.readdirSync(path.join(ROOT, "migrations")).sort()) await db.exec(fs.readFileSync(path.join(ROOT, "migrations", f), "utf8"));
await db.exec(fs.readFileSync(path.join(ROOT, "seed.sql"), "utf8"));
const rows = async (sql, p) => (await db.query(sql, p)).rows;

// ---------- Схема ----------
const cols = new Map(); // table|view -> Map(col -> {nullable, hasDefault})
for (const r of await rows(`select table_name t, column_name c, is_nullable n, column_default d, (select table_type from information_schema.tables x where x.table_schema='public' and x.table_name=c.table_name) tt
  from information_schema.columns c where table_schema='public' order by ordinal_position`)) {
  if (!cols.has(r.t)) cols.set(r.t, { kind: r.tt, cols: new Map() });
  cols.get(r.t).cols.set(r.c, { nullable: r.n === "YES", hasDefault: r.d !== null });
}
const fks = await rows(`select c.conrelid::regclass::text a, c.confrelid::regclass::text b, c.conname n,
  (select string_agg(attname, ',') from pg_attribute where attrelid=c.conrelid and attnum = any(c.conkey)) cols
  from pg_constraint c where c.contype='f' and c.connamespace='public'::regnamespace`);
const clean = (s) => s.replace(/^public\./, "").replace(/"/g, "");
const fkSet = fks.map((f) => ({ a: clean(f.a), b: clean(f.b), n: f.n, cols: f.cols }));
const funcs = new Map(); // name -> [{args:[names], required:[names]}]
for (const r of await rows(`select p.proname n, p.proargnames an, p.pronargs na, p.pronargdefaults nd, p.proargmodes am
  from pg_proc p where pronamespace='public'::regnamespace`)) {
  const names = (r.an ?? []).filter((_, i) => !r.am || r.am[i] === "i");
  const req = names.slice(0, names.length - r.nd);
  if (!funcs.has(r.n)) funcs.set(r.n, []);
  funcs.get(r.n).push({ names, req });
}

// ---------- Разбор кода ----------
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git", "supabase", "public"].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|jsx|mjs)$/.test(e.name)) files.push(p);
  }
})(APP);

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a);

// Балансный разбор: возвращает текст до закрывающей скобки
function readBalanced(s, i) {
  const open = s[i], close = { "(": ")", "[": "]", "{": "}" }[open];
  let d = 0, q = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if ("([{".includes(c)) d++;
    else if (")]}".includes(c)) { d--; if (d === 0) return { text: s.slice(i + 1, j), end: j }; }
  }
  return null;
}
function splitTop(s, sep = ",") {
  const out = []; let d = 0, q = null, cur = "";
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (q) { cur += c; if (c === "\\") { cur += s[++j]; } else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; cur += c; continue; }
    if ("([{".includes(c)) d++;
    if (")]}".includes(c)) d--;
    if (c === sep && d === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
const literal = (arg) => {
  const m = arg.trim().match(/^(["'`])([\s\S]*)\1$/);
  if (!m) return null;
  return m[1] === "`" ? m[2].replace(/\$\{[^}]*\}/g, "X") : m[2];
};
// Статическая часть "${...}"-строки может содержать лишь часть запроса — тогда строка считается неполной
const hasDynamic = (arg) => /\$\{/.test(arg);

function parseSelect(str) {
  const items = [];
  for (let raw of splitTop(str)) {
    raw = raw.trim();
    if (!raw) continue;
    const emb = raw.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?(?:!(\w+))?\s*\(([\s\S]*)\)$/);
    if (emb) items.push({ alias: emb[1], rel: emb[2], hint: emb[3], children: parseSelect(emb[5]) });
    else items.push({ col: raw.replace(/^\w+:/, "").replace(/::\w+$/, "") });
  }
  return items;
}
const objKeys = (body) => {
  const keys = []; let spread = false;
  for (const part of splitTop(body)) {
    const t = part.trim();
    if (!t) continue;
    if (t.startsWith("...")) { spread = true; continue; }
    const m = t.match(/^(?:["']([\w]+)["']|([A-Za-z_]\w*))\s*(:|$)/);
    if (m) keys.push(m[1] ?? m[2]);
  }
  return { keys, spread };
};

const issues = [];
const note = (file, line, msg) => issues.push(`${path.relative(APP, file)}:${line}  ${msg}`);
const usage = new Map(); // table -> { files:Set, writes:Set, selectCols:Set }
const rpcUsage = new Map();
const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;

function checkRel(file, line, base, item, ctx) {
  const target = item.rel;
  if (!cols.has(target)) { note(file, line, `embed: «${target}» — нет такой таблицы/представления (в «${base}(…)»)`); return; }
  const baseIsView = cols.get(base)?.kind === "VIEW", tIsView = cols.get(target).kind === "VIEW";
  if (!baseIsView && !tIsView) {
    const has = fkSet.some((f) => (f.a === base && f.b === target) || (f.a === target && f.b === base));
    if (!has) note(file, line, `embed: между «${base}» и «${target}» нет внешнего ключа — PostgREST вернёт ошибку`);
  }
  checkSelect(file, line, target, item.children, ctx + ` → ${target}`);
}
function checkSelect(file, line, table, items, ctx) {
  const t = cols.get(table);
  if (!t) return;
  for (const it of items) {
    if (it.rel) { checkRel(file, line, table, it, ctx); continue; }
    if (it.col === "*" || /->|count\(|^\w+\(\)$/.test(it.col)) continue;
    if (!t.cols.has(it.col)) note(file, line, `select: в «${table}» нет колонки «${it.col}»`);
  }
}
function checkCol(file, line, table, col, what) {
  if (!col || col.includes(".")) return;
  const t = cols.get(table);
  if (t && !t.cols.has(col)) note(file, line, `${what}: в «${table}» нет колонки «${col}»`);
}
function orCols(str) {
  const out = [];
  for (const p of splitTop(str)) {
    const t = p.trim();
    const g = t.match(/^(?:and|or|not\.and|not\.or)\(([\s\S]*)\)$/);
    if (g) { out.push(...orCols(g[1])); continue; }
    const m = t.match(/^(\w+)\./);
    if (m) out.push(m[1]);
  }
  return out;
}

for (const file of files) {
  const raw = fs.readFileSync(file, "utf8");
  if (!/\.from\(|\.rpc\(/.test(raw)) continue;
  const src = strip(raw);

  for (const m of src.matchAll(/\.rpc\(\s*(["'`])(\w+)\1\s*(?:,\s*(\{)?)?/g)) {
    const name = m[2], line = lineOf(src, m.index);
    const sigs = funcs.get(name);
    if (!rpcUsage.has(name)) rpcUsage.set(name, new Set());
    rpcUsage.get(name).add(path.relative(APP, file));
    if (!sigs) { note(file, line, `rpc: функции «${name}» нет в базе`); continue; }
    let keys = [], dyn = false;
    if (m[3]) {
      const b = readBalanced(src, m.index + m[0].length - 1);
      if (b) { const o = objKeys(b.text); keys = o.keys; dyn = o.spread; }
    }
    const ok = sigs.some((s) => keys.every((k) => s.names.includes(k)) && (dyn || s.req.every((r) => keys.includes(r))));
    if (!ok) note(file, line, `rpc «${name}»: параметры {${keys.join(", ")}} не подходят ни к одной сигнатуре (${sigs.map((s) => `(${s.names.join(", ")})`).join(" | ")})`);
  }

  for (const m of src.matchAll(/\.from\(\s*(["'`])(\w+)\1\s*\)/g)) {
    const table = m[2], line = lineOf(src, m.index);
    if (!cols.has(table)) { if (!/storage/.test(src.slice(Math.max(0, m.index - 30), m.index))) note(file, line, `from: таблицы/представления «${table}» нет`); continue; }
    if (!usage.has(table)) usage.set(table, { files: new Set(), writes: new Set(), top: new Set() });
    const u = usage.get(table);
    u.files.add(path.relative(APP, file));

    // цепочка вызовов до конца выражения
    let j = m.index + m[0].length, d = 0, q = null;
    const start = j;
    for (; j < src.length; j++) {
      const c = src[j];
      if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || c === "`") { q = c; continue; }
      if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) { d--; if (d < 0) break; }
      else if ((c === ";" || c === ",") && d === 0) break;
    }
    const chain = src.slice(start, j);
    for (const cm of chain.matchAll(/\.(\w+)\(/g)) {
      // только вызовы верхнего уровня цепочки
      const before = chain.slice(0, cm.index);
      let dd = 0, qq = null;
      for (let k = 0; k < before.length; k++) { const c = before[k]; if (qq) { if (c === "\\") k++; else if (c === qq) qq = null; continue; } if (c === '"' || c === "'" || c === "`") { qq = c; continue; } if ("([{".includes(c)) dd++; if (")]}".includes(c)) dd--; }
      if (dd !== 0 || qq) continue;
      const method = cm[1];
      const b = readBalanced(chain, cm.index + cm[0].length - 1);
      if (!b) continue;
      const args = splitTop(b.text);
      const a0 = args[0] ?? "";
      const lit = literal(a0);
      if (method === "select") {
        if (lit === null || (hasDynamic(a0) && /^`\$\{/.test(a0.trim()))) continue;
        const items = parseSelect(lit);
        for (const it of items) if (!it.rel && it.col !== "*") u.top.add(it.col);
        checkSelect(file, line, table, items, table);
      } else if (["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "is", "in", "contains", "containedBy", "order", "not", "filter", "textSearch"].includes(method)) {
        if (lit !== null) checkCol(file, line, table, lit, `.${method}`);
      } else if (method === "or") {
        if (lit !== null) for (const c of orCols(lit)) checkCol(file, line, table, c, ".or");
      } else if (method === "match" && a0.trim().startsWith("{")) {
        for (const k of objKeys(a0.trim().slice(1, -1)).keys) checkCol(file, line, table, k, ".match");
      } else if (["insert", "update", "upsert"].includes(method)) {
        u.writes.add(method);
        const t = cols.get(table);
        if (t.kind === "VIEW") { note(file, line, `${method} в представление «${table}»`); continue; }
        const objs = a0.trim().startsWith("[") ? [a0.trim().slice(1, -1)] : [a0];
        for (const o of objs) {
          const ob = o.trim();
          if (!ob.startsWith("{")) continue;
          const { keys, spread } = objKeys(ob.slice(1, -1));
          for (const k of keys) checkCol(file, line, table, k, `.${method}`);
          if (method === "insert" && !spread) {
            const missing = [...t.cols].filter(([c, v]) => !v.nullable && !v.hasDefault && !keys.includes(c)).map(([c]) => c);
            if (missing.length) note(file, line, `insert в «${table}»: не передано обязательное поле: ${missing.join(", ")}`);
          }
        }
      } else if (method === "delete") u.writes.add("delete");
    }
  }
}

// ---------- Внутренние ссылки ----------
const routes = [];
(function walk(d, segs) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      const seg = /^\(.*\)$/.test(e.name) ? null : e.name;
      walk(p, seg ? [...segs, seg] : segs);
    } else if (/^(page|route)\.(js|jsx)$/.test(e.name)) routes.push("/" + segs.join("/"));
  }
})(path.join(APP, "app"), []);
const routeRes = routes.map((r) => new RegExp("^" + r.replace(/\[\.\.\.\w+\]/g, ".+").replace(/\[\w+\]/g, "[^/]+").replace(/\/$/, "") + "/?$"));
const publicFiles = new Set();
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : publicFiles.add("/" + path.relative(path.join(APP, "public"), p)); } })(path.join(APP, "public"));
const { RESOURCES } = await import(path.join(APP, "lib/admin/resources.js"));
const staticRoutes = new Set(routes);
const resourceOk = (p) => {
  const m = p.match(/^\/(admin|manager)\/([^/]+)\/?$/);
  if (!m || staticRoutes.has(p.replace(/\/$/, ""))) return true;
  return Object.keys(RESOURCES).includes(m[2]);
};
const badLinks = new Set();
for (const file of files) {
  const src = strip(fs.readFileSync(file, "utf8"));
  const re = /(?:href=\{?|href:\s*|push\(|replace\(|redirect\(|nextPath=|basePath=|action=)\s*(["'`])(\/[^"'`]*)\1/g;
  for (const m of src.matchAll(re)) {
    let p = m[2].replace(/([^/])\$\{[^}]*\}.*$/, "$1").replace(/\$\{[^}]*\}/g, "x").split(/[?#]/)[0];
    if (!p || p === "/") continue;
    if (/^\/(api|_next)\b/.test(p)) { if (!routeRes.some((r) => r.test(p))) badLinks.add(`${path.relative(APP, file)}:${lineOf(src, m.index)}  ${m[2]}`); continue; }
    if (publicFiles.has(p)) continue;
    if (!routeRes.some((r) => r.test(p)) || !resourceOk(p)) badLinks.add(`${path.relative(APP, file)}:${lineOf(src, m.index)}  ${m[2]}`);
  }
  for (const m of src.matchAll(/(?:src=|image:|url\()\s*\{?\s*(["'])(\/[\w./-]+\.(?:png|jpe?g|svg|webp|ico|gif))\1/g)) {
    if (!publicFiles.has(m[2])) badLinks.add(`${path.relative(APP, file)}:${lineOf(src, m.index)}  файла нет в public: ${m[2]}`);
  }
}
for (const l of badLinks) issues.push("ссылка: " + l);

// ---------- Права по ролям ----------
async function asRole(role, uid) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? ""]);
  await db.exec(`set role ${role}`);
}
await db.exec("reset role");
const mk = async (email) => (await rows("insert into auth.users (email, raw_user_meta_data) values ($1, '{}'::jsonb) returning id", [email]))[0].id;
const ADMIN = await mk("admin@t.tj"), MGR = await mk("mgr@t.tj"), CUS = await mk("c@t.tj");
await db.query("update profiles set role='admin' where id=$1", [ADMIN]);
await db.query("update profiles set role='manager' where id=$1", [MGR]);
const ctxOf = (f) => f.some((x) => /(^|\/)(admin|manager|staff|analytics)(\/|\.)|components\/(admin|staff|analytics)/.test(x)) ? "staff" : "store";
const matrix = [];
for (const [table, u] of [...usage].sort()) {
  const colsToTry = [...u.top].filter((c) => cols.get(table).cols.has(c));
  const list = colsToTry.length ? colsToTry.map((c) => `"${c}"`).join(",") : "*";
  const row = { table, who: ctxOf([...u.files]) };
  for (const [name, role, uid] of [["anon", "anon", null], ["cust", "authenticated", CUS], ["mgr", "authenticated", MGR], ["admin", "authenticated", ADMIN]]) {
    await asRole(role, uid);
    try { await db.query(`select ${list} from public."${table}" limit 1`); row[name] = "ok"; }
    catch (e) { row[name] = /permission denied/.test(e.message) ? "—" : "ERR " + e.message.slice(0, 60); }
  }
  matrix.push(row);
}
await db.exec("reset role");
for (const r of matrix) {
  if (r.who === "staff" && (r.admin !== "ok" || r.mgr !== "ok")) {
    const files = [...usage.get(r.table).files];
    const adminOnly = files.every((f) => /(app\/admin|components\/admin)/.test(f));
    if (r.admin !== "ok" || !adminOnly) issues.push(`права: «${r.table}» читается сотрудниками? admin=${r.admin} manager=${r.mgr} (${files.join(", ")})`);
  }
  if (r.who === "store" && r.cust !== "ok") issues.push(`права: «${r.table}» не читается покупателем: ${r.cust} (${[...usage.get(r.table).files].join(", ")})`);
}
// Вызовы RPC и права execute
const rpcRows = [];
for (const [name, fs_] of [...rpcUsage].sort()) {
  const [{ anon, auth }] = await rows(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) anon, bool_or(has_function_privilege('authenticated', p.oid, 'execute')) auth from pg_proc p where proname=$1 and pronamespace='public'::regnamespace`, [name]);
  rpcRows.push({ rpc: name, anon, authenticated: auth, files: [...fs_].join(", ") });
  if (!auth) issues.push(`права: RPC «${name}» не доступен роли authenticated (${[...fs_].join(", ")})`);
}

console.log("\n== Таблицы и представления, к которым обращается код ==");
console.table(matrix.map(({ table, who, anon, cust, mgr, admin }) => ({ table, who, anon, cust, mgr, admin })));
console.log("== RPC ==");
console.table(rpcRows);
console.log("Маршруты:", routes.sort().join("  "));
console.log(`\nМаршрутов: ${routes.length}, файлов проверено: ${files.length}`);
if (issues.length) {
  console.log(`\nНАЙДЕНО ПРОБЛЕМ: ${issues.length}`);
  for (const i of issues) console.log(" ✗", i);
  process.exit(1);
}
console.log("\n✓ Проблем не найдено");
