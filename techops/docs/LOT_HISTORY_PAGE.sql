-- Oracle-style read-only query for IT review. Bind in order: lotId, lastObjectId.
-- First request: lastObjectId = FIRST. Next: OBJECT_ID of the 50th consumed row.
-- Read up to 51 rows. Row 51 is lookahead only. Do not consume it on this page.
-- Require unique OBJECT_ID, non-null EVENT_TMSTP/EVENT_SEQ and a valid cursor.
-- RELATED_LOT_CANDIDATE is unverified until checked against the original See LOT export.
WITH args AS (
  SELECT :lotId AS wanted, :lastObjectId AS cursor_id FROM dual
), page_rows AS (
  SELECT ordered.*
  FROM (
    SELECT h.LOT_ID, h.OBJECT_ID, h.EVENT_SEQ, h.EVENT_TMSTP,
           h.EVENT_NAME, h.CHIP_QTY, h.EVENT_CHIP_QTY, h.STEP_SEQ,
           h.EQP_ID, h.CUR_LINE_ID, h.EVENT_USER_ID, h.PROD_ID,
           h.CHG_ATTR_NAME, h.ORIGIN_ATTR_VALS, h.CHG_ATTR_VALS,
           h.EVENT_COMMENT, h.EVENT_COMMENT_VALS,
           h.PARENT_EVENT_OBJECT_ID, h.CHILD_EVENT_OBJECT_ID,
           h.LAST_EVENT_OBJECT_ID
    FROM args a
    JOIN MC_LOT_HIST h ON h.LOT_ID = a.wanted
    LEFT JOIN MC_LOT_HIST c ON c.OBJECT_ID = a.cursor_id AND c.LOT_ID = a.wanted
    WHERE a.cursor_id = 'FIRST'
       OR h.EVENT_TMSTP < c.EVENT_TMSTP
       OR (h.EVENT_TMSTP = c.EVENT_TMSTP AND h.EVENT_SEQ < c.EVENT_SEQ)
       OR (h.EVENT_TMSTP = c.EVENT_TMSTP AND h.EVENT_SEQ = c.EVENT_SEQ
           AND h.OBJECT_ID < c.OBJECT_ID)
    ORDER BY h.EVENT_TMSTP DESC, h.EVENT_SEQ DESC, h.OBJECT_ID DESC
  ) ordered
  WHERE ROWNUM <= 51
)
SELECT p.*, r.LOT_ID AS RELATED_LOT_CANDIDATE, r.EVENT_NAME AS RELATED_EVENT
FROM page_rows p
LEFT JOIN MC_LOT_HIST r
  ON p.EVENT_NAME IN ('Split', 'Merge')
 AND r.OBJECT_ID = COALESCE(p.CHILD_EVENT_OBJECT_ID, p.PARENT_EVENT_OBJECT_ID)
 AND r.LOT_ID <> p.LOT_ID
ORDER BY p.EVENT_TMSTP DESC, p.EVENT_SEQ DESC, p.OBJECT_ID DESC
