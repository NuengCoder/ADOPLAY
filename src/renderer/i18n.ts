/**
 * 轻量 i18n：以中文原文为 key，支持中文 / English / ລາວ。
 *
 * 静态文案通过遍历文本节点翻译（首次翻译时缓存原文，切回中文可恢复）；
 * 动态文案在视图里调用 `t()`。
 */
import type { AppLanguage } from "../shared/types";

export type Lang = AppLanguage;

interface Entry {
  en: string;
  lo: string;
}

const DICT: Record<string, Entry> = {
  桌面音频播放器: { en: "Desktop audio player", lo: "ເຄື່ອງຫຼິ້ນສຽງເດສະທັອບ" },
  播放器: { en: "Player", lo: "ເຄື່ອງຫຼິ້ນ" },
  仪表盘: { en: "Dashboard", lo: "ແດຊບອດ" },
  本地曲库: { en: "Local library", lo: "ຄັງເພງທ້ອງຖິ່ນ" },
  播放列表: { en: "Playlist", lo: "ລາຍການເພງ" },
  在线下载: { en: "Online download", lo: "ດາວໂຫລດອອນລາຍ" },
  识曲: { en: "Identify", lo: "ຮູ້ຈັກເພງ" },
  设置: { en: "Settings", lo: "ການຕັ້ງຄ່າ" },
  快捷键: { en: "Shortcuts", lo: "ປຸ່ມລັດ" },
  "播放 / 暂停": { en: "Play / Pause", lo: "ຫຼິ້ນ / ຢຸດຊົ່ວຄາວ" },
  打开文件: { en: "Open file", lo: "ເປີດໄຟລ໌" },
  打开文件夹: { en: "Open folder", lo: "ເປີດໂຟນເດີ" },
  静音: { en: "Mute", lo: "ປິດສຽງ" },
  "上一首 / 下一首": { en: "Previous / Next", lo: "ກ່ອນໜ້າ / ຕໍ່ໄປ" },
  "登录 / 注册": { en: "Sign in / Sign up", lo: "ເຂົ້າສູ່ລະບົບ / ລົງທະບຽນ" },
  使用邮箱或第三方账号: {
    en: "Use email or a third-party account",
    lo: "ໃຊ້ອີເມວ ຫຼື ບັນຊີພາຍນອກ",
  },
  退出: { en: "Sign out", lo: "ອອກ" },
  "媒体键已通过 Media Session 接入系统": {
    en: "Media keys are connected via Media Session",
    lo: "ປຸ່ມສື່ຖືກເຊື່ອມຕໍ່ຜ່ານ Media Session",
  },
  概览: { en: "Overview", lo: "ພາບລວມ" },
  未选择曲目: { en: "No track selected", lo: "ບໍ່ໄດ້ເລືອກເພງ" },
  空闲: { en: "Idle", lo: "ວ່າງ" },
  停止: { en: "Stopped", lo: "ຢຸດ" },
  播放中: { en: "Playing", lo: "ກຳລັງຫຼິ້ນ" },
  暂停: { en: "Paused", lo: "ຢຸດຊົ່ວຄາວ" },
  空格: { en: "Space", lo: "ຍະຫວ່າງ" },
  已退出登录: { en: "Signed out", lo: "ອອກແລ້ວ" },
  欢迎回来: { en: "Welcome back", lo: "ຍິນດີຕ້ອນຮັບກັບ" },
  "打开一首歌，开始今天的聆听": {
    en: "Open a song and start listening",
    lo: "ເປີດເພງແລ້ວເລີ່ມຟັງມື້ນີ້",
  },
  在线搜索: { en: "Search online", lo: "ຄົ້ນຫາອອນລາຍ" },
  单击列表里的曲目即可播放: {
    en: "Click a track in the list to play",
    lo: "ຄລິກເພງໃນລາຍການເພື່ອຫຼິ້ນ",
  },
  曲库: { en: "Library", lo: "ຄັງເພງ" },
  当前曲目: { en: "Current track", lo: "ເພງປັດຈຸບັນ" },
  未选择: { en: "Not selected", lo: "ບໍ່ໄດ້ເລືອກ" },
  音量: { en: "Volume", lo: "ລະດັບສຽງ" },
  清空列表: { en: "Clear list", lo: "ລຶບລາຍການ" },
  还没有曲目: { en: "No tracks yet", lo: "ຍັງບໍ່ມີເພງ" },
  曲库为空: { en: "Library is empty", lo: "ຄັງເພງຫວ່າງເປົ່າ" },
  播放列表为空: { en: "Playlist is empty", lo: "ລາຍການເພງຫວ່າງເປົ່າ" },
  在线音乐: { en: "Online music", lo: "ເພງອອນລາຍ" },
  "搜索并下载网络音频": {
    en: "Search and download online audio",
    lo: "ຄົ້ນຫາ ແລະ ດາວໂຫລດສຽງອອນລາຍ",
  },
  搜索: { en: "Search", lo: "ຄົ້ນຫາ" },
  安装: { en: "Install", lo: "ຕິດຕັ້ງ" },
  下载: { en: "Download", lo: "ດາວໂຫລດ" },
  "直接链接下载…": { en: "Download from URL…", lo: "ດາວໂຫລດຈາກລິ້ງ…" },
  "输入关键词开始搜索。": {
    en: "Enter a keyword to start searching.",
    lo: "ໃສ່ຄຳສຳຄັນເພື່ອເລີ່ມຄົ້ນຫາ.",
  },
  还没有搜索结果: { en: "No results yet", lo: "ຍັງບໍ່ມີຜົນຄົ້ນຫາ" },
  试试搜索一首歌的名字: {
    en: "Try searching for a song name",
    lo: "ລອງຄົ້ນຫາຊື່ເພງ",
  },
  打开文件后开始播放: {
    en: "Open a file to start playing",
    lo: "ເປີດໄຟລ໌ເພື່ອເລີ່ມຫຼິ້ນ",
  },
  点击开始识别: { en: "Click to identify", lo: "ຄລິກເພື່ອຮູ້ຈັກເພງ" },
  "播放音乐，让 ADOPLAY 听 6 秒": {
    en: "Play music and let ADOPLAY listen for 6 seconds",
    lo: "ຫຼິ້ນເພງ ແລ້ວໃຫ້ ADOPLAY ຟັງ 6 ວິນາທີ",
  },
  语言: { en: "Language", lo: "ພາສາ" },
  默认在线来源: { en: "Default online source", lo: "ແຫຼ່ງອອນລາຍເລີ່ມຕົ້ນ" },
  保存设置: { en: "Save settings", lo: "ບັນທຶກການຕັ້ງຄ່າ" },
  打开配置目录: { en: "Open config folder", lo: "ເປີດໂຟນເດີການຕັ້ງຄ່າ" },
  联系开发者: { en: "Contact developer", lo: "ຕິດຕໍ່ຜູ້ພັດທະນາ" },
  "Google 登录": { en: "Google sign-in", lo: "ເຂົ້າສູ່ລະບົບດ້ວຍ Google" },
  "GitHub 登录": { en: "GitHub sign-in", lo: "ເຂົ້າສູ່ລະບົບດ້ວຍ GitHub" },
  "ADOPLAY 账号": { en: "ADOPLAY account", lo: "ບັນຊີ ADOPLAY" },
  登录: { en: "Sign in", lo: "ເຂົ້າສູ່ລະບົບ" },
  注册: { en: "Sign up", lo: "ລົງທະບຽນ" },
  "昵称（注册时填写）": { en: "Display name (for sign-up)", lo: "ຊື່ສະແດງ (ສຳລັບລົງທະບຽນ)" },
  邮箱: { en: "Email", lo: "ອີເມວ" },
  "密码（至少 6 位）": { en: "Password (at least 6 characters)", lo: "ລະຫັດຜ່ານ (ຢ່າງໜ້ອຍ 6 ຕົວ)" },
  取消: { en: "Cancel", lo: "ຍົກເລີກ" },
  或: { en: "or", lo: "ຫຼື" },
  "使用 Google 登录": { en: "Sign in with Google", lo: "ເຂົ້າສູ່ລະບົບດ້ວຍ Google" },
  "使用 GitHub 登录": { en: "Sign in with GitHub", lo: "ເຂົ້າສູ່ລະບົບດ້ວຍ GitHub" },
  在线音频: { en: "Online audio", lo: "ສຽງອອນລາຍ" },
  从网址下载音频: { en: "Download audio from URL", lo: "ດາວໂຫລດສຽງຈາກ URL" },
  开始下载: { en: "Start download", lo: "ເລີ່ມດາວໂຫລດ" },
  "松开鼠标，添加音频文件或文件夹": {
    en: "Release to add audio files or folders",
    lo: "ປ່ອຍເມົາສ໌ເພື່ອເພີ່ມໄຟລ໌ສຽງ ຫຼື ໂຟນເດີ",
  },
  "正在聆听…": { en: "Listening…", lo: "ກຳລັງຟັງ…" },
  "请播放音乐，正在录音 6 秒…": {
    en: "Play music; recording for 6 seconds…",
    lo: "ກະລຸນາຫຼິ້ນເພງ; ກຳລັງອັດສຽງ 6 ວິນາທີ…",
  },
  "正在识别…": { en: "Identifying…", lo: "ກຳລັງຮູ້ຈັກເພງ…" },
  "正在分析音频指纹…": { en: "Analyzing audio fingerprint…", lo: "ກຳລັງວິເຄາະລາຍນິ້ວສຽງ…" },
  再识别一次: { en: "Identify again", lo: "ຮູ້ຈັກເພງອີກຄັ້ງ" },
  再试一次: { en: "Try again", lo: "ລອງອີກຄັ້ງ" },
  "没有麦克风权限，请在系统设置中允许 ADOPLAY 使用麦克风": {
    en: "No microphone permission. Allow ADOPLAY to use the microphone in system settings.",
    lo: "ບໍ່ມີສິດໃຊ້ໄມໂຄຣໂຟນ. ກະລຸນາອະນຸຍາດ ADOPLAY ໃຊ້ໄມໂຄຣໂຟນໃນການຕັ້ງຄ່າລະບົບ.",
  },
  "识曲失败，请检查麦克风后重试": {
    en: "Identification failed. Check your microphone and try again.",
    lo: "ຮູ້ຈັກເພງລົ້ມເຫຼວ. ກະລຸນາກວດສອບໄມໂຄຣໂຟນແລ້ວລອງອີກຄັ້ງ.",
  },
  设置已保存: { en: "Settings saved", lo: "ບັນທຶກການຕັ້ງຄ່າແລ້ວ" },
  "保存失败，请重试": { en: "Save failed. Please try again.", lo: "ບັນທຶກລົ້ມເຫຼວ. ກະລຸນາລອງອີກຄັ້ງ." },
  识别完成: { en: "Identified", lo: "ຮູ້ຈັກເພງແລ້ວ" },
  首: { en: "tracks", lo: "ເພງ" },
  未知作者: { en: "Unknown artist", lo: "ຜູ້ສ້າງທີ່ບໍ່ຮູ້ຈັກ" },
  未知时长: { en: "Unknown duration", lo: "ໄລຍະເວລາທີ່ບໍ່ຮູ້" },
  可用: { en: "available", lo: "ໃຊ້ໄດ້" },
  未安装: { en: "not installed", lo: "ຍັງບໍ່ໄດ້ຕິດຕັ້ງ" },
  已就绪: { en: "ready", lo: "ພ້ອມ" },
  "检测中…": { en: "checking…", lo: "ກຳລັງກວດສອບ…" },
  正在下载: { en: "Downloading", lo: "ກຳລັງດາວໂຫລດ" },
  "搜索中…": { en: "Searching…", lo: "ກຳລັງຄົ້ນຫາ…" },
  "没有识别到，请靠近音源再试一次": {
    en: "No match. Move closer to the audio source and try again.",
    lo: "ບໍ່ພົບເພງ. ກະລຸນາເຂົ້າໃກ້ແຫຼ່ງສຽງແລ້ວລອງອີກຄັ້ງ.",
  },
  "录音太短，请至少录制 5 秒": {
    en: "Recording is too short. Record at least 5 seconds.",
    lo: "ການອັດສຽງສັ້ນເກີນໄປ. ກະລຸນາອັດຢ່າງໜ້ອຍ 5 ວິນາທີ.",
  },
  "识曲服务暂时不可用，请检查网络后重试": {
    en: "Identification service is unavailable. Check your network and try again.",
    lo: "ບໍລິການຮູ້ຈັກເພງໃຊ້ບໍ່ໄດ້. ກະລຸນາກວດສອບເຄືອຂ່າຍແລ້ວລອງອີກຄັ້ງ.",
  },
  "支持 MP3 / WAV / OGG / FLAC / M4A / WEBM · 也可以把文件或文件夹直接拖进窗口": {
    en: "Supports MP3 / WAV / OGG / FLAC / M4A / WEBM · You can also drag files or folders into the window",
    lo: "ຮອງຮັບ MP3 / WAV / OGG / FLAC / M4A / WEBM · ສາມາດລາກໄຟລ໌ ຫຼື ໂຟນເດີເຂົ້າໜ້າຕ່າງໄດ້",
  },
  "搜索 YouTube 上的音乐或视频，先试听、再下载。下载后默认转换为 MP3，需要联网。": {
    en: "Search music or videos on YouTube, preview first, then download. Downloads are converted to MP3 by default; internet required.",
    lo: "ຄົ້ນຫາເພງ ຫຼື ວິດີໂອໃນ YouTube, ຟັງກ່ອນແລ້ວດາວໂຫລດ. ດາວໂຫລດແລ້ວຈະປ່ຽນເປັນ MP3; ຕ້ອງມີອິນເຕີເນັດ.",
  },
  "搜索歌曲、歌手或视频…": {
    en: "Search songs, artists or videos…",
    lo: "ຄົ້ນຫາເພງ, ນັກຮ້ອງ ຫຼື ວິດີໂອ…",
  },
  "粘贴以 http(s):// 开头的音频地址（MP3 / WAV / OGG / FLAC / M4A），下载完成后自动加入播放列表。": {
    en: "Paste an audio URL starting with http(s):// (MP3 / WAV / OGG / FLAC / M4A). It will be added to the playlist after download.",
    lo: "ວາງ URL ສຽງທີ່ເລີ່ມດ້ວຍ http(s):// (MP3 / WAV / OGG / FLAC / M4A). ຫຼັງດາວໂຫລດຈະເພີ່ມເຂົ້າລາຍການເພງ.",
  },
  "文件会保存到「下载/ADOPLAY」，不会覆盖同名文件。": {
    en: 'Files are saved to "Downloads/ADOPLAY" and will not overwrite existing files.',
    lo: "ໄຟລ໌ຈະຖືກບັນທຶກໃນ \"Downloads/ADOPLAY\" ແລະ ຈະບໍ່ຂຽນທັບໄຟລ໌ທີ່ມີຊື່ດຽວກັນ.",
  },
  "搜索曲目…": { en: "Search tracks…", lo: "ຄົ້ນຫາເພງ…" },
  "打开文件或文件夹，把音频加进来": {
    en: "Open files or folders to add audio",
    lo: "ເປີດໄຟລ໌ ຫຼື ໂຟນເດີເພື່ອເພີ່ມສຽງ",
  },
  "从本地曲库或在线下载里添加曲目": {
    en: "Add tracks from your library or online downloads",
    lo: "ເພີ່ມເພງຈາກຄັງເພງ ຫຼື ການດາວໂຫລດອອນລາຍ",
  },
  "点击「打开文件」，或把音频文件 / 文件夹拖进窗口": {
    en: 'Click "Open file", or drag audio files / folders into the window',
    lo: "ຄລິກ \"ເປີດໄຟລ໌\" ຫຼື ລາກໄຟລ໌ / ໂຟນເດີສຽງເຂົ້າໜ້າຕ່າງ",
  },
};

