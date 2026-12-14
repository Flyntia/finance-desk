import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addTask, calendarRange, createAppointment, getAppointment, orgMembers, romeDate, romeToUtc, setAppointmentStatus, teamWorkload, withTenant,
  type SqlClient, type TenantIdentity,
} from "../src/index.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

const owner: TenantIdentity = { userId: U.ownerA, organizationId: ORG_A, role: "owner" };
const adv1: TenantIdentity = { userId: U.advisor1A, organizationId: ORG_A, role: "advisor" };
const adv2: TenantIdentity = { userId: U.advisor2A, organizationId: ORG_A, role: "advisor" };
const viewer: TenantIdentity = { userId: U.viewerA, organizationId: ORG_A, role: "viewer" };
const ownerB: TenantIdentity = { userId: U.ownerB, organizationId: ORG_B, role: "owner" };
let db: SqlClient & { close(): Promise<void> };
const as = <T,>(who: TenantIdentity, fn: (d: SqlClient) => Promise<T>) => withTenant(db, who, fn);

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => db.close());

describe("Rome time", () => {
  it("converts local times across daylight saving", () => {
    expect(romeToUtc("2027-01-10", "10:00")).toBe("2027-01-10T09:00:00.000Z");
    expect(romeToUtc("2027-07-10", "10:00")).toBe("2027-07-10T08:00:00.000Z");
    expect(romeToUtc("2027-03-28", "03:30")).toBe("2027-03-28T01:30:00.000Z"); // first hour of summer time
    expect(romeToUtc("2027-02-30", "10:00")).toBeNull();
    expect(romeToUtc("2027-01-10", "25:00")).toBeNull();
    expect(romeDate("2027-01-10T23:30:00Z")).toBe("2027-01-11");
  });
});

