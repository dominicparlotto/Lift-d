-- Removes the fictional screenshot members (and, by cascade, their messages, check-ins,
-- workouts and gym memberships). Run once the App Store screenshots are taken.
delete from auth.users where email in
  ('cast-maya@demo.joinliftd.com', 'cast-jordan@demo.joinliftd.com', 'cast-chris@demo.joinliftd.com',
   'cast-sam@demo.joinliftd.com', 'cast-taylor@demo.joinliftd.com', 'cast-nina@demo.joinliftd.com');