/** 越南语词典：与中文原文 key 一一对应。 */
const VI_DICT: Record<string, string> = {
  "桌面音频播放器": "Trình phát âm thanh máy tính",
  "播放器": "Trình phát",
  "仪表盘": "Bảng điều khiển",
  "本地曲库": "Thư viện cục bộ",
  "播放列表": "Danh sách phát",
  "在线下载": "Tải xuống trực tuyến",
  "识曲": "Nhận diện bài hát",
  "设置": "Cài đặt",
  "快捷键": "Phím tắt",
  "播放 / 暂停": "Phát / Tạm dừng",
  "打开文件": "Mở tệp",
  "打开文件夹": "Mở thư mục",
  "静音": "Tắt tiếng",
  "上一首 / 下一首": "Bài trước / Bài tiếp",
  "登录 / 注册": "Đăng nhập / Đăng ký",
  "使用邮箱或第三方账号": "Dùng email hoặc tài khoản bên thứ ba",
  "退出": "Đăng xuất",
  "媒体键已通过 Media Session 接入系统": "Phím media đã được kết nối qua Media Session",
  "概览": "Tổng quan",
  "未选择曲目": "Chưa chọn bài hát",
  "空闲": "Rảnh",
  "停止": "Đã dừng",
  "播放中": "Đang phát",
  "暂停": "Tạm dừng",
  "空格": "Phím cách",
  "已退出登录": "Đã đăng xuất",
  "欢迎回来": "Chào mừng trở lại",
  "打开一首歌，开始今天的聆听": "Mở một bài hát và bắt đầu nghe hôm nay",
  "在线搜索": "Tìm kiếm trực tuyến",
  "单击列表里的曲目即可播放": "Nhấp vào bài hát trong danh sách để phát",
  "曲库": "Thư viện",
  "当前曲目": "Bài hát hiện tại",
  "未选择": "Chưa chọn",
  "音量": "Âm lượng",
  "清空列表": "Xóa danh sách",
  "还没有曲目": "Chưa có bài hát",
  "曲库为空": "Thư viện trống",
  "播放列表为空": "Danh sách phát trống",
  "在线音乐": "Nhạc trực tuyến",
  "搜索并下载网络音频": "Tìm và tải âm thanh trực tuyến",
  "搜索": "Tìm kiếm",
  "安装": "Cài đặt",
  "下载": "Tải xuống",
  "直接链接下载…": "Tải từ liên kết…",
  "输入关键词开始搜索。": "Nhập từ khóa để bắt đầu tìm kiếm.",
  "还没有搜索结果": "Chưa có kết quả",
  "试试搜索一首歌的名字": "Thử tìm tên một bài hát",
  "打开文件后开始播放": "Mở tệp để bắt đầu phát",
  "点击开始识别": "Nhấp để nhận diện",
  "播放音乐，让 ADOPLAY 听 6 秒": "Phát nhạc và để ADOPLAY nghe trong 6 giây",
  "语言": "Ngôn ngữ",
  "默认在线来源": "Nguồn trực tuyến mặc định",
  "保存设置": "Lưu cài đặt",
  "打开配置目录": "Mở thư mục cấu hình",
  "联系开发者": "Liên hệ nhà phát triển",
  "Google 登录": "Đăng nhập Google",
  "GitHub 登录": "Đăng nhập GitHub",
  "ADOPLAY 账号": "Tài khoản ADOPLAY",
  "登录": "Đăng nhập",
  "注册": "Đăng ký",
  "昵称（注册时填写）": "Tên hiển thị (khi đăng ký)",
  "邮箱": "Email",
  "密码（至少 6 位）": "Mật khẩu (ít nhất 6 ký tự)",
  "取消": "Hủy",
  "或": "hoặc",
  "使用 Google 登录": "Đăng nhập bằng Google",
  "使用 GitHub 登录": "Đăng nhập bằng GitHub",
  "在线音频": "Âm thanh trực tuyến",
  "从网址下载音频": "Tải âm thanh từ URL",
  "开始下载": "Bắt đầu tải",
  "松开鼠标，添加音频文件或文件夹": "Thả chuột để thêm tệp âm thanh hoặc thư mục",
  "正在聆听…": "Đang nghe…",
  "请播放音乐，正在录音 6 秒…": "Hãy phát nhạc; đang ghi âm 6 giây…",
  "正在识别…": "Đang nhận diện…",
  "正在分析音频指纹…": "Đang phân tích dấu vân tay âm thanh…",
  "再识别一次": "Nhận diện lại",
  "再试一次": "Thử lại",
  "没有麦克风权限，请在系统设置中允许 ADOPLAY 使用麦克风":
    "Không có quyền dùng micro. Hãy cho phép ADOPLAY dùng micro trong cài đặt hệ thống.",
  "识曲失败，请检查麦克风后重试": "Nhận diện thất bại. Kiểm tra micro và thử lại.",
  "设置已保存": "Đã lưu cài đặt",
  "保存失败，请重试": "Lưu thất bại. Vui lòng thử lại.",
  "识别完成": "Đã nhận diện",
  "首": "bài",
  "未知作者": "Không rõ nghệ sĩ",
  "未知时长": "Không rõ thời lượng",
  "可用": "khả dụng",
  "未安装": "chưa cài đặt",
  "已就绪": "sẵn sàng",
  "检测中…": "đang kiểm tra…",
  "正在下载": "Đang tải xuống",
  "搜索中…": "Đang tìm kiếm…",
  "没有识别到，请靠近音源再试一次": "Không nhận ra. Hãy đến gần nguồn âm thanh và thử lại.",
  "录音太短，请至少录制 5 秒": "Bản ghi quá ngắn. Hãy ghi ít nhất 5 giây.",
  "识曲服务暂时不可用，请检查网络后重试":
    "Dịch vụ nhận diện tạm thời không khả dụng. Kiểm tra mạng và thử lại.",
  "支持 MP3 / WAV / OGG / FLAC / M4A / WEBM · 也可以把文件或文件夹直接拖进窗口":
    "Hỗ trợ MP3 / WAV / OGG / FLAC / M4A / WEBM · Bạn cũng có thể kéo tệp hoặc thư mục vào cửa sổ",
  "搜索 YouTube 上的音乐或视频，先试听、再下载。下载后默认转换为 MP3，需要联网。":
    "Tìm nhạc hoặc video trên YouTube, nghe thử trước rồi tải xuống. Tải xuống sẽ được chuyển sang MP3 theo mặc định; cần internet.",
  "搜索歌曲、歌手或视频…": "Tìm bài hát, nghệ sĩ hoặc video…",
  "粘贴以 http(s):// 开头的音频地址（MP3 / WAV / OGG / FLAC / M4A），下载完成后自动加入播放列表。":
    "Dán URL âm thanh bắt đầu bằng http(s):// (MP3 / WAV / OGG / FLAC / M4A). Sau khi tải sẽ tự động thêm vào danh sách phát.",
  "文件会保存到「下载/ADOPLAY」，不会覆盖同名文件。":
    'Tệp được lưu vào "Downloads/ADOPLAY" và không ghi đè tệp trùng tên.',
  "搜索曲目…": "Tìm bài hát…",
  "打开文件或文件夹，把音频加进来": "Mở tệp hoặc thư mục để thêm âm thanh",
  "从本地曲库或在线下载里添加曲目": "Thêm bài hát từ thư viện hoặc tải xuống trực tuyến",
  "点击「打开文件」，或把音频文件 / 文件夹拖进窗口":
    'Nhấp "Mở tệp" hoặc kéo tệp / thư mục âm thanh vào cửa sổ',
};

