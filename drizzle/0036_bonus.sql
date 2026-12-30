-- Bonus / added pay for a payout — added on top of pay (opposite of a cash
-- advance), e.g. change owed, or the owner repaying a debt to the staffer.
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_note text;
