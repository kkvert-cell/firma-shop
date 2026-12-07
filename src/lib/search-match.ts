// Conservative aliases for known spelling and UA/RU variants, without fuzzy table scans.
// The original token always remains; exact SKUs continue to work unchanged.
export function searchVariants(raw: string): string[] {
  const term = raw.trim().slice(0, 30);
  if (!term) return [];
  const low = term.toLocaleLowerCase("uk");
  const alternatives: string[] = [];
  if (/^мултиметр/.test(low)) alternatives.push("мультиметр");
  if (/^мультиметр/.test(low)) alternatives.push("мултиметр");
  if (/^аненг/.test(low)) alternatives.push("aneng");
  if (/^aneng/.test(low)) alternatives.push("аненг");
  if (/^отв[её]ртк/.test(low)) alternatives.push("викрутк");
  if (/^викрутк/.test(low)) alternatives.push("отвертк");
  if (/^шурупов[её]рт/.test(low)) alternatives.push("шурупокрут");
  if (/^шурупокрут/.test(low)) alternatives.push("шуруповерт");
  if (/^дрел/.test(low)) alternatives.push("дрил");
  if (/^дрил/.test(low)) alternatives.push("дрел");
  return [...new Set([term, ...alternatives])].slice(0, 3);
}

export const escapeSearchLike = (s: string): string => s.replace(/[\\%_]/g, "\\$&");

// Both predicates use the same bound positions; results page and hints share the logic.
export function searchPredicates(tokens: string[], params: unknown[]): { product: string; category: string } {
  const groups = tokens.map((token) => searchVariants(token).map((variant) => {
    params.push("%" + escapeSearchLike(variant) + "%");
    return params.length;
  }));
  return {
    product: groups.map((group) => "(" + group.map((n) =>
      '(p.name ILIKE $' + n + ' OR p."vendorCode" ILIKE $' + n + ' OR p.sku ILIKE $' + n + ')'
    ).join(" OR ") + ")").join(" AND "),
    category: groups.map((group) => "(" + group.map((n) => 'c.name ILIKE $' + n).join(" OR ") + ")").join(" AND "),
  };
}