/** 泰语词典：与中文原文 key 一一对应。 */
const TH_DICT: Record<string, string> = {
  "桌面音频播放器": "โปรแกรมเล่นเสียงบนเดสก์ท็อป",
  "播放器": "โปรแกรมเล่น",
  "仪表盘": "แดชบอร์ด",
  "本地曲库": "คลังเพลงในเครื่อง",
  "播放列表": "รายการเพลง",
  "在线下载": "ดาวน์โหลดออนไลน์",
  "识曲": "ระบุเพลง",
  "设置": "การตั้งค่า",
  "快捷键": "ปุ่มลัด",
  "播放 / 暂停": "เล่น / หยุดชั่วคราว",
  "打开文件": "เปิดไฟล์",
  "打开文件夹": "เปิดโฟลเดอร์",
  "静音": "ปิดเสียง",
  "上一首 / 下一首": "ก่อนหน้า / ถัดไป",
  "登录 / 注册": "เข้าสู่ระบบ / สมัครสมาชิก",
  "使用邮箱或第三方账号": "ใช้อีเมลหรือบัญชีบุคคลที่สาม",
  "退出": "ออกจากระบบ",
  "媒体键已通过 Media Session 接入系统": "ปุ่มสื่อเชื่อมต่อผ่าน Media Session",
  "概览": "ภาพรวม",
  "未选择曲目": "ยังไม่ได้เลือกเพลง",
  "空闲": "ว่าง",
  "停止": "หยุดแล้ว",
  "播放中": "กำลังเล่น",
  "暂停": "หยุดชั่วคราว",
  "空格": "Space",
  "已退出登录": "ออกจากระบบแล้ว",
  "欢迎回来": "ยินดีต้อนรับกลับ",
  "打开一首歌，开始今天的聆听": "เปิดเพลงแล้วเริ่มฟังวันนี้",
  "在线搜索": "ค้นหาออนไลน์",
  "单击列表里的曲目即可播放": "คลิกเพลงในรายการเพื่อเล่น",
  "曲库": "คลังเพลง",
  "当前曲目": "เพลงปัจจุบัน",
  "未选择": "ยังไม่ได้เลือก",
  "音量": "ระดับเสียง",
  "清空列表": "ล้างรายการ",
  "还没有曲目": "ยังไม่มีเพลง",
  "曲库为空": "คลังเพลงว่างเปล่า",
  "播放列表为空": "รายการเพลงว่างเปล่า",
  "在线音乐": "เพลงออนไลน์",
  "搜索并下载网络音频": "ค้นหาและดาวน์โหลดเสียงออนไลน์",
  "搜索": "ค้นหา",
  "安装": "ติดตั้ง",
  "下载": "ดาวน์โหลด",
  "直接链接下载…": "ดาวน์โหลดจากลิงก์…",
  "输入关键词开始搜索。": "ป้อนคำค้นหาเพื่อเริ่มค้นหา",
  "还没有搜索结果": "ยังไม่มีผลการค้นหา",
  "试试搜索一首歌的名字": "ลองค้นหาชื่อเพลง",
  "打开文件后开始播放": "เปิดไฟล์เพื่อเริ่มเล่น",
  "点击开始识别": "คลิกเพื่อเริ่มระบุเพลง",
  "播放音乐，让 ADOPLAY 听 6 秒": "เล่นเพลงและให้ ADOPLAY ฟัง 6 วินาที",
  "语言": "ภาษา",
  "默认在线来源": "แหล่งออนไลน์เริ่มต้น",
  "保存设置": "บันทึกการตั้งค่า",
  "打开配置目录": "เปิดโฟลเดอร์การตั้งค่า",
  "联系开发者": "ติดต่อผู้พัฒนา",
  "Google 登录": "เข้าสู่ระบบด้วย Google",
  "GitHub 登录": "เข้าสู่ระบบด้วย GitHub",
  "ADOPLAY 账号": "บัญชี ADOPLAY",
  "登录": "เข้าสู่ระบบ",
  "注册": "สมัครสมาชิก",
  "昵称（注册时填写）": "ชื่อที่แสดง (สำหรับสมัครสมาชิก)",
  "邮箱": "อีเมล",
  "密码（至少 6 位）": "รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)",
  "取消": "ยกเลิก",
  "或": "หรือ",
  "使用 Google 登录": "เข้าสู่ระบบด้วย Google",
  "使用 GitHub 登录": "เข้าสู่ระบบด้วย GitHub",
  "在线音频": "เสียงออนไลน์",
  "从网址下载音频": "ดาวน์โหลดเสียงจาก URL",
  "开始下载": "เริ่มดาวน์โหลด",
  "松开鼠标，添加音频文件或文件夹": "ปล่อยเมาส์เพื่อเพิ่มไฟล์เสียงหรือโฟลเดอร์",
  "正在聆听…": "กำลังฟัง…",
  "请播放音乐，正在录音 6 秒…": "กรุณาเล่นเพลง กำลังบันทึกเสียง 6 วินาที…",
  "正在识别…": "กำลังระบุเพลง…",
  "正在分析音频指纹…": "กำลังวิเคราะห์ลายนิ้วมือเสียง…",
  "再识别一次": "ระบุเพลงอีกครั้ง",
  "再试一次": "ลองอีกครั้ง",
  "没有麦克风权限，请在系统设置中允许 ADOPLAY 使用麦克风":
    "ไม่มีสิทธิ์ใช้ไมโครโฟน โปรดอนุญาตให้ ADOPLAY ใช้ไมโครโฟนในการตั้งค่าระบบ",
  "识曲失败，请检查麦克风后重试": "ระบุเพลงไม่สำเร็จ ตรวจสอบไมโครโฟนแล้วลองอีกครั้ง",
  "设置已保存": "บันทึกการตั้งค่าแล้ว",
  "保存失败，请重试": "บันทึกไม่สำเร็จ โปรดลองอีกครั้ง",
  "识别完成": "ระบุเพลงเสร็จแล้ว",
  "首": "เพลง",
  "未知作者": "ไม่ทราบศิลปิน",
  "未知时长": "ไม่ทราบความยาว",
  "可用": "ใช้งานได้",
  "未安装": "ยังไม่ได้ติดตั้ง",
  "已就绪": "พร้อมใช้งาน",
  "检测中…": "กำลังตรวจสอบ…",
  "正在下载": "กำลังดาวน์โหลด",
  "搜索中…": "กำลังค้นหา…",
  "没有识别到，请靠近音源再试一次": "ไม่พบเพลง โปรดเข้าใกล้แหล่งเสียงแล้วลองอีกครั้ง",
  "录音太短，请至少录制 5 秒": "การบันทึกสั้นเกินไป โปรดบันทึกอย่างน้อย 5 วินาที",
  "识曲服务暂时不可用，请检查网络后重试":
    "บริการระบุเพลงไม่พร้อมใช้งานชั่วคราว ตรวจสอบเครือข่ายแล้วลองอีกครั้ง",
  "支持 MP3 / WAV / OGG / FLAC / M4A / WEBM · 也可以把文件或文件夹直接拖进窗口":
    "รองรับ MP3 / WAV / OGG / FLAC / M4A / WEBM · คุณสามารถลากไฟล์หรือโฟลเดอร์เข้าสู่หน้าต่างได้",
  "搜索 YouTube 上的音乐或视频，先试听、再下载。下载后默认转换为 MP3，需要联网。":
    "ค้นหาเพลงหรือวิดีโอบน YouTube ฟังตัวอย่างก่อนแล้วจึงดาวน์โหลด ดาวน์โหลดจะแปลงเป็น MP3 โดยค่าเริ่มต้น ต้องใช้อินเทอร์เน็ต",
  "搜索歌曲、歌手或视频…": "ค้นหาเพลง ศิลปิน หรือวิดีโอ…",
  "粘贴以 http(s):// 开头的音频地址（MP3 / WAV / OGG / FLAC / M4A），下载完成后自动加入播放列表。":
    "วาง URL เสียงที่ขึ้นต้นด้วย http(s):// (MP3 / WAV / OGG / FLAC / M4A) หลังจากดาวน์โหลดจะเพิ่มในรายการเพลงอัตโนมัติ",
  "文件会保存到「下载/ADOPLAY」，不会覆盖同名文件。":
    'ไฟล์จะถูกบันทึกใน "Downloads/ADOPLAY" และจะไม่เขียนทับไฟล์ชื่อเดียวกัน',
  "搜索曲目…": "ค้นหาเพลง…",
  "打开文件或文件夹，把音频加进来": "เปิดไฟล์หรือโฟลเดอร์เพื่อเพิ่มเสียง",
  "从本地曲库或在线下载里添加曲目": "เพิ่มเพลงจากคลังเพลงหรือการดาวน์โหลดออนไลน์",
  "点击「打开文件」，或把音频文件 / 文件夹拖进窗口":
    'คลิก "เปิดไฟล์" หรือลากไฟล์ / โฟลเดอร์เสียงเข้าสู่หน้าต่าง',
};

