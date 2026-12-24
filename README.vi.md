<p align="center">
  <img src="icons/icon512.png" alt="Logo Video & Subtitle Grabber" width="128" height="128">
</p>

<h1 align="center">Video & Subtitle Grabber</h1>

<p align="center">
  Extension Chrome (Manifest V3) phát hiện video đang phát trên trang, lưu cùng phụ đề, dịch và lồng tiếng sang ngôn ngữ của bạn.
  <br>
  <a href="https://grabber.phuonglib.com"><b>grabber.phuonglib.com</b></a>
  <br>
  Tiếng Việt · <a href="README.md">English</a>
</p>

---

## Tính năng

- **Bắt media khi đang phát:** file MP4/WebM, luồng HLS (`.m3u8`), DASH (`.mpd`) và phụ đề. Phụ đề có thể là file VTT/SRT, thẻ `<track>`, hoặc phần đã nạp sẵn trong trình phát.
- **Nhận ra playlist ngụy trang:** extension soi nội dung fetch/XHR, nên vẫn tìm được playlist không có đuôi `.m3u8` hoặc nạp từ `blob:`.
- **Chọn đúng video đang phát:** các playlist trùng (cùng đường dẫn, khác token) và playlist con được gộp lại. Video hoạt động gần nhất được đánh dấu **▶ Đang phát**, các video khác được thu gọn bên dưới.
- **Mỗi ngôn ngữ 1 phụ đề:** phụ đề của video đang phát được ưu tiên. Các đoạn phụ đề HLS được gộp thành 1 file, phần còn lại được thu gọn.
- **Sửa tên trước khi lưu:** bạn sửa được tên file video và tên từng file phụ đề. Phụ đề đặt theo tên video (`bai-1.vi.srt`) để VLC hoặc IINA tự nhận.
- **Mặc định tải video kèm phụ đề:** chọn *Chỉ video* hoặc *Chỉ phụ đề* khi chỉ cần một loại.
- **Trang tải HLS:** chọn chất lượng và audio riêng, tải song song các đoạn, ghép thành `.ts` hoặc `.mp4`, chuyển phụ đề sang SRT hoặc VTT.
- **Ghi luồng MediaSource:** phương án dự phòng cho player phát qua `blob:` mà không có link tải. Extension chép lại dữ liệu player nạp vào trong lúc video chạy, rồi lưu hình và tiếng thành một file MP4 (tiếng WebM/Opus như trên YouTube được đổi sang AAC). Khi video không tải thẳng được, nút trên video sẽ đề nghị ghi lại.
- **Nút trên mỗi video:** một nút Grabber nhỏ nằm ngay trên video, bấm một lần là tải video đó, không cần mở popup. Có thể tắt nút trong phần cài đặt.
- **Dịch phụ đề:** lưu phụ đề bằng ngôn ngữ khác, ví dụ phụ đề tiếng Việt cho video tiếng Anh.
- **Lồng tiếng khi xem:** nghe video bằng ngôn ngữ khác, tiếng gốc được giảm nhỏ bên dưới.
- **Tab Lồng tiếng trong popup:** chọn ngôn ngữ, bộ dịch, giọng đọc và âm lượng tiếng gốc, bật hoặc tắt lồng tiếng và theo dõi câu đang đọc.
- **Tải kèm lồng tiếng:** lưu thêm một file MP4 có giọng lồng tiếng. Tiếng gốc vẫn nằm trong file ở track thứ hai.
- **Giao diện 2 ngôn ngữ:** Tiếng Việt và English. Font Google Sans được đóng gói sẵn nên chạy được offline.

## Cài đặt

1. Tải hoặc clone repo này về máy.
2. Mở `chrome://extensions` và bật **Developer mode** (góc phải trên).
3. Bấm **Load unpacked**, chọn thư mục dự án.
4. Ghim extension lên thanh công cụ.
5. Nên làm thêm: bấm **Chi tiết** ở extension, mục **Quyền truy cập trang web** chọn **Trên tất cả các trang web**. Như vậy extension thấy được cả video nhúng từ trang khác.

## Cách dùng

1. Mở trang có video và **bấm phát video**. Nếu trang được mở trước khi cài extension, hãy tải lại trang trước.
2. Bấm biểu tượng extension. Số trên biểu tượng là số media đã bắt được.
3. Chọn mục cần tải:

