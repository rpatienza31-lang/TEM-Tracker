-- 0039: One-time cleanup — bulk-complete COT orders overdue by 10+ days.
--
-- Marks every non-cancelled, not-yet-sent deliverable whose ORDER deadline is at
-- least 10 days past (Manila date) as approved + sent/uploaded, so the order is
-- archived as Completed and drops out of the active list. Orders overdue 9 days or
-- fewer are left untouched.
--
-- No NEW quota points are awarded: items that were already approved keep their
-- points; never-approved items get no points (points_awarded stays null). This
-- only advances status and fills the approval/upload timestamps. It does NOT send
-- any email to customers — it only records the items as sent.
--
-- OPTIONAL — run this first to preview how many deliverables will be affected:
--   SELECT count(*)
--   FROM custom_order_items i
--   JOIN custom_orders o ON o.id = i.order_id
--   WHERE i.status NOT IN ('cancelled', 'uploaded')
--     AND o.deadline <= ((now() AT TIME ZONE 'Asia/Manila')::date - 10);

UPDATE custom_order_items AS i
SET status      = 'uploaded',
    approved_at = COALESCE(i.approved_at, now()),
    uploaded_at = COALESCE(i.uploaded_at, now()),
    updated_at  = now()
FROM custom_orders AS o
WHERE i.order_id = o.id
  AND i.status NOT IN ('cancelled', 'uploaded')
  AND o.deadline <= ((now() AT TIME ZONE 'Asia/Manila')::date - 10);
