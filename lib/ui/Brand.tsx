import Link from "next/link";

export function Header({ right }: { right?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-gold/10 bg-obsidian/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/" className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-muvie.jpg" alt="" width={36} height={36} className="h-9 w-9 rounded-full border border-gold/40 object-cover" />
          <span className="font-display text-lg font-bold tracking-wide gold-gradient-text">MUVIE</span>
          <span className="hidden text-xs uppercase tracking-[0.3em] text-parchment-muted sm:inline">Multiverse</span>
        </Link>
        <div className="flex items-center gap-2">{right}</div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-24 border-t border-gold/10 py-10 text-center text-sm text-parchment-muted/70">
      <p className="font-display italic text-gold/80">One Life. Many Lives.</p>
      <p className="mt-2">© {new Date().getFullYear()} MUVIE Multiverse — Kịch Bản Sát</p>
    </footer>
  );
}

export function Stars({ value }: { value: number | null }) {
  if (value == null) return null;
  return (
    <span className="inline-flex items-center gap-0.5 text-gold" aria-label={`Độ khó ${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= Math.round(value) ? "opacity-100" : "opacity-25"}>★</span>
      ))}
    </span>
  );
}

/** eager: ảnh nằm ngay đầu trang (không tải lười, ưu tiên). Mặc định tải lười cho thẻ ở dưới màn hình đầu. */
export function Poster({ src, title, className = "", eager = false }: { src: string | null; title: string; className?: string; eager?: boolean }) {
  return (
    <div className={`relative overflow-hidden bg-obsidian-light ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={title} loading={eager ? "eager" : "lazy"} decoding="async" fetchPriority={eager ? "high" : "auto"} className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,#9e1b3255,transparent_60%),radial-gradient(circle_at_70%_80%,#d9a44133,transparent_60%)]">
          <span className="px-6 text-center font-display text-3xl font-bold gold-gradient-text">{title}</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-obsidian-card via-obsidian-card/20 to-transparent" />
    </div>
  );
}
