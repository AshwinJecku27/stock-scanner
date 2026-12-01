import Link from "next/link";
import { MarketClock } from "./MarketClock";
import { ThemeToggle } from "./ThemeToggle";

const LINKS = [
  { href: "/", label: "Today" },
  { href: "/performance", label: "Performance" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/paper", label: "Paper Trading" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-bg/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="num grid h-7 w-7 place-items-center rounded-md bg-accent text-sm font-bold text-white">5</span>
          Daily 5 Stocks
        </Link>
        <nav className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto text-sm sm:order-none sm:w-auto">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="whitespace-nowrap rounded-md px-3 py-1.5 text-muted hover:bg-panel-2 hover:text-text">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <MarketClock />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
