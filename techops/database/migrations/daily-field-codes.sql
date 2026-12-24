ALTER TABLE tech_daily_field ADD COLUMN field_code TEXT;
-- Only match names when assigning an initial code. Renaming keeps the code.
CREATE TABLE IF NOT EXISTS tech_daily_field_alias (alias TEXT PRIMARY KEY, code TEXT NOT NULL);
INSERT OR IGNORE INTO tech_daily_field_alias(alias,code) VALUES
  ('소속부서','department'),
  ('분류','category'),
  ('제품','product'),
  ('업무구분','work_category'),
  ('작업내용','work_details'),
  ('진행중인 공정','process'),
  ('파트넘버','part_number'),
  ('랏넘버','lot_number'),
  ('수량','quantity'),
  ('양품 수량','good_quantity'),
  ('불량 수량','defect_quantity'),
  ('수율','yield_rate'),
  ('진행률','progress'),
  ('상태','status'),
  ('이슈/조치내용','issue_action'),
  ('다음 계획','next_plan'),
  ('비고','remark'),
  ('업무유형','work_type'),
  ('중분류','subcategory'),
  ('소분류','detail_category'),
  ('추가입력','additional_input'),
  ('LOTID','lot_id'),
  ('LOT Status','lot_status'),
  ('양품/불량 수량','combined_quantity'),
  ('이슈 및 조치내용','issue_action'),
  ('이슈·조치내용','issue_action'),
  ('양품','good_quantity'),
  ('불량','defect_quantity'),
  ('양품·불량 수량','combined_quantity'),
  ('부서','department'),
  ('Part','department'),
  ('Department','department'),
  ('Bộ phận','department'),
  ('Category','category'),
  ('Phân loại','category'),
  ('Product','product'),
  ('Sản phẩm','product'),
  ('Work Category','work_category'),
  ('Phân loại công việc','work_category'),
  ('Work Details','work_details'),
  ('Nội dung công việc','work_details'),
  ('Current Process','process'),
  ('Công đoạn đang thực hiện','process'),
  ('Part Number','part_number'),
  ('Part No','part_number'),
  ('Part No.','part_number'),
  ('P/N','part_number'),
  ('Mã linh kiện','part_number'),
  ('Lot Number','lot_number'),
  ('Số lot','lot_number'),
  ('Quantity','quantity'),
  ('Số lượng','quantity'),
  ('Good Quantity','good_quantity'),
  ('Số lượng đạt','good_quantity'),
  ('Defect Quantity','defect_quantity'),
  ('Số lượng lỗi','defect_quantity'),
  ('Yield','yield_rate'),
  ('Tỷ lệ đạt','yield_rate'),
  ('Progress','progress'),
  ('Tiến độ','progress'),
  ('Status','status'),
  ('Trạng thái','status'),
  ('Issue / Action','issue_action'),
  ('Sự cố / Biện pháp','issue_action'),
  ('Next Plan','next_plan'),
  ('Kế hoạch tiếp theo','next_plan'),
  ('Remark','remark'),
  ('Ghi chú','remark'),
  ('Work Type','work_type'),
  ('Loại công việc','work_type'),
  ('Subcategory','subcategory'),
  ('Phân loại phụ','subcategory'),
  ('Detail Category','detail_category'),
  ('Phân loại chi tiết','detail_category'),
  ('Additional Input','additional_input'),
  ('Thông tin bổ sung','additional_input');
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_field_code ON tech_daily_field(field_code);
CREATE TRIGGER IF NOT EXISTS daily_assign_field_code AFTER INSERT ON tech_daily_field
WHEN NEW.field_code IS NULL
BEGIN
  UPDATE tech_daily_field SET field_code = COALESCE((
    SELECT code FROM tech_daily_field_alias a WHERE a.alias=NEW.label
    AND NOT EXISTS (SELECT 1 FROM tech_daily_field f WHERE f.field_code=a.code)
  ), CASE WHEN EXISTS (SELECT 1 FROM tech_daily_field WHERE field_code='custom_' || NEW.id)
       THEN 'custom_' || lower(hex(randomblob(16))) ELSE 'custom_' || NEW.id END) WHERE id=NEW.id;
END;
WITH candidates AS (
  SELECT id, COALESCE(
    (SELECT code FROM tech_daily_field_alias WHERE alias=f.label),
    (SELECT code FROM tech_daily_field_alias WHERE alias=f.label_en),
    (SELECT code FROM tech_daily_field_alias WHERE alias=f.label_vi)
  ) AS code FROM tech_daily_field f
), ranked AS (
  SELECT id,code,ROW_NUMBER() OVER (PARTITION BY code ORDER BY id) AS seq FROM candidates
)
UPDATE tech_daily_field SET field_code=COALESCE(
  (SELECT code FROM ranked WHERE ranked.id=tech_daily_field.id AND seq=1),
  'custom_' || id
) WHERE field_code IS NULL;
