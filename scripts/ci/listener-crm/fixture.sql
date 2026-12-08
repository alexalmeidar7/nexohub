-- Only a disposable CI database; never production.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean);
CREATE TABLE public.empresa_config(user_id uuid PRIMARY KEY);
CREATE TABLE public.user_settings(user_id uuid PRIMARY KEY,dashboard_items jsonb);
CREATE TABLE public.player_listener_profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid NOT NULL,radio_user_id uuid NOT NULL,nome text,email text,cpf text,whatsapp text,sexo text,data_nascimento date,cidade text,estado text,setor text,UNIQUE(auth_user_id,radio_user_id));
CREATE TABLE public.ouvintes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,nome text NOT NULL,email text,cpf text,telefone text,sexo text,data_nascimento date,cidade text,setor text,pontuacao numeric,origem_cadastro text NOT NULL,banido boolean NOT NULL DEFAULT false,created_at timestamptz DEFAULT now());
ALTER TABLE public.ouvintes ENABLE ROW LEVEL SECURITY;
CREATE PUBLICATION supabase_realtime;
INSERT INTO auth.users VALUES
 ('11111111-1111-4111-8111-111111111111','real@example.test',now(),false),
 ('22222222-2222-4222-8222-222222222222','pending@example.test',null,false),
 ('33333333-3333-4333-8333-333333333333','other@example.test',now(),false);
INSERT INTO public.empresa_config VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO public.ouvintes(user_id,nome,email,telefone,pontuacao,origem_cadastro) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Admin preserved','REAL@example.test','admin phone',80,'manual');
INSERT INTO public.player_listener_profiles(auth_user_id,radio_user_id,nome,email,cpf,whatsapp,cidade,estado) VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Real','spoof@example.test','123','456','City','GO'),
 ('11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Real','real@example.test','123','456','City','GO'),
 ('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Unverified','pending@example.test',null,null,null,null);
