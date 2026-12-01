// The parts a repair needs. Props as a `type` with defaults in the
// destructuring, where UpdateNote uses an `interface`
type PartsListProps = {
  items: string[]
  currency?: 'GBP' | 'EUR'
  showPrices?: boolean
  /** Total cost, when the prices are shown */
  total?: number
}

export default function PartsList({
  items,
  currency = 'GBP',
  showPrices = true,
  total,
}: PartsListProps) {
  const symbol = currency === 'GBP' ? '£' : '€'
  return (
    <div className="parts-list">
      <ul>
        {items.map(item => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {showPrices && total !== undefined && (
        <p>
          Total: {symbol}
          {total.toFixed(2)}
        </p>
      )}
    </div>
  )
}
