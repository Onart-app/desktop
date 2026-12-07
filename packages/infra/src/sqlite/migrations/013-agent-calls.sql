-- The agents' call log: one row per agent call, found by the id the caller sends in `x-onart-call`
-- (`channel:what:uuid`), so a `gen run --wait` that polls is one row. Never holds prompt text: who (the author's name),
-- what (the tool's action or the CLI command), through which door (`mcp` or `cli`), how many procedure calls, how it ended
-- (`ok` or an error code), for how long, and the turn it made. `seq` orders the rows and pages `agent.calls`. The studio keeps
-- the newest 2000 rows of the last 30 days and prunes on insert.
CREATE TABLE agent_calls (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('mcp', 'cli')),
  agent TEXT NOT NULL,
  action TEXT NOT NULL,
  procedures INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  turn_id TEXT
) STRICT;

CREATE INDEX agent_calls_by_start ON agent_calls (started_at);
