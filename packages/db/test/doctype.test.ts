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
  });
});
