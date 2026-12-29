-- =============================================================================
-- Migration 005: Analytical Views & Full-Text Search (FTS5)
-- Views: v_location_kpis, v_pipeline_summary, v_contact_360,
--        v_invoice_summary, v_agency_mrr_rollup
-- FTS5:  contacts_fts + AFTER INSERT / UPDATE / DELETE sync triggers
-- =============================================================================

-- 1. v_location_kpis: executive KPIs per sub-account location
CREATE VIEW IF NOT EXISTS v_location_kpis AS
SELECT
    l.id AS location_id,
    l.company_id,
    l.name AS location_name,
    COALESCE(cs.total_contacts, 0) AS total_contacts,
    COALESCE(os.total_opportunities, 0) AS total_opportunities,
    COALESCE(os.open_opportunities, 0) AS open_opportunities,
    COALESCE(os.won_opportunities, 0) AS won_opportunities,
    COALESCE(os.lost_opportunities, 0) AS lost_opportunities,
    COALESCE(os.open_pipeline_value, 0.0) AS open_pipeline_value,
    COALESCE(os.total_pipeline_value, 0.0) AS total_pipeline_value,
    COALESCE(os.won_revenue, 0.0) AS won_revenue,
    CASE
        WHEN COALESCE(os.total_opportunities, 0) > 0
            THEN ROUND(CAST(COALESCE(os.total_pipeline_value, 0.0) / os.total_opportunities AS NUMERIC), 2)
        ELSE 0.0
    END AS avg_deal_size,
    CASE
        WHEN (COALESCE(os.won_opportunities, 0) + COALESCE(os.lost_opportunities, 0)) > 0
            THEN ROUND(
                CAST(
                    CAST(COALESCE(os.won_opportunities, 0) AS REAL) /
                    (COALESCE(os.won_opportunities, 0) + COALESCE(os.lost_opportunities, 0))
                    AS NUMERIC
                ),
                4
            )
        ELSE 0.0
    END AS conversion_rate,
    COALESCE(inv.paid_invoice_revenue, 0.0) AS paid_invoice_revenue,
    COALESCE(ap.total_appointments, 0) AS total_appointments,
    COALESCE(cv.unread_conversations, 0) AS unread_conversations
FROM locations l
LEFT JOIN (
    SELECT location_id, COUNT(*) AS total_contacts
    FROM contacts
    GROUP BY location_id
) cs ON cs.location_id = l.id
LEFT JOIN (
    SELECT
        location_id,
        COUNT(*) AS total_opportunities,
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_opportunities,
        SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS won_opportunities,
        SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lost_opportunities,
        SUM(CASE WHEN status = 'open' THEN monetary_value ELSE 0.0 END) AS open_pipeline_value,
        SUM(monetary_value) AS total_pipeline_value,
        SUM(CASE WHEN status = 'won' THEN monetary_value ELSE 0.0 END) AS won_revenue
    FROM opportunities
    GROUP BY location_id
) os ON os.location_id = l.id
LEFT JOIN (
    SELECT
        location_id,
        SUM(CASE WHEN status = 'paid' THEN total ELSE amount_paid END) AS paid_invoice_revenue
    FROM invoices
    WHERE status IN ('paid', 'partially_paid')
    GROUP BY location_id
) inv ON inv.location_id = l.id
LEFT JOIN (
    SELECT location_id, COUNT(*) AS total_appointments
    FROM appointments
    GROUP BY location_id
) ap ON ap.location_id = l.id
LEFT JOIN (
    SELECT location_id, COUNT(*) AS unread_conversations
    FROM conversations
    WHERE unread_count > 0
    GROUP BY location_id
) cv ON cv.location_id = l.id;

-- 2. v_pipeline_summary: stage-level pipeline rollup
CREATE VIEW IF NOT EXISTS v_pipeline_summary AS
SELECT
    ps.location_id,
    ps.pipeline_id,
    p.name AS pipeline_name,
    ps.id AS stage_id,
    ps.name AS stage_name,
    ps.position AS stage_position,
    COUNT(o.id) AS opp_count,
    COALESCE(SUM(o.monetary_value), 0.0) AS total_value,
    SUM(CASE WHEN o.status = 'open' THEN 1 ELSE 0 END) AS open_count,
    COALESCE(SUM(CASE WHEN o.status = 'open' THEN o.monetary_value ELSE 0.0 END), 0.0) AS open_value
FROM pipeline_stages ps
INNER JOIN pipelines p ON p.id = ps.pipeline_id
LEFT JOIN opportunities o ON o.pipeline_stage_id = ps.id AND o.location_id = ps.location_id
GROUP BY ps.location_id, ps.pipeline_id, p.name, ps.id, ps.name, ps.position;

-- 3. v_contact_360: consolidated 360-degree view per contact
CREATE VIEW IF NOT EXISTS v_contact_360 AS
SELECT
    c.id AS contact_id,
    c.location_id,
    c.first_name,
    c.last_name,
    c.full_name,
    c.email,
    c.phone,
    c.company_name,
    c.source,
    c.contact_type,
    c.timezone,
    c.dnd,
    c.assigned_to,
    c.lead_score,
    c.created_at,
    c.updated_at,
    COALESCE(o.opp_count, 0) AS opp_count,
    COALESCE(o.total_opp_value, 0.0) AS total_opp_value,
    COALESCE(cv.conversation_count, 0) AS conversation_count,
    COALESCE(cv.unread_messages, 0) AS unread_messages,
    COALESCE(ap.appointment_count, 0) AS appointment_count,
    COALESCE(tk.task_count, 0) AS task_count,
    COALESCE(nt.note_count, 0) AS note_count,
    COALESCE(inv.invoice_paid_total, 0.0) AS invoice_paid_total,
    COALESCE(tg.tag_list, '') AS tag_list
