-- id は引き継ぎコードの SHA-256。コードそのものは保存しない
CREATE TABLE saves (
  id TEXT NOT NULL,
  scenario TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (id, scenario)
) WITHOUT ROWID;