| Mục | Thao tác |
|---|---|
| MP4 / WebM | **Tải xuống…** mở hộp thoại: sửa tên file, chọn SRT/VTT, chọn *Video + phụ đề* hoặc *Chỉ video*. |
| HLS (`.m3u8`) | **Tải xuống…** mở trang tải: chọn chất lượng, audio và tên file, rồi bấm **Bắt đầu tải**. Giữ tab đó mở cho tới khi tải xong. |
| Phụ đề | **Tải xuống…** cho phép sửa tên và chọn định dạng. |
| DASH (`.mpd`) | Bấm **Copy lệnh yt-dlp** rồi chạy trong Terminal. |
| Ghi luồng MSE | Chọn tốc độ, bấm **● Ghi từ đầu**, rồi để video chạy hết (không tua). Hết video, extension tự dừng và mở trang lưu. Muốn dừng sớm, bấm **■ Dừng & lưu…**. |

Bản ghi được lưu thành một file MP4. Nếu trang có phát quảng cáo hoặc video xem trước, chúng nằm ở mục riêng và chỉ được lưu khi bạn chọn. Chỉ khi hai luồng không ghép được (codec hiếm) mới ra file riêng, ghép lại bằng [ffmpeg](https://ffmpeg.org/):

```bash
ffmpeg -i ten.video.mp4 -i ten.audio.m4a -c copy ten.mp4
```

## Dịch, lồng tiếng và API key

Dịch và lồng tiếng dựa trên phụ đề có sẵn của video. Video không có phụ đề thì không lồng tiếng được, vì extension không tự nhận dạng giọng nói. Trên YouTube, hãy bật CC trước để trình phát nạp phụ đề.

| Tính năng | Không cần key | Có API key của bạn |
|---|---|---|
| Dịch phụ đề | Bộ dịch có sẵn của Chrome (Chrome 138+ trên máy tính; lồng tiếng trên trang cần trang `https`). Bộ dịch chạy ngay trên máy và tải gói ngôn ngữ ở lần đầu. | Gemini, OpenAI hoặc Anthropic |
| Lồng tiếng khi xem | Giọng đọc cài trên máy. Nếu chưa có giọng cho ngôn ngữ đó, hãy cài thêm trong cài đặt hệ thống. | Giọng Gemini |
| Tải kèm lồng tiếng | Không dùng được: trình duyệt không cho extension lưu giọng hệ thống thành file. | Giọng Gemini (bắt buộc) |

Nhập key ở **⚙ Cài đặt**. Key chỉ lưu trong trình duyệt này và chỉ gửi tới đúng nhà cung cấp của nó. Nhà cung cấp có thể tính phí theo mức dùng.

**Riêng tư:** khi dùng bộ dịch của Chrome và giọng chạy trên máy, chữ phụ đề không rời khỏi máy bạn. Một số giọng của trình duyệt là giọng trực tuyến và sẽ gửi chữ tới nhà cung cấp giọng đó. Khi bạn chọn dịch bằng AI hoặc giọng Gemini, chữ phụ đề được gửi tới nhà cung cấp đó. Bản thân video không bao giờ được gửi đi.

Phần giải thích cấu trúc code nằm trong [README tiếng Anh](README.md#how-it-works).

## Giới hạn (cố ý)

- **Không phá DRM và không giải mã.** Luồng có Widevine, PlayReady, FairPlay hoặc HLS SAMPLE-AES sẽ được báo là không hỗ trợ. HLS mã hóa AES-128 không được tải hay giải mã; bạn chỉ có thể ghi lại phần mà chính trình phát của trang nạp khi phát. Chỉ dùng cho nội dung bạn có quyền lưu. Pull request thêm tính năng gỡ DRM hoặc giải mã sẽ không được chấp nhận.
- Link đoạn video có chữ ký dùng một lần (hết hạn ngay khi player dùng xong) không tải lại được. Extension không phân tích ngược cơ chế token của trang.
- YouTube tách video/audio và thay chữ ký URL liên tục, nên hãy dùng [yt-dlp](https://github.com/yt-dlp/yt-dlp).
- Luồng HLS được ghép trong RAM, nên video rất dài (hơn khoảng 2 GB) có thể làm tab hết bộ nhớ.

## Sử dụng có trách nhiệm

Chỉ dùng để lưu nội dung bạn có quyền giữ: nội dung của chính bạn, nội dung theo giấy phép mở, hoặc được chủ sở hữu cho phép tải. Hãy tôn trọng luật bản quyền và điều khoản của từng trang. Bạn tự chịu trách nhiệm về cách sử dụng công cụ này.

## Trang giới thiệu

<https://grabber.phuonglib.com>

## Giấy phép

Mã nguồn theo giấy phép [MIT](LICENSE). Font [Google Sans](https://github.com/googlefonts/googlesans) đi kèm theo [SIL Open Font License 1.1](fonts/OFL.txt).
