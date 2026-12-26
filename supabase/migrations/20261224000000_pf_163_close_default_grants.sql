-- PF-163: remove table rights that nobody granted on purpose.
--
-- Local default privileges hand every new public table full rights to anon and authenticated. PF-153 revoked
-- them before granting; PF-152 and PF-154 did not. So anon held full rights on these four tables, and a
-- signed-in user could delete from quest_completions, which PF-152 describes as append-only. Row-level
-- security still kept every other owner's rows out of reach. This restores the grants those migrations list.
BEGIN;

REVOKE ALL ON public.quest_completions, public.goals, public.goal_contributions, public.goal_cost_items
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.quest_completions_id_seq FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON public.quest_completions TO authenticated;
GRANT UPDATE (seen_at) ON public.quest_completions TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.quest_completions_id_seq TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.goals, public.goal_contributions, public.goal_cost_items TO authenticated;

COMMIT;
