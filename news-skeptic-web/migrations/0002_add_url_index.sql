CREATE INDEX IF NOT EXISTS idx_posts_url_created ON posts(url, created_at DESC);
