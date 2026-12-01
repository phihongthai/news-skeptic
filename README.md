# News Skeptic

**Đọc báo tỉnh táo. Lột sạch vỏ PR trong 1 cú bấm.**

News Skeptic gồm 2 phần chạy song song:
1. **Chrome Extension (Manifest V3):** Chạy ngay trên Side Panel khi bạn đọc báo, bóc tách nội dung sạch (Readability + selector báo Việt), phân tích **6 góc nhìn** trong **1 lần gọi duy nhất**, hỗ trợ bôi đen giải thích thuật ngữ và đăng công khai lên web bằng 1 click.
2. **Website cộng đồng (Cloudflare Pages + D1):** Landing page giới thiệu + tải extension, kèm kho lưu trữ bài phản biện công khai có Open Graph preview khi chia sẻ qua Zalo/Telegram/Messenger.

- **Website live:** https://news-skeptic.pages.dev
- **Tải bản cài Extension (.zip):** https://news-skeptic.pages.dev/news-skeptic-extension.zip

---

## Kiến trúc thư mục

```text
.
├── news-skeptic-extension/          # Chrome Extension MV3 (zero-build, load trực tiếp)
│   ├── manifest.json
│   └── src/
│       ├── assets/                  # Icons (16/48/128)
│       ├── background/
│       │   └── service-worker.js    # Mở Side Panel, context menu, điều phối tab Gemini Web
│       ├── content/
│       │   ├── content.js           # Bóc tách bài báo (selector báo Việt + Readability) & selection
│       │   └── gemini-web-bridge.js # Cầu nối điều khiển tab gemini.google.com & chuyển DOM -> Markdown
│       ├── options/
│       │   ├── options.html         # Cấu hình nguồn AI, URL website, bút danh, System Prompt
│       │   └── options.js
│       ├── prompts/
│       │   └── presets.js           # Bộ prompt 6 góc nhìn + giải nghĩa thuật ngữ
│       ├── sidepanel/
│       │   ├── index.html           # Giao diện Side Panel
│       │   ├── style.css            # Dark/Light mode, bảng & biểu đồ ASCII
│       │   ├── app.js               # Controller UI, streaming API/Web, Push Web, Export MD
│       │   ├── cache.js             # Lưu cache 20 bài gần nhất (chrome.storage.local)
│       │   └── sections.js          # Tách lọc 6 phần cục bộ
│       └── vendor/                  # Readability.js, marked.umd.js, purify.min.js
│
└── news-skeptic-web/                # Cloudflare Pages + D1
    ├── wrangler.toml
    ├── package.json
    ├── migrations/
    │   ├── 0001_init.sql            # Tạo bảng posts & index
    │   └── 0002_add_url_index.sql   # Index (url, created_at) cho dedupe & góc nhìn khác
    ├── functions/
    │   ├── _middleware.js           # Bơm Open Graph động từ D1 cho /post?id=...
    │   └── api/posts/
    │       ├── index.js             # GET /api/posts (search, phân trang) & POST /api/posts (chống trùng, rate-limit)
    │       └── [id].js              # GET /api/posts/:id + các góc nhìn khác cùng bài báo
    └── public/                      # Landing page, trang chi tiết bài phản biện, assets, extension .zip
```

---

## Tính năng chính

### Chrome Extension (`news-skeptic-extension`)
- **6 góc nhìn trong 1 lượt gọi:**
  1. **Trần trụi** — Lột vỏ mỹ từ, tách sự thật đã xảy ra với lời hứa/suy đoán.
  2. **Soi lợi ích & PR** — Ai hưởng lợi, chiêu trò định hướng, chi phí ẩn đẩy lên ai.
  3. **Bắt lỗi logic** — Số liệu thiếu mẫu số, ngụy biện, đánh tráo khái niệm.
  4. **Bài học rút ra** — Quy luật vận hành thực tế đằng sau sự kiện.
  5. **Hành động cho người dân** — Nên làm gì và cần tránh gì để bảo vệ túi tiền.
  6. **Cơ hội** — Trong nguy có cơ: dịch chuyển dòng tiền, khoảng trống thị trường.
- **2 chế độ AI linh hoạt:**
  - **Gemini Web (mặc định, miễn phí):** Tận dụng tab `gemini.google.com` đang đăng nhập sẵn (có tùy chọn hỏi tiếp vào chat cũ hoặc mở New Chat).
  - **Gemini API (BYOK):** Gọi thẳng `generativelanguage.googleapis.com` SSE stream (2–4 giây/bài), lưu API Key cục bộ trong trình duyệt.