let current: Lang = "zh";
let applying = false;
const originalText = new WeakMap<Text, string>();
const originalAttrs = new WeakMap<Element, Map<string, string>>();

/** 这些元素的文本由视图动态更新，不做静态翻译。 */
const DYNAMIC_IDS = new Set([
  "view-title",
  "view-eyebrow",
  "now-name",
  "now-format",
  "status-pill",
  "card-now",
  "card-volume",
  "track-count",
  "library-count",
  "playlist-view-count",
  "time-current",
  "time-total",
  "volume-value",
  "online-status",
  "tool-ytdlp",
  "tool-ffmpeg",
  "tool-progress",
  "recognize-title",
  "recognize-hint",
  "recognize-status",
  "recognize-song",
  "recognize-artist",
  "recognize-meta",
  "settings-status",
  "auth-status",
  "auth-title",
  "auth-hint",
  "download-status",
  "account-name",
  "account-provider",
  "now-title",
  "now-sub",
]);

export function getLanguage(): Lang {
  return current;
}

export function setLanguage(lang: Lang): void {
  current = lang;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
}

function translateCore(core: string): string {
  if (current === "zh") return core;
  if (current === "vi") return VI_DICT[core] ?? DICT[core]?.en ?? core;
  if (current === "th") return TH_DICT[core] ?? DICT[core]?.en ?? core;
  return DICT[core]?.[current] ?? core;
}

