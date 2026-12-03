-- Dev/bootstrap seed. Safe to re-run.
insert into queues (name) values ('Finance queue') on conflict (name) do nothing;

insert into settings (key, value) values ('retention_years', null) on conflict (key) do nothing;

insert into migration_steps (n, title, note, state) values
  (1, 'Meta business verification', 'Not started', 'todo'),
  (2, 'Choose provider', 'Not started', 'todo'),
  (3, 'Cut-over plan', 'Not started', 'todo'),
  (4, 'Migrate number', 'Not started', 'todo')
on conflict (n) do nothing;

-- Bootstrap the first admin: create the user in Supabase Auth (dashboard > Authentication > Users),
-- then run this with their email. Do NOT commit real emails here.
--   update profiles set role = 'admin', active = true
--   where user_id = (select id from auth.users where email = 'YOUR_EMAIL');
