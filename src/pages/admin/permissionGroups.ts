import {
  Compass,
  Download,
  Eye,
  Gauge,
  Inbox,
  Languages,
  Link,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Tv,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { MaxQuality, Permission } from "@/api";

type Words = { vi: string; en: string };

export interface PermissionRow {
  /** A permission, or the picture limit, which is a choice rather than a switch. */
  key: Permission | "max_quality";
  icon: LucideIcon;
  title: Words;
  detail: Words;
}

export interface PermissionGroup {
  title: Words;
  /** Shown above the rows, for what only trusted people should get. */
  hint?: Words;
  /** Server-wide powers, set apart in the warning colour. */
  admin?: boolean;
  rows: PermissionRow[];
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    title: { vi: "Xem và khám phá", en: "Watching and discovery" },
    rows: [
      {
        key: "explore",
        icon: Compass,
        title: { vi: "Explore (phim nguồn ngoài)", en: "Explore (outside sources)" },
        detail: {
          vi: "Tắt: ẩn các kệ RoPhim/KKPhim trên trang chủ, trang All Movie và kết quả nguồn ngoài khi tìm kiếm. Phim trong thư viện vẫn xem bình thường.",
          en: "Off: hides the RoPhim/KKPhim shelves on Home, the All Movie page and outside results in search. The library still plays as usual.",
        },
      },
      {
        key: "live_tv",
        icon: Tv,
        title: { vi: "Live TV", en: "Live TV" },
        detail: {
          vi: "Tắt: ẩn Live TV trên menu và thanh tab điện thoại.",
          en: "Off: hides Live TV from the menu and the phone tab bar.",
        },
      },
      {
        key: "ai_search",
        icon: Sparkles,
        title: { vi: "Tìm phim bằng AI", en: "AI film search" },
        detail: {
          vi: "Tắt: ẩn chế độ AI trong ô tìm kiếm. Tìm theo tên vẫn dùng được.",
          en: "Off: hides the AI mode in search. Searching by title still works.",
        },
      },
      {
        key: "max_quality",
        icon: Gauge,
        title: { vi: "Chất lượng tối đa", en: "Best picture" },
        detail: {
          vi: "Các mức cao hơn bị ẩn khỏi menu chất lượng, và máy chủ không phát cao hơn.",
          en: "Higher levels leave the quality menu, and the server never streams above it.",
        },
      },
    ],
  },
  {
    title: { vi: "Thêm phim vào server", en: "Adding to the server" },
    rows: [
      {
        key: "download",
        icon: Download,
        title: { vi: "Tải phim về server", en: "Download to the server" },
        detail: {
          vi: "Tắt: ẩn nút Fast Download ở phim nguồn ngoài.",
          en: "Off: hides Fast Download on outside titles.",
        },
      },
      {
        key: "holyarrs_request",
        icon: Inbox,
        title: { vi: "Yêu cầu phim qua HolyArrs", en: "Request through HolyArrs" },
        detail: {
          vi: "Tắt: ẩn lựa chọn Tìm trong HolyArrs, và máy chủ từ chối yêu cầu tải qua HolyArrs.",
          en: "Off: hides Find in HolyArrs, and the server refuses HolyArrs requests.",
        },
      },
    ],
  },
  {
    title: { vi: "Phụ đề", en: "Subtitles" },
    rows: [
      {
        key: "subtitle_translate",
        icon: Languages,
        title: { vi: "Dịch phụ đề sang tiếng Việt", en: "Translate subtitles to Vietnamese" },
        detail: {
          vi: "Tắt: ẩn nút dịch phụ đề trên trang phim và trong trình phát.",
          en: "Off: hides subtitle translation on title pages and in the player.",
        },
      },
      {
        key: "subtitle_sync",
        icon: Timer,
        title: { vi: "Lưu độ lệch phụ đề cho mọi người", en: "Save subtitle timing for everyone" },
        detail: {
          vi: "Tắt: chỉnh lệch chỉ áp dụng trên máy đang xem, không lưu chung.",
          en: "Off: a timing change stays on that device and is not saved for others.",
        },
      },
    ],
  },
  {
    title: { vi: "Xem chung và bạn bè", en: "Watch rooms and friends" },
    rows: [
      {
        key: "create_rooms",
        icon: Users,
        title: { vi: "Tạo phòng xem chung", en: "Create watch rooms" },
        detail: {
          vi: "Tắt: ẩn nút Tạo phòng và Xem cùng. Vẫn vào được phòng của người khác.",
          en: "Off: hides Create Room and Watch together. Other people's rooms still open.",
        },
      },
      {
        key: "room_guests",
        icon: Link,
        title: { vi: "Cho khách không có tài khoản vào phòng", en: "Let visitors without an account in" },
        detail: {
          vi: "Tắt: người mở link phòng do tài khoản này làm chủ phải đăng nhập mới vào được.",
          en: "Off: visitors opening a link to this account's room must sign in first.",
        },
      },
      {
        key: "friends",
        icon: UserPlus,
        title: { vi: "Bạn bè", en: "Friends" },
        detail: {
          vi: "Tắt: ẩn mục Bạn bè, mã kết bạn và việc mời bạn bè vào phòng.",
          en: "Off: hides Friends, friend codes and inviting friends into rooms.",
        },
      },
    ],
  },
  {
    title: { vi: "Quản trị", en: "Administration" },
    hint: {
      vi: "Mặc định chỉ chủ server có. Chỉ giao cho người tin cậy.",
      en: "Only the server owner has these by default. Give them to people you trust.",
    },
    admin: true,
    rows: [
      {
        key: "see_watching",
        icon: Eye,
        title: { vi: "Xem ai đang xem", en: "See who is watching" },
        detail: {
          vi: "Bật: thấy mục Đang xem trong trang quản trị.",
          en: "On: shows Watching now on the admin page.",
        },
      },
      {
        key: "refresh_library",
        icon: RefreshCw,
        title: { vi: "Quét lại thư viện và làm mới HolyArrs", en: "Rescan the library and refresh HolyArrs" },
        detail: {
          vi: "Bật: thấy hai nút này trong mục Thư viện của trang quản trị.",
          en: "On: shows both buttons under Library on the admin page.",
        },
      },
      {
        key: "delete_media",
        icon: Trash2,
        title: { vi: "Xoá phim khỏi thư viện", en: "Delete from the library" },
        detail: {
          vi: "Bật: thấy nút xoá trên trang phim. Xoá luôn file thật trên ổ đĩa.",
          en: "On: shows Delete on title pages. It removes the files from disk.",
        },
      },
      {
        key: "manage_rooms",
        icon: ShieldCheck,
        title: { vi: "Quản lý mọi phòng", en: "Manage every room" },
        detail: {
          vi: "Bật: đóng được phòng của người khác.",
          en: "On: can close other people's rooms.",
        },
      },
    ],
  },
];

export const QUALITY_CHOICES: readonly { value: MaxQuality; label: Words }[] = [
  { value: "720p", label: { vi: "720p", en: "720p" } },
  { value: "1080p", label: { vi: "1080p", en: "1080p" } },
  { value: "original", label: { vi: "Gốc (4K)", en: "Original (4K)" } },
];
