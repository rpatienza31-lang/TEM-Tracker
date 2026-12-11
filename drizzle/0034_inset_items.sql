-- Customized INSET tasks placed on an editor's Project Schedule: client name,
-- custom points, instructions, reference files. Editor submits, admin approves,
-- and the points are credited to the editor's quota on approval.
CREATE TABLE IF NOT EXISTS inset_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignee_id uuid NOT NULL REFERENCES users(id),
  client_name text NOT NULL,
  points numeric(6,2) NOT NULL,
  notes text,
  instruction_file_url text,
  scheduled_for date NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  submitted_file_url text,
  submitted_at timestamptz,
  approved_at timestamptz,
  points_awarded numeric(6,2),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inset_items_assignee_idx ON inset_items (assignee_id, scheduled_for);
