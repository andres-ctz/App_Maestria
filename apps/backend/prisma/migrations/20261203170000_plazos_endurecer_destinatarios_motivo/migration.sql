-- Endurece las reglas de los plazos (revisión de la fase C, §10.4–§10.5).

-- El motivo de la resolución, si existe, tiene de 3 a 2000 caracteres (igual que el motivo de la solicitud).
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_motivo_resolucion" CHECK ("motivo_resolucion" IS NULL OR char_length("motivo_resolucion") BETWEEN 3 AND 2000);

-- Al crear un destinatario: la solicitud es «seleccionados», sigue pendiente (a una solicitud resuelta o cancelada no se le agregan
-- destinatarios) y la matrícula es de la convocatoria del curso de la actividad. Única excepción: la concesión directa, que nace
-- aprobada y se crea en la MISMA transacción; se reconoce porque `xmin` de su fila de solicitud es la transacción en curso
-- (`pg_current_xact_id()::xid`). Una fila aprobada por otra transacción nunca cumple esa condición.
CREATE OR REPLACE FUNCTION "destinatario_plazo_validar"() RETURNS trigger AS $$
DECLARE
  alc text;
  est text;
  dir boolean;
  propia boolean;
  conv_actividad text;
  conv_matricula text;
BEGIN
  SELECT s."alcance"::text, s."estado"::text, s."directa", (s.xmin = pg_current_xact_id()::xid) INTO alc, est, dir, propia
    FROM "solicitudes_plazo" s WHERE s."id" = NEW."solicitud_id";
  IF alc IS DISTINCT FROM 'seleccionados' THEN
    RAISE EXCEPTION 'Solo una solicitud para seleccionados tiene destinatarios.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NOT (est = 'pendiente' OR (dir AND est = 'aprobada' AND propia)) THEN
    RAISE EXCEPTION 'No se agregan destinatarios a una solicitud de plazo ya resuelta o cancelada.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NEW."matricula_id" IS NULL THEN RETURN NEW; END IF;
  SELECT c."convocatoria_id" INTO conv_actividad
    FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE ac."id" = NEW."actividad_id";
  SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
  IF conv_actividad IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
