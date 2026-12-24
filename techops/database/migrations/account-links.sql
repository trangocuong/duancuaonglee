ALTER TABLE techops_users ADD COLUMN blocked_at TEXT;
ALTER TABLE tech_daily_item ADD COLUMN owner_user_id INTEGER REFERENCES techops_users(id) ON DELETE SET NULL;
ALTER TABLE tech_daily_item ADD COLUMN co_owner_user_id INTEGER REFERENCES techops_users(id) ON DELETE SET NULL;
-- Only link historical names with a single exact match. Preserve all name snapshots.
UPDATE tech_daily_item SET owner_user_id = (
  SELECT MIN(id) FROM techops_users WHERE display_name=tech_daily_item.owner HAVING COUNT(*)=1
) WHERE owner IS NOT NULL AND owner<>'' AND instr(owner, ',')=0 AND owner_user_id IS NULL;

CREATE TABLE IF NOT EXISTS tech_daily_item_fixed (
  item_id INTEGER NOT NULL REFERENCES tech_daily_item(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES tech_daily_field(id) ON DELETE CASCADE,
  value TEXT NOT NULL, value_en TEXT, value_vi TEXT,
  PRIMARY KEY(item_id,field_id)
);
