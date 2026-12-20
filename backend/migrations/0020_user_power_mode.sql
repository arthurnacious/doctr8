-- Power mode: a per-user preference (not a role or permission) that only
-- changes how fast someone works in the frontend. Follows the user across
-- devices, so it lives on the user row rather than in browser storage.
ALTER TABLE users ADD COLUMN power_mode boolean NOT NULL DEFAULT false;
