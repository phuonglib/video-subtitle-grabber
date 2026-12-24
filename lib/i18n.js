// Song ngữ Việt / Anh. Ngôn ngữ do người dùng chọn, lưu ở chrome.storage.local ('lang').

const DICT = {
  vi: {
    updateReady: 'Grabber đã có bản {v} nhưng Chrome vẫn đang chạy bản cũ nên một số nút không hoạt động.',
    updateNow: 'Tải lại Grabber và trang này',
    // Ghi video từ nút trên video
    recTitle: 'Video này không tải thẳng được',
    recWhy: 'Grabber có thể ghi lại trong lúc video phát, rồi lưu thành một file MP4 có hình và tiếng.',
    recReloads: 'Trang sẽ tải lại để ghi từ đầu. Nếu video chưa tự chạy, hãy bấm phát.',
    recGo: 'Ghi video',
    recSpeed: 'Tốc độ phát khi ghi',
    recNow: 'Đang ghi video',
    recKeep: 'Giữ tab này mở và đừng tua. Hết video, trang lưu sẽ tự mở.',
    recFinish: 'Dừng và lưu',
    recMins: 'khoảng {m} phút',
    recWait: 'Đang chuẩn bị…',
    notNow: 'Để sau',
    ovNoWay: 'Video này được mã hóa và trình phát không cho ghi lại, nên không lưu được.',
    recOthers: 'Đoạn khác cũng được ghi trên trang ({n})',
    recOthersHint: 'Thường là quảng cáo hoặc video xem trước. Chỉ chọn nếu bạn cần.',
    recReading: 'Đang đọc bản ghi…',
    recJoining: 'Đang ghép hình và tiếng…',
    recCodec: 'Nếu trình phát mặc định không mở được file, hãy mở bằng VLC hoặc kéo vào Chrome.',
    // Dịch, lồng tiếng, cài đặt
    productOf: 'Một sản phẩm của',
    tabGet: 'Tải về',
    tabDub: 'Lồng tiếng',
    dubNoVideo: 'Chưa thấy video',
    dubNoVideoHint: 'Mở trang có video rồi bấm phát.',
    dubReady: 'Sẵn sàng',
    dubReadyHint: 'Bật phụ đề CC của video, chọn ngôn ngữ, rồi bấm Bật lồng tiếng.',
    dubBusy: 'Đang chuẩn bị',
    dubLive: 'Đang lồng tiếng',
    dubPaused: 'Video đang tạm dừng',
    dubDrm: 'Video có DRM, không lồng tiếng được',
    dubVoiceFree: 'Giọng trên máy (miễn phí)',
    dubNeedKey: 'Lựa chọn này cần API key: {d}.',
    dubAddKey: 'Thêm key',
    dubSaveHint: 'Lưu file .mp4 có giọng Gemini. Cần API key Gemini.',
    dubUseRec: 'Trang này không có file tải trực tiếp. Sang tab Tải về, ghi video rồi chọn Thêm bản video lồng tiếng khi lưu.',
    exTranslate: 'Dịch phụ đề',
    exDub: 'Thêm bản video lồng tiếng',
    exTarget: 'Dịch sang',
    openSettings: 'Mở cài đặt',
    dubNeedsKey: 'Cần API key Gemini để tạo giọng đọc trong file.',
    dubHint: 'Lưu thêm một file .mp4 có giọng đọc Gemini. Video dài có thể mất vài phút.',
    packButton: 'Tải gói ngôn ngữ và tiếp tục',
    extraErr: '✖ Dịch / lồng tiếng: {msg}',
    dubDone: 'Đã tạo bản lồng tiếng. Tiếng gốc vẫn nằm trong file ở track thứ hai.',
    stepPack: 'Đang tải gói ngôn ngữ (chỉ lần đầu, có thể mất vài phút)… {p}%',
    stepTranslate: 'Đang dịch phụ đề… {p}%',
    stepRead: 'Đang đọc video…',
    stepVoice: 'Đang tạo giọng đọc… {p}%',
    stepMix: 'Đang ghép tiếng vào video… {p}%',
    dubFormat: 'Định dạng video này chưa lồng tiếng được ({d})',
    jobGone: 'Phiên tải đã hết. Hãy mở lại từ trang video.',
    ai_noKey: 'Chưa có API key ({d}). Thêm key trong Cài đặt.',
    ai_badKey: 'API key không hợp lệ hoặc không có quyền. {d}',
    ai_quota: 'Đã hết lượt của API key. {d}',
    ai_reply: 'AI trả về kết quả không dùng được. {d}',
    ai_http: 'Không gọi được AI: {d}',
    tr_gesture: 'Chrome cần tải gói ngôn ngữ. Hãy bấm lại một lần nữa.',
    tr_pair: 'Bộ dịch miễn phí của Chrome không dịch được {d}. Hãy chọn phụ đề ngôn ngữ khác trong trình phát, hoặc chọn AI trong Cài đặt.',
    tr_failed: 'Bộ dịch của Chrome báo lỗi: {d}',
    tr_noChrome: 'Trang này không dùng được bộ dịch của Chrome (cần Chrome 138 trở lên, trang https). Hãy chọn AI trong Cài đặt.',
    tr_noSubs: 'Video này chưa có phụ đề để dịch. Nếu trình phát có nút CC, hãy bật lên rồi thử lại.',
    settings: 'Cài đặt',
    settingsIcon: '⚙',
    rescanShort: '↻',
    setTitle: 'Cài đặt Grabber',
    setSaved: 'Đã lưu',
    setOverlay: 'Nút trên video',
    setOverlayOn: 'Hiện nút Grabber trên mỗi video',
    setTranslate: 'Dịch phụ đề',
    setTranslateHint: 'Bộ dịch của Chrome miễn phí và chạy ngay trên máy. AI dịch tự nhiên hơn nhưng cần API key, và chữ phụ đề sẽ được gửi tới nhà cung cấp bạn chọn.',
    setEngine: 'Bộ dịch',
    engChrome: 'Chrome (miễn phí)',
    engAi: '{name} (cần key)',
    setVoice: 'Lồng tiếng',
    setVoiceHint: 'Giọng có sẵn trên máy là miễn phí nhưng chỉ nghe được khi xem trên trang. Tải video kèm lồng tiếng luôn dùng giọng Gemini.',
    setLiveVoice: 'Giọng khi xem',
    voiceBrowser: 'Giọng có sẵn trên máy (miễn phí)',
    voiceGemini: 'Gemini (cần key, tự nhiên hơn)',
    setGeminiVoice: 'Giọng Gemini',
    setDuck: 'Âm lượng tiếng gốc',
    setKeys: 'API key',
    setKeysHint: 'Key chỉ lưu trên máy này và chỉ gửi tới đúng nhà cung cấp của nó. Phí (nếu có) do nhà cung cấp tính cho bạn.',
    keyPlaceholder: 'Dán key vào đây',
    keyCheck: 'Kiểm tra',
    keyChecking: 'Đang thử…',
    keyOk: 'Key dùng được để dịch.',
    keyOkVoice: 'Key dùng được để dịch và lồng tiếng.',
    keyGet: 'Lấy key',
    keyModel: 'Mô hình: {m}.',
    ovDownload: 'Tải video này',
    ovDub: 'Lồng tiếng',
    ovStart: 'Bật lồng tiếng',
    ovStop: 'Tắt lồng tiếng',
    ovSaveDub: 'Tải video kèm lồng tiếng',
    ovVoice: 'Giọng đọc',
    ovLooking: 'Đang tìm video…',
    ovStarted: 'Đã bắt đầu tải',
    ovOpened: 'Đã mở trang tải',
    ovPopup: 'Trang này không có file tải trực tiếp. Chọn cách lưu trong cửa sổ Grabber.',
    ovToolbar: 'Trang này không có file tải trực tiếp. Hãy bấm biểu tượng Grabber trên thanh công cụ để ghi.',
    ovDrm: 'Video được bảo vệ bằng DRM nên không tải được.',
    ovRecDub: 'Trang này phải ghi video trước. Hãy ghi bằng cửa sổ Grabber, rồi chọn lồng tiếng khi lưu.',
    ovReload: 'Grabber vừa được cập nhật. Hãy tải lại trang.',
    ovPreparing: 'Đang chuẩn bị…',
    ovSpeaking: 'Đang lồng tiếng',
    ovWaiting: 'Đang chờ giọng đọc…',
    ovNoVoice: 'Máy này chưa có giọng đọc cho ngôn ngữ đã chọn. Hãy cài giọng trong hệ điều hành, hoặc chọn giọng Gemini.',
    // Chung
    language: 'Ngôn ngữ',
    error: 'Lỗi: {msg}',
    video: 'Video',
    audio: 'Âm thanh',
    subtitle: 'Phụ đề',
    cancel: 'Hủy',
    doDownload: 'Tải xuống',
    notHls: 'Không phải playlist HLS',
    stopped: 'Đã dừng',
    readFail: 'Không đọc được dữ liệu từ trang',
    missingData: 'Thiếu dữ liệu ({got}/{want})',

    // Hộp thoại tải
    dlgTitle: 'Tải xuống',
    fVideoName: 'Tên file video',
    fAudioName: 'Tên file âm thanh',
    fSubName: 'Tên file phụ đề',
    modeBoth: 'Video + phụ đề',
    modeVideo: 'Chỉ video',
    modeSubs: 'Chỉ phụ đề',
    subFormat: 'Định dạng phụ đề',
    noSubsFound: 'Không tìm thấy phụ đề trên trang.',
    nameHint: 'Phụ đề đặt cùng tên với video để trình phát (VLC, IINA…) tự nhận.',
    nothingSelected: 'Chưa chọn gì để tải.',

    // Popup
    rescanTitle: 'Quét lại trang',
    emptyHtml: 'Chưa phát hiện video nào.<br />Hãy bấm phát video trên trang rồi mở lại popup.',
    secVideo: 'Video / Luồng',
    secSubs: 'Phụ đề',
    toastStarted: 'Đã bắt đầu tải: {name}',
    toastStartedN: 'Đã bắt đầu tải {n} file',
    copied: 'Đã sao chép lệnh',
    subFail: 'Không tải được phụ đề: {msg}',
    download: 'Tải xuống…',
    copyYtdlp: 'Copy lệnh yt-dlp',
    ytdlpTitle: 'Sao chép lệnh để dán vào Terminal. Cần cài yt-dlp. Chỉ tải video bạn có quyền tải.',
    readingPl: 'Đang đọc playlist…',
    hlsQualities: '{n} chất lượng',
    hlsBest: ' (cao nhất {r})',
    hlsAudios: ' · {n} audio',
    hlsSubs: ' · {n} phụ đề',
    hlsSubTag: 'HLS phụ đề',
    hlsMedia: '{n} đoạn · ~{m} phút · {type}',
    encryptedTag: ' · Mã hóa {e}: hãy dùng Ghi luồng bên dưới',
    plReadFail: 'Không đọc được playlist: {msg}',
    dashMeta: 'Luồng DASH (video và audio tách riêng) — dùng yt-dlp để tải & ghép.',
    playerSubs: 'Phụ đề trong trình phát',
    cuesMeta: '{n} dòng đã nạp trong trình phát (xem hết video để có đủ nếu phụ đề nạp dần)',
    drmBanner:
      'Trang này dùng DRM ({drm}). Video được bảo vệ bằng DRM sẽ không tải được — extension không phá khóa DRM. ' +
      'Phụ đề và các luồng không mã hóa (nếu có) vẫn hiện bên dưới.',
    accessHtml:
      '<b>Extension chưa được phép tự chạy trên mọi trang.</b><br>' +
      'Video trong khung nhúng từ trang khác sẽ không bắt được. Cách bật:<br>' +
      '1. Mở <code>chrome://extensions</code> → bấm <b>Chi tiết</b> ở extension này<br>' +
      '2. Mục <b>Quyền truy cập trang web</b> → chọn <b>Trên tất cả các trang web</b><br>' +
      '3. Tải lại trang video (F5)',
    rateTitle: 'Tốc độ phát khi ghi (nhanh hơn = ghi xong sớm hơn; > 4× sẽ tắt tiếng)',
    recStart: '● Ghi từ đầu',
    recStop: '■ Dừng & lưu…',
    recReload: 'Trang đã nạp một phần video trước khi ghi. Đang tải lại trang, bản ghi sẽ tự bắt đầu. Nếu video không tự chạy, hãy bấm phát.',
    recClear: 'Xóa bản ghi',
    noData: 'Chưa ghi được dữ liệu nào',
    mseName: 'Ghi luồng MediaSource (blob:)',
    mseHint:
      'Dùng khi không có link tải ở trên. Extension chép lại dữ liệu player nạp vào trình phát trong lúc video chạy — ' +
      'hãy để video chạy đến hết (không tua). Hết video, extension tự dừng và mở trang lưu. Hình và tiếng được ghép thành một file MP4.',
    recording: '● ĐANG GHI · ',
    recorded: ' · đã ghi {s}',
    played: ' · phát {p}%',
    drmRec: ' · có DRM: dữ liệu ghi được sẽ bị mã hóa, không xem được',
    lateInit:
      ' · ⚠ bộ ghi gắn muộn nên thiếu phần đầu (init) — file có thể không mở được. ' +
      'Bật quyền "Trên tất cả các trang web" rồi F5 để ghi chuẩn.',
    attaching: 'Đang gắn bộ ghi vào khung video…',
    attachFail:
      'Không gắn được bộ ghi vào khung video ({url}). ' +
      'Kiểm tra quyền "Truy cập trang web" của extension (xem hướng dẫn ở trên) rồi tải lại trang.',
    mseDrm: 'Video dùng DRM — không thể ghi.',
    mseNoData: 'Chưa thấy dữ liệu nào được nạp vào trình phát. Hãy bấm phát video vài giây rồi bấm "↻ Quét lại".',
    nowPlaying: '▶ Đang phát',
    otherVideos: 'Video khác trên trang ({n})',
    otherSubs: 'Phụ đề khác / của video khác ({n})',
    segParts: 'phụ đề HLS · {n} đoạn',
    hlsSubsHint: 'Phụ đề của video đang phát nằm trong luồng HLS — bấm "Tải xuống…" ở thẻ video để tải kèm.',

    // Trang tải HLS
    hlsTitle: 'Tải luồng HLS',
    quality: 'Chất lượng',
    sepAudio: 'Âm thanh riêng',
    noSepAudio: 'Không tải audio riêng',
    isDefault: 'mặc định',
    fileNames: 'Tên file',
    extAuto: 'phần mở rộng (.mp4 / .ts / .m4a) được thêm tự động',
    start: 'Bắt đầu tải',
    stop: 'Dừng',
    missingSrc: 'Thiếu URL playlist.',
    blobPlErr: 'Không đọc được playlist blob: (hãy mở lại popup và thử lại)',
    blobRelWarn:
      'Playlist (blob:) chứa đường dẫn tương đối — không biết máy chủ gốc nên có thể tải lỗi. ' +
      'Nếu lỗi, hãy dùng thẻ "MSE – Ghi luồng" trong popup.',
    ready: 'Sẵn sàng. Kiểm tra tên file rồi bấm "Bắt đầu tải".',
    readPl: '→ {label}: đọc playlist…',
    nested: 'Playlist lồng nhau không được hỗ trợ',
    encWarn: 'Luồng này được mã hóa nên không tải thẳng được. Hãy quay lại trang video và bấm nút logo Grabber trên video để ghi lại.',
    liveWarn: '⚠ Đây là luồng LIVE — chỉ tải được phần đang có trong playlist.',
    segInfo: '  {n} đoạn · ~{m} phút · {type}',
    hostRec: '  Máy chủ: {host} · dùng lại header của player: {h}',
    hostNoRec: '  Máy chủ: {host} · chưa thấy player tải từ host này — chỉ gửi Referer',
    none: '(không có)',
    progressLine: '{label}: {d}/{n} đoạn · {size} · {speed}/s',
    saved: '✔ Đã lưu {name} ({size})',
    saveErr: 'Lỗi lưu file: {msg}',
    subLog: '→ Phụ đề {name}…',
    subErr: '✖ Lỗi phụ đề: {msg}',
    sub_expired: 'Link phụ đề đã hết hạn ({d}). Bật phụ đề trong trình phát rồi bấm Quét lại.',
    sub_empty: 'Máy chủ không trả về phụ đề. Bật phụ đề trong trình phát rồi bấm Quét lại.',
    sub_network: 'Không tải được phụ đề. Kiểm tra mạng rồi thử lại. {d}',
    notVideo: 'Máy chủ không trả về video. Tải lại trang rồi thử lại.',
    done: 'Hoàn tất.',
    mergeHint: 'Video và audio là 2 file riêng. Ghép bằng ffmpeg (chạy trong Terminal):',
    tsHint: 'File .ts mở được bằng VLC. Đổi sang MP4 (không mất chất lượng):',
    stoppedLog: 'Đã dừng.',
    whileFetching: ' khi tải: {url}',
    hint400:
      'Gợi ý: (1) Quay lại tab video, phát video vài giây (để extension học header của player), rồi bấm "Bắt đầu tải" lại. ' +
      '(2) Link có thể đã hết hạn — mở lại popup để lấy playlist mới. ' +
      '(3) Nếu vẫn lỗi: dùng thẻ "MSE – Ghi luồng" trong popup.',
    playlistThis: 'Playlist này · {n} đoạn · {type}',
    subsInPl: 'Phụ đề trong playlist này',

    // Trang lưu bản ghi MSE
    saverTitle: 'Lưu video đã ghi',
    preparing: 'Đang chuẩn bị…',
    keepOpen: 'Giữ tab video mở cho tới khi lưu xong.',
    save: 'Lưu',
    noRecorder: 'Không tìm thấy bộ ghi trong tab video (tab đã đóng hoặc tải lại?)',
    nothingRec: 'Chưa ghi được dữ liệu nào.',
    savedTo: '✔ Đã lưu {name} ({size}) vào thư mục Tải xuống',
    noInit: '⚠ Thiếu init segment — file có thể không mở được (bộ ghi gắn muộn).',
    recGaps: '⚠ Bản ghi thiếu đoạn {list}. Để ghi đủ: tải lại trang (F5), bấm "Ghi từ đầu" ngay và để video chạy hết.',
    noAudioTrack: '⚠ Trình phát không nạp luồng tiếng nào trong lúc ghi.',
    muxFail: 'Không ghép được hình và tiếng thành một file nên lưu thành từng file riêng.',
    ffmpegMerge: 'Ghép hình + tiếng bằng ffmpeg (chạy trong Terminal):',
    errStatus: 'Lỗi.',
  },

  en: {
    updateReady: 'Grabber {v} is ready, but Chrome is still running the old version, so some buttons do not work.',
    updateNow: 'Reload Grabber and this page',
    // Ghi video từ nút trên video
    recTitle: 'This video has no direct download',
    recWhy: 'Grabber can record it while it plays, then save one MP4 with picture and sound.',
    recReloads: 'The page will reload to record from the start. If the video does not start by itself, press play.',
    recGo: 'Record video',
    recSpeed: 'Playback speed while recording',
    recNow: 'Recording video',
    recKeep: 'Keep this tab open and do not seek. The save page opens when the video ends.',
    recFinish: 'Stop and save',
    recMins: 'about {m} min',
    recWait: 'Getting ready…',
    notNow: 'Not now',
    ovNoWay: 'This video is encrypted and its player cannot be recorded, so it cannot be saved.',
    recOthers: 'Other clips recorded on this page ({n})',
    recOthersHint: 'Usually ads or previews. Select them only if you need them.',
    recReading: 'Reading the recording…',
    recJoining: 'Joining picture and sound…',
    recCodec: 'If your default player cannot open the file, use VLC or drag it into Chrome.',
    // Dịch, lồng tiếng, cài đặt
    productOf: 'A product of',
    tabGet: 'Download',
    tabDub: 'Dubbing',
    dubNoVideo: 'No video found',
    dubNoVideoHint: 'Open a page with a video and press play.',
    dubReady: 'Ready',
    dubReadyHint: 'Turn on the video’s CC subtitles, pick a language, then press Start dubbing.',
    dubBusy: 'Getting ready',
    dubLive: 'Dubbing',
    dubPaused: 'Video is paused',
    dubDrm: 'This video has DRM and cannot be dubbed',
    dubVoiceFree: 'Installed voice (free)',
    dubNeedKey: 'This choice needs an API key: {d}.',
    dubAddKey: 'Add a key',
    dubSaveHint: 'Saves an .mp4 with a Gemini voice. Needs a Gemini API key.',
    dubUseRec: 'This page has no direct file. In the Download tab, record the video, then choose Add a dubbed copy when saving.',
    exTranslate: 'Translate subtitles',
    exDub: 'Add a dubbed copy of the video',
    exTarget: 'Translate to',
    openSettings: 'Open settings',
    dubNeedsKey: 'A Gemini API key is needed to put a voice in the file.',
    dubHint: 'Saves an extra .mp4 with a Gemini voice. Long videos can take a few minutes.',
    packButton: 'Download language pack and continue',
    extraErr: '✖ Translation / dubbing: {msg}',
    dubDone: 'Dubbed copy created. The original audio is kept as the second track.',
    stepPack: 'Downloading language pack (first time only, may take a few minutes)… {p}%',
    stepTranslate: 'Translating subtitles… {p}%',
    stepRead: 'Reading video…',
    stepVoice: 'Creating the voice… {p}%',
    stepMix: 'Adding the voice to the video… {p}%',
    dubFormat: 'This video format cannot be dubbed yet ({d})',
    jobGone: 'This download has expired. Open it again from the video page.',
    ai_noKey: 'No API key yet ({d}). Add one in Settings.',
    ai_badKey: 'The API key is invalid or lacks access. {d}',
    ai_quota: 'The API key has run out of quota. {d}',
    ai_reply: 'The AI returned an unusable reply. {d}',
    ai_http: 'Could not reach the AI: {d}',
    tr_gesture: 'Chrome needs to download a language pack. Click once more.',
    tr_pair: 'Chrome cannot translate {d}. Pick subtitles in another language in the player, or choose an AI in Settings.',
    tr_failed: 'Chrome translation failed: {d}',
    tr_noChrome: 'Chrome translation is unavailable on this page (needs Chrome 138 or later and https). Choose an AI in Settings.',
    tr_noSubs: 'This video has no subtitles to translate yet. If the player has a CC button, turn it on and try again.',
    settings: 'Settings',
    settingsIcon: '⚙',
    rescanShort: '↻',
    setTitle: 'Grabber settings',
    setSaved: 'Saved',
    setOverlay: 'Button on videos',
    setOverlayOn: 'Show the Grabber button on every video',
    setTranslate: 'Subtitle translation',
    setTranslateHint: 'Chrome translation is free and runs on this computer. AI sounds more natural but needs an API key, and subtitle text is sent to the provider you choose.',
    setEngine: 'Translator',
    engChrome: 'Chrome (free)',
    engAi: '{name} (key needed)',
    setVoice: 'Dubbing',
    setVoiceHint: 'Voices installed on this computer are free but only play while you watch. Downloaded dubs always use a Gemini voice.',
    setLiveVoice: 'Voice while watching',
    voiceBrowser: 'Installed voice (free)',
    voiceGemini: 'Gemini (key needed, more natural)',
    setGeminiVoice: 'Gemini voice',
    setDuck: 'Original audio volume',
    setKeys: 'API keys',
    setKeysHint: 'Keys are stored on this computer only and sent only to their own provider. Any charges come from the provider.',
    keyPlaceholder: 'Paste your key here',
    keyCheck: 'Check',
    keyChecking: 'Checking…',
    keyOk: 'This key works for translation.',
    keyOkVoice: 'This key works for translation and dubbing.',
    keyGet: 'Get a key',
    keyModel: 'Model: {m}.',
    ovDownload: 'Download this video',
    ovDub: 'Dub',
    ovStart: 'Start dubbing',
    ovStop: 'Stop dubbing',
    ovSaveDub: 'Download dubbed video',
    ovVoice: 'Voice',
    ovLooking: 'Looking for the video…',
    ovStarted: 'Download started',
    ovOpened: 'Download page opened',
    ovPopup: 'This page has no direct file. Choose how to save it in the Grabber window.',
    ovToolbar: 'This page has no direct file. Click the Grabber icon in the toolbar to record it.',
    ovDrm: 'This video is protected by DRM and cannot be downloaded.',
    ovRecDub: 'This page has to be recorded first. Record it in the Grabber window, then choose dubbing when you save.',
    ovReload: 'Grabber was just updated. Reload the page.',
    ovPreparing: 'Preparing…',
    ovSpeaking: 'Dubbing',
    ovWaiting: 'Waiting for the voice…',
    ovNoVoice: 'This computer has no voice for the chosen language. Install one in your system settings, or choose the Gemini voice.',
    language: 'Language',
    error: 'Error: {msg}',
    video: 'Video',
    audio: 'Audio',
    subtitle: 'Subtitle',
    cancel: 'Cancel',
    doDownload: 'Download',
    notHls: 'Not an HLS playlist',
    stopped: 'Stopped',
    readFail: "Couldn't read data from the page",
    missingData: 'Incomplete data ({got}/{want})',

    dlgTitle: 'Download',
    fVideoName: 'Video file name',
    fAudioName: 'Audio file name',
    fSubName: 'Subtitle file name',
    modeBoth: 'Video + subtitles',
    modeVideo: 'Video only',
    modeSubs: 'Subtitles only',
    subFormat: 'Subtitle format',
    noSubsFound: 'No subtitles found on this page.',
    nameHint: 'Subtitles share the video name so players (VLC, IINA…) load them automatically.',
    nothingSelected: 'Nothing selected to download.',

    rescanTitle: 'Scan the page again',
    emptyHtml: 'No video detected yet.<br />Play the video on the page, then reopen this popup.',
    secVideo: 'Video / Streams',
    secSubs: 'Subtitles',
    toastStarted: 'Download started: {name}',
    toastStartedN: 'Started {n} downloads',
    copied: 'Command copied',
    subFail: "Couldn't download subtitle: {msg}",
    download: 'Download…',
    copyYtdlp: 'Copy yt-dlp command',
    ytdlpTitle: 'Copies a command to paste in Terminal. Needs yt-dlp installed. Only download videos you have the right to.',
    readingPl: 'Reading playlist…',
    hlsQualities: '{n} qualities',
    hlsBest: ' (up to {r})',
    hlsAudios: ' · {n} audio',
    hlsSubs: ' · {n} subtitles',
    hlsSubTag: 'HLS subtitles',
    hlsMedia: '{n} segments · ~{m} min · {type}',
    encryptedTag: ' · Encrypted ({e}): use the recorder below',
    plReadFail: "Couldn't read playlist: {msg}",
    dashMeta: 'DASH stream (separate video and audio) — use yt-dlp to download & merge.',
    playerSubs: 'Player subtitles',
    cuesMeta: '{n} lines loaded in the player (play to the end if subtitles load progressively)',
    drmBanner:
      'This page uses DRM ({drm}). DRM-protected video cannot be downloaded — this extension does not break DRM. ' +
      'Subtitles and unencrypted streams (if any) are still listed below.',
    accessHtml:
      "<b>The extension isn't allowed to run on all sites.</b><br>" +
      "Videos embedded from other sites won't be detected. To enable:<br>" +
      '1. Open <code>chrome://extensions</code> → click <b>Details</b> on this extension<br>' +
      '2. Under <b>Site access</b> → choose <b>On all sites</b><br>' +
      '3. Reload the video page (F5)',
    rateTitle: 'Playback speed while recording (faster = done sooner; above 4× is muted)',
    recStart: '● Record from start',
    recStop: '■ Stop & save…',
    recReload: 'Part of the video loaded before recording. Reloading the page; recording starts by itself. If the video does not play, press play.',
    recClear: 'Discard recording',
    noData: 'Nothing recorded yet',
    mseName: 'Record MediaSource stream (blob:)',
    mseHint:
      'Use this when there is no download link above. The extension copies the data the player feeds to the video element while it plays — ' +
      'let the video play to the end (no seeking), and the save page opens by itself. Picture and sound are merged into one MP4 file.',
    recording: '● RECORDING · ',
    recorded: ' · {s} recorded',
    played: ' · played {p}%',
    drmRec: ' · DRM detected: recorded data will be encrypted and unplayable',
    lateInit:
      ' · ⚠ recorder attached late, so the init segment is missing — the file may not open. ' +
      'Set site access to "On all sites" and reload to record properly.',
    attaching: 'Attaching recorder to the video frame…',
    attachFail:
      "Couldn't attach the recorder to the video frame ({url}). " +
      "Check the extension's \"Site access\" setting (see above), then reload the page.",
    mseDrm: 'The video uses DRM — recording is not possible.',
    mseNoData: 'No data has reached the player yet. Play the video for a few seconds, then click "↻ Rescan".',
    nowPlaying: '▶ Now playing',
    otherVideos: 'Other videos on this page ({n})',
    otherSubs: 'Other subtitles / other videos ({n})',
    segParts: 'HLS subtitle · {n} parts',
    hlsSubsHint: 'Subtitles for the playing video are part of the HLS stream — click "Download…" on the video card to include them.',

    hlsTitle: 'Download HLS stream',
    quality: 'Quality',
    sepAudio: 'Separate audio',
    noSepAudio: "Don't download separate audio",
    isDefault: 'default',
    fileNames: 'File names',
    extAuto: 'the extension (.mp4 / .ts / .m4a) is added automatically',
    start: 'Start download',
    stop: 'Stop',
    missingSrc: 'Missing playlist URL.',
    blobPlErr: "Couldn't read the blob: playlist (reopen the popup and try again)",
    blobRelWarn:
      'This blob: playlist uses relative paths — the origin server is unknown, so downloading may fail. ' +
      'If it does, use the "MSE – Record" card in the popup.',
    ready: 'Ready. Check the file names, then click "Start download".',
    readPl: '→ {label}: reading playlist…',
    nested: 'Nested playlists are not supported',
    encWarn: 'This stream is encrypted, so it has no direct download. Go back to the video page and click the Grabber logo on the video to record it.',
    liveWarn: '⚠ This is a LIVE stream — only the part currently in the playlist will be downloaded.',
    segInfo: '  {n} segments · ~{m} min · {type}',
    hostRec: "  Server: {host} · reusing the player's headers: {h}",
    hostNoRec: '  Server: {host} · player not seen loading from this host yet — sending Referer only',
    none: '(none)',
    progressLine: '{label}: {d}/{n} segments · {size} · {speed}/s',
    saved: '✔ Saved {name} ({size})',
    saveErr: 'Error saving file: {msg}',
    subLog: '→ Subtitle {name}…',
    subErr: '✖ Subtitle error: {msg}',
    sub_expired: 'The subtitle link has expired ({d}). Turn subtitles on in the player, then press Rescan.',
    sub_empty: 'The server did not return subtitles. Turn subtitles on in the player, then press Rescan.',
    sub_network: "Couldn't download the subtitles. Check your connection and try again. {d}",
    notVideo: 'The server did not return a video. Reload the page and try again.',
    done: 'Done.',
    mergeHint: 'Video and audio are separate files. Merge them with ffmpeg (run in Terminal):',
    tsHint: '.ts files play in VLC. Convert to MP4 (lossless):',
    stoppedLog: 'Stopped.',
    whileFetching: ' while fetching: {url}',
    hint400:
      'Tips: (1) Go back to the video tab, play a few seconds (so the extension learns the player headers), then click "Start download" again. ' +
      '(2) The link may have expired — reopen the popup to get a fresh playlist. ' +
      '(3) If it still fails, use the "MSE – Record" card in the popup.',
    playlistThis: 'This playlist · {n} segments · {type}',
    subsInPl: 'Subtitles in this playlist',

    saverTitle: 'Save recorded video',
    preparing: 'Preparing…',
    keepOpen: 'Keep the video tab open until saving finishes.',
    save: 'Save',
    noRecorder: 'Recorder not found in the video tab (was it closed or reloaded?)',
    nothingRec: 'Nothing has been recorded.',
    savedTo: '✔ Saved {name} ({size}) to Downloads',
    noInit: '⚠ Missing init segment — the file may not open (recorder attached late).',
    recGaps: '⚠ The recording is missing {list}. For a full recording: reload the page (F5), click "Record from start" right away and let the video play to the end.',
    noAudioTrack: '⚠ The player did not load any audio track while recording.',
    muxFail: 'Picture and sound could not be joined, so they were saved as separate files.',
    ffmpegMerge: 'Merge video + audio with ffmpeg (run in Terminal):',
    errStatus: 'Error.',
  },
};

