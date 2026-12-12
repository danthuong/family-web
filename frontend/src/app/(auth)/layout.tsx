export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
      <div className="mb-8 text-center">
        <p className="font-serif text-3xl font-semibold text-son">Gia phả dòng họ</p>
        <p className="mt-1 text-ink-soft">Uống nước nhớ nguồn</p>
      </div>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
