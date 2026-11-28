-- SPEC 10: salas por defecto, solo en "Guarderia Sala Soles"
-- (decision del usuario; ahi viven los usuarios demo).
-- Nombres heredados del select hardcodeado de la SPEC 04.
insert into public.rooms (daycare_id, name)
select d.id, v.name
from (values ('Soles'), ('Lunas'), ('Estrellas')) as v(name)
cross join (
  select id from public.daycares where name = 'Guardería Sala Soles'
) d;
