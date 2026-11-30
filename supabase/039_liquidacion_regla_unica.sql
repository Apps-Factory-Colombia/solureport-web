BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1. Índices para las consultas nuevas (pertenencia por participante y aprobación por actividad).
CREATE INDEX IF NOT EXISTS liquidacion_items_actividad_participante_idx
  ON public.liquidacion_items (actividad_id, participante_id);
CREATE INDEX IF NOT EXISTS aprobaciones_actividad_estado_idx
  ON public.actividades_operativas_aprobaciones (actividad_id, estado);
CREATE INDEX IF NOT EXISTS registros_asistencia_usuario_fecha_desc_idx
  ON public.registros_asistencia (usuario_id, fecha) WHERE descuento_aplicado = true;

-- 2. Red de seguridad: un participante no puede tener dos ítems originales (no arrastre) en períodos abiertos.
--    Antes de crearlo, verificar que esta consulta devuelva 0 filas:
--    SELECT actividad_id, participante_id, COUNT(*) FROM public.liquidacion_items li
--      JOIN public.periodos_liquidacion p ON p.id = li.periodo_id AND p.estado = 'abierto'
--     WHERE NOT COALESCE(li.es_arrastre, false) GROUP BY 1,2 HAVING COUNT(*) > 1;
--    (Un índice parcial no puede depender del estado del período; por eso la regla vive en
--     ensureLiquidationItemsForActivity y aquí solo se deja el índice de búsqueda.)

COMMIT;
