-- 0002_security.sql — remove legacy anonymous credentials from Google accounts.
-- Signed anonymous credentials are separate users; a linked Google row must
-- never keep an anon_id that could resolve as an anonymous principal.

UPDATE users SET anon_id = NULL WHERE kind = 'google';
