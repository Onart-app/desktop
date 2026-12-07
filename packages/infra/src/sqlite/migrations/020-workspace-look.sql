-- A workspace's look: the icon and the colour the lead chose, by name (the lists live in contracts);
-- NULL reads as the defaults. Like every column of an existing table, nothing is rewritten.
ALTER TABLE workspaces ADD COLUMN icon TEXT;
ALTER TABLE workspaces ADD COLUMN color TEXT;
