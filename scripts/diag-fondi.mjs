const UA = "Mozilla/5.0 (FinanceDeskBot uso interno)";
const get = async (u) => { try { const r = await fetch(u, { headers: { "user-agent": UA } }); return { s: r.status, url: r.url, t: await r.text() }; } catch (e) { return { s: 0, t: String(e) }; } };
const show = (n, p) => { console.log("==", n, p.s, p.url, p.t.length, "ISIN:", (p.t.match(/LU\d{10}/g) || []).length);
  const i = p.t.search(/LU\d{10}/); if (i > 0) console.log(p.t.slice(Math.max(0, i - 400), i + 900).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const h = [...new Set([...p.t.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((x) => /prodott|fund|nav|quot|scheda|isin|download|xls|csv/i.test(x)); console.log(h.slice(0, 40).join("\n")); };
show("prodotti LUXIM", await get("https://www.bgfml.lu/site/home/prodotti.html?pr=LUXIM"));
show("BI ricerca", await get("https://www.borsaitaliana.it/borsa/ricerca/risultati.html?q=LU1732784548&lang=it"));
show("BI dettaglio", await get("https://www.borsaitaliana.it/borsa/fondi/dettaglio/2FADB498244.html?lang=it"));
console.log("BI robots:", (await get("https://www.borsaitaliana.it/robots.txt")).t.slice(0, 800));
