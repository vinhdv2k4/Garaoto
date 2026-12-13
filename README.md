# Gara Lĩnh Nguyễn — Hệ thống quản lý xưởng

> **Logo:** đặt file logo vào `client/public/logo.png` (nền trong suốt là đẹp nhất), sau đó chạy lại `npm run build`. Khi chưa có file, menu hiển thị chữ “LĨNH NGUYỄN” thay cho logo.

Web quản lý gara gồm: phiếu sửa chữa, vật tư/phụ tùng, nhập – xuất – tồn kho, công nợ phải thu khách hàng, nhập/xuất Excel, phân quyền theo vai trò.

- **Backend:** Node.js 22.13+ (khuyên dùng Node 24) + Express. Database là SQLite có sẵn trong Node (`node:sqlite`), không cần cài thêm database server.
- **Frontend:** React + Vite
- **Excel:** exceljs (đọc và ghi `.xlsx`)

## Cài đặt và chạy

```bash
npm run setup      # cài thư viện cho cả server và client (chỉ cần chạy lần đầu)
npm run dev        # chế độ phát triển: server http://localhost:3001, giao diện http://localhost:5173
```

Chạy thật (một cổng duy nhất):

```bash
npm run build      # build giao diện vào client/dist
npm start          # mở http://localhost:3001 (các máy trong mạng LAN vào http://<IP-máy-chủ>:3001)
```

Biến môi trường (không bắt buộc): `PORT` (mặc định 3001), `DATA_DIR` (thư mục chứa database, mặc định `server/data`), `JWT_SECRET` (nếu không đặt, server tự tạo và lưu vào `DATA_DIR`).

### Tài khoản mặc định (tạo tự động ở lần chạy đầu)

| Tên đăng nhập | Mật khẩu | Vai trò |
|---|---|---|
| `chu` | `123456` | Chủ gara |
| `ketoan` | `123456` | Kế toán |
| `nhanvien` | `123456` | Thợ |

**Đổi mật khẩu ngay sau khi đăng nhập** (menu dưới cùng bên trái → Đổi mật khẩu).

## Phân quyền

| Chức năng | Chủ gara | Kế toán | Thợ |
|---|:-:|:-:|:-:|
| Tổng quan (doanh thu, công nợ, giá trị kho) | ✔ | ✔ | chỉ số xe và cảnh báo kho |
| Lập phiếu sửa chữa, tick chọn phụ tùng, gửi duyệt | ✔ | ✔ | ✔ |
| **Duyệt / từ chối phiếu** | ✔ | | |
| **Kiểm tồn kho & xác nhận xuất kho cho phiếu đã duyệt** | ✔ | ✔ | |
| Mở lại, hủy (sau khi đã gửi) hoặc xóa phiếu | ✔ | ✔ | |
| Xem vật tư, tồn kho | ✔ | ✔ | ✔ (không xem giá trị tồn) |
| Thêm, sửa, xóa vật tư | ✔ | ✔ | |
| Nhập kho, xuất kho | ✔ | ✔ | |
| Khách hàng / NCC: thêm, sửa | ✔ | ✔ | ✔ (không xem dư nợ) |
| Công nợ: xem, thu tiền, ghi nợ | ✔ | ✔ | |
| Nhập / xuất Excel, hoàn tác lần nhập | ✔ | ✔ | |
| Quản lý nhân viên, phân quyền, khóa tài khoản | ✔ | | |

Quyền được kiểm tra ở **server** (không chỉ ẩn nút trên giao diện).

## Quy trình phiếu sửa chữa

| Bước | Ai làm | Trạng thái phiếu |
|---|---|---|
| 1. Tiếp nhận xe, bấm **Chọn phụ tùng**, tick các phụ tùng cần dùng (thấy luôn tồn kho), thêm công thợ, bấm **Xác nhận & gửi duyệt** | Thợ | Đang lập → Chờ duyệt |
| 2. Xem phiếu, có thể chỉnh giá, bấm **Duyệt phiếu**, hoặc **Từ chối** kèm lý do (phiếu về lại thợ để sửa rồi gửi lại) | Chủ gara | Chờ duyệt → Đã duyệt (hoặc Bị từ chối) |
| 3. Xem bảng **Kiểm tra tồn kho** (tồn hiện tại, số xuất, tồn sau xuất), bấm **Xác nhận xuất kho & ghi công nợ** | Kế toán | Đã duyệt → Hoàn thành |

- Khi xác nhận xuất kho: phụ tùng bị trừ khỏi kho (dòng Xuất kho có số HĐ = mã phiếu), tiền phụ tùng và tiền công được ghi vào **công nợ** của khách.
- Nếu không đủ hàng, hệ thống báo thiếu. Kế toán có thể nhập kho bổ sung trước, hoặc vẫn xuất (tồn kho sẽ bị âm).
- Số trên menu “Phiếu sửa chữa” báo việc đang chờ từng người: chủ gara thấy số phiếu chờ duyệt, kế toán thấy số phiếu chờ xuất kho, thợ thấy số phiếu bị trả lại.
- Phiếu đã hoàn thành cần sửa: kế toán hoặc chủ bấm **Mở lại phiếu**. Hệ thống hoàn lại kho, xóa công nợ đã ghi, và phiếu quay về bước “Đã duyệt”.
- Bán lẻ phụ tùng không qua sửa chữa: dùng trang **Xuất kho** và tick “Ghi công nợ cho khách”.

## Thu chi, thanh toán, hóa đơn

