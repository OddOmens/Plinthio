-- A calibre library's metadata.db: the tables and columns the importer reads, as calibre
-- defines them (resources/metadata_sqlite.sql, plus a few custom columns and calibre 5's
-- annotations table). Made-up books' reading; nobody's real data. calibre's triggers call
-- its own SQL functions, so they're left out.
CREATE TABLE books (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL DEFAULT 'Unknown' COLLATE NOCASE, sort TEXT COLLATE NOCASE,
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP, pubdate TIMESTAMP DEFAULT CURRENT_TIMESTAMP, series_index REAL NOT NULL DEFAULT 1.0,
  author_sort TEXT COLLATE NOCASE, isbn TEXT DEFAULT "" COLLATE NOCASE, lccn TEXT DEFAULT "" COLLATE NOCASE, path TEXT NOT NULL DEFAULT "",
  flags INTEGER NOT NULL DEFAULT 1, uuid TEXT, has_cover BOOL DEFAULT 0, last_modified TIMESTAMP NOT NULL DEFAULT "2000-01-01 00:00:00+00:00");
CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, sort TEXT COLLATE NOCASE, link TEXT NOT NULL DEFAULT "", UNIQUE(name));
CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, author INTEGER NOT NULL, UNIQUE(book, author));
CREATE TABLE identifiers (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, type TEXT NOT NULL DEFAULT "isbn" COLLATE NOCASE, val TEXT NOT NULL COLLATE NOCASE, UNIQUE(book, type));
CREATE TABLE ratings (id INTEGER PRIMARY KEY, rating INTEGER CHECK(rating > -1 AND rating < 11), link TEXT NOT NULL DEFAULT '', UNIQUE (rating));
CREATE TABLE books_ratings_link (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, rating INTEGER NOT NULL, UNIQUE(book, rating));
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, link TEXT NOT NULL DEFAULT '', UNIQUE (name));
CREATE TABLE books_tags_link (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, tag INTEGER NOT NULL, UNIQUE(book, tag));
CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, sort TEXT COLLATE NOCASE, link TEXT NOT NULL DEFAULT '', UNIQUE (name));
CREATE TABLE books_series_link (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, series INTEGER NOT NULL, UNIQUE(book));
CREATE TABLE data (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, format TEXT NOT NULL COLLATE NOCASE, uncompressed_size INTEGER NOT NULL, name TEXT NOT NULL, UNIQUE(book, format));
CREATE TABLE custom_columns (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, name TEXT NOT NULL, datatype TEXT NOT NULL,
  mark_for_delete BOOL DEFAULT 0 NOT NULL, editable BOOL DEFAULT 1 NOT NULL, display TEXT DEFAULT "{}" NOT NULL,
  is_multiple BOOL DEFAULT 0 NOT NULL, normalized BOOL NOT NULL, UNIQUE(label));
CREATE TABLE custom_column_1 (id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER, value BOOL NOT NULL, UNIQUE(book));
CREATE TABLE custom_column_2 (id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER, value timestamp NOT NULL, UNIQUE(book));
CREATE TABLE custom_column_3 (id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER, value INT NOT NULL, UNIQUE(book));
CREATE TABLE custom_column_4 (id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER, value BOOL NOT NULL, UNIQUE(book));
CREATE TABLE custom_column_5 (id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER, value BOOL NOT NULL, UNIQUE(book));
CREATE TABLE annotations (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, format TEXT NOT NULL COLLATE NOCASE, user_type TEXT NOT NULL,
  user TEXT NOT NULL, timestamp REAL NOT NULL, annot_id TEXT NOT NULL, annot_type TEXT NOT NULL, annot_data TEXT NOT NULL,
  searchable_text TEXT NOT NULL DEFAULT "", UNIQUE(book, user_type, user, format, annot_type, annot_id));

INSERT INTO books (id, title, series_index, path, uuid) VALUES
  (1, 'Pride and Prejudice', 1.0, 'Jane Austen/Pride and Prejudice (1)', '0b5e8a1c-0000-4000-8000-000000000001'),
  (2, 'The Left Hand of Darkness', 1.0, 'Ursula K. Le Guin/The Left Hand of Darkness (2)', '0b5e8a1c-0000-4000-8000-000000000002'),
  (3, 'Piranesi', 1.0, 'Susanna Clarke/Piranesi (3)', '0b5e8a1c-0000-4000-8000-000000000003'),
  (4, 'Never Opened', 1.0, 'Some One/Never Opened (4)', '0b5e8a1c-0000-4000-8000-000000000004'),
  (5, 'Unknown Novel', 1.0, 'Nobody Known/Unknown Novel (5)', '0b5e8a1c-0000-4000-8000-000000000005'),
  (6, 'Project Hail Mary', 1.0, 'Andy Weir/Project Hail Mary (6)', '0b5e8a1c-0000-4000-8000-000000000006'),
  (7, 'Dune', 1.0, 'Frank Herbert/Dune (7)', '0b5e8a1c-0000-4000-8000-000000000007');
