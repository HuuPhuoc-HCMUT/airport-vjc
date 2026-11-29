-- VJ TurnSync schema (SQL Server). Times are epoch milliseconds (BIGINT).
-- Applied once by the migration runner in server/sql.ts; add 002_*.sql for later changes, never edit an applied file.

CREATE TABLE flights (
    id INT IDENTITY(1,1) PRIMARY KEY,
    flight_no NVARCHAR(10) NOT NULL,
    route NVARCHAR(16) NOT NULL,
    reg NVARCHAR(16) NOT NULL,
    ac_type NVARCHAR(8) NOT NULL DEFAULT 'A321',
    stand NVARCHAR(8) NOT NULL,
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
    task NVARCHAR(32) NOT NULL,
    started_at BIGINT NULL,
    finished_at BIGINT NULL,
    PRIMARY KEY (flight_id, task)
);

CREATE TABLE acdm_log (
    id INT IDENTITY(1,1) PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    old_tobt BIGINT NULL,
    tobt BIGINT NOT NULL,
    tsat BIGINT NOT NULL,
    slot_lost BIT NOT NULL DEFAULT 0,
    source NVARCHAR(16) NOT NULL,
    [at] BIGINT NOT NULL
);

CREATE TABLE delays (
    flight_id INT PRIMARY KEY REFERENCES flights(id) ON DELETE CASCADE,
    iata_code NVARCHAR(4) NOT NULL,
    minutes INT NOT NULL,
    task NVARCHAR(32) NULL,
    note NVARCHAR(500) NULL
);

CREATE TABLE loadsheets (
    id INT IDENTITY(1,1) PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    version INT NOT NULL,
    figures NVARCHAR(MAX) NOT NULL,
    zfw INT NOT NULL,
    tow INT NOT NULL,
    notoc NVARCHAR(500) NOT NULL,
    status NVARCHAR(8) NOT NULL CHECK (status IN ('sent', 'signed', 'void')),
    sent_at BIGINT NOT NULL,
    signed_by NVARCHAR(100) NULL,
    signed_at BIGINT NULL,
    sig_hash NVARCHAR(64) NULL,
    CONSTRAINT uq_loadsheets UNIQUE (flight_id, version)
);

CREATE TABLE audit_log (
    id INT IDENTITY(1,1) PRIMARY KEY,
    [at] BIGINT NOT NULL,
    actor NVARCHAR(100) NOT NULL,
    action NVARCHAR(32) NOT NULL,
    flight_id INT NULL REFERENCES flights(id) ON DELETE SET NULL,
    detail NVARCHAR(500) NOT NULL
);

CREATE TABLE resources (
    id INT IDENTITY(1,1) PRIMARY KEY,
    kind NVARCHAR(8) NOT NULL CHECK (kind IN ('staff', 'gse')),
    type NVARCHAR(32) NOT NULL,
    name NVARCHAR(64) NOT NULL UNIQUE
);

CREATE TABLE assignments (
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    resource_id INT NOT NULL REFERENCES resources(id),
    PRIMARY KEY (flight_id, resource_id)
);

CREATE TABLE messages (
    id INT IDENTITY(1,1) PRIMARY KEY,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    type NVARCHAR(4) NOT NULL,
    body NVARCHAR(MAX) NOT NULL,
    created_at BIGINT NOT NULL,
    CONSTRAINT uq_messages UNIQUE (flight_id, type)
);

CREATE TABLE role_pins (
    role NVARCHAR(32) PRIMARY KEY,
    salt NVARCHAR(64) NOT NULL,
    hash NVARCHAR(64) NOT NULL,
    fails INT NOT NULL DEFAULT 0,
    locked_until BIGINT NOT NULL DEFAULT 0
);
