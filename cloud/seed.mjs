// Only authenticated site owners may import. Identifiers always come from the built profile.
async function seedCommerce(request, env) {
  if (!env.DB) return fail("Missing D1 binding",503);
  const schema = JSON.parse(decode("/commerce.schema.json"));
  const columns = schema.relations.columns;
  const db = env.DB;
  const raw = await request.text();
  if (raw.length > 1500000) return fail("Batch too large",413);
  const items = JSON.parse(raw);
  if (!Array.isArray(items) || !items.length || items.length>25) return fail("Invalid batch",400);
  if (await db.prepare("SELECT ready FROM qt_commerce WHERE id=1").first())
    return fail("Commerce has already been published",409);
  const statements=[];
  for (const {table,rows,complete} of items) {
    if (complete && items.length===1) {
      for (const t of Object.keys(columns)) {
        const count=await db.prepare("SELECT count(*) AS n FROM "+t).first();
        if (!count.n || count.n!==complete[t]) return fail("Row count mismatch in "+t,409);
      }
      await db.prepare("INSERT INTO qt_commerce(id,ready) VALUES (1,1)").run();
      return json({ready:true});
    }
    if(typeof table!=="string" || !Object.hasOwn(columns,table) ||
       !Array.isArray(rows) || rows.length>250 ||
       !rows.every(row=>Array.isArray(row) && row.length===columns[table].length))
      return fail("Invalid row shape",400);
    const names=columns[table];
    const select=names.map((_,i)=>"json_extract(value,'$["+i+"]')").join(",");
    statements.push(db.prepare("INSERT OR IGNORE INTO "+table+" ("+names.join(",")+
      ") SELECT "+select+" FROM json_each(?)").bind(JSON.stringify(rows)));
  }
  await db.batch(statements);
  return json({ok:true});
}
