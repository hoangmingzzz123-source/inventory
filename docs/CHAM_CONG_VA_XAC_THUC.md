# Chấm công và xác thực khuôn mặt

Cập nhật ngày 29/12/2026. Phần chấm công là đề xuất chờ phê duyệt. Bản thử nghiệm hiện tại chỉ xác thực một số thao tác trong Inventory.

## 1. Bản thử nghiệm phê duyệt thao tác

### Hướng dẫn chạy thử

1. Đăng nhập bằng Admin trên thiết bị có camera, mở **Quản trị → Xác thực khuôn mặt**. Dùng HTTPS hoặc localhost. Chỉ sử dụng người thử tự nguyện đã được thông báo mục đích, phạm vi và cách thu hồi.
2. Điền tên, chức vụ và xác nhận đồng ý. Bấm **Mở camera đăng ký**. Đứng một mình trong khung, nhìn thẳng, nghiêng đầu theo hướng dẫn rồi trở lại nhìn thẳng. Đăng ký đầu tiên bật xác thực cho toàn bộ công ty.
3. Từ tài khoản có quyền xuất, thử **Báo giá → Xuất file → Excel** hoặc **Xem trước & xuất → PDF / Excel**. Với **Cài đặt**, yêu cầu xuất hiện khi lưu thông tin công ty hoặc mặc định báo giá. Có thể xem trước mà chưa xác thực. Reset dữ liệu tiếp tục có cơ chế MFA riêng.
4. Chọn người sẽ xác thực. Dùng camera hiện tại hoặc chọn QR. Khi trình duyệt báo không có camera hoặc từ chối cấp quyền, dùng QR. Người xác thực cần kiểm tra nội dung trên điện thoại trước khi đồng ý. Không chuyển tiếp mã, giữ cửa sổ gốc mở.
5. Điện thoại không cần tài khoản. Mã một lần tồn tại tối đa 180 giây. Chỉ trình duyệt phát yêu cầu giữ bí mật thứ hai để hoàn tất. Khi đổi phương thức hệ thống hủy yêu cầu trước.
6. Admin kiểm tra các sự kiện tại **Lịch sử xác thực**. Mục “Đã khớp” là đối chiếu thành công. “Đã cho phép” là phê duyệt được dùng để lưu hoặc cho phép trình duyệt bắt đầu xuất. Trình duyệt không thể xác nhận tệp đã nằm trên đĩa.
7. Thu hồi nhân viên để xóa mẫu và vô hiệu hóa các yêu cầu đang chờ. Thu hồi người cuối cùng tắt bản thử nghiệm. Nhật ký vẫn có tên, chức vụ, người yêu cầu, mục đích, thời gian và kết quả. Xóa dữ liệu nghiệp vụ bằng MFA không thay cho thu hồi mẫu.

### Phạm vi và giới hạn

