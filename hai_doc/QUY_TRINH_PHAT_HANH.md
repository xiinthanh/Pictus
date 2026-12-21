# Đóng gói, phát hành và tự cập nhật Pictus

Theo cách làm của Elpita (`261003_PDFsecondhand/docs/auto-update-implementation.md`),
nhưng dùng thứ Tauri 2 có sẵn thay vì tự viết updater.

| Elpita (Qt) | Pictus (Tauri 2) |
|---|---|
| `UpdateService` tự viết: GET manifest, tải theo khối, SHA-256 | Plugin chính thức `tauri-plugin-updater` |
| Manifest JSON trên GitHub Pages, tạo bằng `create-update-manifest.ps1` | `latest.json` do workflow **Release** (tauri-action) tạo và upload vào chính release |
| SHA-256 + kích thước: phát hiện file hỏng, **không** chứng minh người phát hành | Chữ ký minisign: phát hiện file hỏng **và** chứng minh bản cài do chủ khoá ký |
| Repo phát hành riêng `elpita-updates` | Release của repo `xiinthanh/Pictus` (public) |
| Help → Update settings (nhập URL) | Không có: endpoint cố định trong `tauri.conf.json` |
| `DocumentManager::canLeaveAll()` trước khi cài | `confirmDiscard()` (hỏi lưu mô hình) trước khi cài |
| `ShellExecuteExW` chạy bộ cài rồi `quit()` | `update.install()`: chạy NSIS ở chế độ `passive`, app tự thoát |

## Luồng người dùng

- 3 giây sau khi mở app (bản build, không phải `pnpm tauri dev`), Pictus kiểm tra ngầm.
  Đã mới nhất, mất mạng, lỗi server: không hiện hộp thoại, lỗi chỉ hiện ở thanh trạng thái.
  Đang mở hộp thoại khác: chỉ báo ở thanh trạng thái "Pictus X is available".
- **Help → Check for updates…**: kiểm tra theo yêu cầu, luôn có thông báo rõ (mới nhất / lỗi / có bản mới).
- Có bản mới: hộp thoại ghi phiên bản hiện tại, phiên bản mới, release notes; nút **Later / Download**.
- Download: tiến độ % ở thanh trạng thái (không bao giờ hiện 100% trước khi tải xong);
  người dùng vẫn làm việc tiếp được. Chữ ký được kiểm khi tải xong; sai chữ ký = báo lỗi, không cài.
- Tải xong: **Later / Install now**. Later giữ bản đã tải trong phiên; lần bấm Help kế tiếp vào thẳng bước cài.
- Install now: hỏi lưu mô hình chưa lưu (Cancel = không cài). Sau đó chạy bộ cài, Pictus thoát,
  bộ cài cài đè rồi mở lại Pictus. Trong lúc này AI (MCP) bị chặn sửa mô hình (`whileBusy`).
- Khác Elpita: **không có nút huỷ khi đang tải** (plugin không có API huỷ); timeout tải 10 phút, kiểm tra 10 giây.

Code: [updates.ts](../src/lib/updates.ts) (luồng), [core/update.ts](../src/lib/core/update.ts)
(tiến độ, nội dung hộp thoại, có test [update.test.ts](../tests/update.test.ts)),
[MenuBar.svelte](../src/lib/ui/MenuBar.svelte) (menu Help), [+page.svelte](../src/routes/+page.svelte) (kiểm tra lúc mở).

## Khoá ký (làm một lần)

- Đã tạo ngày 2026-12-21 trên máy Hải: `C:\Users\Admin\.tauri\pictus.key` (khoá bí mật),
  `pictus.key.password` (mật khẩu), `pictus.key.pub` (khoá công khai, đã chép vào
  `plugins.updater.pubkey` trong `tauri.conf.json`). Key id: `87C835E8A0742FED`.
- **Sao lưu 3 file này ra chỗ an toàn** (USB/kho mật khẩu). Mất khoá bí mật = các bản đã cài
  **không bao giờ** nhận được cập nhật nữa (phải gửi bộ cài mới cho từng người).
