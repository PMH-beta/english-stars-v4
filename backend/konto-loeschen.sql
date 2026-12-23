-- ─────────────────────────────────────────────
-- KONTO LÖSCHEN (23.12.2026) — verlangen Google Play und der App Store
-- ─────────────────────────────────────────────
-- Die App ruft konto_loeschen() auf. Gelöscht wird immer nur das Konto, das gerade
-- angemeldet ist: Die Funktion nimmt keine Kennung entgegen, sondern liest sie aus der
-- Anmeldung (auth.uid()). Profil, Sammlungen, Wortstände, Probetests und Freundschaften
-- hängen per ON DELETE CASCADE am Konto und gehen mit.
--
-- SECURITY DEFINER, weil ein Nutzer auth.users selbst nicht anfassen darf; leerer
-- search_path, damit niemand eigene Tabellen unterschieben kann. Ohne Dollar-Zeichen
-- geschrieben, damit das Einfügen im SQL Editor nichts zerlegt.
--
-- Einmal im Dashboard (SQL Editor) ausführen, alles zusammen.

-- 1) Erst nachsehen: hängen alle Tabellen mit ON DELETE CASCADE am Konto?
--    Jede Zeile muss in der Spalte „loeschregel“ CASCADE zeigen. Sonst nicht weitermachen.
select c.conrelid::regclass as tabelle, c.conname as name,
       case c.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL' else 'BLOCKIERT' end as loeschregel
from pg_constraint c
where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.connamespace = 'public'::regnamespace;

-- 2) Funktion anlegen
create or replace function public.konto_loeschen()
returns void
language sql
security definer
set search_path = ''
as 'delete from auth.users where id = (select auth.uid())';

-- 3) Nur angemeldete Nutzer dürfen sie aufrufen
revoke execute on function public.konto_loeschen() from public, anon;
grant execute on function public.konto_loeschen() to authenticated;
