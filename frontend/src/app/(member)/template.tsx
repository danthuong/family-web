/** Mỗi lần chuyển trang: nội dung nổi lên nhẹ, các khối lần lượt (xem .page-enter trong globals.css). */
export default function MemberTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
