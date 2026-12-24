CREATE TABLE IF NOT EXISTS tech_activity (
 id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tech_trash (
 id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, update_id INTEGER, title TEXT NOT NULL,
 actor TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tech_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, update_id INTEGER NOT NULL,
 requester INTEGER REFERENCES techops_users(id) ON DELETE SET NULL, title TEXT NOT NULL, reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_report ON tech_requests(update_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS tech_leads (
 user_id INTEGER PRIMARY KEY REFERENCES techops_users(id) ON DELETE CASCADE, part TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tech_field_versions (
 id INTEGER PRIMARY KEY, field_id INTEGER, code TEXT, label TEXT, label_en TEXT, label_vi TEXT, input_type TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS track_field_changes BEFORE UPDATE ON tech_daily_field
WHEN OLD.label IS NOT NEW.label OR OLD.label_en IS NOT NEW.label_en OR OLD.label_vi IS NOT NEW.label_vi OR OLD.input_type IS NOT NEW.input_type
BEGIN
 INSERT INTO tech_field_versions(field_id,code,label,label_en,label_vi,input_type)
 VALUES (OLD.id,OLD.field_code,OLD.label,OLD.label_en,OLD.label_vi,OLD.input_type);
END;
DROP TRIGGER IF EXISTS daily_assign_field_code;
CREATE TRIGGER IF NOT EXISTS daily_assign_field_code AFTER INSERT ON tech_daily_field
WHEN NEW.field_code IS NULL
BEGIN
  UPDATE tech_daily_field SET field_code = COALESCE((
    SELECT code FROM tech_daily_field_alias a WHERE a.alias=NEW.label
    AND NOT EXISTS (SELECT 1 FROM tech_daily_field f WHERE f.field_code=a.code)
  ), 'custom_' || lower(hex(randomblob(16)))) WHERE id=NEW.id;
END;
CREATE TABLE IF NOT EXISTS tech_submissions (
 token TEXT PRIMARY KEY, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_report_latest ON tech_daily_update(item_id,report_date DESC,id DESC);
CREATE TRIGGER IF NOT EXISTS clear_lead AFTER UPDATE OF part,role ON techops_users
WHEN NEW.part IS NOT OLD.part OR NEW.role IS NOT OLD.role
BEGIN
 DELETE FROM tech_leads WHERE user_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS guard_open_item BEFORE INSERT ON tech_daily_update
WHEN NEW.id=-1 AND EXISTS(SELECT 1 FROM tech_daily_item WHERE id=NEW.item_id AND closed_at IS NOT NULL)
BEGIN
 SELECT RAISE(ABORT,'closed daily item');
END;