/** 翻译一条文本；没有对应词条时原样返回。 */
export function t(text: string): string {
  if (current === "zh") return text;
  return translateCore(text);
}

interface ErrorText {
  en: string;
  lo: string;
  vi: string;
  th: string;
}

interface MessageRule {
  test: RegExp;
  text: ErrorText;
}

/** 主进程返回的中文错误 / 状态文案，按前缀翻译成当前语言。 */
const MESSAGE_RULES: MessageRule[] = [
  {
    test: /^Bilibili 拒绝了搜索请求/,
    text: {
      en: "Bilibili rejected the search request (login cookie may be required, or the network is unavailable)",
      lo: "Bilibili ປະຕິເສດການຄົ້ນຫາ (ອາດຕ້ອງການ Cookie ເຂົ້າສູ່ລະບົບ ຫຼື ເຄືອຂ່າຍໃຊ້ບໍ່ໄດ້)",
      vi: "Bilibili từ chối yêu cầu tìm kiếm (có thể cần cookie đăng nhập hoặc mạng không khả dụng)",
      th: "Bilibili ปฏิเสธคำขอค้นหา (อาจต้องใช้คุกกี้เข้าสู่ระบบ หรือเครือข่ายไม่พร้อมใช้งาน)",
    },
  },
  {
    test: /^Bilibili 搜索失败（(\d+)）：(.*)$/,
    text: {
      en: "Bilibili search failed ($1): $2",
      lo: "ການຄົ້ນຫາ Bilibili ລົ້ມເຫຼວ ($1): $2",
      vi: "Tìm kiếm Bilibili thất bại ($1): $2",
      th: "ค้นหา Bilibili ไม่สำเร็จ ($1): $2",
    },
  },
  {
    test: /^SoundCloud 搜索超时/,
    text: {
      en: "SoundCloud search timed out. Check your network or proxy.",
      lo: "ການຄົ້ນຫາ SoundCloud ໝົດເວລາ. ກວດສອບເຄືອຂ່າຍ ຫຼື proxy.",
      vi: "Tìm kiếm SoundCloud quá thời gian. Kiểm tra mạng hoặc proxy.",
      th: "ค้นหา SoundCloud หมดเวลา ตรวจสอบเครือข่ายหรือพร็อกซี",
    },
  },
  {
    test: /^该来源要求登录验证/,
    text: {
      en: "This source requires sign-in verification. Change your network or proxy and try again.",
      lo: "ແຫຼ່ງນີ້ຕ້ອງການກວດສອບການເຂົ້າສູ່ລະບົບ. ປ່ຽນເຄືອຂ່າຍ ຫຼື proxy ແລ້ວລອງອີກຄັ້ງ.",
      vi: "Nguồn này yêu cầu xác minh đăng nhập. Đổi mạng hoặc proxy rồi thử lại.",
      th: "แหล่งนี้ต้องยืนยันการเข้าสู่ระบบ เปลี่ยนเครือข่ายหรือพร็อกซีแล้วลองอีกครั้ง",
    },
  },
  {
    test: /^请输入搜索关键词$/,
    text: {
      en: "Enter a search keyword.",
      lo: "ປ້ອນຄຳຄົ້ນຫາ.",
      vi: "Nhập từ khóa tìm kiếm.",
      th: "ป้อนคำค้นหา",
    },
  },
  {
    test: /^搜索失败$/,
    text: {
      en: "Search failed.",
      lo: "ການຄົ້ນຫາລົ້ມເຫຼວ.",
      vi: "Tìm kiếm thất bại.",
      th: "ค้นหาไม่สำเร็จ",
    },
  },
  {
    test: /^YouTube 搜索失败[:：]\s*(.+)$/,
    text: {
      en: "YouTube search failed: $1",
      lo: "ການຄົ້ນຫາ YouTube ລົ້ມເຫຼວ: $1",
      vi: "Tìm kiếm YouTube thất bại: $1",
      th: "ค้นหา YouTube ไม่สำเร็จ: $1",
    },
  },
  {
    test: /^下载失败[:：]\s*(.+)$/,
    text: {
      en: "Download failed: $1",
      lo: "ການດາວໂຫລດລົ້ມເຫຼວ: $1",
      vi: "Tải xuống thất bại: $1",
      th: "ดาวน์โหลดไม่สำเร็จ: $1",
    },
  },
  {
    test: /^下载音频流失败（(\d+)）$/,
    text: {
      en: "Failed to download audio stream ($1)",
      lo: "ດາວໂຫລດສຽງລົ້ມເຫຼວ ($1)",
      vi: "Tải luồng âm thanh thất bại ($1)",
      th: "ดาวน์โหลดสตรีมเสียงไม่สำเร็จ ($1)",
    },
  },
  {
    test: /^下载到的不是音频/,
    text: {
      en: "The downloaded content is not audio (sign-in may be required or the link has expired).",
      lo: "ເນື້ອຫາທີ່ດາວໂຫລດບໍ່ແມ່ນສຽງ (ອາດຕ້ອງເຂົ້າສູ່ລະບົບ ຫຼື ລິ້ງໝົດອາຍຸ).",
      vi: "Nội dung tải xuống không phải âm thanh (có thể cần đăng nhập hoặc liên kết đã hết hạn).",
      th: "เนื้อหาที่ดาวน์โหลดไม่ใช่เสียง (อาจต้องเข้าสู่ระบบหรือลิงก์หมดอายุ)",
    },
  },
  {
    test: /^试听失败[:：]\s*(.+)$/,
    text: {
      en: "Preview failed: $1",
      lo: "ການຟັງຕົວຢ່າງລົ້ມເຫຼວ: $1",
      vi: "Nghe thử thất bại: $1",
      th: "ฟังตัวอย่างไม่สำเร็จ: $1",
    },
  },
  {
    test: /^正在准备试听…$/,
    text: {
      en: "Preparing preview…",
      lo: "ກຳລັງກຽມຟັງຕົວຢ່າງ…",
      vi: "Đang chuẩn bị nghe thử…",
      th: "กำลังเตรียมฟังตัวอย่าง…",
    },
  },
  {
    test: /^正在下载[:：]\s*(.+)$/,
    text: {
      en: "Downloading: $1",
      lo: "ກຳລັງດາວໂຫລດ: $1",
      vi: "Đang tải xuống: $1",
      th: "กำลังดาวน์โหลด: $1",
    },
  },
  {
    test: /^已保存[:：]\s*(.+)$/,
    text: {
      en: "Saved: $1",
      lo: "ບັນທຶກແລ້ວ: $1",
      vi: "Đã lưu: $1",
      th: "บันทึกแล้ว: $1",
    },
  },
  {
    test: /^Google 令牌交换失败（(\d+)）：(.+)$/,
    text: {
      en: "Google token exchange failed ($1): $2",
      lo: "ການແລກ token Google ລົ້ມເຫຼວ ($1): $2",
      vi: "Trao đổi token Google thất bại ($1): $2",
      th: "แลกเปลี่ยนโทเค็น Google ไม่สำเร็จ ($1): $2",
    },
  },
  {
    test: /^Google 令牌交换失败[:：]\s*(.+)$/,
    text: {
      en: "Google token exchange failed: $1",
      lo: "ການແລກ token Google ລົ້ມເຫຼວ: $1",
      vi: "Trao đổi token Google thất bại: $1",
      th: "แลกเปลี่ยนโทเค็น Google ไม่สำเร็จ: $1",
    },
  },
  {
    test: /^Google 登录失败[:：]\s*(.+)$/,
    text: {
      en: "Google sign-in failed: $1",
      lo: "ການເຂົ້າສູ່ລະບົບ Google ລົ້ມເຫຼວ: $1",
      vi: "Đăng nhập Google thất bại: $1",
      th: "เข้าสู่ระบบ Google ไม่สำเร็จ: $1",
    },
  },
  {
    test: /^Google 没有返回访问令牌$/,
    text: {
      en: "Google did not return an access token.",
      lo: "Google ບໍ່ໄດ້ສົ່ງ access token.",
      vi: "Google không trả về access token.",
      th: "Google ไม่ได้ส่ง access token",
    },
  },
  {
    test: /^无法读取 Google 账号信息$/,
    text: {
      en: "Could not read Google account info.",
      lo: "ອ່ານຂໍ້ມູນບັນຊີ Google ບໍ່ໄດ້.",
      vi: "Không đọc được thông tin tài khoản Google.",
      th: "อ่านข้อมูลบัญชี Google ไม่ได้",
    },
  },
  {
    test: /^Google 账号没有公开邮箱$/,
    text: {
      en: "Google account has no public email.",
      lo: "ບັນຊີ Google ບໍ່ມີອີເມວສາທາລະນະ.",
      vi: "Tài khoản Google không có email công khai.",
      th: "บัญชี Google ไม่มีอีเมลสาธารณะ",
    },
  },
  {
    test: /^GitHub 设备码请求失败[:：]\s*(.+)$/,
    text: {
      en: "GitHub device code request failed: $1",
      lo: "ຄຳຮ້ອງຂໍ device code GitHub ລົ້ມເຫຼວ: $1",
      vi: "Yêu cầu mã thiết bị GitHub thất bại: $1",
      th: "ขอรหัสอุปกรณ์ GitHub ไม่สำเร็จ: $1",
    },
  },
  {
    test: /^无法启动 GitHub 设备登录$/,
    text: {
      en: "Could not start GitHub device sign-in.",
      lo: "ເລີ່ມການເຂົ້າສູ່ລະບົບ GitHub ບໍ່ໄດ້.",
      vi: "Không thể bắt đầu đăng nhập GitHub bằng mã thiết bị.",
      th: "เริ่มเข้าสู่ระบบ GitHub ด้วยรหัสอุปกรณ์ไม่ได้",
    },
  },
  {
    test: /^GitHub 登录请求失败[:：]\s*(.+)$/,
    text: {
      en: "GitHub sign-in request failed: $1",
      lo: "ຄຳຮ້ອງຂໍເຂົ້າສູ່ລະບົບ GitHub ລົ້ມເຫຼວ: $1",
      vi: "Yêu cầu đăng nhập GitHub thất bại: $1",
      th: "คำขอเข้าสู่ระบบ GitHub ไม่สำเร็จ: $1",
    },
  },
  {
    test: /^GitHub 登录超时$/,
    text: {
      en: "GitHub sign-in timed out.",
      lo: "ການເຂົ້າສູ່ລະບົບ GitHub ໝົດເວລາ.",
      vi: "Đăng nhập GitHub quá thời gian.",
      th: "เข้าสู่ระบบ GitHub หมดเวลา",
    },
  },
  {
    test: /^GitHub 设备码已过期$/,
    text: {
      en: "GitHub device code expired.",
      lo: "device code GitHub ໝົດອາຍຸ.",
      vi: "Mã thiết bị GitHub đã hết hạn.",
      th: "รหัสอุปกรณ์ GitHub หมดอายุ",
    },
  },
  {
    test: /^已取消 GitHub 登录$/,
    text: {
      en: "GitHub sign-in cancelled.",
      lo: "ຍົກເລີກການເຂົ້າສູ່ລະບົບ GitHub.",
      vi: "Đã hủy đăng nhập GitHub.",
      th: "ยกเลิกการเข้าสู่ระบบ GitHub",
    },
  },
  {
    test: /^无法读取 GitHub 账号信息$/,
    text: {
      en: "Could not read GitHub account info.",
      lo: "ອ່ານຂໍ້ມູນບັນຊີ GitHub ບໍ່ໄດ້.",
      vi: "Không đọc được thông tin tài khoản GitHub.",
      th: "อ่านข้อมูลบัญชี GitHub ไม่ได้",
    },
  },
  {
    test: /^未配置 Google 登录/,
    text: {
      en: "Google sign-in is not configured. Contact the app provider (or use email).",
      lo: "Google ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ. ຕິດຕໍ່ຜູ້ໃຫ້ບໍລິການ (ຫຼື ໃຊ້ອີເມວ).",
      vi: "Đăng nhập Google chưa được cấu hình. Liên hệ nhà cung cấp ứng dụng (hoặc dùng email).",
      th: "ยังไม่ได้ตั้งค่าการเข้าสู่ระบบ Google ติดต่อผู้ให้บริการแอป (หรือใช้อีเมล)",
    },
  },
  {
    test: /^未配置 Google 客户端密钥/,
    text: {
      en: "Google client secret is not configured. Contact the app provider (or use email).",
      lo: "ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ client secret Google. ຕິດຕໍ່ຜູ້ໃຫ້ບໍລິການ (ຫຼື ໃຊ້ອີເມວ).",
      vi: "Chưa cấu hình client secret Google. Liên hệ nhà cung cấp ứng dụng (hoặc dùng email).",
      th: "ยังไม่ได้ตั้งค่า client secret ของ Google ติดต่อผู้ให้บริการแอป (หรือใช้อีเมล)",
    },
  },
  {
    test: /^未配置 GitHub 登录/,
    text: {
      en: "GitHub sign-in is not configured. Contact the app provider (or use email).",
      lo: "GitHub ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ. ຕິດຕໍ່ຜູ້ໃຫ້ບໍລິການ (ຫຼື ໃຊ້ອີເມວ).",
      vi: "Đăng nhập GitHub chưa được cấu hình. Liên hệ nhà cung cấp ứng dụng (hoặc dùng email).",
      th: "ยังไม่ได้ตั้งค่าการเข้าสู่ระบบ GitHub ติดต่อผู้ให้บริการแอป (หรือใช้อีเมล)",
    },
  },
  {
    test: /^请求超时/,
    text: {
      en: "Request timed out. Check your network or proxy.",
      lo: "ຄຳຮ້ອງຂໍໝົດເວລາ. ກວດສອບເຄືອຂ່າຍ ຫຼື proxy.",
      vi: "Yêu cầu quá thời gian. Kiểm tra mạng hoặc proxy.",
      th: "คำขอหมดเวลา ตรวจสอบเครือข่ายหรือพร็อกซี",
    },
  },
  {
    test: /^yt-dlp 未安装$/,
    text: {
      en: "yt-dlp is not installed.",
      lo: "yt-dlp ຍັງບໍ່ໄດ້ຕິດຕັ້ງ.",
      vi: "yt-dlp chưa được cài đặt.",
      th: "ยังไม่ได้ติดตั้ง yt-dlp",
    },
  },
  {
    test: /^需要 yt-dlp[:：]\s*(.+)$/,
    text: {
      en: "yt-dlp is required: $1",
      lo: "ຕ້ອງການ yt-dlp: $1",
      vi: "Cần yt-dlp: $1",
      th: "ต้องใช้ yt-dlp: $1",
    },
  },
  {
    test: /^正在 (.+) 搜索…$/,
    text: {
      en: "Searching $1…",
      lo: "ກຳລັງຄົ້ນຫາ $1…",
      vi: "Đang tìm kiếm $1…",
      th: "กำลังค้นหา $1…",
    },
  },
  {
    test: /^找到 (\d+) 个结果/,
    text: {
      en: "Found $1 result(s). Preview before downloading.",
      lo: "ພົບ $1 ຜົນ. ຟັງຕົວຢ່າງກ່ອນດາວໂຫລດ.",
      vi: "Tìm thấy $1 kết quả. Nghe thử trước khi tải.",
      th: "พบ $1 ผลลัพธ์ ฟังตัวอย่างก่อนดาวน์โหลด",
    },
  },
  {
    test: /^没有找到结果/,
    text: {
      en: "No results. Try another keyword or source.",
      lo: "ບໍ່ພົບຜົນ. ລອງຄຳອື່ນ ຫຼື ແຫຼ່ງອື່ນ.",
      vi: "Không có kết quả. Thử từ khóa hoặc nguồn khác.",
      th: "ไม่พบผลลัพธ์ ลองคำอื่นหรือแหล่งอื่น",
    },
  },
  {
    test: /^正在打开浏览器…$/,
    text: {
      en: "Opening browser…",
      lo: "ກຳລັງເປີດບຣາວເຊີ…",
      vi: "Đang mở trình duyệt…",
      th: "กำลังเปิดเบราว์เซอร์…",
    },
  },
  {
    test: /^请在浏览器中输入代码 (.+) 完成 GitHub 登录$/,
    text: {
      en: "Enter code $1 in the browser to finish GitHub sign-in.",
      lo: "ປ້ອນລະຫັດ $1 ໃນບຣາວເຊີເພື່ອເຂົ້າສູ່ລະບົບ GitHub.",
      vi: "Nhập mã $1 trên trình duyệt để hoàn tất đăng nhập GitHub.",
      th: "ป้อนรหัส $1 ในเบราว์เซอร์เพื่อเข้าสู่ระบบ GitHub",
    },
  },
  {
    test: /^已添加 (\d+) 首曲目$/,
    text: {
      en: "Added $1 track(s).",
      lo: "ເພີ່ມ $1 ເພງແລ້ວ.",
      vi: "Đã thêm $1 bài hát.",
      th: "เพิ่ม $1 เพลงแล้ว",
    },
  },
  {
    test: /^已取消下载$/,
    text: {
      en: "Download cancelled.",
      lo: "ຍົກເລີກການດາວໂຫລດ.",
      vi: "Đã hủy tải xuống.",
      th: "ยกเลิกการดาวน์โหลด",
    },
  },
];