export const LANGS = [
  ['vi', 'Tiếng Việt'],
  ['en', 'English'],
];

let lang = 'vi';

/** Chỉ đọc ngôn ngữ đã chọn (dùng được trong service worker). */
export async function loadLang() {
  try {
    const r = await chrome.storage.local.get('lang');
    lang = DICT[r.lang] ? r.lang : (navigator.language || '').toLowerCase().startsWith('vi') ? 'vi' : 'en';
  } catch {}
  return lang;
}
export async function initI18n() {
  await loadLang();
  applyI18n();
  return lang;
}

export const getLang = () => lang;

export async function setLang(l) {
  if (!DICT[l]) return;
  lang = l;
  try {
    await chrome.storage.local.set({ lang: l });
  } catch {}
  applyI18n();
}

export function t(key, vars) {
  let s = DICT[lang][key] ?? DICT.vi[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '') + '');
  return s;
}

// Phần tử tĩnh trong HTML: data-i18n (text), data-i18n-html, data-i18n-title.
export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
}

// Ô chọn ngôn ngữ; gọi onChange sau khi đổi.
export function langSelect(onChange) {
  const sel = document.createElement('select');
  sel.className = 'lang';
  sel.title = t('language');
  for (const [v, label] of LANGS) sel.append(new Option(label, v));
  sel.value = lang;
  sel.addEventListener('change', async () => {
    await setLang(sel.value);
    sel.title = t('language');
    onChange?.(sel.value);
  });
  return sel;
}