describe("appointments and calendar", () => {
  let ap = "";
  it("advisor books with an own client; not with someone else's; viewer cannot book", async () => {
    ap = await as(adv1, (d) => createAppointment(d, { clientId: C.a1, title: "Revisione annuale", startsAt: romeToUtc("2027-03-15", "10:00")!, endsAt: romeToUtc("2027-03-15", "11:00")!, location: "Studio", notes: "portare estratti" }));
    await expect(as(adv1, (d) => createAppointment(d, { clientId: C.a2, title: "x x", startsAt: "2027-03-15T09:00:00Z", endsAt: "2027-03-15T10:00:00Z", location: null, notes: null }))).rejects.toThrow(/row-level security/);
    await expect(as(viewer, (d) => createAppointment(d, { clientId: null, title: "x x", startsAt: "2027-03-15T09:00:00Z", endsAt: "2027-03-15T10:00:00Z", location: null, notes: null }))).rejects.toThrow(/row-level security/);
    await expect(as(adv1, (d) => createAppointment(d, { ownerUserId: U.advisor2A, clientId: null, title: "per altri", startsAt: "2027-03-15T09:00:00Z", endsAt: "2027-03-15T10:00:00Z", location: null, notes: null }))).rejects.toThrow(/row-level security/);
    await expect(as(adv1, (d) => createAppointment(d, { clientId: null, title: "rovescio", startsAt: "2027-03-15T10:00:00Z", endsAt: "2027-03-15T09:00:00Z", location: null, notes: null }))).rejects.toThrow(RangeError);
    // the owner can book for a team member, but not for an inactive user
    await as(owner, (d) => createAppointment(d, { ownerUserId: U.advisor2A, clientId: C.a2, title: "Incontro a2", startsAt: romeToUtc("2027-03-16", "15:00")!, endsAt: romeToUtc("2027-03-16", "16:00")!, location: null, notes: null }));
    await expect(as(owner, (d) => createAppointment(d, { ownerUserId: U.inactiveA, clientId: null, title: "x x", startsAt: "2027-03-15T09:00:00Z", endsAt: "2027-03-15T10:00:00Z", location: null, notes: null }))).rejects.toThrow(/active member/);
  });
  it("calendar shows appointments, tasks, birthdays and maturities the caller may see, in Rome dates", async () => {
    await as(adv1, (d) => addTask(d, { clientId: C.a1, title: "Inviare documenti", type: "document", dueAt: romeToUtc("2027-03-12", "18:00"), origin: "manual" }));
    const mine = await as(adv1, (d) => calendarRange(d, "2027-03-08", "2027-03-21", { mineOnly: false }));
    expect(mine.map((x) => [x.date, x.kind, x.time])).toEqual([["2027-03-12", "task", null], ["2027-03-14", "birthday", null], ["2027-03-15", "appointment", "10:00"]]);
    const all = await as(owner, (d) => calendarRange(d, "2027-03-08", "2027-03-21", { mineOnly: false }));
    expect(all.filter((x) => x.kind === "appointment").map((x) => x.title)).toEqual(["Revisione annuale", "Incontro a2"]);
    expect((await as(adv2, (d) => calendarRange(d, "2027-03-08", "2027-03-21", { mineOnly: false }))).map((x) => x.title)).toEqual(["Incontro a2"]);
    expect(await as(ownerB, (d) => calendarRange(d, "2027-03-08", "2027-03-21", { mineOnly: false }))).toEqual([]);
    await expect(as(owner, (d) => calendarRange(d, "2027-01-01", "2027-03-01", { mineOnly: false }))).rejects.toThrow(/42/);
  });
  it("status changes by owner of the appointment only; other advisors cannot read it", async () => {
    expect(await as(adv2, (d) => setAppointmentStatus(d, ap, "cancelled"))).toBe(false);
    expect(await as(adv2, (d) => getAppointment(d, ap))).toBeNull();
    expect(await as(adv1, (d) => setAppointmentStatus(d, ap, "done"))).toBe(true);
    expect((await as(viewer, (d) => getAppointment(d, ap)))).toMatchObject({ status: "done", canWrite: false });
  });
  it("team workload only for owner/admin, counts without client data", async () => {
    const w = await as(owner, (d) => teamWorkload(d));
    expect(w.find((x) => x.userId === U.advisor1A)).toMatchObject({ openTasks: expect.any(Number), overdue: expect.any(Number) });
    expect(w.some((x) => x.userId === U.inactiveA)).toBe(false);
    expect(await as(adv1, (d) => teamWorkload(d))).toEqual([]);
    expect((await as(adv1, (d) => orgMembers(d))).map((m) => m.id)).toContain(U.advisor2A);
  });
});

describe("writable clients", () => {
  it("lists only clients the caller can write to", async () => {
    const { writableClients } = await import("../src/index.ts");
    expect((await as(adv1, (d) => writableClients(d))).map((c) => c.id)).toEqual([C.a1]);
    expect(await as(viewer, (d) => writableClients(d))).toEqual([]);
  });
});

describe("firm logo", () => {
  it("only owner/admin set it, with a key inside their own firm; audited; other firms unaffected", async () => {
    const { orgLogo, setOrgLogo } = await import("../src/index.ts");
    const key = `${ORG_A}/${"a".repeat(64)}.png`;
    await expect(as(adv1, (d) => setOrgLogo(d, key, "image/png"))).rejects.toThrow(/owner or admin/);
    await expect(as(owner, (d) => setOrgLogo(d, `${ORG_B}/${"a".repeat(64)}.png`, "image/png"))).rejects.toThrow(/invalid logo key/);
    await expect(as(owner, (d) => setOrgLogo(d, `${ORG_A}/../x.png`, "image/png"))).rejects.toThrow(/invalid logo key/);
    await as(owner, (d) => setOrgLogo(d, key, "image/png"));
    expect(await as(adv1, (d) => orgLogo(d))).toEqual({ key, mime: "image/png" });
    expect(await as(ownerB, (d) => orgLogo(d))).toBeNull();
    await as(owner, (d) => setOrgLogo(d, null, null));
    expect(await as(adv1, (d) => orgLogo(d))).toBeNull();
    const n = await as(owner, async (d) => (await d.query("SELECT 1 FROM audit_events WHERE action = 'organization.logo_changed'")).rows.length);
    expect(n).toBe(2);
  });
});
