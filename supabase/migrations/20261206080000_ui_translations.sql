-- App language: the interface text (menus, buttons, labels) in the 16 app languages.
-- The list of interface text lives with the app (prototype/uistrings.json, numbers as #); the
-- translate-ui function only translates text on that list, so the DeepL quota cannot be spent
-- on anything else. ui_translations is a shared cache: the first visitor in a language pays
-- the translation, everyone after reads it from here.
create table if not exists public.ui_translations (
  lang text not null,
  key text not null,
  text text not null,
  created_at timestamptz not null default now(),
  primary key (lang, key)
);
alter table public.ui_translations enable row level security;
drop policy if exists ui_translations_read on public.ui_translations;
create policy ui_translations_read on public.ui_translations for select using (true);
-- No insert, update or delete policies: only the translate-ui server function writes.
