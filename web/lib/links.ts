/** Link to a question page (`/q/?id=`), optionally deep-linking a concept (`&c=`). */
export function questionHref(id: string, conceptId?: string): string {
  return `/q/?id=${encodeURIComponent(id)}${conceptId ? `&c=${encodeURIComponent(conceptId)}` : ""}`;
}
