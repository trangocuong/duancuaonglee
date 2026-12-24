
import worker from "../worker.js";

export async function testNewFeatures({ check, env, db, adminHeaders, viewerHeaders }) {
  const hasMaster = !!db.prepare("SELECT 1 FROM sqlite_master WHERE name='tech_master_table'").get();

  // 1. Test Master Data status change (Active vs Inactive)
  if (hasMaster) {
    const masterId = 1;
    const resInactive = await worker.fetch(new Request(`https://x/master/${masterId}/status`, {
      method: "POST",
      headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ is_active: "0" })
    }), env, {});
    check("toggle master status returns redirect", resInactive.status === 302);

    const tableInactive = db.prepare("SELECT is_active FROM tech_master_table WHERE id = ?").get(masterId);
    check("master table is_active set to 0", tableInactive?.is_active === 0);

    const resActive = await worker.fetch(new Request(`https://x/master/${masterId}/status`, {
      method: "POST",
      headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ is_active: "1" })
    }), env, {});
    check("toggle master status back returns redirect", resActive.status === 302);

    const tableActive = db.prepare("SELECT is_active FROM tech_master_table WHERE id = ?").get(masterId);
    check("master table is_active restored to 1", tableActive?.is_active === 1);
  }

  // 2. Test reordering master field options
  const opt901 = db.prepare("SELECT * FROM tech_daily_field_option WHERE id = 901").get();
  const opt902 = db.prepare("SELECT * FROM tech_daily_field_option WHERE id = 902").get();
  if (opt901 && opt902) {
    const resMove = await worker.fetch(new Request(`https://x/daily-fields/1/options/902/move`, {
      method: "POST",
      headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ direction: "up" })
    }), env, {});
    check("option move returns redirect", resMove.status === 302);

    const updated902 = db.prepare("SELECT sort_order FROM tech_daily_field_option WHERE id = 902").get();
    check("option 902 moved up to sort_order 10", updated902?.sort_order === 10);
  }

  // 3. Test Master Data CRUD operations
  if (hasMaster) {
    const masterId = 1;
    const resCreateRow = await worker.fetch(new Request(`https://x/master/${masterId}/rows/new`, {
      method: "POST",
      headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        col_density: "512GB",
        col_status: "ACTIVE"
      })
    }), env, {});
    check("master row create returns redirect", resCreateRow.status === 302);

    const row = db.prepare("SELECT * FROM tech_master_row WHERE table_id = ? ORDER BY id DESC LIMIT 1").get(masterId);
    check("master row inserted with key from is_key field", row?.row_key === "512GB");

    if (row) {
      const resUpdateRow = await worker.fetch(new Request(`https://x/master/${masterId}/rows/${row.id}/edit`, {
        method: "POST",
        headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          col_density: "1TB",
          col_status: "CHECK"
        })
      }), env, {});
      check("master row update returns redirect", resUpdateRow.status === 302);

      const updatedRow = db.prepare("SELECT * FROM tech_master_row WHERE id = ?").get(row.id);
      const data = JSON.parse(updatedRow?.data_json || "{}");
      check("master row data updated to 1TB and status CHECK", data.col_density === "1TB" && data.col_status === "CHECK");

      const resDelete = await worker.fetch(new Request(`https://x/master/${masterId}/rows/${row.id}/delete`, {
        method: "POST",
        headers: adminHeaders
      }), env, {});
      check("master row delete returns redirect", resDelete.status === 302);

      const deletedRow = db.prepare("SELECT * FROM tech_master_row WHERE id = ?").get(row.id);
      check("master row deleted from DB", deletedRow === undefined);
    }
  }

  // 4. Test regular member view & task creation modal
  if (viewerHeaders) {
    const resViewer = await worker.fetch(new Request("https://x/daily-reports", { headers: viewerHeaders }), env, {});
    const htmlViewer = await resViewer.text();
    check("non-admin has no link to admin entry list", !htmlViewer.includes('href="/daily-items"'));
    const directList = await worker.fetch(new Request("https://x/daily-items", {headers:viewerHeaders}),env,{});
    check("member direct list navigation returns to reports", directList.headers.get("location")==="/daily-reports");
    check("non-admin does not see /daily-fields in subtabs", !htmlViewer.includes('href="/daily-fields"'));
    check("daily-reports includes #create-item-dialog modal", htmlViewer.includes('id="create-item-dialog"'));
    check("daily-reports includes cascading select script", htmlViewer.includes('data-depends-on'));

    // Verify completed items are excluded from unreported and stale sections
    let statusF = db.prepare("SELECT id FROM tech_daily_field WHERE label IN ('상태', 'Status')").get();
    if (!statusF) {
      statusF = { id: Number(db.prepare("INSERT INTO tech_daily_field (label, input_type, sort_order, field_scope) VALUES ('상태', 'select', 99, 'update')").run().lastInsertRowid) };
    }
    const testCompletedItemId = Number(db.prepare("INSERT INTO tech_daily_item (part, category, title, owner) VALUES ('SSD', '평가', 'TEST_COMPLETED_TASK_123', 'Tester')").run().lastInsertRowid);
    const testUpdateId = Number(db.prepare("INSERT INTO tech_daily_update (item_id, report_date) VALUES (?, '2026-09-01')").run(testCompletedItemId).lastInsertRowid);
    db.prepare("INSERT INTO tech_daily_update_value (update_id, field_id, value) VALUES (?, ?, 'COMPLETED')").run(testUpdateId, statusF.id);

    const resCheckCompleted = await worker.fetch(new Request("https://x/daily-reports?date=2026-09-01", { headers: viewerHeaders }), env, {});
    const htmlCheckCompleted = await resCheckCompleted.text();

    const unreportedMatch = htmlCheckCompleted.match(/<summary>[^<]*(?:미보고|Mục chưa báo cáo)[^<]*<\/summary>([\s\S]*?)<\/details>/i);
    const staleMatch = htmlCheckCompleted.match(/<summary>[^<]*(?:정체|trì trệ)[^<]*<\/summary>([\s\S]*?)<\/details>/i);

    check("completed items are excluded from unreported and stale lists",
      (!unreportedMatch || !unreportedMatch[1].includes("TEST_COMPLETED_TASK_123")) &&
      (!staleMatch || !staleMatch[1].includes("TEST_COMPLETED_TASK_123"))
    );

    // Clean up test completed item
    db.prepare("DELETE FROM tech_daily_update_value WHERE update_id = ?").run(testUpdateId);
    db.prepare("DELETE FROM tech_daily_update WHERE id = ?").run(testUpdateId);
    db.prepare("DELETE FROM tech_daily_item WHERE id = ?").run(testCompletedItemId);
  }

  // 5. Test Card Designer & 2 Distinct Field Setting Sections
  {
    const resFields = await worker.fetch(new Request("https://x/daily-fields", { headers: adminHeaders }), env, {});
    const htmlFields = await resFields.text();
    check("daily-fields renders Section 1: Item Creation", htmlFields.includes('id="section-item"'));
    check("daily-fields renders Section 2: Progress Updates", htmlFields.includes('id="section-update"'));
    check("daily-fields renders Section 3: Card Designer", htmlFields.includes('id="card-designer"'));

    const anyField = db.prepare("SELECT id FROM tech_daily_field LIMIT 1").get();
    if (anyField) {
      const fdCard = new FormData();
      fdCard.append(`pos_${anyField.id}`, "highlight");
      const resCardSave = await worker.fetch(new Request("https://x/daily-fields/card-designer", {
        method: "POST",
        headers: adminHeaders,
        body: fdCard
      }), env, {});
      check("card-designer save returns redirect", resCardSave.status === 302 && resCardSave.headers.get("location")?.includes("cardSaved=1"));
      const updatedField = db.prepare("SELECT card_position FROM tech_daily_field WHERE id = ?").get(anyField.id);
      check("card-designer save updates field card_position to highlight", updatedField?.card_position === "highlight");
    }
  }

  // 6. Test Configurable Item Fields (Department and Category)
  {
    const deptField = db.prepare("SELECT * FROM tech_daily_field WHERE label IN ('소속부서', 'Bộ phận', 'Department')").get();
    const catField = db.prepare("SELECT * FROM tech_daily_field WHERE label IN ('분류', 'Phân loại', 'Category', '업무구분')").get();
    check("Department field exists in tech_daily_field with field_scope=item", deptField?.field_scope === "item" && deptField?.input_type === "select");
    check("Category field exists in tech_daily_field", catField && catField.input_type === "select");

    const deptOptions = deptField ? db.prepare("SELECT value FROM tech_daily_field_option WHERE field_id = ?").all(deptField.id) : [];
    check("Department has SSD and Module options", deptOptions.some(o => o.value === "SSD") && deptOptions.some(o => o.value === "Module"));

    db.exec("SAVEPOINT inheritance_fixture");
    const productField = db.prepare("SELECT * FROM tech_daily_field WHERE field_code='product'").get();
    check("Template preserves custom product configuration", !!productField);
    db.prepare("UPDATE tech_daily_field SET field_scope='item',depends_on_field_id=? WHERE id=?").run(deptField.id,productField.id);

    // 6. Test that subsequent updates do not inherit progress fields from the initial update
    const { attachFieldValues } = await import("../src/modules/daily/daily-helpers.js");
    const testItemId = Number(db.prepare("INSERT INTO tech_daily_item (part, category, title, owner) VALUES ('SSD', '평가', 'ITEM_INHERIT_TEST', 'Tester')").run().lastInsertRowid);
    const u1Id = Number(db.prepare("INSERT INTO tech_daily_update (item_id, report_date) VALUES (?, '2026-09-01')").run(testItemId).lastInsertRowid);
    const u2Id = Number(db.prepare("INSERT INTO tech_daily_update (item_id, report_date) VALUES (?, '2026-09-02')").run(testItemId).lastInsertRowid);

    const workField = db.prepare("SELECT id FROM tech_daily_field WHERE label IN ('작업내용', 'Work Details')").get();
    if (workField && productField) {
      // u1 has product (item-scope) and work details (update-scope)
      db.prepare("INSERT INTO tech_daily_update_value (update_id, field_id, value) VALUES (?, ?, 'Initial Work Details')").run(u1Id, workField.id);
      db.prepare("INSERT INTO tech_daily_update_value (update_id, field_id, value) VALUES (?, ?, 'SSD 1TB')").run(u1Id, productField.id);
      // u2 only has status
      const attached = await attachFieldValues(env, "vi", [{ id: u2Id, item_id: testItemId }]);
      const u2Values = attached[0].fieldValues || [];
      const hasWorkInU2 = u2Values.some(fv => fv.fieldId == workField.id || fv.key === "작업내용");
      const hasProductInU2 = u2Values.some(fv => fv.fieldId == productField.id || fv.key === "제품" || fv.key === "Product");
      check("subsequent update does not inherit progress field (작업내용)", !hasWorkInU2);
      check("subsequent update inherits item-level field (Product)", hasProductInU2);
    }

    db.exec("ROLLBACK TO inheritance_fixture; RELEASE inheritance_fixture");

    // 7. Test that any username or email is allowed for signup
    const { isAllowedSignupEmail } = await import("../src/utils/helpers.js");
    check("isAllowedSignupEmail accepts simple username", isAllowedSignupEmail("leanh"));
    check("isAllowedSignupEmail accepts username with numbers", isAllowedSignupEmail("cuong92"));
    check("isAllowedSignupEmail accepts gmail", isAllowedSignupEmail("user@gmail.com"));
    check("isAllowedSignupEmail accepts custom domain", isAllowedSignupEmail("user@mycompany.vn"));
    check("isAllowedSignupEmail rejects invalid email", !isAllowedSignupEmail("bad user name") && !isAllowedSignupEmail("a"));

    // 8. Test Admin quick user creation and department grouping
    const resQuickUser = await worker.fetch(new Request("https://x/admin/users/create", {
      method: "POST",
      headers: { ...adminHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        username: "ssd_engineer1",
        display_name: "Kỹ Sư SSD 1",
        password: "password123",
        part: "SSD",
        role: "member"
      })
    }), env, {});
    check("admin quick user creation redirects to /admin/users", resQuickUser.status === 302 && resQuickUser.headers.get("location")?.startsWith("/admin/users"));

    const createdUser = db.prepare("SELECT * FROM techops_users WHERE username = ?").get("ssd_engineer1");
    check("created user exists and is immediately verified", createdUser && createdUser.email_verified_at !== null);
    check("created user has SSD part assigned", createdUser?.part === "SSD");

    const resUsersSSD = await worker.fetch(new Request("https://x/admin/users?part=SSD", { headers: adminHeaders }), env, {});
    const textUsersSSD = await resUsersSSD.text();
    check("admin users SSD filter displays SSD badge and created user", textUsersSSD.includes("Kỹ Sư SSD 1") && textUsersSSD.includes("SSD"));

    // 9. Test daily update author tracking (author_id)
    const testAuthorItemId = Number(db.prepare("INSERT INTO tech_daily_item (part, category, title, owner) VALUES ('SSD', '평가', 'AUTHOR_TRACK_TEST', 'Kỹ Sư SSD 1')").run().lastInsertRowid);
    const uAuthorId = Number(db.prepare("INSERT INTO tech_daily_update (item_id, report_date, author_id) VALUES (?, '2026-09-01', ?)").run(testAuthorItemId, 1).lastInsertRowid);

    const updateRow = db.prepare(`
      SELECT u.id, u.author_id, u_author.display_name AS author_name, i.owner
      FROM tech_daily_update u
      JOIN tech_daily_item i ON i.id = u.item_id
      LEFT JOIN techops_users u_author ON u_author.id = u.author_id
      WHERE u.id = ?
    `).get(uAuthorId);
    check("daily update stores reporter author_id", updateRow?.author_id === 1);
    check("daily update joins reporter display_name", !!updateRow?.author_name);

    // Clean up test rows
    db.prepare("DELETE FROM tech_daily_update WHERE id = ?").run(uAuthorId);
    db.prepare("DELETE FROM tech_daily_item WHERE id = ?").run(testAuthorItemId);
    db.prepare("DELETE FROM techops_users WHERE username = ?").run("ssd_engineer1");

    // 10. Test Admin removal endpoint (/admin/users/:id/remove)
    const testAdmin2Id = Number(db.prepare("INSERT INTO techops_users (username, password_hash, password_salt, display_name, role, email_verified_at) VALUES ('admin_to_delete', 'h', 's', 'Admin to Delete', 'admin', datetime('now'))").run().lastInsertRowid);
    const resRemoveAdmin = await worker.fetch(new Request(`https://x/admin/users/${testAdmin2Id}/remove`, {
      method: "POST",
      headers: adminHeaders
    }), env, {});
    check("admin can delete another admin via remove endpoint", resRemoveAdmin.status === 302 && resRemoveAdmin.headers.get("location") === "/admin/users?result=deleted");
    check("admin user deleted from database", !db.prepare("SELECT id FROM techops_users WHERE id = ?").get(testAdmin2Id));

    const resRemoveSelf = await worker.fetch(new Request(`https://x/admin/users/1/remove`, {
      method: "POST",
      headers: adminHeaders
    }), env, {});
    check("admin cannot delete self via remove endpoint", resRemoveSelf.status === 302 && resRemoveSelf.headers.get("location") === "/admin/users?blocked=self");
  }
}
