-- Customer's email address for a COT order, so finished files can be emailed to
-- them directly from the app.
ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS customer_email text;
