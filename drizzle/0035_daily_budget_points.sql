-- Owner override of the point count used for each staffer's point-funded daily
-- budget (null = use the auto count of approved points in the period).
ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_budget_points numeric(8,2);
