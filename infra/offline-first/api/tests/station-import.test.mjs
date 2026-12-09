import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import postgres from "postgres";
import { importStationPrograms } from "../scripts/import-station-programs.mjs";
import { planInlineStationMedia } from "../station-media-plan.mjs";

const url = new URL(process.env.DATABASE_URL);
if (url.pathname !== "/housemix_test") throw new Error("Requires disposable housemix_test");
const db = postgres(url.href, { max: 3 });
try {
  await db`CREATE TABLE public.empresa_config (id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE)`;
  await db`CREATE TABLE public.apresentadores (id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text)`;
  await db`
    CREATE TABLE public.programas (
      id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text, estudio text,
      horario_inicio text, horario_fim text, dias_semana text[], ativo boolean, variavel boolean,
      data_variavel date, apresentadores_ids uuid[], selo text, deleted_at timestamptz, created_at timestamptz
    )
  `;
  const owner = randomUUID(), station = randomUUID(), other = randomUUID(), program = randomUUID();
  const presenter = randomUUID(), missingPresenter = randomUUID();
  const originalMedia = "data:image/png;base64,YQ==";
  const mediaHash = createHash("sha256").update("a").digest("hex");
  const [tenant] = await db`
    INSERT INTO tenants (slug, display_name) VALUES (${`import-${randomUUID()}`}, 'Synthetic station')
    RETURNING id
  `;
  await db`INSERT INTO tenant_memberships (tenant_id, user_subject, role) VALUES (${tenant.id}, ${owner}, 'owner')`;
  await db`INSERT INTO local_devices (tenant_id, label, device_role, device_key_hash, status)
          VALUES (${tenant.id}, 'Synthetic primary', 'primary_server', decode(repeat('12',32),'hex'), 'active')`;
  await db`INSERT INTO public.empresa_config (id, user_id) VALUES (${station}, ${owner})`;
  await db`INSERT INTO public.apresentadores VALUES (${presenter}, ${owner}, 'Synthetic presenter'), (${randomUUID()}, ${other}, 'Other station')`;
  await db`
    INSERT INTO public.programas VALUES (
      ${program}, ${owner}, 'Synthetic program', 'FM', '08:00', '09:00', ARRAY['Segunda'], false, true,
      '2026-12-09', ARRAY[${presenter}, ${missingPresenter}]::uuid[], ${originalMedia},
      '2026-12-09T12:00:00Z', '2026-12-01T12:00:00Z'
    )
  `;
  const binding = { tenantId: tenant.id, stationId: station, ownerId: owner };
  const run = (apply, overrides = {}) => importStationPrograms({ source: db, target: db, apply, binding: { ...binding, ...overrides } });
  const preview = await run(false);
  assert.deepEqual(preview, { programs: 1, presenters: 1, missingPresenterLinks: 1,
    unsupportedPrograms: 0, unsupportedPresenters: 0,
    inlineMedia: { references: 1, invalidReferences: 0, uniqueObjects: 1, uniqueBytes: 1 }, applied: false });
  assert.deepEqual(planInlineStationMedia([{ selo: "data:image/png;base64,YQ==", thumb: "data:image/png;base64,YQ==" },
    { foto: "data:image/svg+xml;base64,Yg==", capa: "data:image/png;base64,Yw==" }]),
  { references: 4, invalidReferences: 1, uniqueObjects: 2, uniqueBytes: 2 });
  assert.equal((await db`SELECT 1 FROM housemix_station_imports WHERE tenant_id = ${tenant.id}`).length, 0);
  await assert.rejects(run(true, { ownerId: other }), /source_station_owner_mismatch/);
  assert.equal((await run(true)).applied, true);
  assert.equal((await run(true)).duplicate, true);
  const [row] = await db`
    SELECT p.id, p.data, e.sequence::text, s.source_record
    FROM housemix_local_programs p
    JOIN housemix_program_events e ON e.tenant_id = p.tenant_id AND e.program_id = p.id
    JOIN housemix_imported_program_sources s ON s.tenant_id = p.tenant_id AND s.id = p.id
    WHERE p.tenant_id = ${tenant.id}
  `;
  assert.equal(row.id, program);
  assert.equal(row.sequence, "1");
  assert.deepEqual(row.data.apresentadores_ids, [presenter, missingPresenter]);
  assert.equal(row.data.selo, `/__housemix_program_media/${mediaHash}`);
  assert.equal(row.source_record.selo, originalMedia);
  const [blob] = await db`SELECT content, mime FROM housemix_station_media WHERE tenant_id = ${tenant.id} AND sha256 = ${mediaHash}`;
  assert.deepEqual(blob, { content: Buffer.from("a"), mime: "image/png" });
  assert.equal(row.data.data_variavel, "2026-12-09");
  assert.ok(row.data.deleted_at);
  assert.equal(row.source_record.user_id, owner);
  assert.equal((await db`SELECT 1 FROM housemix_imported_presenters WHERE tenant_id = ${tenant.id}`).length, 1);
  await db`UPDATE public.programas SET nome = 'Changed synthetic source' WHERE id = ${program}`;
  await assert.rejects(run(true), /station_already_imported/);
  console.log("PASS: station preview, owner check, atomic import, exact IDs and idempotency");
} finally {
  await db.end({ timeout: 5 });
}
