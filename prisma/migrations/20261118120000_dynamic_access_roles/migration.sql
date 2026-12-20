CREATE TABLE "access_role" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" VARCHAR(50) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(500),
  "base_role" "Role" NOT NULL,
  "is_system" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "access_role_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "access_role_code_key" ON "access_role"("code");
CREATE INDEX "access_role_base_role_is_active_idx" ON "access_role"("base_role", "is_active");

CREATE TABLE "access_role_permission" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "access_role_id" UUID NOT NULL,
  "permission" "Permission" NOT NULL,
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "access_role_permission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "access_role_permission_access_role_id_permission_key"
  ON "access_role_permission"("access_role_id", "permission");
CREATE INDEX "access_role_permission_access_role_id_idx"
  ON "access_role_permission"("access_role_id");

ALTER TABLE "user" ADD COLUMN "access_role_id" UUID;

INSERT INTO "access_role" ("id", "code", "name", "description", "base_role", "is_system", "updated_at")
VALUES
  ('10000000-0000-4000-8000-000000000001', 'ADMIN', 'Administrador', 'Acceso administrativo completo.', 'ADMIN', true, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000002', 'COMERCIAL', 'Comercial', 'Permisos base del equipo comercial.', 'COMERCIAL', true, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000003', 'OPERACIONES', 'Operaciones', 'Permisos base del equipo de operaciones.', 'OPERACIONES', true, CURRENT_TIMESTAMP);

INSERT INTO "access_role_permission" ("access_role_id", "permission")
SELECT '10000000-0000-4000-8000-000000000001', permission
FROM unnest(enum_range(NULL::"Permission")) AS permissions(permission);

INSERT INTO "access_role_permission" ("access_role_id", "permission") VALUES
  ('10000000-0000-4000-8000-000000000002', 'QUOTATION_CREATE'),
  ('10000000-0000-4000-8000-000000000002', 'QUOTATION_VIEW'),
  ('10000000-0000-4000-8000-000000000002', 'QUOTATION_EDIT'),
  ('10000000-0000-4000-8000-000000000002', 'QUOTATION_CHANGE_STATE'),
  ('10000000-0000-4000-8000-000000000002', 'QUOTATION_VIEW_OPP'),
  ('10000000-0000-4000-8000-000000000002', 'MASTER_DATA_VIEW'),
  ('10000000-0000-4000-8000-000000000003', 'QUOTATION_VIEW'),
  ('10000000-0000-4000-8000-000000000003', 'QUOTATION_CREATE_DRAFT'),
  ('10000000-0000-4000-8000-000000000003', 'MASTER_DATA_VIEW');

UPDATE "user" AS u
SET "access_role_id" = r."id"
FROM "access_role" AS r
WHERE r."code" = u."role"::text;

ALTER TABLE "user" ALTER COLUMN "access_role_id" SET NOT NULL;

ALTER TABLE "user"
  ADD CONSTRAINT "user_access_role_id_fkey"
  FOREIGN KEY ("access_role_id") REFERENCES "access_role"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "user_access_role_id_is_active_idx" ON "user"("access_role_id", "is_active");

ALTER TABLE "access_role_permission"
  ADD CONSTRAINT "access_role_permission_access_role_id_fkey"
  FOREIGN KEY ("access_role_id") REFERENCES "access_role"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
