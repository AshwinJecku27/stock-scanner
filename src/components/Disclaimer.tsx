export function Disclaimer({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p className="text-xs leading-relaxed text-muted">
        <strong className="text-text">Educational use only — not financial advice.</strong> Daily 5 Stocks is a
        quantitative screening tool. Picks are generated algorithmically from market data and are not recommendations to
        buy or sell any security. Intraday trading is high-risk; most day traders lose money. Past and backtested
        performance do not guarantee future results. Data may be delayed or inaccurate. Consult a licensed financial
        professional before making investment decisions.
      </p>
    );
  }
  return (
    <div role="note" className="panel flex gap-3 border-l-4 p-4 text-sm" style={{ borderLeftColor: "var(--warn)" }}>
      <span aria-hidden className="text-warn">⚠</span>
      <p className="text-muted">
        <strong className="text-text">Not financial advice.</strong> These picks are produced by an automated screening
        model for educational purposes. They are not personalised recommendations, carry substantial risk of loss, and
        should never be traded without your own research and risk management.
      </p>
    </div>
  );
}
