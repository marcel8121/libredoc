// LibreDoc (AGPL-3.0).
export function sameEndpoint(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) =>
    (v ?? '').trim().toLowerCase().replace(/\/+$/, '');
  return norm(a) === norm(b);
}
