-- Separate Crash Course vs Full-Year Syllabus curriculums inside the single `curriculums` table.
-- Safe and idempotent; adds no entitlement columns on `profiles`.

alter table public.curriculums
  add column if not exists course_mode text not null default 'full_syllabus';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'curriculums_course_mode_check'
      and conrelid = 'public.curriculums'::regclass
  ) then
    alter table public.curriculums
      add constraint curriculums_course_mode_check
      check (course_mode in ('full_syllabus', 'crash_course'));
  end if;
end $$;

create index if not exists curriculums_course_mode_idx
  on public.curriculums (course_mode, class_level, board, is_published);
