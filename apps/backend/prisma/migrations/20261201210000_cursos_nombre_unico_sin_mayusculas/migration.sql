-- D-081: el nombre de módulos y asignaturas es único dentro del curso sin distinguir mayúsculas.
-- Se conserva el nombre de los índices; Prisma sigue traduciendo la violación a P2002.
DROP INDEX "modulos_curso_curso_id_nombre_key";
CREATE UNIQUE INDEX "modulos_curso_curso_id_nombre_key" ON "modulos_curso"("curso_id", lower("nombre"));

DROP INDEX "asignaturas_curso_id_nombre_key";
CREATE UNIQUE INDEX "asignaturas_curso_id_nombre_key" ON "asignaturas"("curso_id", lower("nombre"));
