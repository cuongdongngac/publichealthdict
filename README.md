# Template Từ điển Chuyên ngành Song ngữ (Docling MD → LLM → VitePress PWA)

Bộ khung tái sử dụng để xây dựng nhanh web từ điển song ngữ Anh–Việt offline (PWA, hỗ trợ đầy đủ công thức LaTeX/KaTeX, bảng Markdown, hình minh họa, tìm kiếm tiếng Việt không dấu, tham chiếu chéo bấm nhảy).

## Cách dùng cho một từ điển mới

1. **Copy toàn bộ thư mục `_TEMPLATE/`** sang thư mục dự án từ điển mới của bạn.
2. **Đặt file Markdown kết xuất từ Docling** (kèm thư mục ảnh nếu có) vào `source/` (ví dụ `source/book.md` và `source/images/`).
   - *Lưu ý khi chạy Docling*: ưu tiên xuất ảnh chế độ `referenced` hoặc `embedded` để không mất hình vẽ/biểu đồ.
3. **Chỉnh sửa `dict.config.json`** (duy nhất 1 file): điền `slug`, ngôn ngữ nguồn (`sourceLang`, `sourceLangLabel`, `letterBandMode`), tên từ điển, lĩnh vực chuyên ngành, màu thương hiệu, chữ icon, và đường dẫn `source.markdownFile`.
   - *Hỗ trợ đa hệ chữ (vd Nga–Việt, Hy Lạp–Việt)*: chỉ cần đặt `"sourceLang": "ru"`, `"sourceLangLabel": "RU"`, `"sourceLangNameVi": "tiếng Nga"`, giữ `"letterBandMode": "auto"` — web sẽ tự động tách thành **2 dải chữ cái độc lập** (`VI` Latin và `RU` Cyrillic `А–Я`), tự sắp xếp theo chuẩn bảng chữ cái tiếng Nga và giữ nguyên `Й` ≠ `И` khi tìm kiếm.
4. **Cài đặt & đồng bộ cấu hình**:
   ```bash
   npm run setup
   npm run sync
   ```
5. **Chạy pipeline dữ liệu** (hoặc giao trực tiếp cho AI Agent làm theo `AGENTS.md`):
   ```bash
   # 1. Khảo sát & tách mục từ từ Docling Markdown -> data/source.jsonl
   npm run parse:inspect
   npm run parse

   # 2. Gợi ý thuật ngữ cốt lõi -> cập nhật data/glossary.json
   npm run batch:glossary -- --write-draft

   # 3A. Dịch bằng LLM API (copy .env.example -> .env và điền API key)
   npm run translate:dry
   npm run translate -- --limit 20   # dịch thử pilot 20 mục
   npm run translate                 # dịch toàn bộ (tự resume)

   # 3B. Hoặc dịch theo lô bằng AI Agent (không cần API key)
   npm run batch:export -- --size 20 --count 4
   # (Agent dịch _work/batches/batch-*.json -> batch-*.vi.json)
   npm run batch:import
   npm run batch:status

   # 4. Render HTML + KaTeX + copy ảnh + liên kết tham chiếu chéo
   npm run build-dict

   # 5. Kiểm tra tự động 3 nhóm (toàn vẹn, hồi quy, tìm kiếm + i18n)
   npm run check

   # 6. Build web VitePress (+ đóng dấu Service Worker)
   npm run build
   ```
6. *(Tùy chọn)* Xuất ngược sang XML Lexonomy nếu cần biên tập trên Lexonomy:
   ```bash
   npm run export-xml
   ```

## Cấu trúc thư mục

- `AGENTS.md`: quy trình chi tiết từng bước để AI Agent tự vận hành dự án.
- `dict.config.json`: cấu hình trung tâm cho toàn bộ từ điển, màu sắc, PWA và bộ dịch.
- `source/`: file `.md` và thư mục ảnh xuất từ Docling (có sẵn `sample.md` để test nhanh).
- `data/`: dữ liệu trung gian dạng JSONL (`source.jsonl`, `bilingual.jsonl`) và `glossary.json`.
- `_tools/`: toàn bộ script chuyển đổi, dịch LLM, batch helper, kiểm định QA, tạo icon, xuất XML.
- `site/`: ứng dụng VitePress (deploy trực tiếp lên Vercel với **Root Directory = `site`**).
- `docs/`: các rule chi tiết về dịch thuật (`TRANSLATION_GUIDE.md`), giao diện (`NAVIGATION_RULE.md`) và PWA (`PWA_UPDATE_RULE.md`).
