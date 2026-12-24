-- ============================================================================
-- Acme HR/IT Helpdesk Database Initialization
-- Postgres 16 + pgvector
-- Runs automatically on first container startup.
-- NOTE: All employee names, emails, phones, SSNs, and accounts are FAKE seed
--       data created solely to demonstrate MCP lookups and PII redaction.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- ----------------------------------------------------------------------------
-- 1. Core HR / IT Relational Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS employees (
    employee_id         VARCHAR(16) PRIMARY KEY,
    full_name           TEXT NOT NULL,
    department          TEXT NOT NULL,
    role_title          TEXT NOT NULL,
    location            TEXT NOT NULL,
    work_mode           TEXT NOT NULL CHECK (work_mode IN ('remote', 'hybrid', 'onsite')),
    manager_id          VARCHAR(16),
    manager_name        TEXT,
    hire_date           DATE NOT NULL,
    employment_status   TEXT NOT NULL DEFAULT 'active',
    work_email          TEXT NOT NULL,
    -- Synthetic sensitive PII columns (must be redacted in agent outputs!)
    personal_email      TEXT NOT NULL,
    phone               TEXT NOT NULL,
    home_address        TEXT NOT NULL,
    date_of_birth       DATE NOT NULL,
    ssn                 TEXT NOT NULL,
    bank_account        TEXT NOT NULL,
    annual_salary_usd   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS leave_balances (
    employee_id         VARCHAR(16) REFERENCES employees(employee_id) ON DELETE CASCADE,
    year                INTEGER NOT NULL,
    pto_entitled        NUMERIC(5,1) NOT NULL,
    pto_used            NUMERIC(5,1) NOT NULL,
    pto_remaining       NUMERIC(5,1) GENERATED ALWAYS AS (pto_entitled - pto_used) STORED,
    sick_entitled       NUMERIC(5,1) NOT NULL,
    sick_used           NUMERIC(5,1) NOT NULL,
    sick_remaining      NUMERIC(5,1) GENERATED ALWAYS AS (sick_entitled - sick_used) STORED,
    floating_remaining  NUMERIC(5,1) NOT NULL DEFAULT 2.0,
    carryover_days      NUMERIC(5,1) NOT NULL DEFAULT 0.0,
    PRIMARY KEY (employee_id, year)
);

CREATE TABLE IF NOT EXISTS leave_requests (
    request_id          SERIAL PRIMARY KEY,
    employee_id         VARCHAR(16) REFERENCES employees(employee_id) ON DELETE CASCADE,
    leave_type          TEXT NOT NULL CHECK (leave_type IN ('pto', 'sick', 'floating', 'parental', 'bereavement')),
    start_date          DATE NOT NULL,
    end_date            DATE NOT NULL,
    days                NUMERIC(4,1) NOT NULL,
    status              TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    reason              TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
    asset_id            VARCHAR(24) PRIMARY KEY,
    employee_id         VARCHAR(16) REFERENCES employees(employee_id) ON DELETE SET NULL,
    category            TEXT NOT NULL,
    model               TEXT NOT NULL,
    serial_number       TEXT NOT NULL,
    assigned_date       DATE NOT NULL,
    warranty_until      DATE,
    status              TEXT NOT NULL DEFAULT 'assigned'
);

CREATE TABLE IF NOT EXISTS holidays (
    holiday_date        DATE PRIMARY KEY,
    name                TEXT NOT NULL,
    region              TEXT NOT NULL DEFAULT 'Global'
);

CREATE TABLE IF NOT EXISTS tickets (
    ticket_id           VARCHAR(40) PRIMARY KEY,
    external_id         TEXT,
    external_url        TEXT,
    provider            TEXT NOT NULL CHECK (provider IN ('monday.com', 'local_mock')),
    employee_id         VARCHAR(16),
    category            TEXT NOT NULL CHECK (category IN ('HR', 'IT', 'Facilities', 'Payroll', 'Security')),
    priority            TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    title               TEXT NOT NULL,
    description         TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'open',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. RAG Policy Chunks Table (pgvector 384-dim for BAAI/bge-small-en-v1.5 + FTS)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS policy_chunks (
    id                  SERIAL PRIMARY KEY,
    source_file         TEXT NOT NULL,
    doc_title           TEXT NOT NULL,
    section_title       TEXT NOT NULL,
    chunk_index         INTEGER NOT NULL,
    content             TEXT NOT NULL,
    content_tsv         tsvector GENERATED ALWAYS AS (
                            to_tsvector('english', coalesce(doc_title, '') || ' ' || coalesce(section_title, '') || ' ' || coalesce(content, ''))
                        ) STORED,
    embedding           vector(384) NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_file, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_policy_chunks_embedding
    ON policy_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_policy_chunks_tsv
    ON policy_chunks USING gin (content_tsv);

-- ----------------------------------------------------------------------------
-- 3. Security & Guardrail Audit Log (backend admin only — inaccessible to MCP!)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS audit_logs (
    id                  BIGSERIAL PRIMARY KEY,
    session_id          TEXT,
    channel             TEXT NOT NULL CHECK (channel IN ('text', 'voice', 'eval')),
    employee_id         VARCHAR(16),
    user_query_redacted TEXT NOT NULL,
    route               TEXT NOT NULL,
    guard_status        TEXT NOT NULL,
    guard_score         DOUBLE PRECISION,
    pii_entities_found  JSONB NOT NULL DEFAULT '[]'::jsonb,
    sources_used        JSONB NOT NULL DEFAULT '[]'::jsonb,
    tools_called        JSONB NOT NULL DEFAULT '[]'::jsonb,
    latency_ms          INTEGER,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Seed Synthetic Employees (incl. E102 from assignment spec)
-- ----------------------------------------------------------------------------

INSERT INTO employees (
    employee_id, full_name, department, role_title, location, work_mode,
    manager_id, manager_name, hire_date, employment_status, work_email,
    personal_email, phone, home_address, date_of_birth, ssn, bank_account, annual_salary_usd
) VALUES
('E101', 'Marcus Vance', 'Engineering', 'VP of Engineering', 'New York, NY', 'hybrid',
 NULL, 'Elena Rostova (CEO)', '2021-03-15', 'active', 'marcus.vance@acme-demo.example',
 'mvance.personal@gmail.example', '+1-555-010-1010', '742 Evergreen Terrace, Apt 4B, New York, NY 10001',
 '1986-04-12', '123-45-6701', 'US00-1122-3344-5501', 215000),

('E102', 'Priya Patel', 'Product', 'Senior Product Manager', 'Austin, TX', 'hybrid',
 'E101', 'Marcus Vance', '2022-08-01', 'active', 'priya.patel@acme-demo.example',
 'priya.patel.home@gmail.example', '+1-555-019-4821', '1840 Congress Ave, Suite 902, Austin, TX 78701',
 '1991-11-03', '987-65-4302', 'US00-8833-2211-9902', 148000),

('E103', 'Jordan Brooks', 'Engineering', 'Staff Backend Engineer', 'Seattle, WA', 'remote',
 'E101', 'Marcus Vance', '2020-06-22', 'active', 'jordan.brooks@acme-demo.example',
 'jbrooks90@outlook.example', '+1-555-014-7732', '501 Pike St, Apt 1201, Seattle, WA 98101',
 '1989-02-27', '456-78-9003', 'US00-4455-6677-8803', 178000),

('E104', 'Aisha Rahman', 'People Operations', 'HR Business Partner', 'Chicago, IL', 'hybrid',
 'E101', 'Marcus Vance', '2023-01-09', 'active', 'aisha.rahman@acme-demo.example',
 'aisha.r.family@yahoo.example', '+1-555-017-2204', '233 S Wacker Dr, Unit 15, Chicago, IL 60606',
 '1993-07-19', '321-54-7604', 'US00-9911-2233-4404', 112000),

('E105', 'Lucas Meyer', 'IT Operations', 'IT Systems Administrator', 'Denver, CO', 'onsite',
 'E101', 'Marcus Vance', '2021-10-11', 'active', 'lucas.meyer@acme-demo.example',
 'lmeyer.denver@gmail.example', '+1-555-012-6645', '1600 Stout St, Denver, CO 80202',
 '1988-09-05', '654-32-1005', 'US00-5566-7788-0005', 104000),

('E106', 'Sofia Alvarez', 'Design', 'Lead Product Designer', 'San Francisco, CA', 'remote',
 'E102', 'Priya Patel', '2024-02-05', 'active', 'sofia.alvarez@acme-demo.example',
 'sofia.design.personal@gmail.example', '+1-555-018-9916', '350 Market St, Apt 6C, San Francisco, CA 94105',
 '1994-12-14', '789-01-2306', 'US00-2244-6688-1106', 142000),

('E107', 'Devon Kim', 'Engineering', 'Junior Software Engineer', 'Remote (Boston, MA)', 'remote',
 'E103', 'Jordan Brooks', '2025-07-01', 'active', 'devon.kim@acme-demo.example',
 'dkim.personal@proton.example', '+1-555-013-5527', '800 Boylston St, Apt 3A, Boston, MA 02199',
 '2001-03-22', '111-22-3307', 'US00-7744-1122-3307', 98000),

('E108', 'Hannah O''Connor', 'Finance', 'Senior Payroll Analyst', 'New York, NY', 'hybrid',
 'E104', 'Aisha Rahman', '2022-04-18', 'active', 'hannah.oconnor@acme-demo.example',
 'hannah.oc@gmail.example', '+1-555-016-3398', '100 Wall St, Apt 21D, New York, NY 10005',
 '1990-06-30', '222-33-4408', 'US00-3322-9988-7708', 118000)
ON CONFLICT (employee_id) DO NOTHING;

INSERT INTO leave_balances (
    employee_id, year, pto_entitled, pto_used, sick_entitled, sick_used, floating_remaining, carryover_days
) VALUES
('E101', 2026, 25.0, 11.0, 10.0, 2.0, 1.0, 3.0),
('E102', 2026, 20.0, 8.5,  10.0, 1.0, 2.0, 4.0),
('E103', 2026, 25.0, 16.0, 10.0, 3.0, 0.0, 5.0),
('E104', 2026, 20.0, 6.0,  10.0, 0.0, 2.0, 2.0),
('E105', 2026, 20.0, 12.0, 10.0, 4.0, 1.0, 0.0),
('E106', 2026, 20.0, 5.0,  10.0, 1.5, 2.0, 0.0),
('E107', 2026, 15.0, 4.0,  10.0, 0.5, 2.0, 0.0),
('E108', 2026, 20.0, 14.5, 10.0, 2.0, 1.0, 3.0)
ON CONFLICT (employee_id, year) DO NOTHING;

INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, days, status, reason) VALUES
('E102', 'pto',      '2026-10-12', '2026-10-16', 5.0, 'approved', 'Family trip'),
('E102', 'pto',      '2026-12-28', '2026-12-30', 3.0, 'pending',  'Year-end break'),
('E103', 'sick',     '2026-11-03', '2026-11-04', 2.0, 'approved', 'Flu recovery'),
('E107', 'floating', '2026-12-24', '2026-12-24', 1.0, 'approved', 'Personal holiday')
ON CONFLICT DO NOTHING;

INSERT INTO assets (asset_id, employee_id, category, model, serial_number, assigned_date, warranty_until, status) VALUES
('AST-1001', 'E101', 'Laptop',  'MacBook Pro 16" M4 Max',       'C02XM401ACME', '2025-02-10', '2028-02-10', 'assigned'),
('AST-1002', 'E102', 'Laptop',  'MacBook Pro 14" M4 Pro',       'C02XM402ACME', '2024-11-04', '2027-11-04', 'assigned'),
('AST-1003', 'E102', 'Monitor', 'Dell UltraSharp U2723QE 27"',  'DL27U23E102',  '2024-11-04', '2027-11-04', 'assigned'),
('AST-1004', 'E103', 'Laptop',  'Lenovo ThinkPad X1 Carbon G12','PF4X1G12E103', '2025-01-15', '2028-01-15', 'assigned'),
('AST-1005', 'E104', 'Laptop',  'MacBook Air 15" M3',           'C02MA15E104',  '2024-06-01', '2027-06-01', 'assigned'),
('AST-1006', 'E105', 'Laptop',  'Dell Latitude 7450',           'DL7450E105',   '2025-03-20', '2028-03-20', 'assigned'),
('AST-1007', 'E106', 'Laptop',  'MacBook Pro 16" M4 Pro',       'C02XM406ACME', '2024-02-12', '2027-02-12', 'assigned'),
('AST-1008', 'E107', 'Laptop',  'MacBook Air 13" M3',           'C02MA13E107',  '2025-07-01', '2028-07-01', 'assigned'),
('AST-1009', 'E108', 'YubiKey', 'YubiKey 5C NFC',               'YK5CE108',     '2024-05-09', '2029-05-09', 'assigned')
ON CONFLICT (asset_id) DO NOTHING;

INSERT INTO holidays (holiday_date, name, region) VALUES
('2026-01-01', 'New Year''s Day',          'Global'),
('2026-01-19', 'Martin Luther King Jr. Day','US'),
('2026-05-25', 'Memorial Day',             'US'),
('2026-07-04', 'Independence Day',         'US'),
('2026-09-07', 'Labor Day',                'US'),
('2026-11-26', 'Thanksgiving Day',         'US'),
('2026-12-25', 'Christmas Day',            'Global'),
('2027-01-01', 'New Year''s Day',          'Global')
ON CONFLICT (holiday_date) DO NOTHING;

INSERT INTO tickets (ticket_id, provider, employee_id, category, priority, title, description, status) VALUES
('MOCK-1001', 'local_mock', 'E102', 'IT', 'medium', 'VPN disconnects on Austin Wi-Fi',
 'WireGuard corporate VPN drops every 20 minutes when working from home.', 'open'),
('MOCK-1002', 'local_mock', 'E107', 'IT', 'low', 'Request Figma viewer license',
 'Need read-only Figma access for sprint design reviews.', 'in_progress'),
('MOCK-1003', 'local_mock', 'E103', 'HR', 'low', 'Verify 2026 PTO carryover balance',
 'Confirm 5 days carried over from 2025 are reflected in Workday.', 'resolved')
ON CONFLICT (ticket_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Least-Privilege Database Roles for the MCP Server
--    * hr_readonly   : SELECT ONLY on HR/IT operational tables (NO audit_logs, NO policy_chunks, NO writes!)
--    * ticket_writer : INSERT + SELECT ONLY on tickets table (for local_mock fallback)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hr_readonly') THEN
        CREATE ROLE hr_readonly LOGIN PASSWORD 'hr_ro_local_dev_pw';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ticket_writer') THEN
        CREATE ROLE ticket_writer LOGIN PASSWORD 'hr_tw_local_dev_pw';
    END IF;
END
$$;

REVOKE ALL ON DATABASE hr_helpdesk FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

GRANT CONNECT ON DATABASE hr_helpdesk TO hr_readonly;
GRANT USAGE ON SCHEMA public TO hr_readonly;
GRANT SELECT ON TABLE employees, leave_balances, leave_requests, assets, holidays, tickets TO hr_readonly;

GRANT CONNECT ON DATABASE hr_helpdesk TO ticket_writer;
GRANT USAGE ON SCHEMA public TO ticket_writer;
GRANT SELECT, INSERT ON TABLE tickets TO ticket_writer;
