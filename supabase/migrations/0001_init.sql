-- Schéma de « Pit ». Compatible Postgres 15+ (Supabase) et PGlite (simulation locale).
-- Les dates de leçon sont des dates locales belges (Europe/Brussels).

create table settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'
);

create table media (
  id int generated always as identity primary key,
  path text not null,
  mime text not null,
  size int not null,
  description text,                       -- écrite par l'IA à la réception d'une photo
  created_at timestamptz not null
);

-- Boîte à idées de l'admin et envies de Clémentine
create table ideas (
  id int generated always as identity primary key,
  author text not null check (author in ('admin','student')),
  category text not null default 'idee' check (category in ('idee','theme','mot','situation')),
  body text not null default '',
  media_id int references media(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null
);

create table remarks (
  id int generated always as identity primary key,
  body text not null,
  created_at timestamptz not null
);

create table words (
  id int generated always as identity primary key,
  nl text not null,
  fr text not null default '',
  used_at timestamptz,
  created_at timestamptz not null
);
create unique index words_nl on words (lower(nl));

create table weeks (
  id int generated always as identity primary key,
  start_date date not null unique,        -- toujours un lundi
  proposals jsonb not null default '[]',  -- 3 thèmes proposés
  theme text,
  idea_ids jsonb not null default '[]',
  angles jsonb not null default '[]',     -- [{date, title, focus}]
  status text not null default 'proposed' check (status in ('proposed','generating','ready')),
  created_at timestamptz not null
);

create table lessons (
  id int generated always as identity primary key,
  week_id int references weeks(id) on delete set null,
  date date not null,
  kind text not null default 'theme' check (kind in ('theme','review')),
  status text not null default 'draft' check (status in ('draft','approved','missed')),
  content jsonb not null,
  previous_content jsonb,                 -- pour annuler une correction de l'IA
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (date, kind)
);

-- Une séance = ce que Clémentine fait réellement un jour donné (contenu figé).
create table sessions (
  date date primary key,
  lesson_id int not null references lessons(id),
  items jsonb not null,                   -- [{exercise, errorId}]
  created_at timestamptz not null,
  completed_at timestamptz
);

create table attempts (
  id int generated always as identity primary key,
  session_date date not null references sessions(date) on delete cascade,
  idx int not null,
  exercise_id text not null,
  type text not null,
  focus text not null,
  answer jsonb not null,
  correct boolean not null,
  created_at timestamptz not null,
  unique (session_date, idx)
);

-- Répétition espacée : J+1, J+3, J+7 après l'erreur
create table errors (
  id int generated always as identity primary key,
  exercise_id text not null unique,
  exercise jsonb not null,
  stage int not null default 0,
  error_date date not null,
  due_date date not null,
  wrong_count int not null default 1,
  status text not null default 'active' check (status in ('active','resolved','reported'))
);
create index errors_due on errors (status, due_date);

create table reports (
  id int generated always as identity primary key,
  session_date date not null,
  exercise jsonb not null,
  comment text not null default '',
  handled boolean not null default false,
  created_at timestamptz not null
);

create table jobs (
  id int generated always as identity primary key,
  type text not null,
  payload jsonb not null default '{}',
  unique_key text unique,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts int not null default 0,
  run_after timestamptz not null,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null
);
create index jobs_ready on jobs (status, run_after);

-- Verrous « une seule fois » (message du jour, rappel, dimanche…) et anti-doublon des webhooks
create table once (
  key text primary key,
  created_at timestamptz not null
);

create table bot_state (
  chat_id bigint primary key,
  state jsonb not null
);

-- Sécurité : RLS active sans aucune règle = les clés publiques Supabase ne voient rien.
-- L'application passe uniquement par la connexion serveur.
alter table settings enable row level security;
alter table media enable row level security;
alter table ideas enable row level security;
alter table remarks enable row level security;
alter table words enable row level security;
alter table weeks enable row level security;
alter table lessons enable row level security;
alter table sessions enable row level security;
alter table attempts enable row level security;
alter table errors enable row level security;
alter table reports enable row level security;
alter table jobs enable row level security;
alter table once enable row level security;
alter table bot_state enable row level security;
