# News Skeptic Web (Cloudflare Pages + D1)

Landing page cho Chrome Extension **News Skeptic** và kho bài phản biện công khai.

## 1. Cài đặt & Chạy thử Local
```bash
cd news-skeptic-web
npm install
npm run db:migrate:local
npm run dev
```
Mở `http://localhost:8788`. Trên Chrome Extension (cài đặt mặc định đã trỏ `http://localhost:8788`), bấm **Push Web** để đăng thử bài phản biện.

## 2. Deploy lên Cloudflare Pages + D1
```bash
npx wrangler login
npx wrangler d1 create news-skeptic-db
```
Copy `database_id` trả về dán vào `wrangler.toml` (thay `REPLACE_WITH_YOUR_D1_DATABASE_ID`), sau đó chạy:
```bash
npm run db:migrate:remote
npm run deploy
```
Sau khi deploy xong (ví dụ `https://news-skeptic.pages.dev`), vào trang Cài đặt (**⚙**) của Chrome Extension và dán URL đó vào ô **Địa chỉ website News Skeptic**.
