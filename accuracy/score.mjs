// Compare a query result with an accepted answer. Column names, column order and extra columns do not matter.
/** The right value rounded to at least `least` decimals. A number loses its last zeros, so 20 can be 20.0. */
const rounded = (a, b, least) => {
  const places = Math.max(least, (String(a).split(".")[1] || "").length);
  return !Number.isInteger(b) && Math.abs(a - b) <= 0.5 * 10 ** -places + 1e-9 && Math.abs(a - b) <= Math.abs(b) / 20;
};
const near = (a, b) => {
  if (typeof a === "number" && typeof b === "number")
    return a === b || rounded(a, b, 2) || (!(Number.isInteger(a) && Number.isInteger(b)) && Math.abs(a - b) <= Math.max(5e-5, Math.abs(b) * 1e-4));
  // 2018-06, 2018-06-01 and month 6 of a one-year dataset stay distinct from other months.
  const text = (v) => String(v ?? "unknown").trim().toLowerCase().replace(/^(\d{4}-\d\d)-01$/, "$1");
  return text(a) === text(b) || (a !== null && b !== null && a !== "" && b !== "" && Number(a) === Number(b));
};
const percent = (a, b) => typeof a === "number" && typeof b === "number" && (near(a / 100, b) || (!Number.isInteger(b) && Math.abs(a - 100 * b) <= 0.05 && Math.abs(a - 100 * b) <= 5 * Math.abs(b)));
function matches(rows, answer, columns, compare, ordered) {
  if (ordered && !answer.every((row, i) => near(rows[i][columns.at(-1)], row.at(-1)) || percent(rows[i][columns.at(-1)], row.at(-1)))) return false;
  const free = new Set(rows.keys());
  return answer.every((row) => {
    for (const i of free)
      if (row.every((v, c) => compare[c](rows[i][columns[c]], v))) return free.delete(i);
    return false;
  });
}
export function correct(rows, answer, { ordered, same } = {}) {
  if (rows.length !== answer.length) return false;
  if (!answer.length) return true;
  const width = rows[0].length;
  // Only a column of fractions may also be given in percent.
  const share = answer[0].map((_, c) => answer.every((r) => typeof r[c] === "number" && Math.abs(r[c]) <= 1.5) && answer.some((r) => !Number.isInteger(r[c])));
  const search = (columns, compare) => {
    if (columns.length === answer[0].length) return matches(rows, answer, columns, compare, ordered);
    for (let c = 0; c < width; c++)
      if (!columns.includes(c))
        for (const f of same?.[columns.length] ? [same[columns.length]] : share[columns.length] ? [near, percent] : [near]) {
          // Discard a column early when some expected value never appears in it.
          const at = columns.length;
          if (answer.every((a) => rows.some((r) => f(r[c], a[at]))) && search([...columns, c], [...compare, f])) return true;
        }
    return false;
  };
  return search([], []);
}
