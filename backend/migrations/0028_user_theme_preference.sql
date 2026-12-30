-- Theme preference: light, dark or system (follow the OS setting). A
-- per-user preference, not a role, so it lives on the user row next to
-- power_mode and follows the user across devices.
ALTER TABLE users
    ADD COLUMN theme_preference text NOT NULL DEFAULT 'system'
    CHECK (theme_preference IN ('light', 'dark', 'system'));