FROM contacts c
LEFT JOIN (
    SELECT contact_id, COUNT(*) AS opp_count, SUM(monetary_value) AS total_opp_value
    FROM opportunities
    GROUP BY contact_id
) o ON o.contact_id = c.id
LEFT JOIN (
    SELECT contact_id, COUNT(*) AS conversation_count, SUM(unread_count) AS unread_messages
    FROM conversations
    GROUP BY contact_id
) cv ON cv.contact_id = c.id
LEFT JOIN (
    SELECT contact_id, COUNT(*) AS appointment_count
    FROM appointments
    GROUP BY contact_id
) ap ON ap.contact_id = c.id
LEFT JOIN (
    SELECT contact_id, COUNT(*) AS task_count
    FROM contact_tasks
    GROUP BY contact_id
) tk ON tk.contact_id = c.id
LEFT JOIN (
    SELECT contact_id, COUNT(*) AS note_count
    FROM contact_notes
    GROUP BY contact_id
) nt ON nt.contact_id = c.id
LEFT JOIN (
    SELECT
        contact_id,
        SUM(CASE WHEN status = 'paid' THEN total ELSE amount_paid END) AS invoice_paid_total
    FROM invoices
    WHERE status IN ('paid', 'partially_paid')
    GROUP BY contact_id
) inv ON inv.contact_id = c.id
LEFT JOIN (
    SELECT ct.contact_id, GROUP_CONCAT(t.name, ', ') AS tag_list
    FROM contact_tags ct
    INNER JOIN tags t ON t.id = ct.tag_id
    GROUP BY ct.contact_id
) tg ON tg.contact_id = c.id;

-- 4. v_invoice_summary: financial status buckets per location
CREATE VIEW IF NOT EXISTS v_invoice_summary AS
SELECT
    l.id AS location_id,
    COALESCE(SUM(CASE WHEN i.status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
    COALESCE(SUM(CASE WHEN i.status = 'draft' THEN i.total ELSE 0.0 END), 0.0) AS draft_total,
    COALESCE(SUM(CASE WHEN i.status IN ('due', 'sent', 'partially_paid') THEN 1 ELSE 0 END), 0) AS due_count,
    COALESCE(SUM(CASE WHEN i.status IN ('due', 'sent', 'partially_paid') THEN i.amount_due ELSE 0.0 END), 0.0) AS due_total,
    COALESCE(SUM(CASE WHEN i.status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_count,
    COALESCE(SUM(CASE WHEN i.status = 'paid' THEN i.total ELSE 0.0 END), 0.0) AS paid_total,
    COALESCE(SUM(CASE WHEN i.status = 'overdue' THEN 1 ELSE 0 END), 0) AS overdue_count,
    COALESCE(SUM(CASE WHEN i.status = 'overdue' THEN i.amount_due ELSE 0.0 END), 0.0) AS overdue_total
FROM locations l
LEFT JOIN invoices i ON i.location_id = l.id
GROUP BY l.id;

-- 5. v_agency_mrr_rollup: company & sub-account SaaS MRR and usage rollup
CREATE VIEW IF NOT EXISTS v_agency_mrr_rollup AS
SELECT
    l.company_id,
    l.id AS location_id,
    l.name AS location_name,
    COALESCE(sp.name, 'Unassigned') AS plan_name,
    COALESCE(sp.monthly_price, 0.0) AS monthly_price,
    COALESCE(cs.contact_count, 0) AS contact_count,
    COALESCE(os.opp_count, 0) AS opp_count,
    COALESCE(os.pipeline_value, 0.0) AS pipeline_value,
    COALESCE(ap.appointment_count, 0) AS appointment_count
FROM locations l
LEFT JOIN saas_plans sp ON sp.id = l.saas_plan_id
LEFT JOIN (
    SELECT location_id, COUNT(*) AS contact_count
    FROM contacts
    GROUP BY location_id
) cs ON cs.location_id = l.id
LEFT JOIN (
    SELECT location_id, COUNT(*) AS opp_count, SUM(monetary_value) AS pipeline_value
    FROM opportunities
    GROUP BY location_id
) os ON os.location_id = l.id
LEFT JOIN (
    SELECT location_id, COUNT(*) AS appointment_count
    FROM appointments
    GROUP BY location_id
) ap ON ap.location_id = l.id;

-- =============================================================================
-- Full-Text Search (SQLite FTS5) for contacts + sync triggers
-- =============================================================================
CREATE VIRTUAL TABLE IF NOT EXISTS contacts_fts USING fts5(
    contact_id,
    location_id,
    full_name,
    email,
    phone,
    company_name,
    source,
    tokenize = 'porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS trg_contacts_fts_insert
AFTER INSERT ON contacts
BEGIN
    INSERT INTO contacts_fts (contact_id, location_id, full_name, email, phone, company_name, source)
    VALUES (NEW.id, NEW.location_id, NEW.full_name, NEW.email, NEW.phone, NEW.company_name, NEW.source);
END;

CREATE TRIGGER IF NOT EXISTS trg_contacts_fts_delete
AFTER DELETE ON contacts
BEGIN
    DELETE FROM contacts_fts WHERE contact_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_contacts_fts_update
AFTER UPDATE OF id, location_id, full_name, email, phone, company_name, source ON contacts
BEGIN
    DELETE FROM contacts_fts WHERE contact_id = OLD.id;
    INSERT INTO contacts_fts (contact_id, location_id, full_name, email, phone, company_name, source)
    VALUES (NEW.id, NEW.location_id, NEW.full_name, NEW.email, NEW.phone, NEW.company_name, NEW.source);
END;