- **Lọc 6 tab cục bộ + Cache 20 bài gần nhất:** Chuyển qua lại giữa các góc nhìn hoặc quay lại bài báo cũ hoàn toàn không gọi lại AI.
- **Bôi đen hỏi thuật ngữ:** Chuột phải chọn *"Giải thích thuật ngữ này (News Skeptic)"* hoặc bôi đen trực tiếp trên trang.
- **Push Web & Export Markdown:** 1 click đẩy lên feed công khai kèm link chia sẻ hoặc copy toàn bộ ra Markdown.

### Website cộng đồng (`news-skeptic-web`)
- **Landing Page + Feed công khai:** Tìm kiếm theo tiêu đề/nguồn báo, phân trang ("Xem thêm"), đăng bài thủ công qua modal.
- **Trang chi tiết bài phản biện (`/post?id=...`):** Bộ lọc 6 phần đồng bộ vào URL (`?section=...`), hiển thị Q&A đi kèm và liên kết các góc nhìn phản biện khác cho cùng 1 bài báo.
- **Open Graph động:** `functions/_middleware.js` đọc dữ liệu bài viết từ D1 và bơm `og:title`, `og:description`, `og:image` để hiển thị preview chuẩn khi gửi qua Zalo, Telegram, Messenger.
- **Chống spam & chống trùng thông minh:**
  - Rate-limit 10 bài/giờ/IP (hash IP bằng SHA-256).
  - Chuẩn hóa URL (xóa `utm_*`, `fbclid`, `gclid`, `#hash`).
  - Trùng nội dung từ người khác: giữ nguyên bài cũ, không cho ghi đè. Cùng IP trong 15 phút: cập nhật bài của chính mình. Người khác / góc nhìn khác trên cùng URL: tạo bài độc lập.

---

## Cài đặt & Sử dụng Extension

1. Tải bản `.zip` từ [news-skeptic.pages.dev/news-skeptic-extension.zip](https://news-skeptic.pages.dev/news-skeptic-extension.zip) (hoặc clone repo này và lấy thư mục `news-skeptic-extension/`).
2. Mở Chrome -> truy cập `chrome://extensions/` -> bật **Developer mode**.
3. Bấm **Load unpacked** -> chọn thư mục `news-skeptic-extension/`.
4. **Nếu dùng chế độ Gemini Web (mặc định):** Đăng nhập và mở sẵn 1 tab `https://gemini.google.com/app`.
5. Mở một bài báo bất kỳ, bấm icon News Skeptic (hoặc `Option + S` trên macOS / `Alt + S` trên Windows).

---

## Tự chạy & Deploy Website (Cloudflare Pages + D1)

### Chạy thử Local
```bash
cd news-skeptic-web
npm install
npm run db:migrate:local
npx wrangler d1 execute news-skeptic-db --local --persist-to=.wrangler/state --file=./migrations/0002_add_url_index.sql
npm run dev
```
Truy cập `http://localhost:8788`.

### Deploy lên Cloudflare Pages của riêng bạn
```bash
cd news-skeptic-web
npx wrangler login
npx wrangler d1 create news-skeptic-db
# Dán database_id trả về vào wrangler.toml

npm run db:migrate:remote
npx wrangler d1 execute news-skeptic-db --remote --file=./migrations/0002_add_url_index.sql
npx wrangler pages project create news-skeptic --production-branch=main
npm run deploy
```

*(Tùy chọn bảo mật)* Đặt biến môi trường `IP_HASH_SALT` trong Cloudflare Pages -> Settings -> Environment variables để salt hash IP riêng cho hệ thống của bạn.

---

## API Reference

| Method | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/api/posts?limit=24&offset=0&q=...` | Lấy danh sách bài phản biện mới nhất (có tìm kiếm, trích đoạn 350 ký tự, `hasMore`, `nextOffset`). |
| `POST` | `/api/posts` | Đăng bài phản biện mới (`url`, `title`, `site_name`, `analysis_md`, `qa_md`, `author_name`). |
| `GET` | `/api/posts/:id` | Lấy chi tiết bài phản biện kèm `otherPerspectives` (các góc nhìn khác cùng URL). |

---

## License

[MIT](./LICENSE)