- Tất cả nhân viên đã đăng ký trong công ty đều có thể xác thực các thao tác trên. Chức vụ là thông tin hiển thị. Hệ thống kiểm tra riêng quyền Sales/export hoặc Administration/update của tài khoản đang đăng nhập. Chế độ dữ liệu mô phỏng không có tài khoản sẽ không đăng ký hoặc xác thực.
- Dùng gói @vladmandic/face-api khóa phiên bản trong pnpm-lock.yaml. Vite đóng gói ba mô hình Tiny Face Detector, 68 landmarks, Face Recognition. Chỉ tải khi bật camera. Không gửi ảnh hoặc video. Ba vector 128 chiều của phiên xác thực được chuyển qua HTTPS để đối chiếu tại PostgreSQL. Mẫu đăng ký là trung bình hai lần nhìn thẳng. Ngưỡng Euclidean 0,48 là thông số thử nghiệm chưa được hiệu chuẩn.
- Mẫu là dữ liệu sinh trắc học. Schema face_demo tách khỏi API bảng, bật RLS, không cấp quyền đọc trực tiếp cho anon và authenticated. Mẫu chưa mã hóa riêng ở tầng ứng dụng. Không bật ghi request body tại proxy hoặc công cụ phân tích. Không nhập dữ liệu nhân sự thật trước khi hoàn thiện bảo mật, chính sách lưu giữ và quy trình pháp lý.
- Hai RPC công khai face_prompt và face_match chỉ phục vụ mã ngẫu nhiên. URL dùng fragment và xóa fragment ngay sau khi đọc. Không chứa JWT của máy tính. Chỉ lưu hàm băm hai bí mật và nội dung thao tác. Máy chủ khóa bản ghi, kiểm tra phạm vi tổ chức, tài khoản, session_id, nội dung và thời hạn. Mỗi mã chỉ cho một lần so khớp. Yêu cầu hết hạn được dọn khi có yêu cầu mới sau một ngày.
- Hai bảng cài đặt có trigger chặn ghi thông thường khi công ty đã đăng ký. Lệnh face_finish vừa kiểm tra phê duyệt vừa áp dụng thay đổi trong một giao dịch. Xuất tệp hiện chạy ở trình duyệt, do đó kiểm soát nút xuất không ngăn sao chép dữ liệu người dùng đã được quyền xem.
- Thử thách nghiêng đầu do trình duyệt thực hiện. Máy chủ so sánh vector nhưng không thể chứng thực nguồn hình ảnh và chuyển động. Không sử dụng làm yếu tố duy nhất cho thao tác rủi ro cao. Cần kiểm tra mô hình, trọng số, giấy phép và tính ổn định trên thiết bị mục tiêu trước khi vận hành.

### Kiểm thử và triển khai

Áp dụng migration 20261229040000_face_approval_demo.sql sau các migration trước. Dùng pnpm typecheck, pnpm test và pnpm build. Kiểm thử PostgreSQL trong scripts/workflow-database.test.cjs dùng dữ liệu số giả lập, không cần ảnh người thật.

Kiểm tra thủ công với hai người tự nguyện, hai trình duyệt, iOS Safari và Android Chrome. Thử đúng người, sai người, nhiều khuôn mặt, thiếu sáng, từ chối camera, mã hết hạn, mã đã quét, hủy, đổi tab, thu hồi trong lúc xác thực và phiên người dùng khác. Xác nhận tệp, nội dung đã lưu và nhật ký riêng biệt.

## 2. Nghiên cứu chấm công để triển khai sau

### Luồng đề xuất

```mermaid
flowchart TD
  A[Admin mở trạm chấm công] --> B[Chọn nhân viên và ca]
  B --> C{Có thể xác thực?}
  C -->|Có| D[Thử thách ngẫu nhiên]
  D --> E[Kiểm tra chống giả mạo]
  E --> F{Khớp hồ sơ 1 với 1?}
  F -->|Có| G[Kiểm tra giờ và trùng công]
  F -->|Không| H[Admin kiểm tra thủ công]
  C -->|Không| H
  H --> I{Xác nhận kèm lý do?}
  I -->|Có| G
  I -->|Không| J[Chờ xử lý]
  G --> K[Ghi giờ vào hoặc ra]
  K --> L[Bảng công và báo cáo]
```

### Thiết kế dự kiến

- Chỉ Admin quản lý, mở trạm giới hạn chức năng và xác thực lại khi thoát trạm. Không để người lao động tiếp cận màn hình quản trị. Phân tách tổ chức tại API và cơ sở dữ liệu.
- Quản lý mã nhân viên, phòng ban, ca hành chính, ca xoay, ca qua đêm. Dùng giờ máy chủ và múi giờ Asia/Ho_Chi_Minh. Mỗi lượt có mã chống ghi trùng. Xử lý thiếu lượt ra, đi muộn, về sớm và tăng ca theo quy định đã duyệt.
- Lưu sự kiện gốc và lịch sử điều chỉnh kèm người sửa, lý do, thời điểm. Cho phép phương án chấm công thủ công tương đương. Không tự động trừ lương khi nhận diện thất bại.
- Dashboard và bảng công theo ngày, tháng, nhân viên, xuất Excel và PDF. Chỉ đưa dữ liệu nghiệp vụ cần thiết vào báo cáo.
- Tách hồ sơ nhân viên, thỏa thuận xử lý, mẫu sinh trắc học, ca làm, lượt công và lịch sử chỉnh sửa. Không tái sử dụng mẫu thử nghiệm cho chấm công khi chưa có căn cứ phù hợp.

