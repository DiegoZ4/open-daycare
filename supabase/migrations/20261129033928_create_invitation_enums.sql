-- SPEC 11 · create_invitation_enums
-- Enums para el flujo de vinculación de padres (schema de referencia).
-- Convención: enums en inglés; etiquetas en español viven en la capa de UI.

create type public.relationship_type as enum ('father', 'mother', 'guardian');
create type public.invitation_status as enum ('pending', 'accepted', 'expired', 'cancelled');
