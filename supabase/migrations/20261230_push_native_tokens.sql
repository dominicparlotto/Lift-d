-- Send pushes to people who only have the iPhone app (a row in native_push_tokens),
-- not just to people with a Web Push subscription. Edits the existing trigger function
-- in place so the Vault-backed secret header it already uses is kept as is.
do $$
declare
  def text := pg_get_functiondef('private.push_notification'::regproc);
  old_cond text := 'if exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id) then';
  new_cond text := 'if exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id)
     or exists (select 1 from public.native_push_tokens t where t.user_id = new.user_id) then';
begin
  if position(old_cond in def) = 0 then
    raise exception 'push_notification() no longer has the expected condition; update this migration';
  end if;
  execute replace(def, old_cond, new_cond);
end $$;
