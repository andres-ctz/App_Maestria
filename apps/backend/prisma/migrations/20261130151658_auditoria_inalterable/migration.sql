-- La auditoría no se modifica ni se borra desde la aplicación (§16, D-037).
CREATE FUNCTION auditorias_inalterable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La auditoría no se puede modificar ni eliminar';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditorias_sin_cambios
  BEFORE UPDATE OR DELETE ON "auditorias"
  FOR EACH ROW EXECUTE FUNCTION auditorias_inalterable();
