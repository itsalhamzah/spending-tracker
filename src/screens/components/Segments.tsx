/** Two or three choices in one bar, the chosen one in grey: amber is only for the main action. */
export function Segments<T extends string>({ label, name, options, value, onChange }: {
  label: string; name: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-bg p-0.5">
      {options.map((o) => (
        <label key={o.value} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[10px] px-3 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-accent ${
          value === o.value ? 'bg-line text-text' : 'text-muted'}`}>
          <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}
