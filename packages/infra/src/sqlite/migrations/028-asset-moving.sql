-- The journal of a reference's move (the file moves before its row follows): the places the file goes between, as JSON
-- `{"from": <path>, "to": <path>}`, written before the file moves and cleared by the statement that writes the row's new place
-- (`reparent`), as a frame's `moving` mark is. NULL on every row not in a move. Additive, no rebuild.
ALTER TABLE assets ADD COLUMN moving TEXT;
