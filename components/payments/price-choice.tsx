import { useId } from "react"

type PriceChoiceProps<T extends string> = {
  legend: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}

export function PriceChoice<T extends string>({ legend, options, value, onChange, disabled }: PriceChoiceProps<T>) {
  const name = useId()
  return (
    <fieldset disabled={disabled} className="grid min-w-0 grid-cols-2 gap-1 rounded-lg bg-muted p-1">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="flex cursor-pointer">
          <input
            type="radio"
            className="peer sr-only"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span className="flex min-h-8 flex-1 items-center justify-center rounded-md border border-transparent px-1 text-center text-sm font-medium text-muted-foreground peer-checked:border-primary/80 peer-checked:bg-primary/15 peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground">
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