### Phương án AI tự vận hành

| Thành phần | Lựa chọn nghiên cứu | Vai trò |
|---|---|---|
| Phát hiện và căn chỉnh | OpenCV YuNet | Vị trí khuôn mặt |
| Đối chiếu 1 với 1 | OpenCV SFace | So với mã nhân viên đã chọn |
| Chuyển động | MediaPipe Face Landmarker | Hướng đầu, mắt và thử thách ngẫu nhiên |
| Chống giả mạo thụ động | Silent-Face-Anti-Spoofing | Đánh giá tín hiệu ảnh in hoặc màn hình |
| Dịch vụ | FastAPI tự vận hành | Kiểm tra phía máy chủ, phát thử thách một lần, ký kết quả |

Ưu tiên thử CPU nội bộ. Không có phí API theo lượt nếu dùng mô hình tự vận hành với giấy phép phù hợp. Chi phí máy chủ, camera, lưu trữ và bảo trì vẫn cần đo. Chỉ cân nhắc tự huấn luyện khi có dữ liệu hợp lệ và bộ đánh giá độc lập.

### Điều kiện trước vận hành

1. Đánh giá căn cứ pháp lý, thông báo đầy đủ, quyền rút lại, thời gian xóa, sao lưu và việc chuyển dữ liệu qua biên giới. Thiết lập mã hóa mẫu riêng với khóa ngoài database, phân quyền tối thiểu, giám sát truy cập và ứng phó sự cố.
2. Xử lý thử thách và tín hiệu liveness trên hạ tầng tin cậy. Chống phát lại, giới hạn tần suất, khóa tạm thời và chuyển kiểm tra thủ công nếu nghi ngờ. Không cam kết camera RGB chống được mọi giả mạo.
3. Đo FAR, FRR cho đối chiếu và APCER, BPCER cho chống giả mạo. Kiểm tra ảnh in, phát lại video, điều kiện ánh sáng, kính, góc chụp và nhiều dòng camera. Chốt ngưỡng sau khi có số liệu thực tế.
4. Chuyển xuất chứng từ nhạy cảm sang dịch vụ máy chủ. Gắn phê duyệt với nội dung, phiên bản và quyền nhân viên. Bổ sung phê duyệt riêng cho quản lý mẫu, cơ chế khôi phục và tách quyền quản trị.
5. Chạy song song với bảng công hiện hành trong kỳ thử nghiệm được phê duyệt. Đối soát sai lệch trước khi liên kết với tính lương.

### Lộ trình

1. Quản lý nhân viên, ca làm và bảng công thủ công.
2. Đăng ký tự nguyện và đối chiếu 1 với 1.
3. Thử thách chuyển động ngẫu nhiên.
4. Thêm chống giả mạo thụ động và kiểm định thiết bị.
5. Dashboard, Excel, PDF và xử lý ngoại lệ.
6. Đánh giá độc lập, an toàn dữ liệu và thử nghiệm thực địa trước quyết định vận hành.

### Tài liệu tham khảo

- [Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, Điều 25 và 31](https://congbao.chinhphu.vn/tai-ve-van-ban-so-91-2025-qh15-45578-57730?format=pdf)
- [Nghị định 356/2025/NĐ-CP](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/01/356-nd.signed.pdf)
- [Đánh giá phát hiện giả mạo của NIST](https://pages.nist.gov/frvt/html/frvt_pad.html)
- [OpenCV Zoo YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) và [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface)
- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js)
- [Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/blob/master/README_EN.md)
- [Face API dùng trong bản thử nghiệm](https://github.com/vladmandic/face-api/blob/master/TUTORIAL.md)
- [Supabase database functions](https://supabase.com/docs/guides/database/functions)
