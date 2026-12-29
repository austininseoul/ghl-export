-- =============================================================================
-- Migration 003: Automation, Commerce, Payments & Sites
-- Domains: Workflows & Campaigns, Products/Invoices/Payments, Proposals,
--          Funnels, Forms, Surveys, Blogs, Domains, Redirects, Chat Widgets.
-- SQLite 3 DDL (idempotent, designed for PRAGMA foreign_keys = ON).
-- =============================================================================

-- 1. workflow_folders
CREATE TABLE IF NOT EXISTS workflow_folders (
    id              TEXT PRIMARY KEY,
    location_id     TEXT NOT NULL,
    parent_folder_id TEXT,
    name            TEXT NOT NULL,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    price           REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    billing_period  TEXT NOT NULL DEFAULT 'one_time' CHECK (billing_period IN ('one_time', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom')),
    available_in_store INTEGER NOT NULL DEFAULT 1 CHECK (available_in_store IN (0, 1)),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    image_url       TEXT,
    sku             TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    amount          REAL NOT NULL DEFAULT 0,
    compare_at_amount REAL,
    currency        TEXT NOT NULL DEFAULT 'USD',
    price_type      TEXT NOT NULL DEFAULT 'one_time' CHECK (price_type IN ('one_time', 'recurring')),
    billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('day', 'week', 'month', 'year')),
    interval_count  INTEGER NOT NULL DEFAULT 1,
    trial_days      INTEGER NOT NULL DEFAULT 0,
    setup_fee       REAL NOT NULL DEFAULT 0,
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    subtotal        REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    tax_amount      REAL NOT NULL DEFAULT 0,
    total           REAL NOT NULL DEFAULT 0,
    amount_paid     REAL NOT NULL DEFAULT 0,
    amount_due      REAL NOT NULL DEFAULT 0,
    contact_name    TEXT NOT NULL DEFAULT '',
    contact_email   TEXT NOT NULL DEFAULT '',
    issue_date      TEXT,
    due_date        TEXT,
    paid_at         TEXT,
    notes           TEXT NOT NULL DEFAULT '',
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    quantity        REAL NOT NULL DEFAULT 1,
    unit_amount     REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    tax_rate        REAL NOT NULL DEFAULT 0,
    total_amount    REAL NOT NULL DEFAULT 0,
    position        INTEGER NOT NULL DEFAULT 0,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    total           REAL NOT NULL DEFAULT 0,
    issue_date      TEXT,
    expiry_date     TEXT,
    items_json      TEXT NOT NULL DEFAULT '[]',
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    total           REAL NOT NULL DEFAULT 0,
    next_run_at     TEXT,
    last_run_at     TEXT,
    auto_send       INTEGER NOT NULL DEFAULT 1 CHECK (auto_send IN (0, 1)),
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    amount          REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    discount_value  REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    usage_limit     INTEGER,
    usage_count     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'scheduled', 'expired', 'archived')),
    starts_at       TEXT,
    expires_at      TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    initial_balance REAL NOT NULL DEFAULT 0,
    remaining_balance REAL NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'expired', 'disabled')),
    expires_at      TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    subtotal        REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    tax_amount      REAL NOT NULL DEFAULT 0,
    total_amount    REAL NOT NULL DEFAULT 0,
    source_type     TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    amount          REAL NOT NULL DEFAULT 0,
    billing_interval TEXT NOT NULL DEFAULT 'month' CHECK (billing_interval IN ('day', 'week', 'month', 'year')),
    current_period_start TEXT,
    current_period_end TEXT,
    canceled_at     TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    amount          REAL NOT NULL DEFAULT 0,
    refunded_amount REAL NOT NULL DEFAULT 0,
    fee_amount      REAL NOT NULL DEFAULT 0,
    charged_at      TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    total_value     REAL NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    sent_at         TEXT,
    signed_at       TEXT,
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
    payload_json    TEXT NOT NULL DEFAULT '{}',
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
