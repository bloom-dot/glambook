-- MuaBook — droits de la clé serveur (service_role) sur les tables, 23 décembre 2026
-- Constat : SELECT, INSERT, UPDATE et DELETE manquent pour service_role sur toutes les tables.
-- Conséquence : e-mails, notifications et envoi des devis ne peuvent pas lire la base.
-- Ne donne aucun droit nouveau aux visiteurs (anon) ni aux comptes connectés (authenticated).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;
