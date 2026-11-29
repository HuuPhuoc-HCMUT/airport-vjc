-- VJ TurnSync schema (PostgreSQL). Times are epoch milliseconds (BIGINT).
-- Applied once by the migration runner in server/sql.ts; add 002_*.sql for later changes, never edit an applied file.

CREATE TABLE flights (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    flight_no VARCHAR(10) NOT NULL,
    route VARCHAR(16) NOT NULL,
    reg VARCHAR(16) NOT NULL,
    ac_type VARCHAR(8) NOT NULL DEFAULT 'A321',
    stand VARCHAR(8) NOT NULL,
    sta BIGINT NOT NULL,
    std BIGINT NOT NULL,
    eta BIGINT NOT NULL,
    on_block BIGINT NULL,
    off_block BIGINT NULL,
    pax_adult INT NOT NULL DEFAULT 0,
    pax_child INT NOT NULL DEFAULT 0,
    pax_infant INT NOT NULL DEFAULT 0,
    bags INT NOT NULL DEFAULT 0,
    tobt BIGINT NULL,
    tobt_sent_at BIGINT NULL,
    tsat BIGINT NULL,
    CONSTRAINT uq_flights UNIQUE (flight_no, std)
);

CREATE TABLE milestones (
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    task VARCHAR(32) NOT NULL,
    started_at BIGINT NULL,
    finished_at BIGINT NULL,
    PRIMARY KEY (flight_id, task)
);

CREATE TABLE acdm_log (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    old_tobt BIGINT NULL,
    tobt BIGINT NOT NULL,
    tsat BIGINT NOT NULL,
    slot_lost BOOLEAN NOT NULL DEFAULT FALSE,
    source VARCHAR(16) NOT NULL,
    "at" BIGINT NOT NULL
);

CREATE TABLE delays (
    flight_id INT PRIMARY KEY REFERENCES flights(id) ON DELETE CASCADE,
    iata_code VARCHAR(4) NOT NULL,
    minutes INT NOT NULL,
    task VARCHAR(32) NULL,
    note VARCHAR(500) NULL
);

CREATE TABLE loadsheets (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    version INT NOT NULL,
    figures TEXT NOT NULL,
    zfw INT NOT NULL,
    tow INT NOT NULL,
    notoc VARCHAR(500) NOT NULL,
    status VARCHAR(8) NOT NULL CHECK (status IN ('sent', 'signed', 'void')),
    sent_at BIGINT NOT NULL,
    signed_by VARCHAR(100) NULL,
    signed_at BIGINT NULL,
    sig_hash VARCHAR(64) NULL,
    CONSTRAINT uq_loadsheets UNIQUE (flight_id, version)
);

CREATE TABLE audit_log (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "at" BIGINT NOT NULL,
    actor VARCHAR(100) NOT NULL,
    action VARCHAR(32) NOT NULL,
    flight_id INT NULL REFERENCES flights(id) ON DELETE SET NULL,
    detail VARCHAR(500) NOT NULL
);

CREATE TABLE resources (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind VARCHAR(8) NOT NULL CHECK (kind IN ('staff', 'gse')),
    type VARCHAR(32) NOT NULL,
    name VARCHAR(64) NOT NULL UNIQUE
);

CREATE TABLE assignments (
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    resource_id INT NOT NULL REFERENCES resources(id),
    PRIMARY KEY (flight_id, resource_id)
);

CREATE TABLE messages (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    type VARCHAR(4) NOT NULL,
    body TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    CONSTRAINT uq_messages UNIQUE (flight_id, type)
);

-- kind = 'admin' (manages accounts) or 'staff' (one operational role).
CREATE TABLE users (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(32) NOT NULL UNIQUE,
    kind VARCHAR(8) NOT NULL CHECK (kind IN ('admin', 'staff')),
    role VARCHAR(32) NULL,
    salt VARCHAR(64) NOT NULL,
    hash VARCHAR(64) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    created_by VARCHAR(32) NULL,
    last_login BIGINT NULL,
    fails INT NOT NULL DEFAULT 0,
    locked_until BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT ck_users_role CHECK ((kind = 'admin' AND role IS NULL) OR (kind = 'staff' AND role IS NOT NULL))
);
