// Compare a query result with an accepted answer. Column names, column order and extra columns do not matter.
const near = (a, b) => {
  if (typeof a === "number" && typeof b === "number")
    return a === b || (!(Number.isInteger(a) && Number.isInteger(b)) && Math.abs(a - b) <= Math.max(5e-5, Math.abs(b) * 1e-4));
  // 2018-06, 2018-06-01 and month 6 of a one-year dataset stay distinct from other months.
  const text = (v) => String(v ?? "unknown").trim().toLowerCase().replace(/^(\d{4}-\d\d)-01$/, "$1");
  return text(a) === text(b) || (a !== null && b !== null && a !== "" && b !== "" && Number(a) === Number(b));
};
const percent = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(b) <= 1.5 && near(a / 100, b);
function matches(rows, answer, columns, compare, ordered) {
  if (ordered && !answer.every((row, i) => near(rows[i][columns.at(-1)], row.at(-1)) || percent(rows[i][columns.at(-1)], row.at(-1)))) return false;
  const free = new Set(rows.keys());
  return answer.every((row) => {
    for (const i of free)
      if (row.every((v, c) => compare[c](rows[i][columns[c]], v))) return free.delete(i);
    return false;
  });
}
export function correct(rows, answer, { ordered, values } = {}) {
  if (values) answer = answer.map((r) => r.slice(-1));
  if (rows.length !== answer.length) return false;
  if (!answer.length) return true;
  const width = rows[0].length;
  const search = (columns, compare) => {
    if (columns.length === answer[0].length) return matches(rows, answer, columns, compare, ordered);
    for (let c = 0; c < width; c++)
      if (!columns.includes(c))
        for (const f of [near, percent]) {
          // Discard a column early when some expected value never appears in it.
          const at = columns.length;
          if (answer.every((a) => rows.some((r) => f(r[c], a[at]))) && search([...columns, c], [...compare, f])) return true;
        }
    return false;
  };
  return search([], []);
}
