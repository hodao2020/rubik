# Rubik Hướng Dẫn (PWA)

Web app quét khối Rubik 3×3 bằng camera, tìm lời giải (thuật toán Kociemba, ~20 bước) và hướng dẫn xoay bằng hình 3D, chỉnh được tốc độ.

## Cấu trúc
- `index.html`, `styles.css`, `app.js`: giao diện, camera, nhận màu, khối 3D (CSS 3D, không thư viện ngoài)
- `solver.js` + `solver-worker.js`: bộ giải chạy nền (Web Worker)
- `sw.js`, `manifest.webmanifest`, `icons/`: PWA (cài lên màn hình chính, tự cập nhật, chạy offline)

## Đưa lên mạng (bắt buộc HTTPS để dùng camera)
Host tĩnh nào cũng được, chỉ cần upload nguyên thư mục này:
- **GitHub Pages**: tạo repo → upload các file → Settings → Pages → Branch `main` / root.
- **Cloudflare Pages / Netlify**: kéo thả thư mục vào trang deploy.

## Cài trên iPhone (không cần ký)
Mở link bằng **Safari** → nút **Chia sẻ** → **Thêm vào MH chính**.

## Cập nhật
Sửa file rồi upload lại. Service worker dùng chiến lược network-first, nên mỗi lần mở app khi có mạng sẽ lấy bản mới.
Nên tăng `VERSION` trong `sw.js` và `APP_VERSION` trong `app.js` để app hiện thông báo "Đã có bản cập nhật".

## Chạy thử trên máy
`python3 -m http.server 8000` trong thư mục này → mở http://localhost:8000
