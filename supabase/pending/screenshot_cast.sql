-- App Store screenshots only: three fictional members for the demo gym, so the gym chat,
-- "training now" count and leaderboard look like a real gym. Run AFTER seed_demo_account.sql
-- (it re-creates the gym). Delete them afterwards with screenshot_cast_cleanup.sql so no
-- fake accounts stay where real users can find them. They have no password and can't sign in.
-- Initial-letter avatars only: never use a real person's photo for these.
do $$
declare
  v_email text := 'REPLACE_WITH_DEMO_EMAIL';
  me uuid; gym uuid; chan uuid;
  maya uuid; jordan uuid; chris uuid;
  today date := (now() at time zone 'America/Chicago')::date;
  monday date := date_trunc('week', (now() at time zone 'America/Chicago')::date)::date;
  wk int; dow int; d date;
  c record;
begin
  select id into me from auth.users where lower(email) = lower(v_email);
  if me is null then raise exception 'No account with email %', v_email; end if;
  select id into gym from public.gyms where created_by = me and name = 'Ironleaf Strength Club';
  if gym is null then raise exception 'Run seed_demo_account.sql first'; end if;
  select id into chan from public.gym_channels where gym_id = gym order by created_at limit 1;

  -- The cast (fictional people).
  for c in select * from (values
      ('cast-maya@demo.joinliftd.com',   'maya.lifts',     'Maya Torres', 'Intermediate'),
      ('cast-jordan@demo.joinliftd.com', 'jordan_benches', 'Jordan Ellis', 'Advanced'),
      ('cast-chris@demo.joinliftd.com',  'chris.trains',   'Chris Nguyen', 'Beginner'),
      ('cast-sam@demo.joinliftd.com',    'sam.squats',     'Sam Patel', 'Intermediate'),
      ('cast-taylor@demo.joinliftd.com', 'taylor.runs',    'Taylor Brooks', 'Beginner'),
      ('cast-nina@demo.joinliftd.com',   'nina.pr',        'Nina Okafor', 'Intermediate')) v(email, username, name, skill)
  loop
    if not exists (select 1 from auth.users where email = c.email) then
      insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', c.email, '', now(),
              '{"provider":"email","providers":["email"]}',
              jsonb_build_object('username', c.username, 'name', c.name, 'skill', c.skill), now(), now());
    end if;
  end loop;
  select id into maya from auth.users where email = 'cast-maya@demo.joinliftd.com';
  select id into jordan from auth.users where email = 'cast-jordan@demo.joinliftd.com';
  select id into chris from auth.users where email = 'cast-chris@demo.joinliftd.com';
  update public.profiles set location = 'Austin, TX' where id in (maya, jordan, chris);

  insert into public.gym_members (gym_id, user_id) values (gym, maya), (gym, jordan), (gym, chris) on conflict do nothing;
  insert into public.gym_members (gym_id, user_id)
    select gym, id from auth.users where email in ('cast-sam@demo.joinliftd.com', 'cast-taylor@demo.joinliftd.com', 'cast-nina@demo.joinliftd.com')
    on conflict do nothing;

  -- The chat: people who met in the gym chat planning tonight's session.
  delete from public.messages where channel_id = chan;
  insert into public.messages (channel_id, user_id, content, created_at) values
    (chan, maya,   'Anyone training legs tonight? Looking for a squat buddy 🙋‍♀️', now() - interval '3 hours'),
    (chan, jordan, 'I''m down. 7:30?', now() - interval '2 hours 40 minutes'),
    (chan, me,     'Count me in. First time training with you guys 👋', now() - interval '2 hours 25 minutes'),
    (chan, maya,   'Yay! Meet by the squat racks 🏋️‍♀️', now() - interval '2 hours 10 minutes'),
    (chan, chris,  'Here early, saving a rack for you 💪', now() - interval '35 minutes'),
    (chan, maya,   'Walking in now. See you in 5!', now() - interval '6 minutes');

  -- Training right now: Maya and Chris (plus the demo account's own check-in from the seed).
  insert into public.gym_checkins (user_id, gym_id, muscle, checked_in_at) values
    (maya, gym, 'Legs', now() - interval '5 minutes'), (chris, gym, 'Legs', now() - interval '30 minutes')
    on conflict (user_id) do update set gym_id = excluded.gym_id, muscle = excluded.muscle, checked_in_at = excluded.checked_in_at;

  -- Four weeks of training so the leaderboard has volume, miles and streaks.
  delete from public.workout_entries where user_id in (maya, jordan, chris);
  for wk in 0..3 loop
    for dow in 0..4 loop
      d := monday - (3 - wk) * 7 + dow;
      continue when d > today;
      -- Maya: 5 days a week (the streak leader), moderate weights, some running.
      insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at) values
        (maya, d, case dow when 0 then 'Barbell Back Squat' when 1 then 'Barbell Hip Thrust' when 2 then 'Romanian Deadlift' when 3 then 'Leg Press' else 'Running Treadmill' end,
         case dow when 4 then 'Cardio' else 'Legs' end,
         case dow when 4 then jsonb_build_array(jsonb_build_object('miles', 3.1, 'minutes', 28))
                  else jsonb_build_array(jsonb_build_object('weight', 135 + wk * 5, 'reps', 8), jsonb_build_object('weight', 145 + wk * 5, 'reps', 6), jsonb_build_object('weight', 145 + wk * 5, 'reps', 6)) end,
         d + time '18:30');
      -- Jordan: 4 days a week, heavy (the volume leader).
      if dow <> 2 then
        insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at) values
          (jordan, d, case dow when 0 then 'Barbell Bench Press' when 1 then 'Conventional Deadlift' when 3 then 'Barbell Back Squat' else 'Barbell Overhead Press' end,
           case dow when 0 then 'Chest' when 1 then 'Back' when 3 then 'Legs' else 'Shoulders' end,
           jsonb_build_array(jsonb_build_object('weight', 225 + wk * 10, 'reps', 5), jsonb_build_object('weight', 245 + wk * 10, 'reps', 5), jsonb_build_object('weight', 255 + wk * 10, 'reps', 3), jsonb_build_object('weight', 225 + wk * 10, 'reps', 8)),
           d + time '19:30');
      end if;
      -- Chris: 3 days a week, newer lifter who runs (the miles leader).
      if dow in (0, 2, 4) then
        insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at) values
          (chris, d, 'Running Treadmill', 'Cardio', jsonb_build_array(jsonb_build_object('miles', 4 + wk * 0.5, 'minutes', 40)), d + time '17:45'),
          (chris, d, 'Dumbbell Bench Press', 'Chest', jsonb_build_array(jsonb_build_object('weight', 40, 'reps', 10), jsonb_build_object('weight', 45, 'reps', 8)), d + time '18:20');
      end if;
    end loop;
  end loop;

  -- Three quieter members who only log (they fill out the leaderboard).
  delete from public.workout_entries w using auth.users u where w.user_id = u.id
    and u.email in ('cast-sam@demo.joinliftd.com', 'cast-taylor@demo.joinliftd.com', 'cast-nina@demo.joinliftd.com');
  for d in select generate_series(monday - 21, today, interval '1 day')::date loop
    continue when extract(isodow from d) > 5;
    if extract(isodow from d) in (1, 3, 5) then  -- Sam: squats three days a week
      insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at)
      select id, d, 'Barbell Back Squat', 'Legs', jsonb_build_array(jsonb_build_object('weight', 205, 'reps', 5), jsonb_build_object('weight', 225, 'reps', 5), jsonb_build_object('weight', 225, 'reps', 5)), d + time '06:30'
      from auth.users where email = 'cast-sam@demo.joinliftd.com';
    end if;
    if extract(isodow from d) in (2, 4) then  -- Taylor: runs
      insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at)
      select id, d, 'Running Outdoor', 'Cardio', jsonb_build_array(jsonb_build_object('miles', 5.2, 'minutes', 48)), d + time '07:00'
      from auth.users where email = 'cast-taylor@demo.joinliftd.com';
    end if;
    -- Nina: five days a week
    insert into public.workout_entries (user_id, day, exercise, muscle_group, sets, logged_at)
    select id, d, 'Dumbbell Shoulder Press', 'Shoulders', jsonb_build_array(jsonb_build_object('weight', 35, 'reps', 10), jsonb_build_object('weight', 40, 'reps', 8), jsonb_build_object('weight', 40, 'reps', 8)), d + time '12:15'
    from auth.users where email = 'cast-nina@demo.joinliftd.com';
  end loop;
