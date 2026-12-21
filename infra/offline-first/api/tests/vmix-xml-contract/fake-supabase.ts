// In-memory stand-in for npm:@supabase/supabase-js used only by the contract
// test: the Edge Functions run unchanged against these rows, with no network.
type Row = Record<string, unknown>;
export const fixture: {tables: Record<string, Row[]>; rpc: Record<string, (args: Row) => unknown>; files: Record<string, string>} =
  {tables: {}, rpc: {}, files: {}};

const compare = (a: unknown, b: unknown) => a == null ? (b == null ? 0 : 1) : b == null ? -1 :
  String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;

class Query {
  private filters: Array<(row: Row) => boolean> = [];
  private sorts: Array<[string, boolean]> = [];
  private max = Infinity;
  private single = false;
  constructor(private table: string) {}
  select() { return this; }
  eq(column: string, value: unknown) { this.filters.push(row => row[column] === value); return this; }
  gte(column: string, value: unknown) { this.filters.push(row => row[column] != null && compare(row[column], value) >= 0); return this; }
  in(column: string, values: unknown[]) { this.filters.push(row => values.includes(row[column])); return this; }
  ilike(column: string, pattern: string) {
    const source = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
    const regex = new RegExp(`^${source}$`, "is");
    this.filters.push(row => regex.test(String(row[column] ?? "")));
    return this;
  }
  order(column: string, options: {ascending?: boolean} = {}) { this.sorts.push([column, options.ascending !== false]); return this; }
  limit(count: number) { this.max = count; return this; }
  maybeSingle() { this.single = true; return this; }
  private run() {
    let rows = (fixture.tables[this.table] || []).filter(row => this.filters.every(filter => filter(row)));
    rows = [...rows].sort((a, b) => {
      for (const [column, ascending] of this.sorts) {
        const result = compare(a[column], b[column]);
        if (result) return ascending ? result : -result;
      }
      return 0;
    }).slice(0, this.max).map(row => structuredClone(row));
    return {data: this.single ? rows[0] ?? null : rows, error: null};
  }
  then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
    return Promise.resolve(this.run()).then(resolve, reject);
  }
}

export function createClient() {
  return {
    from: (table: string) => new Query(table),
    rpc: (name: string, args: Row) => Promise.resolve({data: fixture.rpc[name]?.(args) ?? [], error: null}),
    storage: {
      from: (bucket: string) => ({
        download: (path: string) => Promise.resolve(Object.hasOwn(fixture.files, `${bucket}/${path}`)
          ? {data: new Blob([fixture.files[`${bucket}/${path}`]]), error: null} : {data: null, error: {message: "not found"}}),
        getPublicUrl: (path: string) => ({data: {publicUrl: `https://storage.invalid/${bucket}/${path}`}}),
        list: () => Promise.resolve({data: [], error: null}),
        upload: () => Promise.resolve({data: null, error: {message: "uploads are not allowed in the contract test"}}),
      }),
    },
  };
}
