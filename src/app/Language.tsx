import { createContext, use, useEffect, useState, type ReactNode } from "react";
import type { ExploreTitle } from "@/api";

export type Language = "vi" | "en";
const LanguageContext = createContext<{ language: Language; change: (next: Language) => void; failed: boolean }>({
  language: "vi",
  change: () => {},
  failed: false,
});

export function LanguageProvider({ account, children }: { account: number; children: ReactNode }) {
  const key = "aureole.language." + account;
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return localStorage.getItem(key) === "en" ? "en" : "vi";
    } catch {
      return "vi";
    }
  });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    document.documentElement.lang = language;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [language]);
  function change(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem(key, next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return <LanguageContext value={{ language, change, failed }}>{children}</LanguageContext>;
}

export function useLanguage() {
  return use(LanguageContext);
}

export function displayTitle(item: ExploreTitle, language: Language) {
  return language === "en" && item.origin_name?.trim() ? item.origin_name : item.name;
}

const labels: Record<string, string> = {
  Action: "Hành Động",
  Adventure: "Phiêu Lưu",
  Animation: "Hoạt Hình",
  Comedy: "Hài Hước",
  Crime: "Hình Sự",
  Documentary: "Tài Liệu",
  Drama: "Chính Kịch",
  Family: "Gia Đình",
  Fantasy: "Giả Tưởng",
  History: "Lịch Sử",
  Horror: "Kinh Dị",
  Music: "Âm Nhạc",
  Mystery: "Bí Ẩn",
  Romance: "Tình Cảm",
  "Science Fiction": "Viễn Tưởng",
  "TV Movie": "Phim truyền hình",
  Thriller: "Giật Gân",
  War: "Chiến Tranh",
  Western: "Miền Tây",
  "Action & Adventure": "Hành động và phiêu lưu",
  "Sci-Fi & Fantasy": "Khoa học viễn tưởng và giả tưởng",
  Kids: "Thiếu Nhi",
  Reality: "Thực Tế",
  News: "Tin Tức",
  "War & Politics": "Chiến tranh và chính trị",
  Psychological: "Tâm Lý",
  Science: "Khoa Học",
  Period: "Cổ Trang",
  China: "Trung Quốc",
  "South Korea": "Hàn Quốc",
  Japan: "Nhật Bản",
  "United States": "Âu Mỹ",
  Vietnam: "Việt Nam",
  "Hong Kong": "Hồng Kông",
  Thailand: "Thái Lan",
  India: "Ấn Độ",
  France: "Pháp",
  Germany: "Đức",
  "United Kingdom": "Anh",
  Acting: "Diễn xuất",
  Directing: "Đạo diễn",
  Writing: "Biên kịch",
  Production: "Sản xuất",
  Actor: "Diễn viên",
  Director: "Đạo diễn",
  Writer: "Biên kịch",
  Producer: "Nhà sản xuất",
  Movie: "Phim lẻ",
  "TV Show": "Phim bộ",
  Episode: "Tập",
  "Cast & Crew": "Diễn viên và đoàn phim",
  Home: "Trang chủ",
  "All Movie": "Tất cả phim",
  Movies: "Phim lẻ",
  "TV Shows": "Phim bộ",
  "Live TV": "Trực tiếp",
  All: "Tất cả",
  "Newest first": "Mới nhất",
  "Top rated": "Đánh giá cao",
  "Most popular": "Phổ biến nhất",
  Details: "Chi tiết",
  Resume: "Xem tiếp",
  Play: "Phát",
  "Play now": "Xem ngay",
  "Surprise me": "Chọn ngẫu nhiên",
  "Play online": "Xem trực tuyến",
  Trailer: "Đoạn giới thiệu",
  "Stop trailer": "Dừng giới thiệu",
  Search: "Tìm kiếm",
  Settings: "Cài đặt",
  Status: "Trạng thái",
  "Sign out": "Đăng xuất",
  "Signing out…": "Đang đăng xuất…",
  "Server owner": "Chủ máy chủ",
  Member: "Thành viên",
  Profile: "Hồ sơ",
  Joined: "Ngày tham gia",
  Playback: "Phát video",
  "Video quality": "Chất lượng video",
  Speed: "Tốc độ",
  "Manage users": "Quản lý người dùng",
  Security: "Bảo mật",
  Password: "Mật khẩu",
  "Change password": "Đổi mật khẩu",
  "Current session": "Phiên hiện tại",
  "Changing your password signs you out on all other devices.": "Đổi mật khẩu sẽ đăng xuất bạn khỏi các thiết bị khác.",
  "Sign out of Aureole in this browser.": "Đăng xuất khỏi Aureole trên trình duyệt này.",
  "Saved in this browser for library playback.": "Lưu trên trình duyệt này khi xem phim trong thư viện.",
  Biography: "Tiểu sử",
  "Known for": "Nổi bật",
  Filmography: "Danh sách phim",
  "Read full biography": "Đọc toàn bộ tiểu sử",
  "Show less": "Thu gọn",
  "Read more": "Đọc thêm",
  "Show more": "Xem thêm",
  Back: "Quay lại",
  "On your server": "Trong thư viện",
  Library: "Thư viện",
  Watched: "Đã xem",
  "Continue watching": "Tiếp tục xem",
  "Pick up right where you stopped.": "Xem tiếp từ lần trước.",
  Genres: "Thể loại",
  Filters: "Bộ lọc",
  "Any country": "Mọi quốc gia",
  "Any year": "Mọi năm",
  "Any rating": "Mọi mức điểm",
  "Any audio/sub": "Mọi ngôn ngữ",
  "Recommended for you": "Đề xuất cho bạn",
  Episodes: "Các tập",
  "More like this": "Phim tương tự",
  "In your library": "Có trong thư viện",
  Explore: "Khám phá",
  Recent: "Gần đây",
  "Explore · Spotlight": "Khám phá · Nổi bật",
  Featured: "Nổi bật",
  "More movies": "Phim khác",
  "Other films on your server.": "Các phim khác trên máy chủ.",
  "Every show on your server.": "Tất cả phim bộ trên máy chủ.",
  "Media details": "Thông tin tệp",
  Resolution: "Độ phân giải",
  "Frame rate": "Tốc độ khung hình",
  Default: "Mặc định",
  File: "Tệp",
  Filename: "Tên tệp",
  Size: "Dung lượng",
  Bitrate: "Tốc độ bit",
  Container: "Định dạng",
  Audio: "Âm thanh",
  Subtitles: "Phụ đề",
  "Start over": "Xem từ đầu",
  Remove: "Xóa",
  "Remove show": "Xóa phim bộ",
  Cancel: "Hủy",
  "Try again": "Thử lại",
  "All movies": "Tất cả phim lẻ",
  "Back to Home": "Về trang chủ",
  "More like that": "Phim tương tự",
  "Play from library": "Phát từ thư viện",
  Download: "Tải xuống",
  "Download queued": "Đã xếp hàng tải",
  "Saved to server": "Đã lưu trên máy chủ",
  "View status →": "Xem trạng thái →",
  "Hide episodes": "Ẩn các tập",
  "Open episodes": "Xem các tập",
  Queued: "Đang chờ",
  "Pick for me": "Chọn giúp tôi",
  "Clear filters": "Xóa bộ lọc",
  "In progress": "Đang xem",
  Unwatched: "Chưa xem",
  "Playing now": "Đang phát",
  "See all": "Xem tất cả",
  "Load more": "Tải thêm",
  "Show all formats": "Hiện mọi định dạng",
  "Retry profile": "Tải lại hồ sơ",
  Retry: "Thử lại",
  "Critically acclaimed picks": "Phim được giới phê bình đánh giá cao",
  "Trending & new hits": "Phim mới và thịnh hành",
  "Hidden gems": "Phim hay ít người biết",
  "All-time acclaimed": "Phim kinh điển",
  "Tune Taste": "Chỉnh sở thích",
  "Pick a mood": "Chọn tâm trạng",
  Theatrical: "Chiếu rạp",
  Korean: "Hàn Quốc",
  "Top Anime": "Anime nổi bật",
  "Top rated (TMDB)": "Điểm TMDB cao nhất",
  "Year: newest first": "Năm phát hành mới nhất",
  Original: "Gốc",
  Auto: "Tự động",
  Normal: "Bình thường",
  "Current password": "Mật khẩu hiện tại",
  "New password": "Mật khẩu mới",
  "New password again": "Nhập lại mật khẩu mới",
  "Saving…": "Đang lưu…",
  Credit: "Vai trò",
  "Back to details": "Trở về chi tiết",
  "Vietnamese subtitles": "Phụ đề tiếng Việt",
  Downloads: "Tải xuống",
  Refresh: "Làm mới",
  Dubbed: "Lồng Tiếng",
  "Voice-over": "Thuyết Minh",
  Romantic: "Lãng Mạn",
  "Martial Arts": "Võ Thuật",
  Sports: "Thể Thao",
  School: "Học Đường",
  Children: "Thiếu Nhi",
  Short: "Phim Ngắn",
  Taiwan: "Đài Loan",
  Canada: "Canada",
  Spain: "Tây Ban Nha",
  Australia: "Úc",
  Russia: "Nga",
  Italy: "Ý",
  "Other countries": "Quốc Gia Khác",
  Belgium: "Bỉ",
  Poland: "Ba Lan",
  Turkey: "Thổ Nhĩ Kỳ",
  Sweden: "Thụy Điển",
  "South Africa": "Nam Phi",
  Denmark: "Đan Mạch",
  Norway: "Na Uy",
  Netherlands: "Hà Lan",
  USA: "Mỹ",
  Switzerland: "Thụy Sĩ",
  Portugal: "Bồ Đào Nha",
  Czechia: "Séc",
  Finland: "Phần Lan",
  Africa: "Châu Phi",
  "Saudi Arabia": "Ả Rập Xê Út",
  Austria: "Áo",
  UAE: "Ả rập Thống nhất",
  Ukraine: "Ukraina",
  Egypt: "Ai Cập",
  Greece: "Hy Lạp",
  Morocco: "Maroc",
  Adult: "Phim 18+",
  Mythology: "Thần Thoại",
  Classics: "Kinh Điển",
  Television: "Chương Trình Truyền Hình",
  Talk: "Trò chuyện",
  Soap: "Phim dài tập",
  "Children’s": "Trẻ Em",
  Suspense: "Gây Cấn",
  "New this week": "Mới trong tuần",
  "New episodes": "Tập mới",
  "What's new": "Mới cập nhật",
  "Shows that added episodes this week, latest first": "Phim bộ có tập mới trong tuần, từ mới đến cũ",
  "Similar stories, atmosphere, and cast — sorted best match first":
    "Phim có cốt truyện, không khí và diễn viên tương tự",
  "High-rated discoveries (★ 7.4+) that fly under the radar, tuned to your taste":
    "Phim ít được biết đến có điểm từ 7,4 phù hợp với bạn",
  "Featured from your library": "Nổi bật trong thư viện",
  "In progress first": "Đang xem trước",
  Newest: "Mới nhất",
  "Top Rated 7.5+": "Điểm từ 7,5",
  "Crime & Thriller": "Hình sự và giật gân",
  "Sci-Fi & Mystery": "Viễn tưởng và bí ẩn",
  "Download Season": "Tải cả mùa",
  "Play episode 1": "Xem tập 1",
  "Find in HolyArrs": "Tìm trong HolyArrs",
  "Translate VI": "Dịch sang tiếng Việt",
  "Translate season VI": "Dịch cả mùa",
  Specials: "Tập đặc biệt",
  Unavailable: "Không có sẵn",
  "Back to Recommended": "Về trang đề xuất",
  "Explore collection": "Xem bộ sưu tập",
  Rooms: "Phòng xem",
  "Watch Rooms": "Phòng xem chung",
  "Watch together": "Xem cùng bạn bè",
  "Create Room": "Tạo phòng",
  Friends: "Bạn bè",
  "Back to Rooms": "Về danh sách phòng",
};
const english = new Map<string, string>();
for (const [en, vi] of Object.entries(labels)) {
  if (!english.has(vi.toLowerCase())) english.set(vi.toLowerCase(), en);
}
export function label(text: string, language: Language) {
  if (language === "vi") {
    if (/^Season \d+$/i.test(text)) return text.replace(/^Season/i, "Mùa");
    if (/^\d+ seasons?$/i.test(text)) return text.replace(/seasons?/i, "mùa");
    if (/^\d+ downloaded$/i.test(text)) return text.replace(/downloaded/i, "tập đã tải");
  }
  if (language === "en" && text === "Giả Tượng") return "Fantasy";
  if (language === "en") return english.get(text.toLowerCase()) ?? text;
  return Object.hasOwn(labels, text) ? labels[text]! : text;
}

export function Local({ text }: { text: string }) {
  return label(text, useLanguage().language);
}