- **Thu chi (sổ quỹ):** dành cho chủ gara và kế toán.
  - Lập **phiếu thu** (tiền vào) và **phiếu chi** (tiền ra: mua phụ tùng, lương thợ, điện nước mặt bằng, dụng cụ…), chọn tiền mặt hoặc chuyển khoản.
  - Trang hiển thị tồn quỹ đầu kỳ, tổng thu, tổng chi, tồn cuối kỳ và tổng hợp theo loại.
  - Có **Xuất Excel**, **In sổ quỹ** và **In từng phiếu thu/chi** (có số tiền bằng chữ và chỗ ký).
- **Thu tiền khách:** trong phiếu sửa chữa đã duyệt hoặc hoàn thành có khung **Thanh toán**, bấm **Thu tiền** (thu một phần hoặc hết).
  Mỗi lần thu tạo một phiếu thu trong sổ quỹ và tự ghi *Phát sinh Có* vào công nợ của khách.
  Thu tiền ở trang Công nợ cũng tự vào sổ quỹ.
- **Hóa đơn:** trong phiếu sửa chữa bấm **Hóa đơn** (phiếu chưa xong thì nút là **Báo giá**).
  - **In hóa đơn:** khổ A4, chọn máy in trong hộp thoại in.
  - **Xuất Excel:** file đã căn sẵn khổ A4, mở bằng Excel rồi bấm Ctrl+P là in được.
- **Thông tin gara** (chủ gara): tên, địa chỉ, điện thoại, mã số thuế, số tài khoản… in ở đầu hóa đơn và phiếu thu/chi.

> Lưu ý đơn vị: sổ quỹ và phiếu sửa chữa tính bằng **đồng**. Công nợ cũ nhập từ Excel đang tính bằng **nghìn đồng**.
> Vì vậy khi thu tiền ở trang Công nợ cho khoản nợ cũ, hãy bỏ tick "Ghi phiếu thu vào sổ quỹ" rồi lập phiếu thu riêng bằng đồng.

## Mật khẩu

- **Đổi mật khẩu:** bấm biểu tượng chìa khóa ở góc dưới thanh bên trái.
- **Quên mật khẩu (nhân viên, kế toán):** ở trang đăng nhập bấm **Quên mật khẩu?** và nhập tên đăng nhập.
  Chủ gara thấy yêu cầu ở mục **Nhân viên** (có số đỏ trên menu), bấm **Cấp mật khẩu tạm** rồi báo mật khẩu tạm cho nhân viên.
  Đăng nhập bằng mật khẩu tạm thì hệ thống bắt đặt mật khẩu mới ngay.
- **Chủ gara quên mật khẩu:** trên máy chạy server, mở terminal tại thư mục dự án và chạy
  `npm run reset-password -- chu` (thay `chu` bằng tên đăng nhập). Lệnh in ra mật khẩu tạm.

## Nhập / Xuất Excel

Trang **Nhập / Xuất Excel** đọc đúng định dạng 2 file đang dùng:

- **XUẤT NHẬP TỒN.xlsx**: sheet `MÃ VT` → danh mục vật tư (cập nhật theo mã); sheet `NHẬP KHO` / `XUẤT KHO` → các dòng nhập/xuất; sheet `TỒN KHO` bỏ qua vì hệ thống tự tính.
- **Chi tiết công nợ phải thu khách hàng** (VD: *Gara Lĩnh Nguyễn - Gia Lâm.xlsx*): tên khách lấy từ dòng “Khách hàng: …”; dòng “Số dư đầu kỳ” dùng để cân số dư; các dòng có Nợ/Có được ghi vào sổ.

Hệ thống nhận cột theo **tên tiêu đề** (không phân biệt dấu, hoa thường), nên đổi thứ tự cột vẫn đọc được. Cách xử lý các trường hợp đặc biệt:
- Dòng thiếu ngày, thiếu mã hoặc số lượng không hợp lệ: bỏ qua và hiện trong danh sách cảnh báo.
- Nhập lại cùng một file: các dòng đã có sẽ tự bỏ qua, không bị nhân đôi.
- Mỗi lần nhập được lưu trong **Lịch sử nhập file** và có nút **Hoàn tác**.

Xuất ra Excel: danh mục vật tư, bảng nhập kho, bảng xuất kho, báo cáo tồn kho, file Xuất-Nhập-Tồn đủ 4 sheet, tổng hợp công nợ, chi tiết công nợ từng khách (cùng bố cục file gốc, nhập lại được).

> Lưu ý đơn vị: hệ thống lưu số tiền đúng như trong file. File công nợ mẫu đang ghi theo **nghìn đồng** (1.550 = 1.550.000đ), còn file kho ghi theo **đồng**. Nên thống nhất một đơn vị khi nhập liệu.

## Sao lưu

Toàn bộ dữ liệu nằm trong `server/data/gara.db` (cùng các file `gara.db-wal` và `gara.db-shm`). Nên sao lưu cả thư mục `server/data` định kỳ. Cách an toàn nhất là dừng server trước khi copy.

## Cấu trúc thư mục

```
server/src/
  index.js            khởi động Express, phục vụ giao diện đã build
  db.js               schema SQLite + hàm tiện ích
  auth.js             đăng nhập JWT, phân quyền
  routes/             users, catalog (vật tư, khách hàng), stock, ledger, repairs, excel, dashboard
  excel/              import.js (đọc file), export.js (ghi file), common.js
client/src/
  pages/              các màn hình
  components/ui.jsx   modal, ô chọn có tìm kiếm, thông báo...
```
