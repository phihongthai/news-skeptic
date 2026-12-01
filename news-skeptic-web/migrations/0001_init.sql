CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  site_name TEXT NOT NULL DEFAULT '',
  analysis_md TEXT NOT NULL,
  qa_md TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT 'Ẩn danh',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_ip_created ON posts(ip_hash, created_at DESC);