- CẤM commit khoá bí mật/mật khẩu, CẤM dán vào chat, issue, log.
- Chủ repo (`xiinthanh`, cần quyền admin) thêm 2 secret ở GitHub → Settings → Secrets and variables → Actions:
  - `TAURI_SIGNING_PRIVATE_KEY` = toàn bộ nội dung file `pictus.key`
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = nội dung file `pictus.key.password`
- Workflow dừng ngay ở bước "Check the signing key is set" nếu thiếu secret.

## Quy trình phát hành (mỗi lần)

1. Trên nhánh mới từ `main`:
   ```sh
   node scripts/bump-version.mjs 0.2.0 --dry-run   # xem trước
   node scripts/bump-version.mjs 0.2.0
   ```
   Script đổi version trong `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`,
   `src-tauri/Cargo.lock`; từ chối nếu version không lớn hơn bản hiện tại (bản cũ sẽ không cập nhật).
2. Viết release notes trong `RELEASE_NOTES.md`, ngay dưới dòng `# Pictus 0.2.0` (văn bản thường,
   ngắn; người dùng đọc trong hộp thoại cập nhật). Mở PR `chore: release v0.2.0`, merge.
3. Tag và push (chỉ lead):
   ```sh
   git switch main && git pull
   git tag v0.2.0
   git push origin v0.2.0
   ```
4. Workflow **Release**: kiểm version khớp tag, kiểm `RELEASE_NOTES.md`, chạy test, build và **ký**
   bộ cài NSIS + MSI, upload `latest.json` + `.sig` vào một release **nháp** (draft).
   Draft chưa phải "latest" nên chưa bản cài nào thấy nó.
5. Kiểm release nháp trước khi publish:
   ```sh
   node scripts/verify-release.mjs v0.2.0
   ```
   Kiểm: version trong `latest.json` = tag, có release notes, URL trỏ đúng bộ cài NSIS
   `_x64-setup.exe` của chính tag này, file đó có trong assets, chữ ký trong `latest.json` = file `.sig`,
   và **key id của chữ ký = key id trong `tauri.conf.json`** (bắt lỗi secret bị đặt nhầm khoá).
   Báo "Do not publish" = không publish, sửa rồi chạy lại workflow.
6. Publish release trên GitHub. Từ lúc này mọi bản cài sẽ thấy bản mới (lúc mở app hoặc Help).
7. Thử ngay sau publish (bắt buộc): mở bản cũ đã cài → Help → Check for updates → Download → Install now →
   app thoát, cài đè, mở lại đúng version mới, mở được file `.pictus` cũ.

Lỗi sau khi publish: không xoá release cũ. Sửa lỗi rồi phát hành version cao hơn (client không hạ version).
Có thể chuyển release lỗi về draft để các bản cài thôi thấy nó (URL `latest` lùi về bản trước).

## Lưu ý kỹ thuật

- `createUpdaterArtifacts` chỉ bật trong `src-tauri/tauri.release.conf.json` (workflow truyền
  `--config`), để `pnpm tauri build` trên máy dev vẫn chạy khi không có khoá.
  Build thử đúng như CI: đặt `TAURI_SIGNING_PRIVATE_KEY` (đường dẫn file khoá) và
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, rồi `pnpm tauri build --config src-tauri/tauri.release.conf.json --bundles nsis`.
- `updaterJsonPreferNsis: true`: cập nhật dùng `setup.exe` (cùng loại người dùng cài lần đầu).
  Dùng `.msi` sẽ cài thành một bản thứ hai song song.
- Release notes nằm ở cả trang GitHub và `latest.json`. Phần hướng dẫn cài sau dòng `<!-- install -->`
  chỉ hiện trên trang GitHub; app cắt bỏ (`INSTALL_HELP_MARKER`).
- Bộ cài chưa ký Authenticode: Windows SmartScreen cảnh báo lần cài đầu. Chữ ký minisign chỉ dành cho updater,
  không thay được chứng thư số Windows. Phát hành rộng thì cần mua code-signing certificate.
- Endpoint `https://github.com/xiinthanh/Pictus/releases/latest/download/latest.json` cần repo public.
  Đổi chủ/tên repo = bản cũ mất đường cập nhật (GitHub có redirect khi đổi tên, nhưng đừng dựa vào).
- Quyền app: `updater:default`, `process:allow-restart` trong `src-tauri/capabilities/default.json`.
