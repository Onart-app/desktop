-- The user's own order of workspaces: `position` now runs from the highest, as the order of projects and frames does, so one
-- rule places a block in all three. The flip keeps today's order, so nothing on screen moves: the lowest place (the first workspace, «Основний»)
-- becomes the highest and stays first, the last stays last. A new workspace takes the lowest place less one, so a position may be negative.
UPDATE workspaces SET position = (SELECT MAX(position) FROM workspaces) - position;
