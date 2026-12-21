import type { LocalProgramsRequest, CommercialDomain, CommercialRow } from "@/hooks/useLocalCommercial";

/**
 * Plano A: the subset of `supabase.from(table)` used by the live studio screens,
 * answered by the station's local database. Writes go through the versioned
 * commercial API (one revision per change). A delete becomes an inactive
 * revision; nothing is physically removed. Never calls the cloud.
 */
type Result<T = unknown> = { data: T; error: { message: string } | null; count?: number | null };
type Row = Record<string, unknown> & { id: string };
type Filter = { column: string; op: "eq" | "neq" | "in" | "is" | "gte" | "gt" | "lte" | "lt"; value: unknown };
export type LocalTable = {
  domain?: CommercialDomain;
  /** Fields kept only in the archived source or never edited locally. */
  readOnly?: string[];
  /** Read-only rows from another local source (e.g. programs). */
  rows?: () => Row[] | Promise<Row[]>;
  /** Accept writes without storing them (state caches). */
  ignoreWrites?: boolean;
  /** One record per station (e.g. user_settings): every insert/upsert writes this id. */
  singletonId?: string;
};
export type LocalTables = Record<string, LocalTable>;

const IDENTITY = ["id", "user_id", "created_at", "updated_at"];
const uuid = () => crypto.randomUUID();
// Key order is not significant (the database stores JSON with its own order).
const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable((value as Record<string, unknown>)[key])]))
  : value ?? null;
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export function createLocalTableClient(request: LocalProgramsRequest, owner: string, tables: LocalTables) {
  const versions = new Map<string, number>();
  // Writes run one at a time, so two screens saving together never race on a version.
  let writing: Promise<unknown> = Promise.resolve();
  const serial = <T,>(task: () => Promise<T>) => {
    const job = writing.then(task);
    writing = job.catch(() => undefined);
    return job;
  };
  async function list(table: string): Promise<Row[]> {
    const spec = tables[table];
    if (!spec) throw new Error(`local_table_unavailable:${table}`);
    if (spec.rows) return (await spec.rows()).map(row => ({ user_id: owner, ...row }));
    if (!spec.domain) return [];
    const page = await request("commercial-list", spec.domain) as { rows: CommercialRow[] };
    if (!Array.isArray(page?.rows)) throw new Error("invalid_commercial_page");
    return page.rows.map(row => {
      versions.set(spec.domain + ":" + row.id, row.version);
      return { ...row.data, id: row.id, user_id: owner } as Row;
    });
  }
  async function save(table: string, id: string, data: Record<string, unknown> | null, inactive = false) {
    const spec = tables[table];
    if (!spec?.domain) throw new Error(`local_table_read_only:${table}`);
    const key = spec.domain + ":" + id;
    const expectedVersion = versions.get(key) ?? 0;
    const result = await request("commercial-save", { domain: spec.domain, id, expectedVersion, operationId: uuid(), inactive, data }) as CommercialRow;
    if (result?.id !== id || result.version !== expectedVersion + 1) throw new Error("Confirmação de gravação inválida.");
    versions.set(key, result.version);
    return { ...result.data, id, user_id: owner } as Row;
  }
  function editable(table: string, input: Record<string, unknown>) {
    const blocked = new Set([...IDENTITY, ...(tables[table]?.readOnly ?? [])]);
    return Object.fromEntries(Object.entries(input).filter(([key, value]) => !blocked.has(key) && value !== undefined));
  }

  class Query implements PromiseLike<Result> {
    private filters: Filter[] = [];
    private sort: { column: string; ascending: boolean }[] = [];
    private max?: number;
    private one?: "single" | "maybe";
    private action: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    private payload?: unknown;
    private returning = false;
    constructor(private table: string) {}
    select(_columns?: string) { if (this.action !== "select") this.returning = true; return this; }
    insert(rows: unknown) { this.action = "insert"; this.payload = rows; return this; }
    update(patch: unknown) { this.action = "update"; this.payload = patch; return this; }
    upsert(rows: unknown, _options?: unknown) { this.action = "upsert"; this.payload = rows; return this; }
    delete() { this.action = "delete"; return this; }
    eq(column: string, value: unknown) { this.filters.push({ column, op: "eq", value }); return this; }
    neq(column: string, value: unknown) { this.filters.push({ column, op: "neq", value }); return this; }
    in(column: string, value: unknown[]) { this.filters.push({ column, op: "in", value }); return this; }
    is(column: string, value: unknown) { this.filters.push({ column, op: "is", value }); return this; }
    gte(column: string, value: unknown) { this.filters.push({ column, op: "gte", value }); return this; }
    gt(column: string, value: unknown) { this.filters.push({ column, op: "gt", value }); return this; }
    lte(column: string, value: unknown) { this.filters.push({ column, op: "lte", value }); return this; }
    lt(column: string, value: unknown) { this.filters.push({ column, op: "lt", value }); return this; }
    order(column: string, options?: { ascending?: boolean }) { this.sort.push({ column, ascending: options?.ascending !== false }); return this; }
    limit(count: number) { this.max = count; return this; }
    maybeSingle() { this.one = "maybe"; return this; }
    single() { this.one = "single"; return this; }
    private match(row: Row) {
      return this.filters.every(({ column, op, value }) => {
        const field = row[column];
        if (op === "eq") return String(field) === String(value);
        if (op === "neq") return String(field) !== String(value);
        if (op === "in") return Array.isArray(value) && value.map(String).includes(String(field));
        if (op === "is") return value === null ? field == null : field === value;
        if (field == null) return false;
        const order = String(field).localeCompare(String(value), "en", { numeric: true });
        return op === "gte" ? order >= 0 : op === "gt" ? order > 0 : op === "lte" ? order <= 0 : order < 0;
      });
    }
    private shape(rows: Row[]): Result {
      if (this.one) {
        if (rows.length > 1 || (this.one === "single" && !rows.length))
          return { data: null, error: { message: rows.length ? "multiple_rows" : "no_rows" } };
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }
    private async run(): Promise<Result> {
      const spec = tables[this.table];
      if (!spec) return { data: null, error: { message: `Tabela indisponível no Plano A: ${this.table}` } };
      if (this.action !== "select" && spec.ignoreWrites) return { data: this.returning ? [] : null, error: null };
      return this.action === "select" ? this.execute(spec) : serial(() => this.execute(spec));
    }
    private async execute(spec: LocalTable): Promise<Result> {
      // A write that changes nothing keeps the current version (no new revision).
      const write = async (row: Row | undefined, id: string, patch: Record<string, unknown>) =>
        row && Object.entries(patch).every(([key, value]) => same(row[key], value)) ? row : save(this.table, id, patch);
      const current = (await list(this.table)).filter(row => this.match(row));
      if (this.action === "select") {
        const rows = [...current];
        for (const { column, ascending } of [...this.sort].reverse())
          rows.sort((a, b) => String(a[column] ?? "").localeCompare(String(b[column] ?? ""), "pt-BR", { numeric: true }) * (ascending ? 1 : -1));
        return this.shape(this.max === undefined ? rows : rows.slice(0, this.max));
      }
      const written: Row[] = [];
      if (this.action === "insert" || this.action === "upsert") {
        const known = new Map((await list(this.table)).map(row => [row.id, row]));
        for (const input of ([] as Record<string, unknown>[]).concat(this.payload as Record<string, unknown>)) {
          const id = spec.singletonId ?? (typeof input.id === "string" ? input.id : uuid());
          if (this.action === "insert" && known.has(id)) return { data: null, error: { message: "duplicate_key" } };
          written.push(await write(known.get(id), id, editable(this.table, input)));
        }
      } else if (this.action === "update") {
        const patch = editable(this.table, this.payload as Record<string, unknown>);
        // A cache-only update (e.g. last vMix state) changes nothing locally.
        if (Object.keys(patch).length) for (const row of current) written.push(await write(row, row.id, patch));
        else written.push(...current);
      } else {
        for (const row of current) { await save(this.table, row.id, null, true); written.push(row); }
      }
      return this.returning ? this.shape(written) : { data: null, error: null };
    }
    then<A = Result, B = never>(onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null, onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null) {
      return this.run().catch(problem => ({ data: null, error: { message: problem instanceof Error ? problem.message : String(problem) } }) as Result)
        .then(onFulfilled, onRejected);
    }
  }
  return {
    from: (table: string) => new Query(table),
    // No cloud RPC in Plano A: the owner is already the station titular.
    rpc: async (_name: string, _args?: unknown): Promise<Result<null>> => ({ data: null, error: null }),
  };
}
export type LocalTableClient = ReturnType<typeof createLocalTableClient>;
