-- Calibre-Web's app.db: the tables the importer reads, with the columns cps/ub.py defines,
-- and the private ones (password, e-mail) it must leave alone. Made-up accounts and reading.
CREATE TABLE user (id INTEGER PRIMARY KEY, name VARCHAR(64), email VARCHAR(120), role SMALLINT, password VARCHAR, kindle_mail VARCHAR(120),
  locale VARCHAR(2), sidebar_view INTEGER, default_language VARCHAR(3), denied_tags VARCHAR, allowed_tags VARCHAR,
  denied_column_value VARCHAR, allowed_column_value VARCHAR, view_settings JSON, kobo_only_shelves_sync INTEGER);
CREATE TABLE book_read_link (id INTEGER PRIMARY KEY, book_id INTEGER, user_id INTEGER, read_status INTEGER NOT NULL, last_modified DATETIME,
  last_time_started_reading DATETIME, times_started_reading INTEGER NOT NULL DEFAULT 0);
CREATE TABLE shelf (id INTEGER PRIMARY KEY, uuid VARCHAR, name VARCHAR, is_public INTEGER, user_id INTEGER, kobo_sync BOOLEAN, created DATETIME, last_modified DATETIME);
CREATE TABLE book_shelf_link (id INTEGER PRIMARY KEY, book_id INTEGER, "order" INTEGER, shelf INTEGER, date_added DATETIME);
CREATE TABLE archived_book (id INTEGER PRIMARY KEY, user_id INTEGER, book_id INTEGER, is_archived BOOLEAN, last_modified DATETIME);
CREATE TABLE kobo_reading_state (id INTEGER PRIMARY KEY, user_id INTEGER, book_id INTEGER, last_modified DATETIME, priority_timestamp DATETIME);
CREATE TABLE kobo_bookmark (id INTEGER PRIMARY KEY, kobo_reading_state_id INTEGER, last_modified DATETIME, location_source VARCHAR,
  location_type VARCHAR, location_value VARCHAR, progress_percent FLOAT, content_source_progress_percent FLOAT);
CREATE TABLE bookmark (id INTEGER PRIMARY KEY, user_id INTEGER, book_id INTEGER, format VARCHAR, bookmark_key VARCHAR);
CREATE TABLE settings (id INTEGER PRIMARY KEY, mail_server VARCHAR, config_calibre_dir VARCHAR, config_read_column INTEGER);

INSERT INTO user (id, name, email, role, password) VALUES
  (1, 'admin', 'admin@example.invalid', 1 | 2 | 4 | 8 | 16 | 64 | 128, 'not-a-real-hash'),
  (2, 'Guest', 'guest@example.invalid', 32, ''),
  (3, 'robin', 'robin@example.invalid', 2 | 16, 'not-a-real-hash');
INSERT INTO book_read_link (book_id, user_id, read_status, last_modified, times_started_reading) VALUES
  (2, 1, 2, '2026-12-20 20:00:00.000000', 1),
  (6, 1, 1, '2025-11-02 18:00:00.123456', 1),
  (4, 1, 0, '2025-01-01 00:00:00', 0),
  (99, 1, 1, '2025-01-01 00:00:00', 1);
INSERT INTO shelf (id, uuid, name, is_public, user_id) VALUES (1, 's1', 'Car rides', 0, 1), (2, 's2', 'favourites', 0, 1), (3, 's3', 'Guest picks', 1, 2);
INSERT INTO book_shelf_link (book_id, "order", shelf) VALUES (6, 1, 1), (3, 1, 2), (1, 1, 3);
INSERT INTO archived_book (user_id, book_id, is_archived) VALUES (1, 6, 1), (1, 7, 0);
INSERT INTO kobo_reading_state (id, user_id, book_id, last_modified) VALUES (1, 1, 2, '2026-12-20 21:00:00');
INSERT INTO kobo_bookmark (kobo_reading_state_id, last_modified, location_value, progress_percent) VALUES (1, '2026-12-20 21:00:00', 'kobo.1.1', 40.0);
INSERT INTO bookmark (user_id, book_id, format, bookmark_key) VALUES (1, 1, 'epub', 'epubcfi(/6/4!/4/2/1:0)');
INSERT INTO settings (id, mail_server, config_calibre_dir, config_read_column) VALUES (1, 'mail.example.invalid', '/books', 0);
