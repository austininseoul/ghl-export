-- =============================================================================
-- Migration 001: Core Tenancy & CRM
-- Domains: Agency/Company tenancy, Sub-account locations, Users, Contacts,
--          CRM metadata, Custom fields/values/objects, Associations, Scoring.
-- SQLite 3 DDL (idempotent, designed for PRAGMA foreign_keys = ON).
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 1. schema_migrations
CREATE TABLE IF NOT EXISTS schema_migrations (
    version         TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    checksum        TEXT,
    applied_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    lead_score      REAL NOT NULL DEFAULT 0,
    last_activity_at TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