function fillTemplate(template: string, match: RegExpMatchArray): string {
  return template.replace(/\$(\d)/g, (_, index: string) => match[Number(index)] ?? "");
}

/** 翻译动态错误 / 状态；未命中规则时回退到静态词典。 */
export function translateMessage(message: string): string {
  if (!message || current === "zh") return message;
  for (const rule of MESSAGE_RULES) {
    const match = rule.test.exec(message);
    if (match) return fillTemplate(rule.text[current], match);
  }
  return t(message);
}

function skipNode(node: Text): boolean {
  let element = node.parentElement;
  while (element) {
    if (element.id && DYNAMIC_IDS.has(element.id)) return true;
    element = element.parentElement;
  }
  return false;
}

function translateTextNode(node: Text): void {
  if (skipNode(node)) return;
  if (!originalText.has(node)) originalText.set(node, node.nodeValue ?? "");

  const original = originalText.get(node) ?? "";
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(original);
  if (!match) return;

  const [, lead, core, trail] = match;
  if (!DICT[core] && !VI_DICT[core] && !TH_DICT[core]) return;
  node.nodeValue = current === "zh" ? original : `${lead}${translateCore(core)}${trail}`;
}

function translateAttribute(element: Element, name: string): void {
  const value = element.getAttribute(name);
  if (!value) return;

  let map = originalAttrs.get(element);
  if (!map) {
    map = new Map();
    originalAttrs.set(element, map);
  }
  if (!map.has(name)) map.set(name, value);

  const original = map.get(name) ?? value;
  if (!DICT[original] && !VI_DICT[original] && !TH_DICT[original]) return;
  element.setAttribute(name, current === "zh" ? original : translateCore(original));
}

/** 应用当前语言到整个界面。 */
export function applyTranslations(root: ParentNode = document): void {
  applying = true;
  try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) translateTextNode(node);

    for (const element of root.querySelectorAll("[placeholder], [title], [aria-label]")) {
      translateAttribute(element, "placeholder");
      translateAttribute(element, "title");
      translateAttribute(element, "aria-label");
    }
  } finally {
    applying = false;
  }
}

/** 视图动态更新文本后调用，让新出现的静态文案也能翻译。 */
export function refreshTranslations(): void {
  if (current === "zh" || applying) return;
  applyTranslations();
}
