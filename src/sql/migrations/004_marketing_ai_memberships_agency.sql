-- =============================================================================
-- Migration 004: Marketing, AI Agents, Memberships, Reputation,
--                        Media, Marketplace, Agency SaaS & Reporting
-- SQLite 3 DDL (idempotent, designed for PRAGMA foreign_keys = ON).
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    open_rate       REAL NOT NULL DEFAULT 0,
    click_rate      REAL NOT NULL DEFAULT 0,
    bounce_rate     REAL NOT NULL DEFAULT 0,
    scheduled_at    TEXT,
    sent_at         TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    price           REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    thumbnail_url   TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    price           REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    offer_type      TEXT NOT NULL DEFAULT 'one_time' CHECK (offer_type IN ('free', 'one_time', 'recurring', 'payment_plan')),
    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    progress_percent REAL NOT NULL DEFAULT 0,
    enrolled_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at    TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    nap_score       REAL NOT NULL DEFAULT 100,
    last_checked_at TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    monthly_price   REAL NOT NULL DEFAULT 0,
    yearly_price    REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    sub_accounts_limit INTEGER NOT NULL DEFAULT 1,
    sms_markup      REAL NOT NULL DEFAULT 1.0,
    email_markup    REAL NOT NULL DEFAULT 1.0,
    ai_enabled      INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1)),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    features_json   TEXT NOT NULL DEFAULT '{}',
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    amount          REAL NOT NULL,
    currency        TEXT NOT NULL DEFAULT 'USD',
    balance_after   REAL,
    description     TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('pending', 'posted', 'reversed', 'failed')),
    reference_id    TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
