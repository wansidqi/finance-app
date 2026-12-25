import * as crud from "../../shared/crud";
import type { Row, TableDef } from "../../shared/crud";
import { transaction } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { SPECS, SINGLETONS } from "./import.tables";
import { getObject } from "../../shared/storage";

// The reverse of the import: returns the user's rows for every table, in the shape the import
// reads ({ tables: { <table>: [rows] } }). Ids are the SERVER's ids and every reference column
// already points at a server id, so the set is self-consistent. A device that replaces its
// data with it can use the rows as they are; importing it into a fresh database remaps them.
// user_id is dropped (the device never had one); BLOB columns come back as base64.
//
// Files are large, so the tables that hold them (receipt_attachments, vault_documents) are only
// included when named in `tables`. Everything else is exported by default.

function hasBlob(t: TableDef): boolean {
  for (const c of t.columns) if (c.kind === "blob") return true;
  return false;
}

function allTables(): TableDef[] {
  const out: TableDef[] = [];
  for (const s of SPECS) out.push(s.table);
  for (const t of SINGLETONS) out.push(t);
  return out;
}

/**
 * tables: optional comma-separated list of table names to export (any order; output is parents first).
 * includeBlobs=false omits the file bytes for blob tables (metadata-only mirror pulls); the rows keep
 * every other column.
 */
export async function exportData(userId: string, tables: string | undefined, includeBlobs: boolean = true): Promise<Row> {
  const all = allTables();
  let chosen: TableDef[] = [];
  if (tables === undefined || tables.trim() === "") {
    chosen = all.filter((t) => !hasBlob(t));
  } else {
    const names = tables.split(",").map((n) => n.trim()).filter((n) => n.length > 0);
    for (const n of names) {
      if (all.findIndex((t) => t.name === n) < 0) throw new HttpError(400, "unknown table " + n);
    }
    chosen = all.filter((t) => names.indexOf(t.name) >= 0);
  }

  // One transaction so every table is read from the same moment (no half-written view).
  const out = (await transaction(async (q) => {
    const result: Record<string, Row[]> = {};
    for (const t of chosen) {
      const rows = hasBlob(t) && includeBlobs
        ? await crud.listWithBlobs(t, userId, "id", q)
        : await crud.list(t, userId, "id", q);
      for (const r of rows) {
        if (hasBlob(t)) {
          // File bytes live in storage now: materialize them as base64 for the wire when asked.
          const key = r.storage_key as string | null;
          delete r.storage_key;
          if (includeBlobs && key) {
            const bytes = await getObject(key);
            if (bytes === null) throw new Error("stored file is missing for " + t.name + " " + String(r.id));
            r.data = bytes.toString("base64");
          }
        }
        delete r.user_id;
      }
      result[t.name] = rows;
    }
    return result;
  })) as Record<string, Row[]>;

  const counts: Record<string, number> = {};
  for (const k of Object.keys(out)) counts[k] = out[k].length;
  return { exported_at: new Date().toISOString(), counts, tables: out };
}
