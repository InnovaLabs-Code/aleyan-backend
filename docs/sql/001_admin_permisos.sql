-- Documento: 001_admin_permisos.sql
-- Propósito: asegurar que el rol ADMIN tenga todos los permisos activos y
-- formalizar la unicidad case-insensitive del email en core.users.
-- ESTE ARCHIVO NO SE EJECUTA AUTOMÁTICAMENTE. Ejecutar solo en producción,
-- tras un backup verificado.

-- ---------------------------------------------------------------------------
-- 0) Detección previa de duplicados de email sin distinguir mayúsculas.
--    Si esta consulta devuelve filas, resolverlas ANTES de crear el índice.
-- ---------------------------------------------------------------------------
-- SELECT lower(email) AS email_normalizado, count(*) AS total
-- FROM core.users
-- GROUP BY lower(email)
-- HAVING count(*) > 1;

-- ---------------------------------------------------------------------------
-- 1) ADMIN recibe todos los permisos activos existentes (idempotente,
--    solo agrega filas faltantes y no borra asignaciones).
-- ---------------------------------------------------------------------------
INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM core.roles r
CROSS JOIN core.permissions p
WHERE r.code = 'ADMIN'
  AND p.is_active = true
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2) Unicidad de email sin distinguir mayúsculas.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON core.users (lower(email));
