import { describe, expect, it } from "vitest";
import { docKind } from "../src/doctype.ts";

describe("docKind", () => {
  it("recognises the main document types from the file name", () => {
    expect(docKind("BG OLTRE KID.pdf").kind).toMatch(/^KID/);
    expect(docKind("DS_BGPIU'_AZGen.pdf").kind).toBe("Documento di sintesi");
    expect(docKind("FI_BG+PIU'_AzGen_clean.pdf").kind).toBe("Foglio informativo");
    expect(docKind("FPA_Generali_Global_Regolamento_2026-10.pdf").kind).toBe("Regolamento");
    expect(docKind("PAC_note_personali.pdf")).toMatchObject({ kind: "Appunti personali", official: false });
    expect(docKind("Manuale operativo_CONTI CORRENTI.pdf").kind).toBe("Manuale operativo");
    expect(docKind("qualcosa.pdf").kind).toBe("Documento di prodotto");
    // The first page wins over the name: product decks called "KID" are not KIDs.
    expect(docKind("BG CUSTODY COMBO KID.pdf", "Testo elaborato con BG Vita\nSpecifiche di prodotto\nProdotto: X").kind).toBe("Specifiche di prodotto");
    expect(docKind("bg oltre kid copy.pdf", "Pagina 1 di 3\nDocumento contenente le\ninformazioni chiave").kind).toMatch(/^KID/);
    expect(docKind("LUX PROTECTION LIFE KID.pdf", "COLORI PRINCIPALI 1 LA SOLUZIONE").kind).toBe("Documento di prodotto");
    expect(docKind("strano.pdf", "Documento contenente le informazioni chiave").kind).toMatch(/^KID/);
  });
});
