"""Tabelas da primeira versão do esquema com atualizações (08/11/2026), sem nenhum dado.

Não edite: é o ponto de partida de `test_schema_updates.py`, que prova que um banco antigo
chega ao esquema atual.
"""

TABLES = """
CREATE TABLE admin_accounts (
    username VARCHAR NOT NULL,
    password_hash VARCHAR NOT NULL,
    role VARCHAR NOT NULL,
    enabled BOOLEAN NOT NULL,
    session_version INTEGER NOT NULL,
    totp_secret TEXT,
    totp_confirmed BOOLEAN NOT NULL,
    last_totp_counter BIGINT NOT NULL,
    recovery_hashes JSONB NOT NULL,
    pending_nonce_hash VARCHAR,
    failed_attempts INTEGER NOT NULL,
    locked_until TIMESTAMP WITH TIME ZONE,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_admin_role CHECK (role IN ('moderator', 'administrator', 'owner')),
    UNIQUE (username)
);

CREATE UNIQUE INDEX uq_admin_single_owner ON admin_accounts (role) WHERE role = 'owner';

CREATE TABLE units (
    id INTEGER NOT NULL,
    code VARCHAR,
    name VARCHAR NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (code)
);

CREATE TABLE restaurant_menus (
    campus VARCHAR NOT NULL,
    date DATE NOT NULL,
    breakfast JSONB,
    lunch JSONB,
    dinner JSONB,
    synced_at TIMESTAMP WITH TIME ZONE NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_restaurant_menu_campus_date UNIQUE (campus, date)
);

CREATE TABLE demo_records (
    kind VARCHAR NOT NULL,
    record_id UUID NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE materials (
    subject_code VARCHAR NOT NULL,
    semester VARCHAR NOT NULL,
    classroom_number VARCHAR,
    professors JSONB NOT NULL,
    title TEXT NOT NULL,
    kind VARCHAR NOT NULL,
    filename TEXT NOT NULL,
    mime VARCHAR NOT NULL,
    size INTEGER NOT NULL,
    sha256 VARCHAR NOT NULL,
    storage_key VARCHAR NOT NULL,
    uploader_key VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (storage_key)
);

CREATE INDEX ix_materials_uploader_key ON materials (uploader_key);

CREATE INDEX ix_materials_subject_semester ON materials (subject_code, semester);

CREATE TABLE reports (
    target_type VARCHAR NOT NULL,
    target_id UUID NOT NULL,
    reason VARCHAR NOT NULL,
    message TEXT,
    status VARCHAR NOT NULL,
    resolved_at TIMESTAMP WITH TIME ZONE,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX ix_reports_status ON reports (status, created_at);

CREATE TABLE tutorials (
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    body TEXT NOT NULL,
    category VARCHAR NOT NULL,
    author_key VARCHAR NOT NULL,
    status VARCHAR NOT NULL,
    approved_at TIMESTAMP WITH TIME ZONE,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX ix_tutorials_author_key ON tutorials (author_key);

CREATE INDEX ix_tutorials_status ON tutorials (status, category);

CREATE TABLE forum_posts (
    kind VARCHAR NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    campus VARCHAR,
    course_id INTEGER,
    subject_code VARCHAR,
    author_key VARCHAR NOT NULL,
    reply_count INTEGER NOT NULL,
    last_activity_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX ix_forum_posts_activity ON forum_posts (last_activity_at);

CREATE TABLE active_users (
    period VARCHAR NOT NULL,
    key VARCHAR NOT NULL,
    PRIMARY KEY (period, key)
);

CREATE TABLE system_flags (
    key VARCHAR NOT NULL,
    enabled BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (key)
);

CREATE TABLE system_texts (
    key VARCHAR NOT NULL,
    value TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (key)
);

CREATE TABLE admin_sessions (
    account_id UUID NOT NULL,
    token_hash VARCHAR NOT NULL,
    session_version INTEGER NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked BOOLEAN NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(account_id) REFERENCES admin_accounts (id),
    UNIQUE (token_hash)
);

CREATE INDEX ix_admin_sessions_expires_at ON admin_sessions (expires_at);

CREATE INDEX ix_admin_sessions_account_id ON admin_sessions (account_id);

CREATE TABLE tickets (
    number BIGINT GENERATED BY DEFAULT AS IDENTITY,
    secret_hash VARCHAR NOT NULL,
    recovery_hash VARCHAR,
    author_key VARCHAR NOT NULL,
    category VARCHAR NOT NULL,
    title TEXT NOT NULL,
    status VARCHAR NOT NULL,
    priority VARCHAR NOT NULL,
    assigned_to UUID,
    related_type VARCHAR,
    related_id UUID,
    message_count INTEGER NOT NULL,
    closed_at TIMESTAMP WITH TIME ZONE,
    closed_by VARCHAR,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (number),
    FOREIGN KEY(assigned_to) REFERENCES admin_accounts (id) ON DELETE SET NULL
);

CREATE INDEX ix_tickets_queue ON tickets (status, priority, updated_at);

CREATE INDEX ix_tickets_author ON tickets (author_key, status);

CREATE TABLE courses (
    id SERIAL NOT NULL,
    sigaa_id INTEGER,
    name VARCHAR NOT NULL,
    shift VARCHAR,
    unit_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (sigaa_id),
    FOREIGN KEY(unit_id) REFERENCES units (id)
);

CREATE UNIQUE INDEX uq_course_without_sigaa_id ON courses (unit_id, name) WHERE sigaa_id IS NULL;

CREATE TABLE professors (
    siape INTEGER,
    person_id INTEGER,
    name VARCHAR NOT NULL,
    unit_id INTEGER,
    photo VARCHAR,
    description TEXT,
    education JSONB,
    interests TEXT,
    lattes VARCHAR,
    email VARCHAR,
    disciplines JSONB NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (siape),
    UNIQUE (person_id),
    FOREIGN KEY(unit_id) REFERENCES units (id)
);

CREATE TABLE subjects (
    code VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    hours SMALLINT,
    unit_id INTEGER,
    prerequisites JSONB,
    corequisites JSONB,
    equivalences JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (code),
    FOREIGN KEY(unit_id) REFERENCES units (id)
);

CREATE TABLE forum_replies (
    post_id UUID NOT NULL,
    body TEXT NOT NULL,
    author_key VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(post_id) REFERENCES forum_posts (id) ON DELETE CASCADE
);

CREATE INDEX ix_forum_replies_post_id ON forum_replies (post_id);

CREATE TABLE admin_log (
    action VARCHAR NOT NULL,
    target_type VARCHAR,
    target_id VARCHAR,
    detail TEXT,
    actor_id UUID,
    actor_role VARCHAR,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(actor_id) REFERENCES admin_accounts (id)
);

CREATE INDEX ix_admin_log_actor_id ON admin_log (actor_id);

CREATE TABLE ticket_messages (
    ticket_id UUID NOT NULL,
    sender VARCHAR NOT NULL,
    body TEXT NOT NULL,
    admin_id UUID,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(ticket_id) REFERENCES tickets (id) ON DELETE CASCADE,
    FOREIGN KEY(admin_id) REFERENCES admin_accounts (id) ON DELETE SET NULL
);

CREATE INDEX ix_ticket_messages_ticket_id ON ticket_messages (ticket_id);

CREATE TABLE curricula (
    course_id INTEGER NOT NULL,
    sigaa_id INTEGER NOT NULL,
    code VARCHAR NOT NULL,
    valid_from VARCHAR NOT NULL,
    created_year SMALLINT NOT NULL,
    active BOOLEAN NOT NULL,
    shift VARCHAR,
    matrix VARCHAR NOT NULL,
    total_workload SMALLINT,
    required_workload SMALLINT,
    optional_min_workload SMALLINT,
    complementary_min_workload SMALLINT,
    elective_max_workload SMALLINT,
    period_max_workload SMALLINT,
    period_min_workload SMALLINT,
    min_semesters SMALLINT,
    avg_semesters SMALLINT,
    max_semesters SMALLINT,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_curriculum_course_sigaa UNIQUE (course_id, sigaa_id),
    FOREIGN KEY(course_id) REFERENCES courses (id)
);

CREATE INDEX ix_curriculum_course_valid_from ON curricula (course_id, valid_from);

CREATE TABLE classrooms (
    sigaa_id INTEGER,
    number VARCHAR NOT NULL,
    semester VARCHAR NOT NULL,
    schedule VARCHAR,
    room VARCHAR,
    vacancies SMALLINT,
    occupied SMALLINT,
    enrollment_requests SMALLINT,
    reenrollment_requests SMALLINT,
    subject_code VARCHAR NOT NULL,
    front_end_id VARCHAR,
    statistics JSONB,
    statistics_synced_at TIMESTAMP WITH TIME ZONE,
    lessons_created_at TIMESTAMP WITH TIME ZONE,
    progress_taught SMALLINT,
    progress_total SMALLINT,
    progress_percentage SMALLINT,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_classroom_subject_number UNIQUE (subject_code, number, semester),
    FOREIGN KEY(subject_code) REFERENCES subjects (code)
);

CREATE INDEX ix_classrooms_front_end_id ON classrooms (front_end_id);

CREATE TABLE professor_reviews (
    professor_id UUID NOT NULL,
    subject_code VARCHAR,
    rating SMALLINT NOT NULL,
    comment TEXT,
    attendance VARCHAR,
    token_hash VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(professor_id) REFERENCES professors (id) ON DELETE CASCADE
);

CREATE INDEX ix_professor_reviews_professor_id ON professor_reviews (professor_id);

CREATE TABLE curriculum_components (
    curriculum_id UUID NOT NULL,
    subject_code VARCHAR NOT NULL,
    period SMALLINT,
    kind VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_curriculum_component UNIQUE (curriculum_id, subject_code, kind, period),
    FOREIGN KEY(curriculum_id) REFERENCES curricula (id)
);

CREATE INDEX ix_curriculum_component_period ON curriculum_components (curriculum_id, period);

CREATE TABLE classroom_professors (
    classroom_id UUID NOT NULL,
    professor_id UUID NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_classroom_professor UNIQUE (classroom_id, professor_id),
    FOREIGN KEY(classroom_id) REFERENCES classrooms (id) ON DELETE CASCADE,
    FOREIGN KEY(professor_id) REFERENCES professors (id) ON DELETE CASCADE
);

CREATE INDEX ix_classroom_professors_professor_id ON classroom_professors (professor_id);

CREATE TABLE lessons (
    classroom_id UUID NOT NULL,
    occurred_on DATE NOT NULL,
    start_time TIME WITHOUT TIME ZONE,
    end_time TIME WITHOUT TIME ZONE,
    scheduled BOOLEAN NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_lesson UNIQUE NULLS NOT DISTINCT (classroom_id, occurred_on, start_time),
    FOREIGN KEY(classroom_id) REFERENCES classrooms (id) ON DELETE CASCADE
);

CREATE TABLE shared_statistics (
    classroom_id UUID NOT NULL,
    sharer_key VARCHAR NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (classroom_id, sharer_key),
    FOREIGN KEY(classroom_id) REFERENCES classrooms (id) ON DELETE CASCADE
);

CREATE TABLE classroom_groups (
    classroom_id UUID NOT NULL,
    position SMALLINT NOT NULL,
    platform VARCHAR NOT NULL,
    url TEXT NOT NULL,
    password TEXT,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(classroom_id) REFERENCES classrooms (id) ON DELETE CASCADE
);

CREATE INDEX ix_classroom_groups_classroom_id ON classroom_groups (classroom_id);
"""