INSERT INTO authors (id, name, sort) VALUES (1, 'Jane Austen', 'Austen, Jane'), (2, 'Ursula K. Le Guin', 'Le Guin, Ursula K.'),
  (3, 'Susanna Clarke', 'Clarke, Susanna'), (4, 'Some One', 'One, Some'), (5, 'Nobody Known', 'Known, Nobody'), (6, 'Andy Weir', 'Weir, Andy'),
  (7, 'Frank Herbert', 'Herbert, Frank');
INSERT INTO books_authors_link (book, author) VALUES (1, 1), (2, 2), (3, 3), (4, 4), (5, 5), (6, 6), (7, 7);
INSERT INTO identifiers (book, type, val) VALUES (2, 'isbn', '9780441478125'), (2, 'goodreads', '18423'), (3, 'amazon', 'B08B9C2W3H');
INSERT INTO ratings (id, rating) VALUES (1, 8), (2, 10);
INSERT INTO books_ratings_link (book, rating) VALUES (1, 1), (3, 2);
INSERT INTO tags (id, name) VALUES (1, 'Favourites'), (2, 'Classics');
INSERT INTO books_tags_link (book, tag) VALUES (1, 1), (1, 2), (3, 1);
INSERT INTO series (id, name, sort) VALUES (1, 'Dune', 'Dune');
INSERT INTO books_series_link (book, series) VALUES (7, 1);
INSERT INTO data (book, format, uncompressed_size, name) VALUES
  (1, 'EPUB', 1000, 'Pride and Prejudice - Jane Austen'),
  (2, 'EPUB', 1000, 'The Left Hand of Darkness - Ursula K. Le Guin'),
  (3, 'PDF', 1000, 'Piranesi - Susanna Clarke'),
  (3, 'EPUB', 1000, 'Piranesi - Susanna Clarke'),
  (6, 'M4B', 1000, 'Project Hail Mary - Andy Weir'),
  (7, 'EPUB', 1000, 'Dune - Frank Herbert');

-- #read and #date_read as people make them, #percent_read as Kobo Utilities fills it, #owned
-- (a yes/no that isn't about reading), and a deleted #is_read calibre hasn't dropped yet.
INSERT INTO custom_columns (id, label, name, datatype, mark_for_delete, normalized) VALUES
  (1, 'read', 'Read', 'bool', 0, 0), (2, 'date_read', 'Date read', 'datetime', 0, 0), (3, 'percent_read', 'Percent read', 'int', 0, 0),
  (4, 'owned', 'Owned', 'bool', 0, 0), (5, 'is_read', 'Old read', 'bool', 1, 0);
INSERT INTO custom_column_1 (book, value) VALUES (1, 1), (5, 1), (3, 0);
INSERT INTO custom_column_2 (book, value) VALUES (1, '2026-03-01 18:30:00+00:00'), (5, '0101-01-01 00:00:00+00:00');
INSERT INTO custom_column_3 (book, value) VALUES (7, 55), (3, 0);
INSERT INTO custom_column_4 (book, value) VALUES (3, 1);
INSERT INTO custom_column_5 (book, value) VALUES (4, 1);

INSERT INTO annotations (book, format, user_type, user, timestamp, annot_id, annot_type, annot_data, searchable_text) VALUES
  (1, 'EPUB', 'local', 'viewer', 1767261600, 'a1', 'highlight',
   '{"type":"highlight","uuid":"a1","start_cfi":"/2/4/2/1:0","end_cfi":"/2/4/2/1:120","spine_index":1,"spine_name":"OEBPS/ch2.xhtml","highlighted_text":"It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.","notes":"The famous opening.","style":{"kind":"color","type":"builtin","which":"yellow"},"timestamp":"2026-01-01T10:00:00.000Z","toc_family_titles":["Volume I","Chapter 1"]}', ''),
  (1, 'EPUB', 'local', 'viewer', 1767348000, 'a2', 'highlight',
   '{"type":"highlight","uuid":"a2","highlighted_text":"Mr. Bennet was among the earliest of those who waited on Mr. Bingley.","style":{"kind":"color","type":"builtin","which":"red"},"timestamp":"2026-01-02T10:00:00.000Z","toc_family_titles":["Volume I","Chapter 2"]}', ''),
  (1, 'EPUB', 'web', 'reader', 1767434400, 'a3', 'highlight',
   '{"type":"highlight","uuid":"a3","highlighted_text":"However little known the feelings or views of such a man may be","style":{"kind":"decoration","type":"builtin","which":"wavy"},"timestamp":"2026-01-03T10:00:00.000Z"}', ''),
  (1, 'EPUB', 'local', 'viewer', 1767520800, 'a4', 'highlight',
   '{"type":"highlight","uuid":"a4","removed":true,"timestamp":"2026-01-04T10:00:00.000Z"}', ''),
  (1, 'EPUB', 'local', 'viewer', 1767607200, 'b1', 'bookmark',
   '{"type":"bookmark","title":"Ball","pos":"epubcfi(/6/4!/4/2)","pos_type":"epubcfi","timestamp":"2026-01-05T10:00:00.000Z"}', '');
