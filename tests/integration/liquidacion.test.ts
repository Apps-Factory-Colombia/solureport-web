import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { Pool } from "pg";

/**
 * Pruebas de integración de la regla única de liquidación (Sección 9.1).
 *
 * Requisitos de ejecución (SIEMPRE contra una base de prueba, NUNCA producción):
 *   SOLUREPORT_TEST_DATABASE_URL="postgresql://.../prueba" \
 *   SOLUREPORT_TEST_BASE_URL="http://127.0.0.1:3000" \
 *   npm run test:integration
 */

const TEST_DB_URL = process.env.SOLUREPORT_TEST_DATABASE_URL || "";
const BASE_URL = (process.env.SOLUREPORT_TEST_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

function isProductionUrl(url: string): boolean {
  return /supabase\.co/i.test(url) && process.env.SOLUREPORT_ALLOW_SUPABASE_TEST !== "true";
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type ApiJson = Record<string, unknown>;

type PeriodSummaryTech = {
  tecnicoId: string;
  totalAprobado: number;
  descuentoValor: number;
  extraLider: number;
  total: number;
};

type PeriodSummaryResponse = {
  congelado: boolean;
  totals: { total: number; descuentoValor: number };
  technicians: PeriodSummaryTech[];
};

type ReportRowResponse = {
  tecnicoId: string;
  liquidacionEstado?: string;
  liquidacionValorGanado?: number;
};

type LiquidationItemResponse = {
  referenciaId?: string;
};

async function apiCall<T = ApiJson>(
  token: string,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<{ status: number; data?: T; error?: string }> {
  const response = await fetch(`${BASE_URL}/api/data`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "x-solureport-client": "mobile",
    },
    body: JSON.stringify({ action, payload }),
  });
  const body = (await response.json().catch(() => ({}))) as { data?: T; error?: string };
  return { status: response.status, data: body?.data, error: body?.error };
}

async function apiOk<T = ApiJson>(token: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const res = await apiCall<T>(token, action, payload);
  assert.equal(res.status, 200, `Esperaba HTTP 200 en ${action}, llegó ${res.status}: ${res.error || ""}`);
  return res.data as T;
}

const skipReason = !TEST_DB_URL
  ? "Define SOLUREPORT_TEST_DATABASE_URL (base de prueba) y SOLUREPORT_TEST_BASE_URL para ejecutar las pruebas de integración."
  : isProductionUrl(TEST_DB_URL)
    ? "Bloqueado por seguridad: nunca ejecutes pruebas de integración contra Supabase producción."
    : undefined;

describe("Integración de liquidación — regla única (20 casos)", { skip: skipReason }, () => {
  let pool: Pool;
  const runTag = `it_${Date.now()}_${randomBytes(3).toString("hex")}`;

  // Fixture IDs & tokens
  let adminId = "";
  let leaderId = "";
  let tech1Id = "";
  let tech2Id = "";
  let adminToken = "";
  let leaderToken = "";
  let tech1Token = "";
  let tech2Token = "";
  let groupId = "";
  let clientId = "";
  let sedeId = "";
  let catalogActivityId = "";
  let period1Id = "";
  let period2Id = "";

  // Tracked records for cleanup
  const createdActivityIds: string[] = [];
  const createdMaintenanceIds: string[] = [];
  const createdPeriodIds: string[] = [];

  // Isolated historical window well before operational data, yet <= today
  const P1_START = "2020-01-01";
  const P1_END = "2020-01-15";
  const P2_START = "2020-01-16";
  const P2_END = "2020-01-31";

  async function createSessionForUser(userId: string): Promise<string> {
    const rawToken = randomBytes(32).toString("base64url");
    await pool.query(
      `INSERT INTO public.sesiones_usuario (usuario_id, token_hash, dispositivo, expires_at)
       VALUES ($1, $2, 'integration-test', now() + INTERVAL '1 day')`,
      [userId, sha256(rawToken)],
    );
    return rawToken;
  }

  async function insertTestUser(role: string, suffix: string, extra?: { routes?: boolean }): Promise<string> {
    const { rows } = await pool.query(
      `INSERT INTO public.usuarios
         (username, nombre, apellido, cedula, email, rol, estado, password_hash, tiene_recorrido, routes_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, 'activo', 'scrypt$1$test$test', $7, $7)
       RETURNING id`,
      [
        `${runTag}_${suffix}`,
        `Test ${suffix}`,
        runTag,
        `${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        `${runTag}_${suffix}@test.local`,
        role,
        Boolean(extra?.routes),
      ],
    );
    return String(rows[0].id);
  }

  before(async () => {
    pool = new Pool({
      connectionString: TEST_DB_URL,
      ssl: process.env.SOLUREPORT_TEST_DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
    });

    // Verify API server is reachable
    const health = await fetch(`${BASE_URL}/api/health`).catch(() => null);
    assert.ok(health && health.ok, `El servidor local en ${BASE_URL} debe estar activo apuntando a la base de prueba.`);

    adminId = await insertTestUser("admin", "admin");
    leaderId = await insertTestUser("lider", "lider", { routes: true });
    tech1Id = await insertTestUser("tecnico", "tech1", { routes: true });
    tech2Id = await insertTestUser("tecnico", "tech2", { routes: true });

    adminToken = await createSessionForUser(adminId);
    leaderToken = await createSessionForUser(leaderId);
    tech1Token = await createSessionForUser(tech1Id);
    tech2Token = await createSessionForUser(tech2Id);

    const { rows: groupRows } = await pool.query(
      `INSERT INTO public.grupos_trabajo (nombre, lider_id, estado) VALUES ($1, $2, 'activo') RETURNING id`,
      [`Grupo ${runTag}`, leaderId],
    );
    groupId = String(groupRows[0].id);

    for (const memberId of [leaderId, tech1Id, tech2Id]) {
      await pool.query(
        `INSERT INTO public.grupo_miembros (grupo_id, usuario_id, fecha_inicio) VALUES ($1, $2, '2019-01-01')`,
        [groupId, memberId],
      );
      await pool.query(
        `INSERT INTO public.grupo_reportadores_actividad (grupo_id, usuario_id, fecha_inicio) VALUES ($1, $2, '2019-01-01')`,
        [groupId, memberId],
      );
    }

    const { rows: clientRows } = await pool.query(
      `INSERT INTO public.clientes (nombre, estado) VALUES ($1, 'activo') RETURNING id`,
      [`Cliente ${runTag}`],
    );
    clientId = String(clientRows[0].id);

    const { rows: sedeRows } = await pool.query(
      `INSERT INTO public.cliente_sedes (cliente_id, nombre, direccion, estado) VALUES ($1, $2, 'Calle 1', 'activo') RETURNING id`,
      [clientId, `Sede ${runTag}`],
    );
    sedeId = String(sedeRows[0].id);

    const { rows: catRows } = await pool.query(
      `INSERT INTO public.catalogo_actividades (codigo, nombre, descripcion, estado) VALUES ($1, $2, $2, 'activo') RETURNING id`,
      [`CAT-${runTag}`, `Actividad Catálogo ${runTag}`],
    );
    catalogActivityId = String(catRows[0].id);

    await pool.query(
      `INSERT INTO public.catalogo_actividad_precios (actividad_id, valor, fecha_inicio) VALUES ($1, 20000, '2019-01-01')`,
      [catalogActivityId],
    );

    // Create Period 1 (2020-01-01 .. 2020-01-15) via API
    const p1 = await apiOk(adminToken, "periods.create", {
      fechaInicio: P1_START,
      fechaFin: P1_END,
      estado: "abierto",
    });
    period1Id = String(p1.id);
    createdPeriodIds.push(period1Id);
  });

  after(async () => {
    if (!pool) return;
    try {
      const userIds = [adminId, leaderId, tech1Id, tech2Id].filter(Boolean);
      if (createdActivityIds.length) {
        await pool.query(
          `DELETE FROM public.lote_aprobacion_items
            WHERE aprobacion_id IN (SELECT id FROM public.actividades_operativas_aprobaciones WHERE actividad_id = ANY($1::uuid[]))`,
          [createdActivityIds],
        );
        await pool.query("DELETE FROM public.liquidacion_periodo_items WHERE actividad_id = ANY($1::uuid[])", [createdActivityIds]);
        await pool.query("DELETE FROM public.liquidacion_items WHERE actividad_id = ANY($1::uuid[])", [createdActivityIds]);
        await pool.query("DELETE FROM public.actividades_operativas_aprobaciones WHERE actividad_id = ANY($1::uuid[])", [createdActivityIds]);
        await pool.query("DELETE FROM public.actividades_operativas WHERE id = ANY($1::uuid[])", [createdActivityIds]);
      }
      if (createdMaintenanceIds.length) {
        await pool.query("DELETE FROM public.mantenimientos_programados_participantes WHERE mantenimiento_id = ANY($1::uuid[])", [createdMaintenanceIds]);
        await pool.query("DELETE FROM public.mantenimientos_programados WHERE id = ANY($1::uuid[])", [createdMaintenanceIds]);
      }
      if (createdPeriodIds.length) {
        await pool.query("DELETE FROM public.asistencia_descuentos WHERE periodo_id = ANY($1::uuid[])", [createdPeriodIds]);
        await pool.query("DELETE FROM public.acumulacion_lideres WHERE periodo_id = ANY($1::uuid[])", [createdPeriodIds]);
        await pool.query("DELETE FROM public.liquidacion_periodo_items WHERE periodo_id = ANY($1::uuid[])", [createdPeriodIds]);
        await pool.query("DELETE FROM public.liquidacion_items WHERE periodo_id = ANY($1::uuid[])", [createdPeriodIds]);
        await pool.query("DELETE FROM public.periodos_liquidacion WHERE id = ANY($1::uuid[])", [createdPeriodIds]);
      }
      if (userIds.length) {
        await pool.query("DELETE FROM public.asistencia_descuentos WHERE tecnico_id = ANY($1::uuid[])", [userIds]);
        await pool.query("DELETE FROM public.registros_asistencia WHERE usuario_id = ANY($1::uuid[])", [userIds]);
        await pool.query("DELETE FROM public.sesiones_usuario WHERE usuario_id = ANY($1::uuid[])", [userIds]);
      }
      if (catalogActivityId) {
        await pool.query("DELETE FROM public.catalogo_actividad_precios WHERE actividad_id = $1", [catalogActivityId]);
        await pool.query("DELETE FROM public.catalogo_actividades WHERE id = $1", [catalogActivityId]);
      }
      if (sedeId) await pool.query("DELETE FROM public.cliente_sedes WHERE id = $1", [sedeId]);
      if (clientId) await pool.query("DELETE FROM public.clientes WHERE id = $1", [clientId]);
      if (groupId) {
        await pool.query("DELETE FROM public.grupo_reportadores_actividad WHERE grupo_id = $1", [groupId]);
        await pool.query("DELETE FROM public.grupo_miembros WHERE grupo_id = $1", [groupId]);
        await pool.query("DELETE FROM public.grupos_trabajo WHERE id = $1", [groupId]);
      }
      if (userIds.length) {
        await pool.query("DELETE FROM public.usuarios WHERE id = ANY($1::uuid[])", [userIds]);
      }
    } finally {
      await pool.end();
    }
  });

  async function createScheduledMaintenance(date: string, cost: number): Promise<string> {
    const { rows } = await pool.query(
      `INSERT INTO public.mantenimientos_programados
         (cliente_id, sede_id, grupo_id, tecnico_principal_id, fecha_programada, estado, costo_tecnico_presupuestado, titulo)
       VALUES ($1, $2, $3, $4, $5, 'asignado', $6, $7)
       RETURNING id`,
      [clientId, sedeId, groupId, tech1Id, date, cost, `Mant ${runTag} ${randomUUID().slice(0, 6)}`],
    );
    const maintenanceId = String(rows[0].id);
    createdMaintenanceIds.push(maintenanceId);
    await pool.query(
      `INSERT INTO public.mantenimientos_programados_participantes
         (mantenimiento_id, usuario_id, rol_participacion, porcentaje, valor_ganado, estado)
       VALUES ($1, $2, 'principal', 50, $4, 'activo'),
              ($1, $3, 'acompanante', 50, $4, 'activo')`,
      [maintenanceId, tech1Id, tech2Id, Math.round((cost / 2) * 100) / 100],
    );
    return maintenanceId;
  }

  // Cases 16 & 17 first while period2 does NOT exist yet!
  test("16. periods.create con hueco falla indicando la fecha correcta", async () => {
    const res = await apiCall(adminToken, "periods.create", {
      fechaInicio: "2020-01-18",
      fechaFin: "2020-01-31",
      estado: "abierto",
    });
    assert.equal(res.status, 400);
    assert.match(res.error || "", /2020-01-16/);
  });

  test("17. periods.close sin período siguiente falla pidiendo crear el siguiente", async () => {
    const res = await apiCall(adminToken, "periods.close", { id: period1Id });
    assert.equal(res.status, 400);
    assert.match(res.error || "", /Crea primero el período siguiente/i);
  });

  test("Prepara período 2 contiguo para el resto de la suite", async () => {
    const p2 = await apiOk(adminToken, "periods.create", {
      fechaInicio: P2_START,
      fechaFin: P2_END,
      estado: "abierto",
    });
    period2Id = String(p2.id);
    createdPeriodIds.push(period2Id);
    assert.equal(p2.estado, "abierto");
  });

  let sharedGroupActivityId = "";
  let sharedParticipant1Id = "";

  test("1. Actividad grupal 50/50 de $20.000: aprobar la fila de un técnico aprueba a los 2", async () => {
    const created = await apiOk(tech1Token, "activities.create", {
      tipo: "actividad",
      claveIdempotencia: `${runTag}:case1`,
      clienteId: clientId,
      sedeId,
      grupoId: groupId,
      fechaOperacion: "2020-01-05",
      descripcion: `Case 1 ${runTag}`,
      catalogoActividadId: catalogActivityId,
      valorBase: 20000,
      valorAplicado: 20000,
      participantes: [
        { tecnicoId: tech1Id, porcentaje: 50 },
        { tecnicoId: tech2Id, porcentaje: 50 },
      ],
    });
    sharedGroupActivityId = String(created.activityId);
    createdActivityIds.push(sharedGroupActivityId);

    const { rows: parts } = await pool.query(
      "SELECT id FROM public.actividades_operativas_participantes WHERE actividad_id = $1 ORDER BY created_at",
      [sharedGroupActivityId],
    );
    assert.equal(parts.length, 2);
    sharedParticipant1Id = String(parts[0].id);

    await apiOk(leaderToken, "reports.approval", {
      id: `${sharedGroupActivityId}:${sharedParticipant1Id}`,
      estado: "aprobado",
    });

    const { rows: approvals } = await pool.query(
      "SELECT estado FROM public.actividades_operativas_aprobaciones WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.equal(approvals.length, 2);
    assert.ok(approvals.every((r) => r.estado === "aprobada"));

    const { rows: items } = await pool.query(
      "SELECT estado, valor_ganado::numeric::float8 AS valor_ganado FROM public.liquidacion_items WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((r) => r.estado === "aprobado" && r.valor_ganado === 10000));

    const { rows: acts } = await pool.query("SELECT estado FROM public.actividades_operativas WHERE id = $1", [sharedGroupActivityId]);
    assert.equal(acts[0].estado, "aprobada");
  });

  test("2. La misma actividad rechazada desde la fila de un técnico anula ambos ítems", async () => {
    await apiOk(leaderToken, "reports.approval", {
      id: `${sharedGroupActivityId}:${sharedParticipant1Id}`,
      estado: "rechazado",
    });

    const { rows: approvals } = await pool.query(
      "SELECT estado FROM public.actividades_operativas_aprobaciones WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.ok(approvals.every((r) => r.estado === "rechazada"));

    const { rows: items } = await pool.query(
      "SELECT estado FROM public.liquidacion_items WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((r) => r.estado === "anulado"));

    const summary = await apiOk<PeriodSummaryResponse>(adminToken, "liquidation.periodSummary", { periodoId: period1Id });
    const t1 = summary.technicians.find((t) => t.tecnicoId === tech1Id);
    const t2 = summary.technicians.find((t) => t.tecnicoId === tech2Id);
    assert.equal(t1?.totalAprobado || 0, 0);
    assert.equal(t2?.totalAprobado || 0, 0);
  });

  test("3. Aprobación enviada 2 veces en paralelo (Promise.all) sin error ni duplicados", async () => {
    const { rows: parts } = await pool.query(
      "SELECT id FROM public.actividades_operativas_participantes WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    const results = await Promise.all(
      parts.map((p) => apiOk(leaderToken, "reports.approval", { id: `${sharedGroupActivityId}:${p.id}`, estado: "aprobado" })),
    );
    assert.deepEqual(results, [true, true]);

    const { rows: items } = await pool.query(
      "SELECT id, estado FROM public.liquidacion_items WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.estado === "aprobado"));
  });

  let case4MaintenanceId = "";
  let case4ActivityId = "";

  test("4. Mantenimiento con 2 técnicos; entrega solo uno; admin aprueba -> ambos con ítem aprobado", async () => {
    case4MaintenanceId = await createScheduledMaintenance("2020-01-06", 20000);
    const sub = await apiOk(tech1Token, "maintenances.submitParticipant", {
      mantenimientoId: case4MaintenanceId,
      fechaEjecucion: "2020-01-06",
      actividades: "Entrega técnico 1",
    });
    case4ActivityId = String(sub.actividadId);
    createdActivityIds.push(case4ActivityId);

    await apiOk(adminToken, "reports.approval", { id: case4ActivityId, estado: "aprobado" });

    const { rows: items } = await pool.query(
      "SELECT periodo_id, estado, valor_ganado::numeric::float8 AS valor FROM public.liquidacion_items WHERE actividad_id = $1",
      [case4ActivityId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.periodo_id === period1Id && i.estado === "aprobado" && i.valor === 10000));
  });

  test("5. Caso 4 y después entrega el segundo técnico -> sigue aprobada sin ítems nuevos", async () => {
    await apiOk(tech2Token, "maintenances.submitParticipant", {
      mantenimientoId: case4MaintenanceId,
      fechaEjecucion: "2020-01-07",
      actividades: "Entrega técnico 2",
    });

    const { rows: approvals } = await pool.query(
      "SELECT estado FROM public.actividades_operativas_aprobaciones WHERE actividad_id = $1 AND participante_id IS NULL",
      [case4ActivityId],
    );
    assert.equal(approvals[0]?.estado, "aprobada");

    const { rows: acts } = await pool.query("SELECT estado FROM public.actividades_operativas WHERE id = $1", [case4ActivityId]);
    assert.equal(acts[0]?.estado, "aprobada");

    const { rows: items } = await pool.query(
      "SELECT id FROM public.liquidacion_items WHERE actividad_id = $1",
      [case4ActivityId],
    );
    assert.equal(items.length, 2);
  });

  test("6. Mantenimiento: entrega 1 en P1 y entrega 2 en P2 -> ambos ítems en P1, nada en P2", async () => {
    const maintId = await createScheduledMaintenance(P1_END, 24000);
    const sub1 = await apiOk(tech1Token, "maintenances.submitParticipant", {
      mantenimientoId: maintId,
      fechaEjecucion: P1_END,
      actividades: "Entrega P1",
    });
    const actId = String(sub1.actividadId);
    createdActivityIds.push(actId);

    await apiOk(tech2Token, "maintenances.submitParticipant", {
      mantenimientoId: maintId,
      fechaEjecucion: "2020-01-17",
      actividades: "Entrega P2",
    });

    const { rows: items } = await pool.query(
      "SELECT periodo_id FROM public.liquidacion_items WHERE actividad_id = $1",
      [actId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.periodo_id === period1Id));
  });

  test("7. Mantenimiento rechazado y luego reentregado -> aprobación vuelve a pendiente", async () => {
    const maintId = await createScheduledMaintenance("2020-01-08", 16000);
    const sub = await apiOk(tech1Token, "maintenances.submitParticipant", {
      mantenimientoId: maintId,
      fechaEjecucion: "2020-01-08",
      actividades: "Primera entrega",
    });
    const actId = String(sub.actividadId);
    createdActivityIds.push(actId);

    await apiOk(adminToken, "reports.approval", { id: actId, estado: "rechazado" });
    await apiOk(tech1Token, "maintenances.submitParticipant", {
      mantenimientoId: maintId,
      fechaEjecucion: "2020-01-08",
      actividades: "Reentrega corregida",
    });

    const { rows: approvals } = await pool.query(
      "SELECT estado FROM public.actividades_operativas_aprobaciones WHERE actividad_id = $1 AND participante_id IS NULL",
      [actId],
    );
    assert.equal(approvals[0]?.estado, "pendiente");
  });

  test("8. reports.delete de una actividad aprobada anula ítems y baja el total", async () => {
    const beforeSummary = await apiOk<PeriodSummaryResponse>(adminToken, "liquidation.periodSummary", { periodoId: period1Id });
    const t1Before = beforeSummary.technicians.find((t) => t.tecnicoId === tech1Id)?.totalAprobado || 0;

    await apiOk(adminToken, "reports.delete", { id: sharedGroupActivityId });

    const { rows: items } = await pool.query(
      "SELECT estado FROM public.liquidacion_items WHERE actividad_id = $1",
      [sharedGroupActivityId],
    );
    assert.ok(items.every((i) => i.estado === "anulado"));

    const afterSummary = await apiOk<PeriodSummaryResponse>(adminToken, "liquidation.periodSummary", { periodoId: period1Id });
    const t1After = afterSummary.technicians.find((t) => t.tecnicoId === tech1Id)?.totalAprobado || 0;
    assert.equal(t1After, t1Before - 10000);
  });

  test("10. Reparto por montos 15.000 / 10.000 de 25.000 -> porcentajes 60 / 40 e ítems 15.000 / 10.000", async () => {
    const created = await apiOk(tech1Token, "activities.create", {
      tipo: "visita_tecnica",
      claveIdempotencia: `${runTag}:case10`,
      clienteId: clientId,
      sedeId,
      grupoId: groupId,
      fechaOperacion: "2020-01-09",
      descripcion: `Case 10 ${runTag}`,
      valorBase: 25000,
      valorAplicado: 25000,
      participantes: [
        { tecnicoId: tech1Id, porcentaje: 50 },
        { tecnicoId: tech2Id, porcentaje: 50 },
      ],
    });
    const actId = String(created.activityId);
    createdActivityIds.push(actId);

    const { rows: parts } = await pool.query(
      "SELECT id FROM public.actividades_operativas_participantes WHERE actividad_id = $1 ORDER BY created_at",
      [actId],
    );

    await apiOk(adminToken, "reports.cost", {
      id: actId,
      costoActividad: 25000,
      participantOverrides: [
        { participantId: parts[0].id, amount: 15000 },
        { participantId: parts[1].id, amount: 10000 },
      ],
    });

    const { rows: updatedParts } = await pool.query(
      "SELECT id, porcentaje::numeric::float8 AS pct, valor_ganado::numeric::float8 AS valor FROM public.actividades_operativas_participantes WHERE actividad_id = $1 ORDER BY created_at",
      [actId],
    );
    assert.equal(updatedParts[0].pct, 60);
    assert.equal(updatedParts[1].pct, 40);
    assert.equal(updatedParts[0].valor, 15000);
    assert.equal(updatedParts[1].valor, 10000);

    const { rows: items } = await pool.query(
      "SELECT participante_id, valor_ganado_original::numeric::float8 AS bruto FROM public.liquidacion_items WHERE actividad_id = $1",
      [actId],
    );
    const byPart = new Map(items.map((i) => [String(i.participante_id), i.bruto]));
    assert.equal(byPart.get(String(parts[0].id)), 15000);
    assert.equal(byPart.get(String(parts[1].id)), 10000);
  });

  test("11. Cambiar costo de mantenimiento reportado de 0 a 25.000 actualiza valor_aplicado e ítems", async () => {
    const maintId = await createScheduledMaintenance("2020-01-10", 0);
    const sub = await apiOk(tech1Token, "maintenances.submitParticipant", {
      mantenimientoId: maintId,
      fechaEjecucion: "2020-01-10",
      actividades: "Mant costo 0",
    });
    const actId = String(sub.actividadId);
    createdActivityIds.push(actId);

    await apiOk(adminToken, "maintenances.update", {
      id: maintId,
      costoTecnicoTotal: 25000,
    });

    const { rows: acts } = await pool.query(
      "SELECT valor_aplicado::numeric::float8 AS valor FROM public.actividades_operativas WHERE id = $1",
      [actId],
    );
    assert.equal(acts[0].valor, 25000);

    const { rows: items } = await pool.query(
      "SELECT valor_ganado_original::numeric::float8 AS bruto FROM public.liquidacion_items WHERE actividad_id = $1",
      [actId],
    );
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.bruto === 12500));
  });

  test("12. activities.create con periodoId de otro período coloca el ítem en el período de la fecha", async () => {
    const created = await apiOk(tech1Token, "activities.create", {
      tipo: "visita_tecnica",
      claveIdempotencia: `${runTag}:case12`,
      clienteId: clientId,
      sedeId,
      grupoId: groupId,
      fechaOperacion: "2020-01-11",
      periodoId: period2Id, // período equivocado
      descripcion: `Case 12 ${runTag}`,
      valorBase: 10000,
      valorAplicado: 10000,
      participantes: [{ tecnicoId: tech1Id, porcentaje: 100 }],
    });
    const actId = String(created.activityId);
    createdActivityIds.push(actId);

    const { rows: items } = await pool.query(
      "SELECT periodo_id FROM public.liquidacion_items WHERE actividad_id = $1",
      [actId],
    );
    assert.equal(items.length, 1);
    assert.equal(items[0].periodo_id, period1Id);
  });

  test("13. Actividad con precio enviado distinto al catálogo usa el precio del catálogo", async () => {
    const created = await apiOk(tech1Token, "activities.create", {
      tipo: "actividad",
      claveIdempotencia: `${runTag}:case13`,
      clienteId: clientId,
      sedeId,
      grupoId: groupId,
      fechaOperacion: "2020-01-12",
      descripcion: `Case 13 ${runTag}`,
      catalogoActividadId: catalogActivityId,
      valorBase: 999999,
      valorAplicado: 999999,
      participantes: [{ tecnicoId: tech1Id, porcentaje: 100 }],
    });
    const actId = String(created.activityId);
    createdActivityIds.push(actId);

    const { rows: acts } = await pool.query(
      "SELECT valor_base::numeric::float8 AS base, valor_aplicado::numeric::float8 AS aplicado FROM public.actividades_operativas WHERE id = $1",
      [actId],
    );
    assert.equal(acts[0].base, 20000);
    assert.equal(acts[0].aplicado, 20000);
  });

  test("14. Técnico no puede llamar cleanup.execute ni reports.cost", async () => {
    const resCleanup = await apiCall(tech1Token, "cleanup.execute", {
      mode: "period",
      periodId: period1Id,
      modules: ["notificaciones"],
    });
    assert.equal(resCleanup.status, 400);
    assert.match(resCleanup.error || "", /permisos/i);

    const resCost = await apiCall(tech1Token, "reports.cost", {
      id: case4ActivityId,
      costoActividad: 50000,
    });
    assert.equal(resCost.status, 400);
    assert.match(resCost.error || "", /permisos/i);
  });

  test("15. Técnico llama liquidation.summary con el id de otro y recibe solo lo suyo", async () => {
    const ownSummary = await apiOk(tech1Token, "liquidation.summary", {
      periodoId: period1Id,
      usuarioId: tech1Id,
    });
    const spoofedSummary = await apiOk(tech1Token, "liquidation.summary", {
      periodoId: period1Id,
      usuarioId: tech2Id,
    });
    assert.equal(spoofedSummary.totalAPagar, ownSummary.totalAPagar);
    assert.equal(spoofedSummary.totalAprobadoGenerado, ownSummary.totalAprobadoGenerado);
  });

  let partialCarryRecorridoId = "";

  test("9, 18 y 19. Tardanza 30 %, cierre con foto exacta y traslado de pendiente sin duplicar al pagado", async () => {
    // 1) Registrar llegada con 30% de descuento para tech1 en P1
    await pool.query(
      `INSERT INTO public.registros_asistencia
         (usuario_id, fecha, hora_entrada_programada, hora_salida_programada, hora_entrada_real,
          estado_entrada, estado_salida, minutos_retraso, descuento_aplicado, porcentaje_descuento)
       VALUES ($1, '2020-01-06', '08:00', '17:00', '09:30', 'tarde', 'normal', 90, true, 30)
       ON CONFLICT (usuario_id, fecha) DO UPDATE SET descuento_aplicado = true, porcentaje_descuento = 30`,
      [tech1Id],
    );

    // 2) Crear recorrido con 2 participantes (50/50) y aprobar SOLO a tech1 (tech2 queda pendiente -> arrastre a P2)
    const rec = await apiOk(tech1Token, "activities.create", {
      tipo: "recorrido",
      claveIdempotencia: `${runTag}:case19`,
      grupoId: groupId,
      fechaOperacion: "2020-01-13",
      descripcion: `Recorrido parcial ${runTag}`,
      puntoPartida: "A",
      puntoLlegada: "B",
      tipoRecorrido: "normal",
      valorBase: 10000,
      valorAplicado: 10000,
      participantes: [
        { tecnicoId: tech1Id, porcentaje: 50 },
        { tecnicoId: tech2Id, porcentaje: 50 },
      ],
    });
    partialCarryRecorridoId = String(rec.activityId);
    createdActivityIds.push(partialCarryRecorridoId);

    const { rows: recParts } = await pool.query(
      "SELECT id, tecnico_id FROM public.actividades_operativas_participantes WHERE actividad_id = $1",
      [partialCarryRecorridoId],
    );
    const recTech1Part = recParts.find((p) => String(p.tecnico_id) === tech1Id);
    assert.ok(recTech1Part);
    await apiOk(leaderToken, "reports.approval", {
      id: `${partialCarryRecorridoId}:${recTech1Part.id}`,
      estado: "aprobado",
    });

    // Caso 9: comparar cálculo en vivo vs reports.list vs liquidation.summary antes del cierre
    const liveBeforeClose = await apiOk<PeriodSummaryResponse>(adminToken, "liquidation.periodSummary", { periodoId: period1Id });
    const reportsBeforeClose = await apiOk<ReportRowResponse[]>(adminToken, "reports.list", { periodoId: period1Id });
    const tech1Live = liveBeforeClose.technicians.find((t) => t.tecnicoId === tech1Id);
    assert.ok(tech1Live);
    assert.ok(tech1Live.descuentoValor > 0, "Debe reflejar el descuento del 30% en vivo");

    const tech1ApprovedReports = reportsBeforeClose.filter(
      (r) => r.tecnicoId === tech1Id && (r.liquidacionEstado === "aprobado" || r.liquidacionEstado === "pagado"),
    );
    const reportsNetSum = Math.round(
      tech1ApprovedReports.reduce((sum: number, r) => sum + Number(r.liquidacionValorGanado || 0), 0) * 100,
    ) / 100;
    assert.equal(reportsNetSum, tech1Live.totalAprobado, "reports.list debe dar exactamente el mismo neto que vivo");

    const mobileSummaryBefore = await apiOk<{ totalAprobadoGenerado: number }>(tech1Token, "liquidation.summary", { periodoId: period1Id });
    assert.equal(mobileSummaryBefore.totalAprobadoGenerado, tech1Live.totalAprobado);

    // Caso 18: cerrar P1 teniendo P2 creado -> foto debe ser idéntica al cálculo en vivo técnico por técnico
    const closedPeriod = await apiOk<{ estado: string }>(adminToken, "periods.close", { id: period1Id });
    assert.equal(closedPeriod.estado, "cerrado");

    const frozenAfterClose = await apiOk<PeriodSummaryResponse>(adminToken, "liquidation.periodSummary", { periodoId: period1Id });
    assert.equal(frozenAfterClose.congelado, true);
    assert.equal(frozenAfterClose.totals.total, liveBeforeClose.totals.total);
    assert.equal(frozenAfterClose.totals.descuentoValor, liveBeforeClose.totals.descuentoValor);

    for (const beforeTech of liveBeforeClose.technicians) {
      const afterTech = frozenAfterClose.technicians.find((t) => t.tecnicoId === beforeTech.tecnicoId);
      assert.ok(afterTech, `Falta técnico ${beforeTech.tecnicoId} en la foto congelada`);
      assert.equal(afterTech.totalAprobado, beforeTech.totalAprobado);
      assert.equal(afterTech.descuentoValor, beforeTech.descuentoValor);
      assert.equal(afterTech.extraLider, beforeTech.extraLider);
      assert.equal(afterTech.total, beforeTech.total);
    }

    // Caso 19: verificar en P2 que tech2 (pendiente) fue trasladado y tech1 (pagado en P1) NO aparece para esa actividad
    const p2Tech1Items = await apiOk<LiquidationItemResponse[]>(adminToken, "liquidation.items", { periodoId: period2Id, usuarioId: tech1Id });
    const p2Tech2Items = await apiOk<LiquidationItemResponse[]>(adminToken, "liquidation.items", { periodoId: period2Id, usuarioId: tech2Id });
    assert.equal(
      p2Tech1Items.some((item) => item.referenciaId === partialCarryRecorridoId),
      false,
      "El participante ya pagado en P1 no debe aparecer en P2",
    );
    assert.equal(
      p2Tech2Items.some((item) => item.referenciaId === partialCarryRecorridoId),
      true,
      "El participante pendiente debe haberse trasladado a P2",
    );
  });

  test("20. Mantenimiento en grupo sin líder: el técnico puede entregar sin rechazo del trigger de revisor", async () => {
    const { rows: noLeaderGroupRows } = await pool.query(
      `INSERT INTO public.grupos_trabajo (nombre, lider_id, estado) VALUES ($1, NULL, 'activo') RETURNING id`,
      [`Grupo Sin Lider ${runTag}`],
    );
    const noLeaderGroupId = String(noLeaderGroupRows[0].id);
    try {
      const { rows: maintRows } = await pool.query(
        `INSERT INTO public.mantenimientos_programados
           (cliente_id, sede_id, grupo_id, tecnico_principal_id, fecha_programada, estado, costo_tecnico_presupuestado, titulo)
         VALUES ($1, $2, $3, $4, '2020-01-20', 'asignado', 18000, $5)
         RETURNING id`,
        [clientId, sedeId, noLeaderGroupId, tech1Id, `Mant Sin Lider ${runTag}`],
      );
      const noLeaderMaintId = String(maintRows[0].id);
      createdMaintenanceIds.push(noLeaderMaintId);
      await pool.query(
        `INSERT INTO public.mantenimientos_programados_participantes
           (mantenimiento_id, usuario_id, rol_participacion, porcentaje, valor_ganado, estado)
         VALUES ($1, $2, 'principal', 100, 18000, 'activo')`,
        [noLeaderMaintId, tech1Id],
      );

      const sub = await apiOk<{ actividadId: string }>(tech1Token, "maintenances.submitParticipant", {
        mantenimientoId: noLeaderMaintId,
        fechaEjecucion: "2020-01-20",
        actividades: "Entrega en grupo sin líder",
      });
      const actId = String(sub.actividadId);
      createdActivityIds.push(actId);

      const { rows: approvals } = await pool.query(
        `SELECT ap.estado, u.rol AS reviewer_rol
           FROM public.actividades_operativas_aprobaciones ap
           JOIN public.usuarios u ON u.id = ap.revisor_id
          WHERE ap.actividad_id = $1 AND ap.participante_id IS NULL`,
        [actId],
      );
      assert.equal(approvals.length, 1);
      assert.equal(approvals[0].estado, "pendiente");
      assert.ok(["admin", "supervisor"].includes(approvals[0].reviewer_rol));
    } finally {
      await pool.query(
        "DELETE FROM public.actividades_operativas_aprobaciones WHERE actividad_id IN (SELECT id FROM public.actividades_operativas WHERE grupo_id = $1)",
        [noLeaderGroupId],
      );
      await pool.query(
        "DELETE FROM public.liquidacion_items WHERE actividad_id IN (SELECT id FROM public.actividades_operativas WHERE grupo_id = $1)",
        [noLeaderGroupId],
      );
      await pool.query("DELETE FROM public.actividades_operativas WHERE grupo_id = $1", [noLeaderGroupId]);
      await pool.query(
        "DELETE FROM public.mantenimientos_programados_participantes WHERE mantenimiento_id IN (SELECT id FROM public.mantenimientos_programados WHERE grupo_id = $1)",
        [noLeaderGroupId],
      );
      await pool.query("DELETE FROM public.mantenimientos_programados WHERE grupo_id = $1", [noLeaderGroupId]);
      await pool.query("DELETE FROM public.grupos_trabajo WHERE id = $1", [noLeaderGroupId]);
    }
  });
});
