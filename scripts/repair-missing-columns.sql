-- Ajoute les colonnes que des migrations « ALTER TABLE IF EXISTS » ont sautées
-- (table absente au moment où elles ont tourné, mais migration notée comme faite).
-- Symptôme : « column SchoolEntity.allowed_domains does not exist » et liste des écoles vide.
-- Sans risque : chaque instruction ne fait rien si la colonne existe déjà.
-- À coller dans l'éditeur SQL de Supabase. Même contenu que la migration
-- RepairSkippedColumns1792500000000, qui le refera au prochain démarrage de l'API.

BEGIN;

ALTER TABLE IF EXISTS school.schools
  ADD COLUMN IF NOT EXISTS allowed_domains jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE IF EXISTS school.school_invitations
  ADD COLUMN IF NOT EXISTS space_id uuid NULL;

ALTER TABLE IF EXISTS spaces.spaces
  ADD COLUMN IF NOT EXISTS langue varchar(8) NOT NULL DEFAULT 'fr';

ALTER TABLE IF EXISTS event.event_logs
  ADD COLUMN IF NOT EXISTS "sequence" bigint NULL,
  ADD COLUMN IF NOT EXISTS "previousHash" text NULL,
  ADD COLUMN IF NOT EXISTS "hash" text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_event_logs_sequence ON event.event_logs ("sequence");

COMMIT;

-- Vérification : doit lister les 6 colonnes.
SELECT table_schema, table_name, column_name
  FROM information_schema.columns
 WHERE (table_schema, table_name, column_name) IN (
   ('school', 'schools', 'allowed_domains'),
   ('school', 'school_invitations', 'space_id'),
   ('spaces', 'spaces', 'langue'),
   ('event', 'event_logs', 'sequence'),
   ('event', 'event_logs', 'previousHash'),
   ('event', 'event_logs', 'hash')
 )
 ORDER BY 1, 2, 3;
