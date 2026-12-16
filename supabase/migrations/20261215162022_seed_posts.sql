-- SPEC 12 · seed_posts
-- Posts de demo del feed (mock de SPEC 06, ex app/data/feed.ts) recreados
-- con usuarios y niños reales de la base. Sin fotos y sin texto de
-- comentario fake. room_id null en todos.
-- El anuncio general queda SIN etiquetas (post_children vacío): lo ve todo el
-- staff de la guardería vía RLS, pero ningún padre; cuando la app publica
-- "Toda la guardería" etiqueta a todos los niños activos y ahí sí los padres
-- lo ven por sus hijos. La actividad y la comida van etiquetadas a Oliver
-- Atom (hijo activo del seed), así su madre lo ve.

insert into public.posts (id, author_id, room_id, type, title, body, published_at)
values
  -- Anuncio general del admin (mock: friday-park-trip, 07:50).
  (
    '7a120000-0000-4000-8000-000000000001',
    (select id from public.users where full_name = 'Diego Admin' limit 1),
    null,
    'announcement',
    null,
    'El viernes salimos al parque por la mañana. Recuerden mandar gorra y una botellita de agua.',
    current_date + time '07:50'
  ),
  -- Actividad del staff (mock: morning-tempera-painting, 09:40; nombre del
  -- niño adaptado al seed real: Oliver).
  (
    '7a120000-0000-4000-8000-000000000002',
    (select id from public.users where full_name = 'Lucía Staff' limit 1),
    null,
    'activity',
    null,
    'Pintamos con témperas esta mañana. Oliver eligió el azul para todo y se concentró un montón mezclando colores.',
    current_date + time '09:40'
  ),
  -- Comida del staff (texto nuevo en el tono del mock: no existía un post
  -- de comida en el feed de demo).
  (
    '7a120000-0000-4000-8000-000000000003',
    (select id from public.users where full_name = 'Lucía Staff' limit 1),
    null,
    'meal',
    null,
    'Hoy el almuerzo fue guiso de verduras y fruta de postre. Oliver se comió todo y pidió repetir.',
    current_date + time '12:30'
  )
on conflict (id) do nothing;

-- Etiquetas: actividad y comida a Oliver Atom. El anuncio sin etiquetas.
insert into public.post_children (post_id, child_id)
values
  (
    '7a120000-0000-4000-8000-000000000002'::uuid,
    (select id from public.children where full_name = 'Oliver Atom' limit 1)
  ),
  (
    '7a120000-0000-4000-8000-000000000003'::uuid,
    (select id from public.children where full_name = 'Oliver Atom' limit 1)
  )
on conflict do nothing;
