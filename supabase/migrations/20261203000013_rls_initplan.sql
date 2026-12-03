-- Phase 8 load check: RLS policies called is_staff()/is_admin() once PER ROW (the proof queue scan with 30k proofs
-- spent ~420 ms on it). Wrapping the call in a scalar subquery makes Postgres evaluate it once per statement (InitPlan).
-- Same rule, same result, far fewer calls. Rewrites every policy in schema public that still calls the helpers directly.
do $$
declare p record; q text; w text; cmd text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public' and (qual ~ 'is_(staff|admin)\(\)' or with_check ~ 'is_(staff|admin)\(\)')
  loop
    q := regexp_replace(p.qual, '(public\.)?(is_(staff|admin)\(\))', '(select \2)', 'g');
    w := regexp_replace(p.with_check, '(public\.)?(is_(staff|admin)\(\))', '(select \2)', 'g');
    cmd := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if q is not null then cmd := cmd || ' using (' || q || ')'; end if;
    if w is not null then cmd := cmd || ' with check (' || w || ')'; end if;
    execute cmd;
  end loop;
end $$;
