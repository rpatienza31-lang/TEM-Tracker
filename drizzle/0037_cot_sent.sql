-- Track when a finished COT deliverable is actually sent/uploaded to the
-- customer, separately from approval (which awards points). An order is only
-- archived as "done" once every deliverable is sent.
ALTER TABLE custom_order_items ADD COLUMN IF NOT EXISTS uploaded_at timestamptz;
ALTER TABLE custom_order_items ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES users(id);

-- Older approved deliverables (>14 days) were surely already delivered under the
-- old rule, so mark them sent to keep them archived. Recently approved ones
-- (last 14 days) stay 'approved' so they surface in the new "For sending" list
-- for a one-time review — exactly the orders at risk of being approved but not
-- yet sent. Points are unaffected either way.
UPDATE custom_order_items
  SET status = 'uploaded', uploaded_at = COALESCE(approved_at, now())
  WHERE status = 'approved'
    AND (approved_at IS NULL OR approved_at < now() - interval '14 days');