end $$;

-- Screenshot 4 ("Post your PRs"): a video PR post on top of the Feed, plus text PR/progress posts,
-- with likes and comments. Dated minutes ago so they sit above any real member's post (keep real users
-- out of the image). The video is the library deadlift clip, which shows only legs and the bar, so no
-- stock-video person is presented as a member. media_path stays null so nothing deletes the library file.
do $$
declare me uuid; maya uuid; jordan uuid; chris uuid; sam uuid; taylor uuid; nina uuid; p0 uuid; p1 uuid; p2 uuid;
begin
  select id into me from auth.users where lower(email) = lower('REPLACE_WITH_DEMO_EMAIL');
  select id into maya from auth.users where email = 'cast-maya@demo.joinliftd.com';
  select id into jordan from auth.users where email = 'cast-jordan@demo.joinliftd.com';
  select id into chris from auth.users where email = 'cast-chris@demo.joinliftd.com';
  select id into sam from auth.users where email = 'cast-sam@demo.joinliftd.com';
  select id into taylor from auth.users where email = 'cast-taylor@demo.joinliftd.com';
  select id into nina from auth.users where email = 'cast-nina@demo.joinliftd.com';
  insert into public.posts (user_id, content, muscle, has_video, media_type, media_url, created_at)
    select jordan, '🏆 New PR: Conventional Deadlift — 405 lbs × 1. Four plates finally 🎉', 'PR', true, 'video',
           'https://hzkoebfqglgcijibuuou.supabase.co/storage/v1/object/public/clips/' || c.video_path, now() - interval '4 minutes'
    from public.clips c where c.title like 'Deadlift: bar over your mid-foot%' returning id into p0;
  insert into public.posts (user_id, content, muscle, created_at) values
    (maya, '🏆 New PR: Barbell Back Squat — 185 lbs × 5. Thanks for the spot tonight @jordan_benches 🙌', 'PR', now() - interval '9 minutes') returning id into p1;
  insert into public.posts (user_id, content, muscle, created_at) values
    (nina, '12 weeks in 📈 Down 9 lbs and my deadlift is up 60. Logging every session actually works.', 'Content', now() - interval '22 minutes') returning id into p2;
  insert into public.likes (user_id, post_id) select u, p0 from unnest(array[maya, chris, sam, taylor, nina, me]) u;
  insert into public.likes (user_id, post_id) select u, p1 from unnest(array[jordan, chris, sam, taylor, nina, me]) u;
  insert into public.likes (user_id, post_id) select u, p2 from unnest(array[maya, jordan, sam, taylor]) u;
  insert into public.comments (user_id, post_id, content, created_at) values
    (maya, p0, 'FOUR PLATES 😱🔥', now() - interval '3 minutes'),
    (sam, p0, 'Lockout was clean', now() - interval '2 minutes'),
    (chris, p0, 'Beast 💪', now() - interval '1 minute'),
    (chris, p1, 'Let''s go Maya 🔥', now() - interval '6 minutes'),
    (sam, p1, 'Depth was perfect', now() - interval '5 minutes'),
    (maya, p2, 'So proud of you!! 🙌', now() - interval '18 minutes');
  insert into public.follows (follower_id, following_id) values (me, maya), (me, jordan) on conflict do nothing;
end $$;
-- In the app, scroll the Feed just enough to hide the Post button so the whole video card and its caption fit.
