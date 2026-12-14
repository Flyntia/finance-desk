import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, type SqlClient } from "../src/index.ts";
import { C, ORG_A, ORG_B, U, freshDb } from "./fixtures.ts";

let db: SqlClient & { close(): Promise<void> };
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.close();
});

const as = <T>(userId: string, organizationId: string, fn: (d: SqlClient) => Promise<T>) =>
  asUser(db, { userId, organizationId }, fn);
const ids = async (d: SqlClient, sql: string) => (await d.query<{ id: string }>(sql)).rows.map((r) => r.id).sort();
const count = async (d: SqlClient, table: string) =>
  Number((await d.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`)).rows[0]!.n);

const TENANT_TABLES = [
  "clients", "client_tasks", "client_preferences", "client_assignments", "products", "audit_events", "memberships",
];

describe("application role", () => {
  it("is neither superuser nor BYPASSRLS", async () => {
    const { rows } = await db.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'finance_desk_app'",
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("sees nothing at all without an identity", async () => {
    await db.exec("BEGIN; SET LOCAL ROLE finance_desk_app");
    try {
      for (const t of TENANT_TABLES) expect(await count(db, t), t).toBe(0);
    } finally {
      await db.exec("ROLLBACK");
    }
  });
});

describe("cross-tenant isolation", () => {
  it("org B owner sees only org B data", async () => {
    await as(U.ownerB, ORG_B, async (d) => {
      expect(await ids(d, "SELECT id FROM clients")).toEqual([C.b1]);
      const orgs = await d.query<{ organization_id: string }>(
        "SELECT DISTINCT organization_id FROM client_tasks UNION SELECT DISTINCT organization_id FROM audit_events",
      );
      expect(orgs.rows.map((r) => r.organization_id)).toEqual([ORG_B]);
      expect(await ids(d, "SELECT id FROM organizations")).toEqual([ORG_B]);
    });
  });

  it("claiming another organization's id returns zero rows everywhere", async () => {
    await as(U.ownerB, ORG_A, async (d) => {
      for (const t of TENANT_TABLES.filter((t) => t !== "memberships")) expect(await count(d, t), t).toBe(0);
      // only the caller's own membership rows (in org B) remain visible
      const m = await d.query<{ organization_id: string }>("SELECT organization_id FROM memberships");
      expect(m.rows.every((r) => r.organization_id === ORG_B)).toBe(true);
    });
  });

  it("cannot insert rows into another organization", async () => {
    await expect(
      as(U.ownerB, ORG_B, (d) =>
        d.query("INSERT INTO clients (organization_id, display_name) VALUES ($1, 'Intruso (demo)')", [ORG_A]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot read users of other organizations", async () => {
    await as(U.advisorB, ORG_B, async (d) => {
      expect(await ids(d, "SELECT id FROM users")).toEqual([U.ownerB, U.advisorB].sort());
    });
  });

  it("inactive users see nothing even with a valid membership", async () => {
    await as(U.inactiveA, ORG_A, async (d) => {
      expect(await count(d, "clients")).toBe(0);
      expect(await count(d, "client_tasks")).toBe(0);
    });
  });
});

describe("client assignment within an organization", () => {
  it("owner and admin see every client of their organization", async () => {
    for (const u of [U.ownerA, U.adminA]) {
      await as(u, ORG_A, async (d) => {
        expect(await ids(d, "SELECT id FROM clients")).toEqual([C.a1, C.a2, C.a3].sort());
      });
    }
  });

  it("an advisor sees only assigned clients and their related data", async () => {
    await as(U.advisor1A, ORG_A, async (d) => {
      expect(await ids(d, "SELECT id FROM clients")).toEqual([C.a1]);
      const tasks = await d.query<{ client_id: string }>("SELECT client_id FROM client_tasks");
      expect(tasks.rows.map((r) => r.client_id)).toEqual([C.a1]);
      const prefs = await d.query<{ client_id: string }>("SELECT client_id FROM client_preferences");
      expect(prefs.rows.map((r) => r.client_id)).toEqual([C.a1]);
    });
  });

  it("an advisor cannot create tasks for a client assigned to someone else", async () => {
    await expect(
      as(U.advisor1A, ORG_A, (d) =>
        d.query(
          "INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'x')",
          [ORG_A, C.a2],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await as(U.advisor1A, ORG_A, async (d) => {
      await d.query(
        "INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'ok')",
        [ORG_A, C.a1],
      );
    });
  });

  it("an advisor cannot reassign clients", async () => {
    await expect(
      as(U.advisor1A, ORG_A, (d) =>
        d.query("INSERT INTO client_assignments (organization_id, client_id, user_id) VALUES ($1, $2, $3)", [
          ORG_A,
          C.a2,
          U.advisor1A,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("an analyst sees no client data but can maintain the product catalogue", async () => {
    await as(U.analystA, ORG_A, async (d) => {
      expect(await count(d, "clients")).toBe(0);
      expect(await count(d, "client_preferences")).toBe(0);
      await d.query("INSERT INTO products (organization_id, name, category) VALUES ($1, 'Prodotto test (demo)', 'fondi')", [ORG_A]);
    });
  });

  it("an advisor cannot write the product catalogue", async () => {
    await expect(
      as(U.advisor1A, ORG_A, (d) =>
        d.query("INSERT INTO products (organization_id, name, category) VALUES ($1, 'x', 'fondi')", [ORG_A]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("viewer is read-only", () => {
  it("reads the assigned client", async () => {
    await as(U.viewerA, ORG_A, async (d) => {
      expect(await ids(d, "SELECT id FROM clients")).toEqual([C.a1]);
    });
  });

  it("cannot insert, and updates/deletes affect zero rows", async () => {
    await expect(
      as(U.viewerA, ORG_A, (d) =>
        d.query(
          "INSERT INTO client_tasks (organization_id, client_id, task_type, title) VALUES ($1, $2, 'call', 'x')",
          [ORG_A, C.a1],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await as(U.viewerA, ORG_A, async (d) => {
      await d.query("UPDATE clients SET display_name = 'modificato' WHERE id = $1", [C.a1]);
      await d.query("DELETE FROM client_tasks");
    });
    await as(U.ownerA, ORG_A, async (d) => {
      const { rows } = await d.query<{ display_name: string }>("SELECT display_name FROM clients WHERE id = $1", [C.a1]);
      expect(rows[0]!.display_name).toBe("Cliente Demo Rossi");
      expect(await count(d, "client_tasks")).toBe(2);
    });
  });
});

describe("membership administration", () => {
  it("an admin cannot grant the owner role", async () => {
    await expect(
      as(U.adminA, ORG_A, (d) =>
        d.query("UPDATE memberships SET role = 'owner' WHERE user_id = $1 AND organization_id = $2", [U.advisor1A, ORG_A]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("an owner can change roles", async () => {
    await as(U.ownerA, ORG_A, async (d) => {
      const r = await d.query<{ role: string }>(
        "UPDATE memberships SET role = 'admin' WHERE user_id = $1 AND organization_id = $2 RETURNING role",
        [U.advisor1A, ORG_A],
      );
      expect(r.rows).toEqual([{ role: "admin" }]);
    });
  });

  it("an advisor cannot change memberships", async () => {
    await as(U.advisor1A, ORG_A, async (d) => {
      const r = await d.query("UPDATE memberships SET role = 'owner' WHERE user_id = $1 RETURNING role", [U.advisor1A]);
      expect(r.rows).toEqual([]);
    });
  });
});

describe("audit log", () => {
  it("accepts inserts from the application", async () => {
    await as(U.advisor1A, ORG_A, async (d) => {
      await d.query("INSERT INTO audit_events (organization_id, actor_user_id, action, object_type) VALUES ($1, $2, 'test', 'x')", [
        ORG_A,
        U.advisor1A,
      ]);
    });
  });

  it("rejects updates and deletes, even from the database owner", async () => {
    await expect(db.query("UPDATE audit_events SET action = 'tampered'")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM audit_events")).rejects.toThrow(/append-only/);
  });

  it("the application role has no UPDATE/DELETE privilege on it", async () => {
    await expect(as(U.ownerA, ORG_A, (d) => d.query("DELETE FROM audit_events"))).rejects.toThrow(/permission denied/);
  });
});

describe("data validation", () => {
  it("rejects impossible birthdays and accepts 29 February", async () => {
    const ins = (m: number, d: number) =>
      as(U.ownerA, ORG_A, (x) =>
        x.query("UPDATE client_preferences SET birthday_month = $1, birthday_day = $2 WHERE client_id = $3", [m, d, C.a1]),
      );
    await expect(ins(2, 31)).rejects.toThrow(/birthday_valid/);
    await expect(ins(4, 31)).rejects.toThrow(/birthday_valid/);
    await expect(ins(2, 29)).resolves.toBeDefined();
  });
});

describe("hosted database hardening (0005)", () => {
  it("functions are not executable by PUBLIC", async () => {
    await db.exec("CREATE ROLE fd_probe NOLOGIN");
    try {
      await db.exec("BEGIN; SET LOCAL ROLE fd_probe");
      await expect(db.query("SELECT app_current_role()")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("ROLLBACK");
      await db.exec("DROP ROLE fd_probe");
    }
  });
});

describe("function hardening (0007)", () => {
  it("every app_* helper pins its search_path", async () => {
    const { rows } = await db.query<{ proname: string }>(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname LIKE 'app\\_%'
         AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')`,
    );
    expect(rows).toEqual([]);
  });
});
