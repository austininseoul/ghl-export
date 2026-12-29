-- =============================================================================
-- ghl-export PostgreSQL 16 Schema (Generated Deterministically)
-- Generator: scripts/export-postgres-ddl.mjs
-- Sources:   src/sql/migrations/001..005
-- =============================================================================

-- Source: src/sql/migrations/001_core_tenancy_crm.sql
-- =============================================================================
-- Migration 001: Core Tenancy & CRM
-- Domains: Agency/Company tenancy, Sub-account locations, Users, Contacts,
--          CRM metadata, Custom fields/values/objects, Associations, Scoring.
-- PostgreSQL 16 DDL (converted deterministically from SQLite 3 source).
-- =============================================================================

-- 1. schema_migrations
CREATE TABLE IF NOT EXISTS schema_migrations (
    version         TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    checksum        TEXT,
    applied_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. companies
CREATE TABLE IF NOT EXISTS companies (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    slug            TEXT UNIQUE,
    domain          TEXT,
    email           TEXT,
    phone           TEXT,
    timezone        TEXT NOT NULL DEFAULT 'UTC',
    currency        TEXT NOT NULL DEFAULT 'USD',
    plan_tier       TEXT NOT NULL DEFAULT 'agency' CHECK (plan_tier IN ('starter', 'unlimited', 'pro', 'agency', 'enterprise', 'saas')),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trial', 'suspended', 'cancelled', 'archived')),
    logo_url        TEXT,
    website         TEXT,
    address_line1   TEXT,
    city            TEXT,
    state           TEXT,
    country         TEXT,
    postal_code     TEXT,
    settings_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. locations (sub-accounts)
CREATE TABLE IF NOT EXISTS locations (
    id              TEXT PRIMARY KEY,
    company_id      TEXT NOT NULL,
    name            TEXT NOT NULL,
    slug            TEXT,
    domain          TEXT,
    email           TEXT,
    phone           TEXT,
    website         TEXT,
    timezone        TEXT NOT NULL DEFAULT 'UTC',
    currency        TEXT NOT NULL DEFAULT 'USD',
    city            TEXT,
    state           TEXT,
    country         TEXT,
    address_line1   TEXT,
    postal_code     TEXT,
    saas_plan_id    TEXT,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended', 'pending', 'archived')),
    allow_duplicate_contact INTEGER NOT NULL DEFAULT 0 CHECK (allow_duplicate_contact IN (0, 1)),
    settings_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
);

-- 4. users
CREATE TABLE IF NOT EXISTS users (
    id              TEXT PRIMARY KEY,
    company_id      TEXT,
    location_id     TEXT,
    first_name      TEXT NOT NULL DEFAULT '',
    last_name       TEXT NOT NULL DEFAULT '',
    name            TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL,
    phone           TEXT NOT NULL DEFAULT '',
    role            TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('owner', 'agency_admin', 'admin', 'manager', 'user', 'staff', 'viewer')),
    account_type    TEXT NOT NULL DEFAULT 'account' CHECK (account_type IN ('agency', 'account')),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended', 'disabled', 'deleted')),
    avatar_url      TEXT,
    timezone        TEXT,
    permissions_json TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE SET NULL,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE SET NULL
);

-- 5. location_users
CREATE TABLE IF NOT EXISTS location_users (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    user_id         TEXT NOT NULL,
    role            TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('owner', 'agency_admin', 'admin', 'manager', 'user', 'staff', 'viewer')),
    is_primary      INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended', 'removed')),
    permissions_json TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, user_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

-- 6. businesses
CREATE TABLE IF NOT EXISTS businesses (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    email           TEXT,
    phone           TEXT,
    website         TEXT,
    address         TEXT,
    city            TEXT,
    state           TEXT,
    postal_code     TEXT,
    country         TEXT,
    description     TEXT,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 7. contacts
CREATE TABLE IF NOT EXISTS contacts (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    business_id     TEXT,
    first_name      TEXT NOT NULL DEFAULT '',
    last_name       TEXT NOT NULL DEFAULT '',
    full_name       TEXT NOT NULL DEFAULT '',
    company_name    TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    phone           TEXT NOT NULL DEFAULT '',
    source          TEXT NOT NULL DEFAULT 'GoHighLevel',
    contact_type    TEXT NOT NULL DEFAULT 'lead' CHECK (contact_type IN ('lead', 'customer', 'prospect', 'vendor', 'partner', 'other')),
    timezone        TEXT,
    dnd             INTEGER NOT NULL DEFAULT 0 CHECK (dnd IN (0, 1)),
    dnd_settings_json TEXT NOT NULL DEFAULT '{}',
    assigned_to     TEXT,
    address1        TEXT,
    city            TEXT,
    state           TEXT,
    country         TEXT,
    postal_code     TEXT,
    website         TEXT,
    date_of_birth   TEXT,
    lead_score      DOUBLE PRECISION NOT NULL DEFAULT 0,
    last_activity_at TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE SET NULL,
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
);

-- 8. tags
CREATE TABLE IF NOT EXISTS tags (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    category        TEXT,
    color           TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, name),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 9. contact_tags
CREATE TABLE IF NOT EXISTS contact_tags (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    tag_id          TEXT NOT NULL,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (contact_id, tag_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE
);

-- 10. contact_notes
CREATE TABLE IF NOT EXISTS contact_notes (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    user_id         TEXT,
    body            TEXT NOT NULL DEFAULT '',
    pinned          INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 11. contact_tasks
CREATE TABLE IF NOT EXISTS contact_tasks (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    assigned_to     TEXT,
    title           TEXT NOT NULL,
    body            TEXT NOT NULL DEFAULT '',
    due_date        TEXT NOT NULL,
    completed       INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    completed_at    TEXT,
    priority        TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
);

-- 12. contact_followers
CREATE TABLE IF NOT EXISTS contact_followers (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    user_id         TEXT NOT NULL,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (contact_id, user_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

-- 13. smart_lists
CREATE TABLE IF NOT EXISTS smart_lists (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    created_by      TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    filters_json    TEXT NOT NULL DEFAULT '[]',
    columns_json    TEXT NOT NULL DEFAULT '[]',
    sort_by         TEXT,
    sort_direction  TEXT NOT NULL DEFAULT 'desc' CHECK (sort_direction IN ('asc', 'desc')),
    is_shared       INTEGER NOT NULL DEFAULT 0 CHECK (is_shared IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 14. custom_fields
CREATE TABLE IF NOT EXISTS custom_fields (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    field_key       TEXT NOT NULL,
    model           TEXT NOT NULL DEFAULT 'contact' CHECK (model IN ('contact', 'opportunity', 'company', 'custom_object')),
    data_type       TEXT NOT NULL DEFAULT 'TEXT' CHECK (data_type IN (
                        'TEXT', 'LARGE_TEXT', 'NUMERICAL', 'PHONE', 'MONETORY', 'MONETARY',
                        'CHECKBOX', 'SINGLE_OPTIONS', 'MULTIPLE_OPTIONS', 'FLOAT', 'TIME',
                        'DATE', 'TEXTBOX_LIST', 'FILE_UPLOAD', 'SIGNATURE', 'RADIO'
                    )),
    placeholder     TEXT NOT NULL DEFAULT '',
    position        INTEGER NOT NULL DEFAULT 0,
    parent_id       TEXT,
    is_required     INTEGER NOT NULL DEFAULT 0 CHECK (is_required IN (0, 1)),
    picklist_options_json TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, model, field_key),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 15. contact_custom_field_values
CREATE TABLE IF NOT EXISTS contact_custom_field_values (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    custom_field_id TEXT NOT NULL,
    field_value     TEXT,
    value_json      TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (contact_id, custom_field_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (custom_field_id) REFERENCES custom_fields (id) ON DELETE CASCADE
);

-- 16. custom_values
CREATE TABLE IF NOT EXISTS custom_values (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    field_key       TEXT NOT NULL,
    value           TEXT NOT NULL DEFAULT '',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, field_key),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 17. custom_objects
CREATE TABLE IF NOT EXISTS custom_objects (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    object_key      TEXT NOT NULL,
    singular_label  TEXT NOT NULL,
    plural_label    TEXT NOT NULL,
    primary_display_property TEXT NOT NULL DEFAULT 'name',
    description     TEXT NOT NULL DEFAULT '',
    fields_json     TEXT NOT NULL DEFAULT '[]',
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, object_key),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 18. custom_object_records
CREATE TABLE IF NOT EXISTS custom_object_records (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    custom_object_id TEXT NOT NULL,
    owner_id        TEXT,
    display_name    TEXT NOT NULL DEFAULT '',
    properties_json TEXT NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (custom_object_id) REFERENCES custom_objects (id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 19. associations
CREATE TABLE IF NOT EXISTS associations (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    association_key TEXT NOT NULL,
    first_object_key TEXT NOT NULL,
    second_object_key TEXT NOT NULL,
    first_object_label TEXT NOT NULL DEFAULT '',
    second_object_label TEXT NOT NULL DEFAULT '',
    association_type TEXT NOT NULL DEFAULT 'USER_DEFINED' CHECK (association_type IN ('SYSTEM_DEFINED', 'USER_DEFINED')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, association_key),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 20. association_relations
CREATE TABLE IF NOT EXISTS association_relations (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    association_id  TEXT NOT NULL,
    first_record_id TEXT NOT NULL,
    second_record_id TEXT NOT NULL,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (association_id, first_record_id, second_record_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (association_id) REFERENCES associations (id) ON DELETE CASCADE
);

-- 21. scoring_profiles
CREATE TABLE IF NOT EXISTS scoring_profiles (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    target_object   TEXT NOT NULL DEFAULT 'contact' CHECK (target_object IN ('contact', 'opportunity', 'company')),
    rules_json      TEXT NOT NULL DEFAULT '[]',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 22. deleted_contacts
CREATE TABLE IF NOT EXISTS deleted_contacts (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    original_contact_id TEXT NOT NULL,
    deleted_by      TEXT,
    email           TEXT,
    phone           TEXT,
    full_name       TEXT,
    reason          TEXT,
    snapshot_json   TEXT NOT NULL DEFAULT '{}',
    deleted_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    restorable_until TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (deleted_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 23. bulk_actions
CREATE TABLE IF NOT EXISTS bulk_actions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    created_by      TEXT,
    action_type     TEXT NOT NULL CHECK (action_type IN ('import', 'export', 'tag_add', 'tag_remove', 'delete', 'email_blast', 'sms_blast', 'workflow_add', 'field_update')),
    status          TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'partial', 'failed', 'cancelled')),
    total_count     INTEGER NOT NULL DEFAULT 0,
    processed_count INTEGER NOT NULL DEFAULT 0,
    failed_count    INTEGER NOT NULL DEFAULT 0,
    started_at      TEXT,
    completed_at    TEXT,
    error_summary   TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- =============================================================================
-- Indexes for 001_core_tenancy_crm.sql (33 composite/secondary indexes)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_locations_company_status ON locations (company_id, status);
CREATE INDEX IF NOT EXISTS idx_locations_company_created ON locations (company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_locations_saas_plan ON locations (saas_plan_id);
CREATE INDEX IF NOT EXISTS idx_users_company_role ON users (company_id, role);
CREATE INDEX IF NOT EXISTS idx_users_location_email ON users (location_id, email);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_location_users_user_loc ON location_users (user_id, location_id);
CREATE INDEX IF NOT EXISTS idx_location_users_loc_role ON location_users (location_id, role, status);
CREATE INDEX IF NOT EXISTS idx_businesses_loc_name ON businesses (location_id, name);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_email ON contacts (location_id, email);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_phone ON contacts (location_id, phone);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_created ON contacts (location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_updated ON contacts (location_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_assigned ON contacts (location_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_source ON contacts (location_id, source);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_business ON contacts (location_id, business_id);
CREATE INDEX IF NOT EXISTS idx_contacts_loc_type_score ON contacts (location_id, contact_type, lead_score);
CREATE INDEX IF NOT EXISTS idx_tags_loc_name ON tags (location_id, name);
CREATE INDEX IF NOT EXISTS idx_contact_tags_loc_tag ON contact_tags (location_id, tag_id);
CREATE INDEX IF NOT EXISTS idx_contact_tags_contact ON contact_tags (contact_id);
CREATE INDEX IF NOT EXISTS idx_contact_notes_contact_created ON contact_notes (contact_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contact_notes_loc_user ON contact_notes (location_id, user_id);
CREATE INDEX IF NOT EXISTS idx_contact_tasks_contact_due ON contact_tasks (contact_id, completed, due_date);
CREATE INDEX IF NOT EXISTS idx_contact_tasks_loc_assigned_due ON contact_tasks (location_id, assigned_to, completed, due_date);
CREATE INDEX IF NOT EXISTS idx_contact_followers_contact ON contact_followers (contact_id);
CREATE INDEX IF NOT EXISTS idx_contact_followers_loc_user ON contact_followers (location_id, user_id);
CREATE INDEX IF NOT EXISTS idx_smart_lists_loc_created ON smart_lists (location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_custom_fields_loc_model_pos ON custom_fields (location_id, model, position);
CREATE INDEX IF NOT EXISTS idx_contact_cfv_loc_field ON contact_custom_field_values (location_id, custom_field_id);
CREATE INDEX IF NOT EXISTS idx_custom_object_records_loc_obj ON custom_object_records (location_id, custom_object_id, status);
CREATE INDEX IF NOT EXISTS idx_assoc_rel_loc_first ON association_relations (location_id, first_record_id);
CREATE INDEX IF NOT EXISTS idx_assoc_rel_loc_second ON association_relations (location_id, second_record_id);
CREATE INDEX IF NOT EXISTS idx_deleted_contacts_loc_deleted ON deleted_contacts (location_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_bulk_actions_loc_status ON bulk_actions (location_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_scoring_profiles_loc_active ON scoring_profiles (location_id, is_active);

-- Source: src/sql/migrations/002_pipelines_comms_calendars.sql
-- =============================================================================
-- Migration 002: Pipelines, Conversations, Phone & Calendars
-- Domains: Opportunities/Pipelines, Omnichannel Conversations & Messages,
--          Phone numbers & A2P, Calendars, Appointments, Meeting rooms.
-- PostgreSQL 16 DDL (converted deterministically from SQLite 3 source).
-- =============================================================================

-- 1. pipelines
CREATE TABLE IF NOT EXISTS pipelines (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    show_in_funnel  INTEGER NOT NULL DEFAULT 1 CHECK (show_in_funnel IN (0, 1)),
    show_in_pie_chart INTEGER NOT NULL DEFAULT 1 CHECK (show_in_pie_chart IN (0, 1)),
    position        INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 2. pipeline_stages
CREATE TABLE IF NOT EXISTS pipeline_stages (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    pipeline_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    position        INTEGER NOT NULL DEFAULT 0,
    show_in_funnel  INTEGER NOT NULL DEFAULT 1 CHECK (show_in_funnel IN (0, 1)),
    show_in_pie_chart INTEGER NOT NULL DEFAULT 1 CHECK (show_in_pie_chart IN (0, 1)),
    win_probability DOUBLE PRECISION,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (pipeline_id) REFERENCES pipelines (id) ON DELETE CASCADE
);

-- 3. opportunity_lost_reasons
CREATE TABLE IF NOT EXISTS opportunity_lost_reasons (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    position        INTEGER NOT NULL DEFAULT 0,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, name),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 4. opportunities
CREATE TABLE IF NOT EXISTS opportunities (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    pipeline_id     TEXT NOT NULL,
    pipeline_stage_id TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    assigned_to     TEXT,
    lost_reason_id  TEXT,
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost', 'abandoned')),
    monetary_value  DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    source          TEXT NOT NULL DEFAULT 'GoHighLevel',
    last_status_change_at TEXT,
    last_stage_change_at  TEXT,
    closed_at       TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (pipeline_id) REFERENCES pipelines (id) ON DELETE CASCADE,
    FOREIGN KEY (pipeline_stage_id) REFERENCES pipeline_stages (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL,
    FOREIGN KEY (lost_reason_id) REFERENCES opportunity_lost_reasons (id) ON DELETE SET NULL
);

-- 5. conversations
CREATE TABLE IF NOT EXISTS conversations (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    assigned_to     TEXT,
    conversation_type TEXT NOT NULL DEFAULT 'TYPE_SMS' CHECK (conversation_type IN (
                        'TYPE_SMS', 'TYPE_EMAIL', 'TYPE_CALL', 'TYPE_WHATSAPP',
                        'TYPE_FACEBOOK', 'TYPE_INSTAGRAM', 'TYPE_LIVE_CHAT',
                        'TYPE_WEBCHAT', 'TYPE_GMB', 'TYPE_CUSTOM', 'TYPE_PHONE'
                    )),
    status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'snoozed', 'archived', 'unread', 'read', 'starred')),
    starred         INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1)),
    unread_count    INTEGER NOT NULL DEFAULT 0,
    last_message_body TEXT NOT NULL DEFAULT '',
    last_message_type TEXT NOT NULL DEFAULT 'TYPE_SMS',
    last_message_direction TEXT CHECK (last_message_direction IS NULL OR last_message_direction IN ('inbound', 'outbound')),
    last_message_date TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
);

-- 6. messages
CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    user_id         TEXT,
    numeric_type    INTEGER NOT NULL DEFAULT 2,
    message_type    TEXT NOT NULL DEFAULT 'TYPE_SMS' CHECK (message_type IN (
                        'TYPE_SMS', 'TYPE_EMAIL', 'TYPE_CALL', 'TYPE_WHATSAPP',
                        'TYPE_FACEBOOK', 'TYPE_INSTAGRAM', 'TYPE_LIVE_CHAT',
                        'TYPE_WEBCHAT', 'TYPE_GMB', 'TYPE_INTERNAL_COMMENT',
                        'TYPE_ACTIVITY_CONTACT', 'TYPE_ACTIVITY_OPPORTUNITY',
                        'TYPE_ACTIVITY_APPOINTMENT', 'TYPE_VOICEMAIL',
                        'TYPE_CUSTOM_SMS', 'TYPE_CUSTOM_EMAIL', 'TYPE_REVIEW',
                        'TYPE_IG', 'TYPE_FB'
                    )),
    direction       TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    status          TEXT NOT NULL DEFAULT 'delivered' CHECK (status IN (
                        'pending', 'queued', 'sent', 'delivered', 'read', 'failed',
                        'undelivered', 'completed', 'no-answer', 'busy', 'canceled',
                        'voicemail', 'ringing', 'in-progress'
                    )),
    content_type    TEXT NOT NULL DEFAULT 'text/plain',
    subject         TEXT,
    email_from      TEXT,
    email_to        TEXT,
    body            TEXT NOT NULL DEFAULT '',
    html_body       TEXT,
    call_duration   INTEGER,
    call_status     TEXT,
    recording_url   TEXT,
    transcript_json TEXT,
    attachments_json TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 7. conv_snippets
CREATE TABLE IF NOT EXISTS conv_snippets (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    channel_type    TEXT NOT NULL DEFAULT 'sms' CHECK (channel_type IN ('sms', 'email', 'whatsapp', 'chat', 'all')),
    subject         TEXT,
    body            TEXT NOT NULL DEFAULT '',
    folder_name     TEXT,
    attachments_json TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 8. conv_trigger_links
CREATE TABLE IF NOT EXISTS conv_trigger_links (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    redirect_url    TEXT NOT NULL,
    short_code      TEXT,
    click_count     INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 9. conv_manual_actions
CREATE TABLE IF NOT EXISTS conv_manual_actions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    assigned_to     TEXT,
    action_type     TEXT NOT NULL CHECK (action_type IN ('sms', 'call', 'email', 'voicemail', 'manual')),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped', 'failed')),
    title           TEXT NOT NULL DEFAULT '',
    body            TEXT NOT NULL DEFAULT '',
    due_at          TEXT,
    completed_at    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
);

-- 10. conv_chat_widgets
CREATE TABLE IF NOT EXISTS conv_chat_widgets (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    chat_type       TEXT NOT NULL DEFAULT 'sms' CHECK (chat_type IN ('sms', 'live_chat', 'email', 'whatsapp', 'all_in_one')),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'draft')),
    primary_color   TEXT NOT NULL DEFAULT '#188bf6',
    greeting_message TEXT NOT NULL DEFAULT '',
    domains_json    TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 11. phone_number_pools
CREATE TABLE IF NOT EXISTS phone_number_pools (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    pool_type       TEXT NOT NULL DEFAULT 'website_call_tracking' CHECK (pool_type IN ('website_call_tracking', 'campaign_pool', 'outbound_pool')),
    swap_target     TEXT,
    forwarding_number TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 12. phone_numbers
CREATE TABLE IF NOT EXISTS phone_numbers (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    pool_id         TEXT,
    assigned_user_id TEXT,
    phone_number    TEXT NOT NULL,
    friendly_name   TEXT NOT NULL DEFAULT '',
    provider        TEXT NOT NULL DEFAULT 'leadconnector' CHECK (provider IN ('leadconnector', 'twilio', 'telnyx', 'custom')),
    number_type     TEXT NOT NULL DEFAULT 'local' CHECK (number_type IN ('local', 'toll_free', 'mobile', 'national')),
    country_code    TEXT NOT NULL DEFAULT 'US',
    forwarding_number TEXT,
    voice_enabled   INTEGER NOT NULL DEFAULT 1 CHECK (voice_enabled IN (0, 1)),
    sms_enabled     INTEGER NOT NULL DEFAULT 1 CHECK (sms_enabled IN (0, 1)),
    mms_enabled     INTEGER NOT NULL DEFAULT 1 CHECK (mms_enabled IN (0, 1)),
    is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'released', 'suspended')),
    monthly_cost    DOUBLE PRECISION NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (phone_number),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (pool_id) REFERENCES phone_number_pools (id) ON DELETE SET NULL,
    FOREIGN KEY (assigned_user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 13. phone_a2p_status
CREATE TABLE IF NOT EXISTS phone_a2p_status (
    id              TEXT PRIMARY KEY,
    company_id      TEXT,
    location_id     TEXT NOT NULL,
    brand_sid       TEXT,
    campaign_sid    TEXT,
    brand_status    TEXT NOT NULL DEFAULT 'pending' CHECK (brand_status IN ('unregistered', 'pending', 'in_review', 'approved', 'failed', 'suspended')),
    campaign_status TEXT NOT NULL DEFAULT 'pending' CHECK (campaign_status IN ('unregistered', 'pending', 'in_review', 'approved', 'failed', 'suspended')),
    trust_score     INTEGER,
    use_case        TEXT,
    rejection_reason TEXT,
    submitted_at    TEXT,
    approved_at     TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE SET NULL,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 14. calendar_groups
CREATE TABLE IF NOT EXISTS calendar_groups (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    slug            TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 15. calendars
CREATE TABLE IF NOT EXISTS calendars (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    group_id        TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    slug            TEXT,
    widget_slug     TEXT,
    calendar_type   TEXT NOT NULL DEFAULT 'round_robin' CHECK (calendar_type IN ('round_robin', 'event', 'collective', 'class_booking', 'personal', 'service_booking')),
    event_type      TEXT,
    timezone        TEXT NOT NULL DEFAULT 'UTC',
    slot_duration   INTEGER NOT NULL DEFAULT 30,
    slot_duration_unit TEXT NOT NULL DEFAULT 'mins' CHECK (slot_duration_unit IN ('mins', 'hours')),
    slot_interval   INTEGER NOT NULL DEFAULT 30,
    slot_interval_unit TEXT NOT NULL DEFAULT 'mins' CHECK (slot_interval_unit IN ('mins', 'hours')),
    buffer_before   INTEGER NOT NULL DEFAULT 0,
    buffer_after    INTEGER NOT NULL DEFAULT 0,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    open_hours_json TEXT NOT NULL DEFAULT '[]',
    team_members_json TEXT NOT NULL DEFAULT '[]',
    availability_json TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (group_id) REFERENCES calendar_groups (id) ON DELETE SET NULL
);

-- 16. calendar_schedules
CREATE TABLE IF NOT EXISTS calendar_schedules (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT,
    user_id         TEXT,
    name            TEXT NOT NULL,
    timezone        TEXT NOT NULL DEFAULT 'UTC',
    is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    rules_json      TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 17. calendar_services
CREATE TABLE IF NOT EXISTS calendar_services (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    duration_minutes INTEGER NOT NULL DEFAULT 30,
    price           DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE SET NULL
);

-- 18. calendar_resources
CREATE TABLE IF NOT EXISTS calendar_resources (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT,
    resource_type   TEXT NOT NULL DEFAULT 'room' CHECK (resource_type IN ('room', 'equipment', 'vehicle', 'staff', 'other')),
    name            TEXT NOT NULL,
    capacity        INTEGER NOT NULL DEFAULT 1,
    quantity        INTEGER NOT NULL DEFAULT 1,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE SET NULL
);

-- 19. appointments
CREATE TABLE IF NOT EXISTS appointments (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    assigned_user_id TEXT,
    service_id      TEXT,
    resource_id     TEXT,
    title           TEXT NOT NULL DEFAULT 'Appointment',
    appointment_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (appointment_status IN ('new', 'confirmed', 'cancelled', 'showed', 'noshow', 'invalid', 'pending', 'rescheduled')),
    start_time      TEXT NOT NULL,
    end_time        TEXT NOT NULL,
    timezone        TEXT,
    address         TEXT NOT NULL DEFAULT '',
    meeting_location_type TEXT,
    to_notify       INTEGER NOT NULL DEFAULT 0 CHECK (to_notify IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_user_id) REFERENCES users (id) ON DELETE SET NULL,
    FOREIGN KEY (service_id) REFERENCES calendar_services (id) ON DELETE SET NULL,
    FOREIGN KEY (resource_id) REFERENCES calendar_resources (id) ON DELETE SET NULL
);

-- 20. appointment_notes
CREATE TABLE IF NOT EXISTS appointment_notes (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    appointment_id  TEXT NOT NULL,
    user_id         TEXT,
    body            TEXT NOT NULL DEFAULT '',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (appointment_id) REFERENCES appointments (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 21. calendar_block_slots
CREATE TABLE IF NOT EXISTS calendar_block_slots (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT,
    user_id         TEXT,
    title           TEXT NOT NULL DEFAULT 'Blocked',
    start_time      TEXT NOT NULL,
    end_time        TEXT NOT NULL,
    is_recurring    INTEGER NOT NULL DEFAULT 0 CHECK (is_recurring IN (0, 1)),
    rrule           TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 22. meeting_rooms
CREATE TABLE IF NOT EXISTS meeting_rooms (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    calendar_id     TEXT,
    host_user_id    TEXT,
    name            TEXT NOT NULL,
    slug            TEXT,
    join_url        TEXT,
    provider        TEXT NOT NULL DEFAULT 'native' CHECK (provider IN ('native', 'zoom', 'google_meet', 'teams', 'custom')),
    max_participants INTEGER NOT NULL DEFAULT 50,
    recording_enabled INTEGER NOT NULL DEFAULT 0 CHECK (recording_enabled IN (0, 1)),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (calendar_id) REFERENCES calendars (id) ON DELETE SET NULL,
    FOREIGN KEY (host_user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 23. meeting_sessions
CREATE TABLE IF NOT EXISTS meeting_sessions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    room_id         TEXT NOT NULL,
    appointment_id  TEXT,
    contact_id      TEXT,
    status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended', 'cancelled')),
    started_at      TEXT,
    ended_at        TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    participant_count INTEGER NOT NULL DEFAULT 0,
    recording_url   TEXT,
    transcript_url  TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (room_id) REFERENCES meeting_rooms (id) ON DELETE CASCADE,
    FOREIGN KEY (appointment_id) REFERENCES appointments (id) ON DELETE SET NULL,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- =============================================================================
-- Indexes for 002_pipelines_comms_calendars.sql (37 composite/secondary indexes)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_pipelines_loc_pos ON pipelines (location_id, position);
CREATE INDEX IF NOT EXISTS idx_pipeline_stages_pipe_pos ON pipeline_stages (pipeline_id, position);
CREATE INDEX IF NOT EXISTS idx_pipeline_stages_loc_pipe ON pipeline_stages (location_id, pipeline_id);
CREATE INDEX IF NOT EXISTS idx_opp_lost_reasons_loc_active ON opportunity_lost_reasons (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_opps_loc_pipe_stage ON opportunities (location_id, pipeline_id, pipeline_stage_id);
CREATE INDEX IF NOT EXISTS idx_opps_loc_status_created ON opportunities (location_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_opps_contact_id ON opportunities (contact_id);
CREATE INDEX IF NOT EXISTS idx_opps_loc_assigned_status ON opportunities (location_id, assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_opps_loc_contact_pipe ON opportunities (location_id, contact_id, pipeline_id);
CREATE INDEX IF NOT EXISTS idx_convs_loc_status_last ON conversations (location_id, status, last_message_date);
CREATE INDEX IF NOT EXISTS idx_convs_contact_id ON conversations (contact_id);
CREATE INDEX IF NOT EXISTS idx_convs_loc_assigned_unread ON conversations (location_id, assigned_to, unread_count);
CREATE INDEX IF NOT EXISTS idx_convs_loc_type_contact ON conversations (location_id, conversation_type, contact_id);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_loc_contact_created ON messages (location_id, contact_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_loc_type_status ON messages (location_id, message_type, status);
CREATE INDEX IF NOT EXISTS idx_messages_loc_dir_created ON messages (location_id, direction, created_at);
CREATE INDEX IF NOT EXISTS idx_conv_snippets_loc_channel ON conv_snippets (location_id, channel_type);
CREATE INDEX IF NOT EXISTS idx_conv_trigger_links_loc ON conv_trigger_links (location_id, short_code);
CREATE INDEX IF NOT EXISTS idx_conv_manual_actions_loc_status ON conv_manual_actions (location_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_conv_manual_actions_contact ON conv_manual_actions (contact_id);
CREATE INDEX IF NOT EXISTS idx_conv_chat_widgets_loc_status ON conv_chat_widgets (location_id, status);
CREATE INDEX IF NOT EXISTS idx_phone_pools_loc_active ON phone_number_pools (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_phone_numbers_loc_status ON phone_numbers (location_id, status);
CREATE INDEX IF NOT EXISTS idx_phone_numbers_pool ON phone_numbers (pool_id);
CREATE INDEX IF NOT EXISTS idx_phone_a2p_loc_status ON phone_a2p_status (location_id, brand_status, campaign_status);
CREATE INDEX IF NOT EXISTS idx_calendar_groups_loc_active ON calendar_groups (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_calendars_loc_group_active ON calendars (location_id, group_id, is_active);
CREATE INDEX IF NOT EXISTS idx_calendars_loc_slug ON calendars (location_id, widget_slug);
CREATE INDEX IF NOT EXISTS idx_calendar_schedules_loc_user ON calendar_schedules (location_id, user_id);
CREATE INDEX IF NOT EXISTS idx_calendar_services_loc_cal ON calendar_services (location_id, calendar_id);
CREATE INDEX IF NOT EXISTS idx_calendar_resources_loc_type ON calendar_resources (location_id, resource_type);
CREATE INDEX IF NOT EXISTS idx_appts_loc_cal_start ON appointments (location_id, calendar_id, start_time);
CREATE INDEX IF NOT EXISTS idx_appts_contact_start ON appointments (contact_id, start_time);
CREATE INDEX IF NOT EXISTS idx_appts_loc_user_start ON appointments (location_id, assigned_user_id, start_time);
CREATE INDEX IF NOT EXISTS idx_appts_loc_status_start ON appointments (location_id, appointment_status, start_time);
CREATE INDEX IF NOT EXISTS idx_appt_notes_appt_created ON appointment_notes (appointment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_block_slots_loc_cal_start ON calendar_block_slots (location_id, calendar_id, start_time);
CREATE INDEX IF NOT EXISTS idx_meeting_rooms_loc_status ON meeting_rooms (location_id, status);
CREATE INDEX IF NOT EXISTS idx_meeting_sessions_loc_room_status ON meeting_sessions (location_id, room_id, status);

-- Source: src/sql/migrations/003_automation_commerce_sites.sql
-- =============================================================================
-- Migration 003: Automation, Commerce, Payments & Sites
-- Domains: Workflows & Campaigns, Products/Invoices/Payments, Proposals,
--          Funnels, Forms, Surveys, Blogs, Domains, Redirects, Chat Widgets.
-- PostgreSQL 16 DDL (converted deterministically from SQLite 3 source).
-- =============================================================================

-- 1. workflow_folders
CREATE TABLE IF NOT EXISTS workflow_folders (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    parent_folder_id TEXT,
    name            TEXT NOT NULL,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (parent_folder_id) REFERENCES workflow_folders (id) ON DELETE SET NULL
);

-- 2. workflows
CREATE TABLE IF NOT EXISTS workflows (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    folder_id       TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused', 'archived')),
    version         INTEGER NOT NULL DEFAULT 1,
    total_enrolled  INTEGER NOT NULL DEFAULT 0,
    active_enrolled INTEGER NOT NULL DEFAULT 0,
    completed_count INTEGER NOT NULL DEFAULT 0,
    triggers_json   TEXT NOT NULL DEFAULT '[]',
    nodes_json      TEXT NOT NULL DEFAULT '[]',
    edges_json      TEXT NOT NULL DEFAULT '[]',
    settings_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES workflow_folders (id) ON DELETE SET NULL
);

-- 3. workflow_enrollments
CREATE TABLE IF NOT EXISTS workflow_enrollments (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    workflow_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'waiting', 'completed', 'removed', 'failed', 'paused')),
    current_node_id TEXT,
    enrolled_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at    TEXT,
    next_run_at     TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE
);

-- 4. workflow_execution_logs
CREATE TABLE IF NOT EXISTS workflow_execution_logs (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    workflow_id     TEXT NOT NULL,
    enrollment_id   TEXT,
    contact_id      TEXT,
    node_id         TEXT,
    action_type     TEXT,
    status          TEXT NOT NULL DEFAULT 'executed' CHECK (status IN ('pending', 'executed', 'skipped', 'waiting', 'failed')),
    message         TEXT NOT NULL DEFAULT '',
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    executed_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE,
    FOREIGN KEY (enrollment_id) REFERENCES workflow_enrollments (id) ON DELETE SET NULL,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- 5. automation_campaigns
CREATE TABLE IF NOT EXISTS automation_campaigns (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    folder_id       TEXT,
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused', 'archived')),
    allow_multiple  INTEGER NOT NULL DEFAULT 0 CHECK (allow_multiple IN (0, 1)),
    steps_json      TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES workflow_folders (id) ON DELETE SET NULL
);

-- 6. product_collections
CREATE TABLE IF NOT EXISTS product_collections (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    slug            TEXT,
    description     TEXT NOT NULL DEFAULT '',
    image_url       TEXT,
    is_visible      INTEGER NOT NULL DEFAULT 1 CHECK (is_visible IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 7. products
CREATE TABLE IF NOT EXISTS products (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    collection_id   TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    product_type    TEXT NOT NULL DEFAULT 'SERVICE' CHECK (product_type IN ('SERVICE', 'DIGITAL', 'PHYSICAL', 'MEMBERSHIP', 'COURSE', 'ADDON')),
    price           DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    billing_period  TEXT NOT NULL DEFAULT 'one_time' CHECK (billing_period IN ('one_time', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom')),
    available_in_store INTEGER NOT NULL DEFAULT 1 CHECK (available_in_store IN (0, 1)),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    image_url       TEXT,
    sku             TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (collection_id) REFERENCES product_collections (id) ON DELETE SET NULL
);

-- 8. product_prices
CREATE TABLE IF NOT EXISTS product_prices (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    product_id      TEXT NOT NULL,
    name            TEXT NOT NULL DEFAULT 'Default Price',
    amount          DOUBLE PRECISION NOT NULL DEFAULT 0,
    compare_at_amount DOUBLE PRECISION,
    currency        TEXT NOT NULL DEFAULT 'USD',
    price_type      TEXT NOT NULL DEFAULT 'one_time' CHECK (price_type IN ('one_time', 'recurring')),
    billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('day', 'week', 'month', 'year')),
    interval_count  INTEGER NOT NULL DEFAULT 1,
    trial_days      INTEGER NOT NULL DEFAULT 0,
    setup_fee       DOUBLE PRECISION NOT NULL DEFAULT 0,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
);

-- 9. invoices
CREATE TABLE IF NOT EXISTS invoices (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    opportunity_id  TEXT,
    invoice_number  TEXT NOT NULL,
    name            TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'due', 'paid', 'partially_paid', 'overdue', 'void', 'cancelled')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    subtotal        DOUBLE PRECISION NOT NULL DEFAULT 0,
    discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    tax_amount      DOUBLE PRECISION NOT NULL DEFAULT 0,
    total           DOUBLE PRECISION NOT NULL DEFAULT 0,
    amount_paid     DOUBLE PRECISION NOT NULL DEFAULT 0,
    amount_due      DOUBLE PRECISION NOT NULL DEFAULT 0,
    contact_name    TEXT NOT NULL DEFAULT '',
    contact_email   TEXT NOT NULL DEFAULT '',
    issue_date      TEXT,
    due_date        TEXT,
    paid_at         TEXT,
    notes           TEXT NOT NULL DEFAULT '',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, invoice_number),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (opportunity_id) REFERENCES opportunities (id) ON DELETE SET NULL
);

-- 10. invoice_items
CREATE TABLE IF NOT EXISTS invoice_items (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    invoice_id      TEXT NOT NULL,
    product_id      TEXT,
    price_id        TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    quantity        DOUBLE PRECISION NOT NULL DEFAULT 1,
    unit_amount     DOUBLE PRECISION NOT NULL DEFAULT 0,
    discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    tax_rate        DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_amount    DOUBLE PRECISION NOT NULL DEFAULT 0,
    position        INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL,
    FOREIGN KEY (price_id) REFERENCES product_prices (id) ON DELETE SET NULL
);

-- 11. invoice_estimates
CREATE TABLE IF NOT EXISTS invoice_estimates (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    converted_invoice_id TEXT,
    estimate_number TEXT NOT NULL,
    name            TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'viewed', 'accepted', 'declined', 'invoiced', 'expired')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    total           DOUBLE PRECISION NOT NULL DEFAULT 0,
    issue_date      TEXT,
    expiry_date     TEXT,
    items_json      TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, estimate_number),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (converted_invoice_id) REFERENCES invoices (id) ON DELETE SET NULL
);

-- 12. invoice_schedules
CREATE TABLE IF NOT EXISTS invoice_schedules (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    template_invoice_id TEXT,
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'paused', 'completed', 'cancelled')),
    frequency       TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    total           DOUBLE PRECISION NOT NULL DEFAULT 0,
    next_run_at     TEXT,
    last_run_at     TEXT,
    auto_send       INTEGER NOT NULL DEFAULT 1 CHECK (auto_send IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (template_invoice_id) REFERENCES invoices (id) ON DELETE SET NULL
);

-- 13. payment_links
CREATE TABLE IF NOT EXISTS payment_links (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    product_id      TEXT,
    price_id        TEXT,
    name            TEXT NOT NULL,
    slug            TEXT,
    url             TEXT,
    amount          DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL,
    FOREIGN KEY (price_id) REFERENCES product_prices (id) ON DELETE SET NULL
);

-- 14. payment_coupons
CREATE TABLE IF NOT EXISTS payment_coupons (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    code            TEXT NOT NULL,
    discount_type   TEXT NOT NULL DEFAULT 'percentage' CHECK (discount_type IN ('percentage', 'fixed')),
    discount_value  DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    usage_limit     INTEGER,
    usage_count     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'scheduled', 'expired', 'archived')),
    starts_at       TEXT,
    expires_at      TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, code),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 15. payment_gift_cards
CREATE TABLE IF NOT EXISTS payment_gift_cards (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    code            TEXT NOT NULL,
    currency        TEXT NOT NULL DEFAULT 'USD',
    initial_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    remaining_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'expired', 'disabled')),
    expires_at      TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, code),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- 16. payment_orders
CREATE TABLE IF NOT EXISTS payment_orders (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    invoice_id      TEXT,
    coupon_id       TEXT,
    payment_link_id TEXT,
    order_number    TEXT,
    status          TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'processing', 'completed', 'partially_refunded', 'refunded', 'failed', 'cancelled')),
    fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled' CHECK (fulfillment_status IN ('unfulfilled', 'partial', 'fulfilled', 'returned')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    subtotal        DOUBLE PRECISION NOT NULL DEFAULT 0,
    discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    tax_amount      DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_amount    DOUBLE PRECISION NOT NULL DEFAULT 0,
    source_type     TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE SET NULL,
    FOREIGN KEY (coupon_id) REFERENCES payment_coupons (id) ON DELETE SET NULL,
    FOREIGN KEY (payment_link_id) REFERENCES payment_links (id) ON DELETE SET NULL
);

-- 17. payment_subscriptions
CREATE TABLE IF NOT EXISTS payment_subscriptions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    product_id      TEXT,
    price_id        TEXT,
    provider        TEXT NOT NULL DEFAULT 'stripe' CHECK (provider IN ('stripe', 'paypal', 'authorize_net', 'square', 'manual', 'custom')),
    provider_subscription_id TEXT,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('trialing', 'active', 'past_due', 'paused', 'cancelled', 'unpaid', 'expired')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    amount          DOUBLE PRECISION NOT NULL DEFAULT 0,
    billing_interval TEXT NOT NULL DEFAULT 'month' CHECK (billing_interval IN ('day', 'week', 'month', 'year')),
    current_period_start TEXT,
    current_period_end TEXT,
    canceled_at     TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL,
    FOREIGN KEY (price_id) REFERENCES product_prices (id) ON DELETE SET NULL
);

-- 18. payment_transactions
CREATE TABLE IF NOT EXISTS payment_transactions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    order_id        TEXT,
    invoice_id      TEXT,
    subscription_id TEXT,
    provider        TEXT NOT NULL DEFAULT 'stripe' CHECK (provider IN ('stripe', 'paypal', 'authorize_net', 'square', 'manual', 'custom')),
    charge_id       TEXT,
    payment_method  TEXT NOT NULL DEFAULT 'card' CHECK (payment_method IN ('card', 'ach', 'bank_transfer', 'cash', 'check', 'gift_card', 'other')),
    status          TEXT NOT NULL DEFAULT 'succeeded' CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded', 'partially_refunded', 'disputed', 'voided')),
    currency        TEXT NOT NULL DEFAULT 'USD',
    amount          DOUBLE PRECISION NOT NULL DEFAULT 0,
    refunded_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    fee_amount      DOUBLE PRECISION NOT NULL DEFAULT 0,
    charged_at      TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (order_id) REFERENCES payment_orders (id) ON DELETE SET NULL,
    FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE SET NULL,
    FOREIGN KEY (subscription_id) REFERENCES payment_subscriptions (id) ON DELETE SET NULL
);

-- 19. proposals_documents
CREATE TABLE IF NOT EXISTS proposals_documents (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    opportunity_id  TEXT,
    created_by      TEXT,
    name            TEXT NOT NULL,
    doc_type        TEXT NOT NULL DEFAULT 'proposal' CHECK (doc_type IN ('proposal', 'contract', 'estimate', 'nda', 'sow', 'template')),
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'viewed', 'waiting_signature', 'completed', 'declined', 'expired', 'void')),
    total_value     DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    sent_at         TEXT,
    signed_at       TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (opportunity_id) REFERENCES opportunities (id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 20. domains
CREATE TABLE IF NOT EXISTS domains (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    domain          TEXT NOT NULL,
    ssl_status      TEXT NOT NULL DEFAULT 'active' CHECK (ssl_status IN ('pending', 'provisioning', 'active', 'failed', 'expired')),
    dns_status      TEXT NOT NULL DEFAULT 'verified' CHECK (dns_status IN ('pending', 'verified', 'misconfigured', 'removed')),
    is_primary      INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, domain),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 21. funnels
CREATE TABLE IF NOT EXISTS funnels (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    domain_id       TEXT,
    name            TEXT NOT NULL,
    funnel_type     TEXT NOT NULL DEFAULT 'funnel' CHECK (funnel_type IN ('funnel', 'website', 'store', 'webinar')),
    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    domain_name     TEXT,
    favicon_url     TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (domain_id) REFERENCES domains (id) ON DELETE SET NULL
);

-- 22. funnel_pages
CREATE TABLE IF NOT EXISTS funnel_pages (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    funnel_id       TEXT NOT NULL,
    name            TEXT NOT NULL,
    path_url        TEXT NOT NULL DEFAULT '/',
    step_position   INTEGER NOT NULL DEFAULT 0,
    page_type       TEXT NOT NULL DEFAULT 'optin' CHECK (page_type IN ('optin', 'sales', 'vsl', 'booking', 'checkout', 'upsell', 'downsell', 'thank_you', 'page')),
    views_count     INTEGER NOT NULL DEFAULT 0,
    optins_count    INTEGER NOT NULL DEFAULT 0,
    is_published    INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (funnel_id) REFERENCES funnels (id) ON DELETE CASCADE
);

-- 23. forms
CREATE TABLE IF NOT EXISTS forms (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    submit_button_text TEXT NOT NULL DEFAULT 'Submit',
    submissions_count INTEGER NOT NULL DEFAULT 0,
    fields_json     TEXT NOT NULL DEFAULT '[]',
    settings_json   TEXT NOT NULL DEFAULT '{}',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 24. form_submissions
CREATE TABLE IF NOT EXISTS form_submissions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    form_id         TEXT NOT NULL,
    contact_id      TEXT,
    name            TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    phone           TEXT NOT NULL DEFAULT '',
    others_json     TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (form_id) REFERENCES forms (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- 25. surveys
CREATE TABLE IF NOT EXISTS surveys (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    submissions_count INTEGER NOT NULL DEFAULT 0,
    slides_json     TEXT NOT NULL DEFAULT '[]',
    settings_json   TEXT NOT NULL DEFAULT '{}',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 26. survey_submissions
CREATE TABLE IF NOT EXISTS survey_submissions (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    survey_id       TEXT NOT NULL,
    contact_id      TEXT,
    name            TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    phone           TEXT NOT NULL DEFAULT '',
    others_json     TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (survey_id) REFERENCES surveys (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- 27. blogs
CREATE TABLE IF NOT EXISTS blogs (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    domain_id       TEXT,
    name            TEXT NOT NULL,
    slug            TEXT,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (domain_id) REFERENCES domains (id) ON DELETE SET NULL
);

-- 28. blog_posts
CREATE TABLE IF NOT EXISTS blog_posts (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    blog_id         TEXT NOT NULL,
    author_id       TEXT,
    title           TEXT NOT NULL,
    slug            TEXT NOT NULL,
    excerpt         TEXT NOT NULL DEFAULT '',
    content_html    TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
    published_at    TEXT,
    scheduled_at    TEXT,
    tags_json       TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (blog_id, slug),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (blog_id) REFERENCES blogs (id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 29. url_redirects
CREATE TABLE IF NOT EXISTS url_redirects (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    domain_id       TEXT,
    domain_name     TEXT NOT NULL DEFAULT '',
    path            TEXT NOT NULL,
    target          TEXT NOT NULL,
    redirect_action TEXT NOT NULL DEFAULT 'url' CHECK (redirect_action IN ('url', 'funnel', 'website', 'all')),
    http_status     INTEGER NOT NULL DEFAULT 301 CHECK (http_status IN (301, 302, 307, 308)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (domain_id) REFERENCES domains (id) ON DELETE SET NULL
);

-- 30. chat_widget_configs
CREATE TABLE IF NOT EXISTS chat_widget_configs (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    widget_type     TEXT NOT NULL DEFAULT 'sms' CHECK (widget_type IN ('sms', 'live_chat', 'email', 'whatsapp', 'voice_ai')),
    primary_color   TEXT NOT NULL DEFAULT '#188bf6',
    bubble_heading  TEXT NOT NULL DEFAULT '',
    bubble_message  TEXT NOT NULL DEFAULT '',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    settings_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- =============================================================================
-- Indexes for 003_automation_commerce_sites.sql (42 composite/secondary indexes)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_wf_folders_loc_parent ON workflow_folders (location_id, parent_folder_id);
CREATE INDEX IF NOT EXISTS idx_workflows_loc_status ON workflows (location_id, status);
CREATE INDEX IF NOT EXISTS idx_workflows_loc_folder ON workflows (location_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_wf_enrollments_wf_status ON workflow_enrollments (workflow_id, status);
CREATE INDEX IF NOT EXISTS idx_wf_enrollments_contact ON workflow_enrollments (contact_id);
CREATE INDEX IF NOT EXISTS idx_wf_enrollments_loc_next ON workflow_enrollments (location_id, status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_wf_exec_logs_wf_exec ON workflow_execution_logs (workflow_id, executed_at);
CREATE INDEX IF NOT EXISTS idx_wf_exec_logs_enroll ON workflow_execution_logs (enrollment_id);
CREATE INDEX IF NOT EXISTS idx_wf_exec_logs_loc_status ON workflow_execution_logs (location_id, status, executed_at);
CREATE INDEX IF NOT EXISTS idx_automation_campaigns_loc_status ON automation_campaigns (location_id, status);
CREATE INDEX IF NOT EXISTS idx_product_collections_loc ON product_collections (location_id, is_visible);
CREATE INDEX IF NOT EXISTS idx_products_loc_type_active ON products (location_id, product_type, is_active);
CREATE INDEX IF NOT EXISTS idx_products_loc_collection ON products (location_id, collection_id);
CREATE INDEX IF NOT EXISTS idx_product_prices_product_active ON product_prices (product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_invoices_loc_status_due ON invoices (location_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_invoices_contact_id ON invoices (contact_id);
CREATE INDEX IF NOT EXISTS idx_invoices_loc_created ON invoices (location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_pos ON invoice_items (invoice_id, position);
CREATE INDEX IF NOT EXISTS idx_invoice_items_product ON invoice_items (product_id);
CREATE INDEX IF NOT EXISTS idx_invoice_estimates_loc_status ON invoice_estimates (location_id, status);
CREATE INDEX IF NOT EXISTS idx_invoice_schedules_loc_status_next ON invoice_schedules (location_id, status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_payment_links_loc_active ON payment_links (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_payment_coupons_loc_status ON payment_coupons (location_id, status);
CREATE INDEX IF NOT EXISTS idx_payment_gift_cards_loc_status ON payment_gift_cards (location_id, status);
CREATE INDEX IF NOT EXISTS idx_payment_orders_loc_status_created ON payment_orders (location_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_orders_contact ON payment_orders (contact_id);
CREATE INDEX IF NOT EXISTS idx_payment_subs_loc_status ON payment_subscriptions (location_id, status);
CREATE INDEX IF NOT EXISTS idx_payment_subs_contact ON payment_subscriptions (contact_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_loc_status_created ON payment_transactions (location_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_tx_invoice ON payment_transactions (invoice_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_contact ON payment_transactions (contact_id);
CREATE INDEX IF NOT EXISTS idx_proposals_loc_status ON proposals_documents (location_id, status, doc_type);
CREATE INDEX IF NOT EXISTS idx_proposals_contact ON proposals_documents (contact_id);
CREATE INDEX IF NOT EXISTS idx_domains_loc_primary ON domains (location_id, is_primary);
CREATE INDEX IF NOT EXISTS idx_funnels_loc_type_status ON funnels (location_id, funnel_type, status);
CREATE INDEX IF NOT EXISTS idx_funnel_pages_funnel_pos ON funnel_pages (funnel_id, step_position);
CREATE INDEX IF NOT EXISTS idx_forms_loc_active ON forms (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_form_subs_form_created ON form_submissions (form_id, created_at);
CREATE INDEX IF NOT EXISTS idx_form_subs_loc_contact ON form_submissions (location_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_surveys_loc_active ON surveys (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_survey_subs_survey_created ON survey_submissions (survey_id, created_at);
CREATE INDEX IF NOT EXISTS idx_survey_subs_loc_contact ON survey_submissions (location_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_blogs_loc_status ON blogs (location_id, status);
CREATE INDEX IF NOT EXISTS idx_blog_posts_blog_status_pub ON blog_posts (blog_id, status, published_at);
CREATE INDEX IF NOT EXISTS idx_url_redirects_loc_domain ON url_redirects (location_id, domain_name, path);
CREATE INDEX IF NOT EXISTS idx_chat_widget_configs_loc_active ON chat_widget_configs (location_id, is_active);

-- Source: src/sql/migrations/004_marketing_ai_memberships_agency.sql
-- =============================================================================
-- Migration 004: Marketing, AI Agents, Memberships, Reputation,
--                        Media, Marketplace, Agency SaaS & Reporting
-- PostgreSQL 16 DDL (converted deterministically from SQLite 3 source).
-- =============================================================================

-- 1. email_templates
CREATE TABLE IF NOT EXISTS email_templates (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    parent_folder_id TEXT,
    item_type       TEXT NOT NULL DEFAULT 'template' CHECK (item_type IN ('folder', 'template')),
    name            TEXT NOT NULL,
    editor_type     TEXT NOT NULL DEFAULT 'html' CHECK (editor_type IN ('html', 'builder', 'plain_text', 'code')),
    subject_line    TEXT NOT NULL DEFAULT '',
    preview_text    TEXT NOT NULL DEFAULT '',
    from_name       TEXT NOT NULL DEFAULT '',
    from_email      TEXT NOT NULL DEFAULT '',
    editor_content  TEXT NOT NULL DEFAULT '',
    archived        INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    deleted         INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (parent_folder_id) REFERENCES email_templates (id) ON DELETE SET NULL
);

-- 2. email_campaigns
CREATE TABLE IF NOT EXISTS email_campaigns (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    template_id     TEXT,
    name            TEXT NOT NULL,
    subject         TEXT NOT NULL DEFAULT '',
    from_name       TEXT NOT NULL DEFAULT '',
    from_email      TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'paused', 'cancelled', 'failed')),
    recipients_count INTEGER NOT NULL DEFAULT 0,
    open_rate       DOUBLE PRECISION NOT NULL DEFAULT 0,
    click_rate      DOUBLE PRECISION NOT NULL DEFAULT 0,
    bounce_rate     DOUBLE PRECISION NOT NULL DEFAULT 0,
    scheduled_at    TEXT,
    sent_at         TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (template_id) REFERENCES email_templates (id) ON DELETE SET NULL
);

-- 3. social_posts
CREATE TABLE IF NOT EXISTS social_posts (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    created_by      TEXT,
    platform        TEXT NOT NULL CHECK (platform IN ('Instagram', 'Facebook', 'LinkedIn', 'X', 'Twitter', 'TikTok', 'YouTube', 'Google', 'Pinterest', 'Threads')),
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'publishing', 'published', 'failed', 'in_review', 'rejected', 'archived')),
    content         TEXT NOT NULL DEFAULT '',
    media_urls_json TEXT NOT NULL DEFAULT '[]',
    scheduled_at    TEXT,
    published_at    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 4. brand_boards
CREATE TABLE IF NOT EXISTS brand_boards (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    logos_json      TEXT NOT NULL DEFAULT '[]',
    colors_json     TEXT NOT NULL DEFAULT '[]',
    fonts_json      TEXT NOT NULL DEFAULT '[]',
    voice_json      TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 5. countdown_timers
CREATE TABLE IF NOT EXISTS countdown_timers (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    timer_type      TEXT NOT NULL DEFAULT 'fixed' CHECK (timer_type IN ('fixed', 'recurring', 'evergreen')),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'expired', 'archived')),
    ends_at         TEXT,
    duration_seconds INTEGER,
    redirect_url    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 6. qr_codes
CREATE TABLE IF NOT EXISTS qr_codes (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    qr_type         TEXT NOT NULL DEFAULT 'url' CHECK (qr_type IN ('url', 'vcard', 'sms', 'email', 'phone', 'wifi', 'review', 'payment')),
    target_value    TEXT NOT NULL DEFAULT '',
    scan_count      INTEGER NOT NULL DEFAULT 0,
    style_json      TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 7. knowledge_bases
CREATE TABLE IF NOT EXISTS knowledge_bases (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'training', 'failed', 'archived')),
    source_count    INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 8. kb_sources
CREATE TABLE IF NOT EXISTS kb_sources (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    knowledge_base_id TEXT NOT NULL,
    source_type     TEXT NOT NULL DEFAULT 'url' CHECK (source_type IN ('url', 'sitemap', 'file', 'text', 'notion', 'google_doc')),
    title           TEXT NOT NULL DEFAULT '',
    source_url      TEXT,
    content_text    TEXT,
    sync_status     TEXT NOT NULL DEFAULT 'trained' CHECK (sync_status IN ('pending', 'crawling', 'training', 'trained', 'failed')),
    last_synced_at  TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE CASCADE
);

-- 9. kb_faqs
CREATE TABLE IF NOT EXISTS kb_faqs (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    knowledge_base_id TEXT NOT NULL,
    question        TEXT NOT NULL,
    answer          TEXT NOT NULL,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE CASCADE
);

-- 10. ai_agents
CREATE TABLE IF NOT EXISTS ai_agents (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    knowledge_base_id TEXT,
    kind            TEXT NOT NULL DEFAULT 'agent_studio' CHECK (kind IN ('voice_ai', 'conversation_ai', 'agent_studio', 'workflow_ai', 'content_ai', 'reviews_ai')),
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'draft', 'autopilot', 'suggestive', 'off', 'paused')),
    model           TEXT,
    voice           TEXT,
    phone_number    TEXT,
    system_prompt   TEXT NOT NULL DEFAULT '',
    calls_handled   INTEGER NOT NULL DEFAULT 0,
    conversations_handled INTEGER NOT NULL DEFAULT 0,
    bookings_made   INTEGER NOT NULL DEFAULT 0,
    runs_count      INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE SET NULL
);

-- 11. conv_ai_agents
CREATE TABLE IF NOT EXISTS conv_ai_agents (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    ai_agent_id     TEXT,
    knowledge_base_id TEXT,
    name            TEXT NOT NULL,
    mode            TEXT NOT NULL DEFAULT 'autopilot' CHECK (mode IN ('off', 'suggestive', 'autopilot')),
    channels_json   TEXT NOT NULL DEFAULT '[]',
    business_name   TEXT NOT NULL DEFAULT '',
    max_messages    INTEGER NOT NULL DEFAULT 10,
    sleep_minutes   INTEGER NOT NULL DEFAULT 0,
    is_primary      INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (ai_agent_id) REFERENCES ai_agents (id) ON DELETE SET NULL,
    FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE SET NULL
);

-- 12. voice_ai_call_logs
CREATE TABLE IF NOT EXISTS voice_ai_call_logs (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    ai_agent_id     TEXT,
    contact_id      TEXT,
    message_id      TEXT,
    direction       TEXT NOT NULL DEFAULT 'inbound' CHECK (direction IN ('inbound', 'outbound')),
    call_status     TEXT NOT NULL DEFAULT 'completed' CHECK (call_status IN ('initiated', 'ringing', 'in-progress', 'completed', 'no-answer', 'busy', 'failed', 'voicemail')),
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    sentiment       TEXT CHECK (sentiment IS NULL OR sentiment IN ('positive', 'neutral', 'negative')),
    summary         TEXT NOT NULL DEFAULT '',
    transcript_text TEXT,
    recording_url   TEXT,
    booked_appointment INTEGER NOT NULL DEFAULT 0 CHECK (booked_appointment IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (ai_agent_id) REFERENCES ai_agents (id) ON DELETE SET NULL,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE SET NULL
);

-- 13. certificate_templates
CREATE TABLE IF NOT EXISTS certificate_templates (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    name            TEXT NOT NULL,
    template_type   TEXT NOT NULL DEFAULT 'course_completion' CHECK (template_type IN ('course_completion', 'badge', 'achievement', 'custom')),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    design_json     TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 14. courses
CREATE TABLE IF NOT EXISTS courses (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    certificate_template_id TEXT,
    title           TEXT NOT NULL,
    slug            TEXT,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    learners_count  INTEGER NOT NULL DEFAULT 0,
    modules_count   INTEGER NOT NULL DEFAULT 0,
    lessons_count   INTEGER NOT NULL DEFAULT 0,
    price           DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    thumbnail_url   TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (certificate_template_id) REFERENCES certificate_templates (id) ON DELETE SET NULL
);

-- 15. course_lessons
CREATE TABLE IF NOT EXISTS course_lessons (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    course_id       TEXT NOT NULL,
    module_name     TEXT NOT NULL DEFAULT 'Module 1',
    title           TEXT NOT NULL,
    lesson_type     TEXT NOT NULL DEFAULT 'video' CHECK (lesson_type IN ('video', 'text', 'audio', 'quiz', 'assignment', 'download')),
    position        INTEGER NOT NULL DEFAULT 0,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    content_url     TEXT,
    body_html       TEXT NOT NULL DEFAULT '',
    is_published    INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE
);

-- 16. course_offers
CREATE TABLE IF NOT EXISTS course_offers (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    course_id       TEXT NOT NULL,
    title           TEXT NOT NULL,
    price           DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    offer_type      TEXT NOT NULL DEFAULT 'one_time' CHECK (offer_type IN ('free', 'one_time', 'recurring', 'payment_plan')),
    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE
);

-- 17. course_enrollments
CREATE TABLE IF NOT EXISTS course_enrollments (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    course_id       TEXT NOT NULL,
    offer_id        TEXT,
    contact_id      TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused', 'revoked', 'expired')),
    progress_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
    enrolled_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (course_id, contact_id),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE,
    FOREIGN KEY (offer_id) REFERENCES course_offers (id) ON DELETE SET NULL,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE
);

-- 18. community_groups
CREATE TABLE IF NOT EXISTS community_groups (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    owner_user_id   TEXT,
    name            TEXT NOT NULL,
    slug            TEXT,
    description     TEXT NOT NULL DEFAULT '',
    visibility      TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private', 'secret')),
    member_count    INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 19. community_posts
CREATE TABLE IF NOT EXISTS community_posts (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    group_id        TEXT NOT NULL,
    author_contact_id TEXT,
    author_user_id  TEXT,
    title           TEXT NOT NULL DEFAULT '',
    body            TEXT NOT NULL DEFAULT '',
    channel_name    TEXT NOT NULL DEFAULT 'General',
    likes_count     INTEGER NOT NULL DEFAULT 0,
    comments_count  INTEGER NOT NULL DEFAULT 0,
    is_pinned       INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'flagged', 'removed')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (group_id) REFERENCES community_groups (id) ON DELETE CASCADE,
    FOREIGN KEY (author_contact_id) REFERENCES contacts (id) ON DELETE SET NULL,
    FOREIGN KEY (author_user_id) REFERENCES users (id) ON DELETE SET NULL
);

-- 20. reviews
CREATE TABLE IF NOT EXISTS reviews (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT,
    source          TEXT NOT NULL DEFAULT 'Google' CHECK (source IN ('Google', 'Facebook', 'Yelp', 'Trustpilot', 'Direct', 'Other')),
    author_name     TEXT NOT NULL DEFAULT '',
    rating          INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    review_text     TEXT NOT NULL DEFAULT '',
    reply_text      TEXT,
    replied_at      TEXT,
    status          TEXT NOT NULL DEFAULT 'pending_reply' CHECK (status IN ('pending_reply', 'replied', 'flagged', 'hidden', 'resolved')),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE SET NULL
);

-- 21. review_requests
CREATE TABLE IF NOT EXISTS review_requests (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    contact_id      TEXT NOT NULL,
    review_id       TEXT,
    channel         TEXT NOT NULL DEFAULT 'sms' CHECK (channel IN ('sms', 'email', 'whatsapp')),
    status          TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('queued', 'sent', 'delivered', 'clicked', 'completed', 'failed')),
    sent_at         TEXT,
    clicked_at      TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES contacts (id) ON DELETE CASCADE,
    FOREIGN KEY (review_id) REFERENCES reviews (id) ON DELETE SET NULL
);

-- 22. reputation_listings
CREATE TABLE IF NOT EXISTS reputation_listings (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    directory       TEXT NOT NULL,
    listing_url     TEXT,
    sync_status     TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'syncing', 'synced', 'mismatch', 'disconnected', 'error')),
    nap_score       DOUBLE PRECISION NOT NULL DEFAULT 100,
    last_checked_at TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (location_id, directory),
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- 23. media_files
CREATE TABLE IF NOT EXISTS media_files (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    folder_id       TEXT,
    uploaded_by     TEXT,
    name            TEXT NOT NULL,
    media_type      TEXT NOT NULL DEFAULT 'file' CHECK (media_type IN ('file', 'folder')),
    mime_type       TEXT,
    size_bytes      INTEGER NOT NULL DEFAULT 0,
    url             TEXT,
    alt_text        TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES media_files (id) ON DELETE SET NULL,
    FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 24. marketplace_apps
CREATE TABLE IF NOT EXISTS marketplace_apps (
    id              TEXT PRIMARY KEY,
    company_id      TEXT,
    name            TEXT NOT NULL,
    slug            TEXT UNIQUE,
    client_id       TEXT,
    category        TEXT NOT NULL DEFAULT 'integration',
    description     TEXT NOT NULL DEFAULT '',
    distribution_type TEXT NOT NULL DEFAULT 'agency' CHECK (distribution_type IN ('public', 'agency', 'sub_account', 'private')),
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'in_review', 'active', 'suspended', 'deprecated')),
    scopes_json     TEXT NOT NULL DEFAULT '[]',
    redirect_uris_json TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE SET NULL
);

-- 25. marketplace_installations
CREATE TABLE IF NOT EXISTS marketplace_installations (
    id              TEXT PRIMARY KEY,
    app_id          TEXT NOT NULL,
    company_id      TEXT,
    location_id     TEXT,
    installed_by    TEXT,
    status          TEXT NOT NULL DEFAULT 'installed' CHECK (status IN ('installed', 'paused', 'uninstalled', 'revoked')),
    granted_scopes_json TEXT NOT NULL DEFAULT '[]',
    installed_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    uninstalled_at  TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (app_id) REFERENCES marketplace_apps (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (installed_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 26. webhooks
CREATE TABLE IF NOT EXISTS webhooks (
    id              TEXT PRIMARY KEY,
    company_id      TEXT,
    location_id     TEXT,
    app_id          TEXT,
    target_url      TEXT NOT NULL,
    events_json     TEXT NOT NULL DEFAULT '[]',
    signing_secret  TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (app_id) REFERENCES marketplace_apps (id) ON DELETE SET NULL
);

-- 27. webhook_deliveries
CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id              TEXT PRIMARY KEY,
    webhook_id      TEXT NOT NULL,
    location_id     TEXT,
    event_type      TEXT NOT NULL,
    event_id        TEXT,
    attempt_number  INTEGER NOT NULL DEFAULT 1,
    http_status     INTEGER,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'retrying', 'failed', 'dead_letter')),
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    error_message   TEXT,
    request_body    TEXT NOT NULL DEFAULT '{}',
    response_body   TEXT,
    delivered_at    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (webhook_id) REFERENCES webhooks (id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE SET NULL
);

-- 28. saas_plans
CREATE TABLE IF NOT EXISTS saas_plans (
    id              TEXT PRIMARY KEY,
    company_id      TEXT NOT NULL,
    name            TEXT NOT NULL,
    monthly_price   DOUBLE PRECISION NOT NULL DEFAULT 0,
    yearly_price    DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    sub_accounts_limit INTEGER NOT NULL DEFAULT 1,
    sms_markup      DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    email_markup    DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    ai_enabled      INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1)),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    features_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
);

-- 29. snapshots
CREATE TABLE IF NOT EXISTS snapshots (
    id              TEXT PRIMARY KEY,
    company_id      TEXT NOT NULL,
    source_location_id TEXT,
    name            TEXT NOT NULL,
    snapshot_type   TEXT NOT NULL DEFAULT 'own' CHECK (snapshot_type IN ('own', 'imported', 'shared', 'marketplace')),
    workflows_count INTEGER NOT NULL DEFAULT 0,
    funnels_count   INTEGER NOT NULL DEFAULT 0,
    calendars_count INTEGER NOT NULL DEFAULT 0,
    forms_count     INTEGER NOT NULL DEFAULT 0,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (source_location_id) REFERENCES locations (id) ON DELETE SET NULL
);

-- 30. snapshot_deployments
CREATE TABLE IF NOT EXISTS snapshot_deployments (
    id              TEXT PRIMARY KEY,
    snapshot_id     TEXT NOT NULL,
    company_id      TEXT NOT NULL,
    target_location_id TEXT NOT NULL,
    deployed_by     TEXT,
    status          TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'in_progress', 'completed', 'partial', 'failed')),
    conflict_policy TEXT NOT NULL DEFAULT 'skip' CHECK (conflict_policy IN ('skip', 'overwrite', 'duplicate')),
    started_at      TEXT,
    completed_at    TEXT,
    summary_json    TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (snapshot_id) REFERENCES snapshots (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (target_location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (deployed_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 31. wallet_transactions
CREATE TABLE IF NOT EXISTS wallet_transactions (
    id              TEXT PRIMARY KEY,
    company_id      TEXT NOT NULL,
    location_id     TEXT,
    created_by      TEXT,
    tx_type         TEXT NOT NULL CHECK (tx_type IN ('topup', 'sms_charge', 'email_charge', 'call_charge', 'ai_charge', 'phone_rental', 'refund', 'adjustment', 'rebilling_credit')),
    amount          DOUBLE PRECISION NOT NULL,
    currency        TEXT NOT NULL DEFAULT 'USD',
    balance_after   DOUBLE PRECISION,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('pending', 'posted', 'reversed', 'failed')),
    reference_id    TEXT,
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 32. reporting_dashboards
CREATE TABLE IF NOT EXISTS reporting_dashboards (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    created_by      TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    visibility      TEXT NOT NULL DEFAULT 'location' CHECK (visibility IN ('private', 'location', 'company')),
    widgets_json    TEXT NOT NULL DEFAULT '[]',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 33. reporting_reports
CREATE TABLE IF NOT EXISTS reporting_reports (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    dashboard_id    TEXT,
    created_by      TEXT,
    name            TEXT NOT NULL,
    report_type     TEXT NOT NULL DEFAULT 'custom' CHECK (report_type IN ('attribution', 'call_reporting', 'appointment', 'pipeline', 'revenue', 'ad_spend', 'agent_performance', 'custom')),
    schedule_cron   TEXT,
    last_run_at     TEXT,
    config_json     TEXT NOT NULL DEFAULT '{}',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE,
    FOREIGN KEY (dashboard_id) REFERENCES reporting_dashboards (id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
);

-- 34. catalog_resources
CREATE TABLE IF NOT EXISTS catalog_resources (
    id              TEXT PRIMARY KEY,
    company_id      TEXT,
    location_id     TEXT NOT NULL,
    resource_type   TEXT NOT NULL,
    external_id     TEXT,
    name            TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'active',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE SET NULL,
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE CASCADE
);

-- =============================================================================
-- Indexes for 004_marketing_ai_memberships_agency.sql (43 composite/secondary indexes)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_email_templates_loc_parent ON email_templates (location_id, parent_folder_id, item_type);
CREATE INDEX IF NOT EXISTS idx_email_templates_loc_archived ON email_templates (location_id, archived, deleted);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_loc_status ON email_campaigns (location_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_social_posts_loc_status_sched ON social_posts (location_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_social_posts_loc_platform ON social_posts (location_id, platform);
CREATE INDEX IF NOT EXISTS idx_brand_boards_loc_default ON brand_boards (location_id, is_default);
CREATE INDEX IF NOT EXISTS idx_countdown_timers_loc_status ON countdown_timers (location_id, status);
CREATE INDEX IF NOT EXISTS idx_qr_codes_loc_type ON qr_codes (location_id, qr_type);
CREATE INDEX IF NOT EXISTS idx_knowledge_bases_loc_status ON knowledge_bases (location_id, status);
CREATE INDEX IF NOT EXISTS idx_kb_sources_kb_status ON kb_sources (knowledge_base_id, sync_status);
CREATE INDEX IF NOT EXISTS idx_kb_faqs_kb_active ON kb_faqs (knowledge_base_id, is_active);
CREATE INDEX IF NOT EXISTS idx_ai_agents_loc_kind_status ON ai_agents (location_id, kind, status);
CREATE INDEX IF NOT EXISTS idx_conv_ai_agents_loc_mode ON conv_ai_agents (location_id, mode);
CREATE INDEX IF NOT EXISTS idx_voice_call_logs_loc_created ON voice_ai_call_logs (location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_voice_call_logs_agent_status ON voice_ai_call_logs (ai_agent_id, call_status);
CREATE INDEX IF NOT EXISTS idx_voice_call_logs_contact ON voice_ai_call_logs (contact_id);
CREATE INDEX IF NOT EXISTS idx_cert_templates_loc_active ON certificate_templates (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_courses_loc_status ON courses (location_id, status);
CREATE INDEX IF NOT EXISTS idx_course_lessons_course_pos ON course_lessons (course_id, position);
CREATE INDEX IF NOT EXISTS idx_course_offers_course_status ON course_offers (course_id, status);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_loc_status ON course_enrollments (location_id, status);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_contact ON course_enrollments (contact_id);
CREATE INDEX IF NOT EXISTS idx_community_groups_loc_status ON community_groups (location_id, status);
CREATE INDEX IF NOT EXISTS idx_community_posts_group_created ON community_posts (group_id, created_at);
CREATE INDEX IF NOT EXISTS idx_community_posts_loc_status ON community_posts (location_id, status);
CREATE INDEX IF NOT EXISTS idx_reviews_loc_status_rating ON reviews (location_id, status, rating);
CREATE INDEX IF NOT EXISTS idx_reviews_loc_source_created ON reviews (location_id, source, created_at);
CREATE INDEX IF NOT EXISTS idx_review_requests_loc_status ON review_requests (location_id, status);
CREATE INDEX IF NOT EXISTS idx_review_requests_contact ON review_requests (contact_id);
CREATE INDEX IF NOT EXISTS idx_reputation_listings_loc_sync ON reputation_listings (location_id, sync_status);
CREATE INDEX IF NOT EXISTS idx_media_files_loc_folder_type ON media_files (location_id, folder_id, media_type);
CREATE INDEX IF NOT EXISTS idx_marketplace_apps_company_status ON marketplace_apps (company_id, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_installs_loc_status ON marketplace_installations (location_id, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_installs_app ON marketplace_installations (app_id, status);
CREATE INDEX IF NOT EXISTS idx_webhooks_loc_active ON webhooks (location_id, is_active);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_wh_status ON webhook_deliveries (webhook_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_saas_plans_company_active ON saas_plans (company_id, is_active);
CREATE INDEX IF NOT EXISTS idx_snapshots_company_type ON snapshots (company_id, snapshot_type);
CREATE INDEX IF NOT EXISTS idx_snapshot_deps_loc_status ON snapshot_deployments (target_location_id, status);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_comp_loc_created ON wallet_transactions (company_id, location_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reporting_dash_loc_default ON reporting_dashboards (location_id, is_default);
CREATE INDEX IF NOT EXISTS idx_reporting_reports_loc_type ON reporting_reports (location_id, report_type);
CREATE INDEX IF NOT EXISTS idx_catalog_res_type_loc_updated ON catalog_resources (resource_type, location_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_catalog_res_loc_status ON catalog_resources (location_id, status);

-- Source: src/sql/migrations/005_views_and_fts.sql
-- =============================================================================
-- Migration 005: Analytical Views & Full-Text Search (tsvector + GIN)
-- Views: v_location_kpis, v_pipeline_summary, v_contact_360,
--        v_invoice_summary, v_agency_mrr_rollup
-- Search: contacts.search_tsv (PostgreSQL tsvector generated column + GIN index)
-- =============================================================================

-- 1. v_location_kpis: executive KPIs per sub-account location
CREATE OR REPLACE VIEW v_location_kpis AS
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
                    CAST(COALESCE(os.won_opportunities, 0) AS DOUBLE PRECISION) /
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
CREATE OR REPLACE VIEW v_pipeline_summary AS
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
CREATE OR REPLACE VIEW v_contact_360 AS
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
    SELECT ct.contact_id, STRING_AGG(t.name, ', ') AS tag_list
    FROM contact_tags ct
    INNER JOIN tags t ON t.id = ct.tag_id
    GROUP BY ct.contact_id
) tg ON tg.contact_id = c.id;

-- 4. v_invoice_summary: financial status buckets per location
CREATE OR REPLACE VIEW v_invoice_summary AS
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
CREATE OR REPLACE VIEW v_agency_mrr_rollup AS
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
-- Full-Text Search (PostgreSQL 16 tsvector + GIN index) for contacts
-- =============================================================================
ALTER TABLE contacts
    ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (
        to_tsvector(
            'english',
            COALESCE(full_name, '') || ' ' ||
            COALESCE(email, '') || ' ' ||
            COALESCE(phone, '') || ' ' ||
            COALESCE(company_name, '') || ' ' ||
            COALESCE(source, '')
        )
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_contacts_search_tsv ON contacts USING GIN (search_tsv);
