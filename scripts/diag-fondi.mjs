const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (FinanceDeskBot)" } }); return { s: r.status, t: await r.text() }; };
for (const u of ["https://www.bgfml.lu/site/home/prodotti/lux-im/pimco-breve-termine.html"]) { const p = await get(u);
  const txt = p.t.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  console.log("==", p.s, txt.length); let i = 0; for (const m of txt.matchAll(/LU\d{10}/g)) { if (i++ > 3) break; console.log("..", txt.slice(Math.max(0, m.index - 150), m.index + 250)); }
  const j = txt.search(/[Qq]uota/); console.log("QUOTA:", txt.slice(Math.max(0, j - 200), j + 500)); }
