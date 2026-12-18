"use client"

import { useId } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

export function BusinessMusicContentCheckbox({
  checked,
  onCheckedChange,
  disabled,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const id = useId()

  return (
    <div className="flex items-start gap-2.5">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        disabled={disabled}
        required
        className="mt-0.5"
      />
      <Label htmlFor={id} className="cursor-pointer text-sm font-normal leading-relaxed text-foreground/90">
        Подтверждаю, что у меня есть права на размещение, а выбранный материал не нарушает прав
        третьих лиц и не содержит ненормативной лексики.
      </Label>
    </div>
  )
}
