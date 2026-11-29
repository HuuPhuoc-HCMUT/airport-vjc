-- Username/password accounts replace the per-role PINs. kind = 'admin' (manages accounts) or 'staff' (one operational role).
DROP TABLE role_pins;

CREATE TABLE users (
    id INT IDENTITY(1,1) PRIMARY KEY,
    username NVARCHAR(32) NOT NULL UNIQUE,
    kind NVARCHAR(8) NOT NULL CHECK (kind IN ('admin', 'staff')),
    role NVARCHAR(32) NULL,
    salt NVARCHAR(64) NOT NULL,
    hash NVARCHAR(64) NOT NULL,
    active BIT NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL,
    created_by NVARCHAR(32) NULL,
    last_login BIGINT NULL,
    fails INT NOT NULL DEFAULT 0,
    locked_until BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT ck_users_role CHECK ((kind = 'admin' AND role IS NULL) OR (kind = 'staff' AND role IS NOT NULL))
);
