-- =============================================================================
-- Migration 002: Pipelines, Conversations, Phone & Calendars
-- Domains: Opportunities/Pipelines, Omnichannel Conversations & Messages,
--          Phone numbers & A2P, Calendars, Appointments, Meeting rooms.
-- SQLite 3 DDL (idempotent, designed for PRAGMA foreign_keys = ON).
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    win_probability REAL,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    monetary_value  REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    source          TEXT NOT NULL DEFAULT 'GoHighLevel',
    last_status_change_at TEXT,
    last_stage_change_at  TEXT,
    closed_at       TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    monthly_cost    REAL NOT NULL DEFAULT 0,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    price           REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
