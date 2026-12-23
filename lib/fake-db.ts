// Only for tests.
// A stand-in for the database: the same filters, over plain rows. Times come back as Postgres writes them ("+00:00", no milliseconds).
export type Row = Record<string, any>;
const val = (v: any) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : v);
export function db(tables: Record<string, Row[]>): any {
  return { from: (t: string) => {
    let rows = [...(tables[t] ?? [])], one = false, head = false;
    const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q; };
    const q: any = {
      select: (_: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
      eq: (k: string, v: any) => keep((r) => r[k] === v), is: (k: string, v: any) => keep((r) => (r[k] ?? null) === v),
      gte: (k: string, v: any) => keep((r) => r[k] != null && val(r[k]) >= val(v)), lt: (k: string, v: any) => keep((r) => r[k] != null && val(r[k]) < val(v)),
      order: (k: string, o?: { ascending: boolean }) => { rows.sort((a, b) => (val(a[k]) < val(b[k]) ? -1 : 1) * (o?.ascending === false ? -1 : 1)); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; }, single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
      then: (ok: any) => Promise.resolve({ data: head ? null : one ? rows[0] ?? null : rows, count: rows.length, error: null }).then(ok),
    };
    return q;
  } };
}
