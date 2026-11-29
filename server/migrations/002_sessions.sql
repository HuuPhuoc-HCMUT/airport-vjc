-- Sign-in sessions survive a server restart (Render's free plan sleeps and restarts). Only a SHA-256 of the token is stored.
CREATE TABLE sessions (
    token_hash VARCHAR(64) PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
);
